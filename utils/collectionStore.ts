/** 收藏卡归属的分馆。跟 collectionHallMock 的 CollectionWing 对齐。 */
export type CollectionCardWing = 'emotion' | 'meeting' | 'pages';

export interface CollectionCard {
  id: string;
  charId: string;
  ownerType?: 'user' | 'char';
  kind: 'quote' | 'dialogue' | 'html';
  source: 'chat' | 'fanwai' | 'tanxin' | 'html' | 'date';
  /**
   * 显式指定这张卡进哪个分馆。不填时由收藏馆按 source/kind 推断
   * （见 CollectionHallApp.tsx:resolveCardWing）。
   *
   * 存在的理由：char 主动收藏时需要自己决定「这段该收进见面札记还是情绪糖罐」，
   * 而 kind/source 都推不出这个意图 —— 光靠 kind 会让线下见面的卡被情绪糖罐一起捞走。
   */
  wing?: CollectionCardWing;
  title: string;
  content: string;
  snapshot?: any; // 留底完整的原始消息对象
  note?: string;  // 用户批注 / 备注
  createdAt: number;
  tags?: string[];
}

/**
 * 判定一张收藏卡属于哪个分馆。**单一真相**：收藏馆 UI、统计、逛馆执行器都从这里取。
 *
 * 为什么不只看 `kind`：聊天里的连续对话收藏和线下见面收藏，`kind` 都是 `'dialogue'`，
 * 光靠 kind 会让线下见面的卡同时被情绪糖罐捞走。`source` 才是唯一能区分两者的维度。
 *
 * 原先这个函数住在 CollectionHallApp.tsx 里，但逛馆执行器（collectionVisitRun.ts）
 * 也要用同一份判据 —— 从 utils 反向 import App 组件会成环，而各写一份必然漂移。
 */
export function resolveCardWing(card: CollectionCard): CollectionCardWing {
  // 线下见面：DateApp 写入时固定 source='date'，只进见面札记
  if (card.source === 'date') return 'meeting';
  // char 主动收藏 / 逛馆时可以显式指定分馆
  if (card.wing === 'meeting') return 'meeting';
  if (card.wing === 'pages') return 'pages';
  // HTML 收藏归私页集
  if (card.kind === 'html') return 'pages';
  // 其余（聊天句子 / 聊天连续对话 / 番外 / 谈心）都算情绪片段
  return 'emotion';
}

const STORE_KEY = 'sullyos_collection_hall';
const LEGACY_TAGS = ['全部', '句子', '对话', 'HTML'];

function parseCards(raw: string | null): CollectionCard[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to parse collection cards', e);
    return [];
  }
}

function normalizeTags(tags?: string[]): string[] {
  const next = Array.from(new Set((tags || []).map((tag) => tag.trim()).filter(Boolean)));
  return next.filter((tag) => !LEGACY_TAGS.includes(tag));
}

function normalizeCard(card: CollectionCard): CollectionCard {
  return {
    ...card,
    ownerType: card.ownerType || 'user',
    // wing 不做默认填充：留 undefined 让收藏馆按 source/kind 推断，
    // 这样老数据不需要迁移，行为跟改动前完全一致。
    note: card.note?.trim() || '',
    tags: normalizeTags(card.tags),
  };
}

function readAllCards(): CollectionCard[] {
  try {
    return parseCards(localStorage.getItem(STORE_KEY)).map(normalizeCard);
  } catch (e) {
    console.error('Failed to parse collection cards', e);
    return [];
  }
}

function writeAllCards(cards: CollectionCard[]) {
  localStorage.setItem(STORE_KEY, JSON.stringify(cards.map(normalizeCard)));
}

export function getAllCollectionCards(): CollectionCard[] {
  return readAllCards();
}

// 读取某个角色的所有收藏
export function getCollectionCards(charId: string, ownerType?: 'user' | 'char'): CollectionCard[] {
  return readAllCards().filter(card => card.charId === charId && (!ownerType || card.ownerType === ownerType));
}

export function getCollectionCardById(cardId: string): CollectionCard | undefined {
  return readAllCards().find(card => card.id === cardId);
}

export function updateCollectionCard(cardId: string, patch: Partial<Pick<CollectionCard, 'note' | 'tags' | 'title' | 'content' | 'kind' | 'source' | 'wing'>>) {
  try {
    const cards = readAllCards();
    const index = cards.findIndex(card => card.id === cardId);
    if (index < 0) return false;
    cards[index] = normalizeCard({ ...cards[index], ...patch } as CollectionCard);
    writeAllCards(cards);
    return true;
  } catch (e) {
    console.error('Failed to update collection card', e);
    return false;
  }
}

// 保存一条新收藏
export function saveCollectionCard(card: CollectionCard) {
  try {
    const allCards = readAllCards();

    // 检查是否已经收藏过（按 snapshot.id 判断，防止重复收藏同一条）
    if (card.snapshot && card.snapshot.id) {
      const exists = allCards.some(c => c.snapshot?.id === card.snapshot.id);
      if (exists) return false; // 或者返回 'exists' 做特殊提示
    }

    allCards.unshift(normalizeCard(card)); // 新收藏的放前面
    writeAllCards(allCards);
    return true;
  } catch (e) {
    console.error('Failed to save collection card', e);
    return false;
  }
}

// 删除一条收藏
export function deleteCollectionCard(cardId: string) {
  try {
    const allCards = readAllCards();
    const nextCards = allCards.filter(c => c.id !== cardId);
    writeAllCards(nextCards);
  } catch (e) {
    console.error('Failed to delete collection card', e);
  }
}

export function exportCollectionHallLocal(): Record<string, string> | undefined {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw == null) return undefined;
    const cards = parseCards(raw).map(normalizeCard);
    return { [STORE_KEY]: JSON.stringify(cards) };
  } catch {
    return undefined;
  }
}

export function importCollectionHallLocal(data: Record<string, string> | null | undefined): void {
  if (!data || typeof data !== 'object') return;
  try {
    const raw = data[STORE_KEY];
    if (typeof raw !== 'string') return;
    const cards = parseCards(raw).map(normalizeCard);
    localStorage.setItem(STORE_KEY, JSON.stringify(cards));
  } catch {
    // Ignore malformed backup payloads; imports should continue restoring other data.
  }
}

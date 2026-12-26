export interface MemoEntry {
 id: string;
 charId: string;
 content: string;
 innerVoice?: string;
 importance: 'casual' | 'important' | 'critical';
 createdAt: number;
 reminderAt?: number;
 reminded?: boolean;
}

const MEMO_KEY_PREFIX = 'sully_memos_';

// 读当前角色的心记
export const getMemos = (charId: string): MemoEntry[] => {
 try {
 const raw = localStorage.getItem(`${MEMO_KEY_PREFIX}${charId}`);
 return raw ? JSON.parse(raw) : [];
 } catch {
 return [];
 }
};

// 存一条新心记
export const saveMemo = (charId: string, entry: Omit<MemoEntry, 'id' | 'charId' | 'createdAt'>) => {
 const memos = getMemos(charId);
 const newMemo: MemoEntry = {
 ...entry,
 id: `memo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
 charId,
 createdAt: Date.now(),
 };
 memos.push(newMemo);
 localStorage.setItem(`${MEMO_KEY_PREFIX}${charId}`, JSON.stringify(memos));
 return newMemo;
};

// 标签解析器：兼容 [[MEMO:...]] 与 [MEMO:...]，兼容换行与空格
const MEMO_TAG_RE = /\[{1,2}MEMO:([\s\S]+?)(?:\|([\s\S]*?))?(?:\|\s*(casual|important|critical)\s*)?\]{1,2}/g;

export const extractAndSaveMemos = (charId: string, text: string): string => {
  if (!text || typeof text !== 'string' || (!text.includes('MEMO:') && !text.includes('memo:'))) return text;

  let cleanText = text;
  const matches = [...text.matchAll(MEMO_TAG_RE)];

  let memos: MemoEntry[] = getMemos(charId);
  let hasNew = false;

  for (const m of matches) {
    const fullTag = m[0];
    const content = m[1]?.trim();
    const innerVoice = m[2]?.trim() || undefined;
    const importance = (m[3]?.trim() as MemoEntry['importance']) || 'casual';

    if (content) {
      memos.push({
        id: `memo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        charId,
        content,
        innerVoice,
        importance,
        createdAt: Date.now(),
      });
      hasNew = true;
    }
    cleanText = cleanText.replace(fullTag, '');
  }

  if (hasNew) {
    try {
      localStorage.setItem(`${MEMO_KEY_PREFIX}${charId}`, JSON.stringify(memos));
      // 派发自定义事件，通知 MemoApp 实时刷新
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sully_memo_updated', { detail: { charId } }));
      }
    } catch (e) {
      console.error('[MemoStorage] 保存心记失败:', e);
    }
  }

  return cleanText.trim();
};
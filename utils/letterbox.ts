// 小信箱 · 存储层
// 参照 memoStorage.ts 的模式：按 charId 分开存 localStorage。
// 每封信 = char 以角色口吻写给用户的信。
// 来源分三种：
//  - origin='huishen'：回神（用户吐槽/记录后角色回信）
//  - origin='proactive'：角色主动想写信给用户（主动消息里角色自主决定写信）
//  - origin='event'：日期事件触发（生日 / 节日 / 纪念日 / 大事），由 letterEventEngine 生成

const LETTER_KEY_PREFIX = 'huishen_letters_';

export type LetterOrigin = 'huishen' | 'proactive' | 'event';

/** 日期事件的类型 */
export type LetterEventKind = 'birthday' | 'festival' | 'anniversary' | 'big_event' | 'char_initiative';

/** 触发这封信的事件（event 来源时必有） */
export interface LetterEvent {
 kind: LetterEventKind;
 /** 展示用标题，如「你的生日」「中秋」「相识纪念日」 */
 title: string;
 /** 事件日期 YYYY-MM-DD；大事/主动想写可空 */
 date?: string;
 /** 幂等键：同一角色 + 同一键在同一天只写一封 */
 dedupeKey: string;
}

export interface Letter {
 id: string;
 charId: string;
 content: string; // 信的正文（runHuishen 产出的 letterToUser / 角色主动写下的信）
 reason: string; // 这封信是因为什么写的（回神=用户原话；主动来信=角色主动写）
 sentiment: 'negative' | 'positive'; // 那封信的情感基调（纠正/歉意 或 美好/想念）
 origin?: LetterOrigin; // 来源：回神 / 角色主动来信 / 日期事件（缺省视为 huishen，兼容旧数据）
 createdAt: number; // 时间戳
 read: boolean; // 已读/未读
 /** 日期事件来源时记录触发信息 */
 event?: LetterEvent;
 /** 写信时引用到的记忆素材摘要（来源追溯：这封信基于哪些真事） */
 memorySources?: string[];
}

// 读某角色的所有信（按时间倒序，最新在前）
export function getLetters(charId: string): Letter[] {
 try {
 const raw = localStorage.getItem(LETTER_KEY_PREFIX + charId);
 const list: Letter[] = raw ? JSON.parse(raw) : [];
 if (!Array.isArray(list)) return [];
 return list.sort((a, b) => b.createdAt - a.createdAt);
 } catch {
 return [];
 }
}

// 存一封新信
export function saveLetter(
 charId: string,
 content: string,
 reason: string,
 sentiment: 'negative' | 'positive',
 origin: LetterOrigin = 'huishen',
 extra?: { event?: LetterEvent; memorySources?: string[] },
): Letter {
 const letter: Letter = {
 id: 'lt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
 charId,
 content,
 reason,
 sentiment,
 origin,
 createdAt: Date.now(),
 read: false,
 ...(extra?.event ? { event: extra.event } : {}),
 ...(extra?.memorySources?.length ? { memorySources: extra.memorySources } : {}),
 };
 try {
 const raw = localStorage.getItem(LETTER_KEY_PREFIX + charId);
 const list: Letter[] = raw ? JSON.parse(raw) : [];
 list.push(letter);
 localStorage.setItem(LETTER_KEY_PREFIX + charId, JSON.stringify(list));
 } catch (e) {
 console.error('【信箱】存信失败:', e);
 }
 console.log('【信箱】已存一封信 → charId=' + charId + '，sentiment=' + sentiment);
 return letter;
}

// 标记某封信已读
export function markLetterRead(charId: string, letterId: string): void {
 try {
 const raw = localStorage.getItem(LETTER_KEY_PREFIX + charId);
 const list: Letter[] = raw ? JSON.parse(raw) : [];
 const target = list.find(l => l.id === letterId);
 if (target) {
 target.read = true;
 localStorage.setItem(LETTER_KEY_PREFIX + charId, JSON.stringify(list));
 }
 } catch (e) {
 console.error('【信箱】标记已读失败:', e);
 }
}

// 删一封信
export function deleteLetter(charId: string, letterId: string): void {
 try {
 const raw = localStorage.getItem(LETTER_KEY_PREFIX + charId);
 const list: Letter[] = raw ? JSON.parse(raw) : [];
 const next = list.filter(l => l.id !== letterId);
 localStorage.setItem(LETTER_KEY_PREFIX + charId, JSON.stringify(next));
 } catch (e) {
 console.error('【信箱】删信失败:', e);
 }
}

// 未读数量（给App图标角标用）
export function getUnreadCount(charId: string): number {
 return getLetters(charId).filter(l => !l.read).length;
}

// ── 一次性清理：道歉信功能已下线（2026-11-27）──
// 历史道歉信都是「情绪检测误判」自动生成的，用户要求全部清掉。
// 扫 localStorage 所有信箱 key，删掉 origin=event && event.kind='apology' 的信，
// 顺带清掉写信幂等键残留（letter_event_done_<charId>_apology:<date>）。
// 闸门放在成功之后：中途失败下次启动重试（幂等，重复跑不会误伤其它信）。
const APOLOGY_PURGE_GATE = 'sullyos_apology_purge_v1';
// 与 letterEventEngine.ts 的 DEDUPE_PREFIX 保持一致（此处独立声明避免循环依赖）
const LETTER_DEDUPE_PREFIX = 'letter_event_done_';

export function purgeLegacyApologyLetters(): number {
 try {
  if (localStorage.getItem(APOLOGY_PURGE_GATE)) return 0;
  // 先收集 key 再改，避免遍历时增删 key 导致漏项
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
   const k = localStorage.key(i);
   if (k) keys.push(k);
  }
  let removed = 0;
  for (const key of keys) {
   if (key.startsWith(LETTER_KEY_PREFIX)) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    const list: Letter[] = JSON.parse(raw);
    if (!Array.isArray(list)) continue;
    // kind 已从 LetterEventKind 联合类型移除，存量数据用字符串断言比对
    const next = list.filter(l => !(l.origin === 'event' && l.event && (l.event as { kind?: string }).kind === 'apology'));
    const delta = list.length - next.length;
    if (delta > 0) {
     localStorage.setItem(key, JSON.stringify(next));
     removed += delta;
    }
   }
   if (key.startsWith(LETTER_DEDUPE_PREFIX) && key.includes('_apology:')) {
    localStorage.removeItem(key);
   }
  }
  localStorage.setItem(APOLOGY_PURGE_GATE, '1');
  if (removed > 0) console.log(`[信箱] 已清理 ${removed} 封历史误判道歉信`);
  return removed;
 } catch {
  // 失败不设闸门，下次启动重试（幂等）
  return 0;
 }
}
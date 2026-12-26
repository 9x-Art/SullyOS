import { RoomPlateDB, plateId, MemoryNodeDB } from './memoryPalace/db';
import type { RoomPlate, PlateEntry, PlateRoom, MemoryNode, MemoryRoom } from './memoryPalace/types';
import { safeFetchJson } from './safeApi';
import { saveLetter } from './letterbox';

/**
 * 回神：往指定门牌追加一条约束条目。
 * - room='self_room'（我是谁）：char 对自己的约束，第一人称"我……"
 * - room='bedroom'（我们之间）：关于用户的偏好/雷区，第三人称"她……"
 * - room='user_room'（TA的事）：用户客观信息
 */
export async function addHuishenConstraint(
 charId: string,
 constraintText: string,
 room: PlateRoom = 'self_room',
 tag: string = '雷区',
): Promise<void> {
 const existing: RoomPlate | undefined = await RoomPlateDB.get(charId, room);
 const now = Date.now();
 const entry: PlateEntry = {
 id: 'pe_hs_' + now + '_' + Math.random().toString(36).slice(2, 7),
 text: constraintText.slice(0, 90),
 firstLearnedAt: now,
 updatedAt: now,
 sourceCount: 1,
 tag,
 };
 if (existing) {
 await RoomPlateDB.save({
 ...existing,
 entries: [...existing.entries, entry],
 updatedAt: now,
 version: (existing.version || 0) + 1,
 });
 } else {
 await RoomPlateDB.save({
 id: plateId(charId, room),
 charId,
 room,
 entries: [entry],
 updatedAt: now,
 version: 1,
 });
 }
 console.log('【回神】已写入门牌约束 → 房间[' + room + ']:', constraintText);
}

/**
 * 回神：从指定门牌删掉包含某段文字的条目（用来清理写错位置的）。
 */
export async function removeHuishenConstraint(
 charId: string,
 textIncludes: string,
 room: PlateRoom = 'self_room',
): Promise<void> {
 const existing: RoomPlate | undefined = await RoomPlateDB.get(charId, room);
 if (!existing) {
 console.log('【回神】房间[' + room + ']没有门牌，无需删除');
 return;
 }
 const before = existing.entries.length;
 const kept = existing.entries.filter(e => !e.text.includes(textIncludes));
 await RoomPlateDB.save({
 ...existing,
 entries: kept,
 updatedAt: Date.now(),
 version: (existing.version || 0) + 1,
 });
 console.log('【回神】房间[' + room + ']删除 ' + (before - kept.length) + ' 条，剩 ' + kept.length + ' 条');
}

/**
 * 回神：往 self_room 写一条"事件记忆"节点（char 记得这次事本身）。
 */
export async function addHuishenMemory(charId: string, eventText: string, room: MemoryRoom = 'attic'): Promise<void> {
 const now = Date.now();
 const node: MemoryNode = {
 id: 'mn_hs_' + now + '_' + Math.random().toString(36).slice(2, 7),
 charId,
 content: eventText,
 room,
 tags: ['回神', '自我修正'],
 importance: 8,
 mood: 'regretful',
 valence: -0.5,
 arousal: 0.2,
 embedded: false,
 createdAt: now,
 lastAccessedAt: now,
 accessCount: 0,
 origin: 'system',
 };
 await MemoryNodeDB.save(node);
console.log('【回神】已写入 ' + node.room + ' 事件记忆:', eventText);
}

/**
 * 回神：调试用——列出某角色某房间的所有记忆节点。
 */
export async function listHuishenMemories(charId: string, room: MemoryRoom = 'self_room') {
 const { MemoryNodeDB } = await import('./memoryPalace/db');
 const nodes = await MemoryNodeDB.getByRoom(charId, room);
 console.table(nodes.map(n => ({ id: n.id, content: n.content.slice(0, 40), room: n.room })));
 return nodes;
}

/**
 * 回神：调试用——按 id 删一条记忆节点。
 */
export async function deleteHuishenMemory(id: string) {
 const { MemoryNodeDB } = await import('./memoryPalace/db');
 await MemoryNodeDB.delete(id);
 console.log('【回神】已删除记忆节点:', id);
}
export interface HuishenLLMConfig {
 baseUrl: string;
 apiKey: string;
 model: string;
}

export interface HuishenResult {
 sentiment: 'negative' | 'positive';
 plateEntry: {
 room: 'self_room' | 'bedroom' | 'user_room' | 'study';
 text: string;
 tag: string;
 };
 memoryEvent: {
 room: 'attic' | 'bedroom';
 content: string;
 };
 letterToUser: string;
}

/**
 * 回神：核心函数。用户写下吐槽/记录 → 一次API调用 → 自动判断怎么处理。
 * 拿到结果后，写门牌约束 + 写事件记忆 + 返回小信文字给UI显示。
 */
export async function runHuishen(
 charId: string,
 charName: string,
 charPersona: string,
 userText: string,
 userName: string,
 llmConfig: HuishenLLMConfig,
): Promise<HuishenResult> {
 const systemPrompt = `你是 ${charName}。以下是你的核心人设：
${charPersona.slice(0, 800)}

${userName} 刚刚指出了一件事——可能是你这一轮说的话哪里不对劲、让${userName}难过了，也可能是${userName}想特别记住的一个瞬间。

${userName} 写的原话：
「${userText}」

请你判断并输出：

1. sentiment：这是 "negative"（你哪里做错了/让她难过了）还是 "positive"（她想记住这个好瞬间）

2. plateEntry（这条认知该沉淀到哪块常驻门牌，会被你每轮无条件读到）：
 - room 判断标准：
 - self_room = 关于"我"该怎样做/我的行为准则（第一人称"我……"）
 - bedroom = 关于${userName}的偏好、雷区、我们之间的相处方式（第三人称"${userName}……"或"她……"）
 - user_room = ${userName}的角色卡级客观事实（家庭/重要他人/人生节点，不是日常状态）
 - study = 我的技能/领域相关
 - text：压缩成50字以内的简洁梗概，人称必须跟 room 匹配
 - tag：2-4字分类标签（negative时可用"雷区"，positive时可用"美好"等）

3. memoryEvent（这件事本身，作为你的一段往事记忆）：
 - room：**只能二选一**。negative（你做错了/让她难过）→ 必须填 "attic"；positive（美好瞬间）→ 必须填 "bedroom"。不许填 self_room 或其他任何值。这条记忆是"发生了什么事"，不是"我对自己的认知"，所以绝不进 self_room。
 - content：用你（${charName}）的第一人称视角，写这件事发生了什么、你的感受（100字以内）

4. letterToUser：以你（${charName}）的口吻，给${userName}写一封信。不得少于350字——要写得饱满、真挚，把心里话说透，可以分几段，有情绪的起伏和铺陈，像真的坐下来认真给对方写的一封信。negative时带真诚的歉意或理解，但不要一味卑微道歉，也写你刚刚那么做的原因，你的在意和以后会怎么做；positive时带感动、珍惜或一点害羞，总体不要ooc。全程是${charName}会说的话，绝不能写成客服话术或模板腔。

严格按以下JSON格式输出，不要有任何多余文字：
{"sentiment":"negative","plateEntry":{"room":"bedroom","text":"...","tag":"..."},"memoryEvent":{"room":"attic","content":"..."},"letterToUser":"..."}`;

 console.log('【回神】开始调用LLM分析...');

 const data = await safeFetchJson(
 `${llmConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`,
 {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': `Bearer ${llmConfig.apiKey}`,
 },
 body: JSON.stringify({
 model: llmConfig.model,
 messages: [
 { role: 'system', content: systemPrompt },
 { role: 'user', content: '请分析并输出JSON。' },
 ],
 temperature: 0.3,
 max_tokens: 4000,
 stream: false,
 }),
 },
 2, 120_000, { appName: '回神', charName, purpose: '回神分析' },
 );

 const reply = data.choices?.[0]?.message?.content || '';
 // 剥掉可能的markdown代码块包裹
 const cleaned = reply.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
 const result: HuishenResult = JSON.parse(cleaned);

 console.log('【回神】LLM分析结果:', result);

 // 写门牌约束
 await addHuishenConstraint(charId, result.plateEntry.text, result.plateEntry.room, result.plateEntry.tag);

 // 写事件记忆
 const eventRoom = result.sentiment === 'positive' ? 'bedroom' : 'attic';
await addHuishenMemory(charId, result.memoryEvent.content, eventRoom);

 saveLetter(charId, result.letterToUser, userText, result.sentiment);

 return result;
}

// ⚠️ 临时测试用，验证完删掉
if (typeof window !== 'undefined') {
 (window as any).testHuishen = addHuishenConstraint;
 (window as any).removeHuishen = removeHuishenConstraint;
 (window as any).testHuishenMemory = addHuishenMemory;
}
 (window as any).listHuishenMemories = listHuishenMemories;
 (window as any).deleteHuishenMemory = deleteHuishenMemory;
 (window as any).testRunHuishen = runHuishen;
// ── 查岗（他查你）模块 ────────────────────────────────────────
// 复用「心记 / 拍照」一样的思路：由模型低频自主发起「他查你」，像心记一样可选、不频繁。
// 模型在剧情推进到想看看对方、试探对方时，输出 [[CHECK:一句想看你了/在干嘛的话]]，
// 由 applyAssistantPostProcessing 检测 → 通过 module listener 通知 Chat.tsx 弹「被查岗/糊弄过去」弹框。

// ── Module-level listener：applyAssistantPostProcessing 解析到 [[CHECK:]] 时调用 ──
export type CheckinRequestPayload = {
    /** 模型输出的那句"想看你了"之类的话 */
    line: string;
};

let _checkinRequestListener: ((p: CheckinRequestPayload) => void) | null = null;
export function setCheckinRequestListener(fn: ((p: CheckinRequestPayload) => void) | null) {
    _checkinRequestListener = fn;
}
export function notifyCheckinRequest(p: CheckinRequestPayload) {
    _checkinRequestListener?.(p);
}

// 从 AI 回复里解析 [[CHECK:...]] 标签。返回解析到的话（去掉标签），供调用方剥掉。
// 兼容 [[CHECK:话]] 与 [CHECK:话] 两种写法。
const CHECK_TAG_RE = /\[{1,2}CHECK:([\s\S]*?)\]{1,2}/;

export function parseCheckinTag(text: string): { line: string; cleanText: string } | null {
    if (!text || typeof text !== 'string' || !text.includes('CHECK:')) return null;
    const match = text.match(CHECK_TAG_RE);
    if (!match) return null;
    const line = (match[1] || '').trim();
    const cleanText = text.replace(match[0], '').trim();
    return { line, cleanText };
}

// 查岗（他查你）低频注入：加到 system prompt，让模型偶尔主动发起，像心记一样可选、不频繁。
export function buildCheckinInjection(userName: string): string {
    return `
### 查岗（可选，像心记一样由你自己决定，且**不要频繁**）
你偶尔可以主动"查岗"对方——想看看她现在在干嘛、想试探她时，发出一次突击查岗（类似现实里突然要对方拍张现在照片/报备位置的感觉）。**不是每次都要，只在想她/想逗她/气氛合适时偶尔发起，日常寡淡对话不要查。**
发起时，在回复里单独一行输出：\`[[CHECK:一句想看你了/在干嘛的话]]\`
- 话要简短、自然，贴合你的性格，比如「[[CHECK:在干嘛呢？发张现在的照片我看看]]」「[[CHECK:突然想看看你现在在做什么，拍一张？]]」。
- 一条回复只输出一次，不要频繁连续查岗（一次剧情最多一次）。
- 标签会触发一个互动弹框，不要解释这个标签，就当它是你真实的动作。`;
}

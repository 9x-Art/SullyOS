/**
 * wx-bridge 纯函数层（无 D1 / fetch 依赖，可单测）。
 *
 * 微信测试号「明文模式」协议：
 *  - GET 验证：signature = sha1(sort(token, timestamp, nonce))，通过则原样返回 echostr。
 *  - POST 消息：XML 正文（CDATA 包裹），只需 FromUserName / Content / MsgType / MsgId。
 *  - 对端不可信铁律（同 room-relay）：畸形输入一律返回 null / false，绝不抛异常。
 */

/** 校验微信回调签名（明文模式）。任何参数异常都返回 false。 */
export async function checkSignature(
    token: string,
    timestamp: string,
    nonce: string,
    signature: string,
): Promise<boolean> {
    if (!token || !timestamp || !nonce || !signature) return false;
    const joined = [token, timestamp, nonce].sort().join('');
    const digest = await sha1Hex(joined);
    return digest === signature.toLowerCase();
}

async function sha1Hex(s: string): Promise<string> {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export interface InboundTextMessage {
    /** 消息发给了哪个公众号（原始 ID，多账号路由的依据：每角色一个测试号） */
    toUser: string;
    /** 发送者 openid */
    fromUser: string;
    content: string;
    /** 微信 MsgId（去重键）；有些推送可能缺失，缺失时由调用方自行生成 */
    msgId: string;
}

/**
 * 从明文 XML 里解析文本消息。非 text 类型 / 畸形输入 → null（事件、图片等由调用方静默忽略）。
 */
export function parseTextMessage(xml: string): InboundTextMessage | null {
    if (typeof xml !== 'string' || !xml.includes('<xml')) return null;
    const msgType = extractXmlField(xml, 'MsgType');
    if (msgType !== 'text') return null;
    const toUser = extractXmlField(xml, 'ToUserName');
    const fromUser = extractXmlField(xml, 'FromUserName');
    const content = extractXmlField(xml, 'Content');
    if (!toUser || !fromUser || !content) return null;
    return { toUser, fromUser, content, msgId: extractXmlField(xml, 'MsgId') };
}

/** 提取单个标签值：兼容 CDATA 与纯文本两种写法；找不到返回空串。 */
export function extractXmlField(xml: string, tag: string): string {
    const re = new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`);
    const m = xml.match(re);
    return m ? m[1] : '';
}

/** 微信客服消息接口的请求体（测试号 / 企微客服通用 shape，这里固定文本类型）。 */
export function buildCustomSendBody(toUser: string, text: string): string {
    return JSON.stringify({ touser: toUser, msgtype: 'text', text: { content: text } });
}

/** 客服消息接口返回体判成功（errcode 缺失视为失败）。 */
export function isSendOk(data: { errcode?: unknown }): boolean {
    return typeof data?.errcode === 'number' && data.errcode === 0;
}

/** access_token 失效类错误码：清缓存重取。 */
export function isTokenStale(errcode: number): boolean {
    return errcode === 40001 || errcode === 40014 || errcode === 42001;
}

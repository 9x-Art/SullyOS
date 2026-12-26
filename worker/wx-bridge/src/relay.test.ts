import { describe, expect, it } from 'vitest';
import {
    buildCustomSendBody,
    checkSignature,
    extractXmlField,
    isSendOk,
    isTokenStale,
    parseTextMessage,
} from './relay';

const TOKEN = 'sullyos-wx-token';

// sha1 hex（与实现同方式），测试关心的是「排序+比对」逻辑，不是 sha1 本身
const sha1 = async (s: string): Promise<string> => {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

describe('checkSignature · 微信明文模式验签', () => {
    it('正确签名通过（乱序参数也能按排序拼对）', async () => {
        const sig = await sha1([TOKEN, '1700000000', 'nonce123'].sort().join(''));
        await expect(checkSignature(TOKEN, 'nonce123', '1700000000', sig)).resolves.toBe(true);
    });
    it('token 错 → 拒绝', async () => {
        const sig = await sha1([TOKEN, '1700000000', 'n1'].sort().join(''));
        await expect(checkSignature('wrong', '1700000000', 'n1', sig)).resolves.toBe(false);
    });
    it('签名错 → 拒绝', async () => {
        await expect(checkSignature(TOKEN, '1700000000', 'n1', 'deadbeef'.repeat(5))).resolves.toBe(false);
    });
    it('任一参数为空 → 拒绝且不抛异常', async () => {
        await expect(checkSignature('', 't', 'n', 's')).resolves.toBe(false);
        await expect(checkSignature(TOKEN, '', 'n', 's')).resolves.toBe(false);
        await expect(checkSignature(TOKEN, 't', '', '')).resolves.toBe(false);
    });
    it('签名大小写不敏感', async () => {
        const sig = await sha1([TOKEN, '1', '2'].sort().join(''));
        await expect(checkSignature(TOKEN, '1', '2', sig.toUpperCase())).resolves.toBe(true);
    });
});

describe('parseTextMessage · 明文 XML 解析', () => {
    const xml = `<xml><ToUserName><![CDATA[gh_test1]]></ToUserName>
<FromUserName><![CDATA[o6_bmjrPTlm6_2sgVt7hMZOPfL2M]]></FromUserName>
<CreateTime>1700000000</CreateTime><MsgType><![CDATA[text]]></MsgType>
<Content><![CDATA[今天好累]]></Content><MsgId>7123456789012345</MsgId></xml>`;

    it('标准文本消息：取出 toUser/fromUser/content/msgId', () => {
        expect(parseTextMessage(xml)).toEqual({
            toUser: 'gh_test1',
            fromUser: 'o6_bmjrPTlm6_2sgVt7hMZOPfL2M',
            content: '今天好累',
            msgId: '7123456789012345',
        });
    });
    it('非 text 类型 → null（图片/事件静默忽略）', () => {
        const img = xml.replace('MsgType><![CDATA[text', 'MsgType><![CDATA[image').replace('<Content>', '<PicUrl>');
        expect(parseTextMessage(img)).toBeNull();
    });
    it('事件推送（无 Content）→ null', () => {
        const ev = '<xml><MsgType><![CDATA[event]]></MsgType><Event><![CDATA[subscribe]]></Event></xml>';
        expect(parseTextMessage(ev)).toBeNull();
    });
    it('畸形输入 → null 不抛异常', () => {
        expect(parseTextMessage('')).toBeNull();
        expect(parseTextMessage('not xml at all')).toBeNull();
        expect(parseTextMessage('<xml><MsgType><![CDATA[text]]></MsgType></xml>')).toBeNull();
        expect(parseTextMessage('<xml><MsgType><![CDATA[text]]></MsgType><FromUserName><![CDATA[u1]]></FromUserName><Content><![CDATA[hi]]></Content></xml>')).toBeNull();
    });
    it('Content 含换行与特殊字符（CDATA 内）照常取出', () => {
        const tricky = '<xml><ToUserName><![CDATA[gh_t]]></ToUserName><FromUserName><![CDATA[u1]]></FromUserName><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[第一行\n第二行 <b>粗体</b>]]></Content></xml>';
        const m = parseTextMessage(tricky);
        expect(m?.content).toBe('第一行\n第二行 <b>粗体</b>');
    });
});

describe('extractXmlField · CDATA 与纯文本兼容', () => {
    it('CDATA 包裹', () => {
        expect(extractXmlField('<A><![CDATA[v1]]></A>', 'A')).toBe('v1');
    });
    it('纯文本值', () => {
        expect(extractXmlField('<MsgId>12345</MsgId>', 'MsgId')).toBe('12345');
    });
    it('不存在 → 空串', () => {
        expect(extractXmlField('<A>x</A>', 'B')).toBe('');
    });
});

describe('发送侧辅助', () => {
    it('buildCustomSendBody · 生成客服消息 JSON', () => {
        expect(JSON.parse(buildCustomSendBody('oXyz', '来啦'))).toEqual({
            touser: 'oXyz', msgtype: 'text', text: { content: '来啦' },
        });
    });
    it('isSendOk · errcode===0 才算成功', () => {
        expect(isSendOk({ errcode: 0 })).toBe(true);
        expect(isSendOk({ errcode: 45009 })).toBe(false);
        expect(isSendOk({})).toBe(false);
    });
    it('isTokenStale · 三类失效码要清缓存', () => {
        expect(isTokenStale(40001)).toBe(true);
        expect(isTokenStale(40014)).toBe(true);
        expect(isTokenStale(42001)).toBe(true);
        expect(isTokenStale(45009)).toBe(false);
    });
});

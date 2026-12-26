// 反差转折句剥离测试
import { describe, it, expect } from 'vitest';
import { stripContradictionSentences, CONTRADICTION_BAN_MARKERS } from './innerVoice';

describe('stripContradictionSentences', () => {
    it('命中标记词的句子被整句截掉', () => {
        const text = '宝宝怎么啦？刚刚不是还说要早睡的，现在怎么又上线了。陪我聊会天吧。';
        const out = stripContradictionSentences(text);
        expect(out).not.toContain('刚刚不是还');
        expect(out).toContain('陪我聊会天吧');
    });

    it('上一秒/下一秒句式被截掉', () => {
        const text = '上一秒还在说想我，下一秒就睡着了呀。';
        expect(stripContradictionSentences(text)).not.toContain('上一秒');
    });

    it('正常反问不受影响（无标记词）', () => {
        const text = '你不是还要上班吗？怎么有空理我啦。';
        expect(stripContradictionSentences(text)).toBe(text);
    });

    it('整段都命中时返回空串（废话宁可不显示，渲染层跳过空气泡）', () => {
        const text = '上一秒还好好的。下一秒就变了。';
        expect(stripContradictionSentences(text)).toBe('');
    });

    it('标记词清单包含用户点名的高频句式', () => {
        expect(CONTRADICTION_BAN_MARKERS).toContain('刚刚不是还');
        expect(CONTRADICTION_BAN_MARKERS).toContain('上一秒');
        expect(CONTRADICTION_BAN_MARKERS).toContain('明明刚才还');
    });
});

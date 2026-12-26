import { describe, it, expect, beforeEach } from 'vitest';
import {
    getMainVisionMode, setMainVisionMode,
    getMainVisionCapability, markMainVisionResult,
    shouldAttachMainVisionImages, mainVisionFingerprint,
    resetMainVisionCapability,
} from './mainVisionCapability';

// 主模型直传图片能力判定（2026-11-22 微博卡 P1，按 qs 对齐）：
// auto 模式只在「探测过且支持」时放行；强制开/关覆盖探测；主 API 指纹变了结论作废。
describe('mainVisionCapability', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('默认 auto；未探测过时不直传（保守走文字，防 400）', () => {
        expect(getMainVisionMode()).toBe('auto');
        expect(getMainVisionCapability()).toBeNull();
        expect(shouldAttachMainVisionImages()).toBe(false);
    });

    it('探测支持后 auto 放行；探测不支持仍不放行', () => {
        markMainVisionResult(true);
        expect(shouldAttachMainVisionImages()).toBe(true);
        markMainVisionResult(false);
        expect(shouldAttachMainVisionImages()).toBe(false);
    });

    it('强制开覆盖探测（不支持也传）；关永远不传', () => {
        markMainVisionResult(false);
        setMainVisionMode('on');
        expect(shouldAttachMainVisionImages()).toBe(true);
        setMainVisionMode('off');
        expect(shouldAttachMainVisionImages()).toBe(false);
        setMainVisionMode('auto');
    });

    it('主 API 指纹变了，旧探测结论作废', () => {
        markMainVisionResult(true);
        expect(shouldAttachMainVisionImages()).toBe(true);
        // 模拟用户换了模型/中转：指纹变化 → 结论不再算数
        localStorage.setItem('os_api_config', JSON.stringify({ baseUrl: 'https://api.example.com/v1', model: 'gpt-4o' }));
        expect(getMainVisionCapability()).toBeNull();
        expect(shouldAttachMainVisionImages()).toBe(false);
        expect(mainVisionFingerprint()).toContain('api.example.com');
    });

    it('reset 清掉探测结论但不影响模式', () => {
        setMainVisionMode('off');
        markMainVisionResult(true);
        resetMainVisionCapability();
        expect(getMainVisionCapability()).toBeNull();
        expect(getMainVisionMode()).toBe('off');
    });
});

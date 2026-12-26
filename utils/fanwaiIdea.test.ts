/**
 * 番外灵感（fanwaiIdea）解析单测（P0，2026-11-15）。
 * 锁三件事：标签宽容解析（缺 type/全角冒号/中文 type）、正文剥离、选题 JSON 容错。
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { parseFanwaiIdeaTag, parseIdeaSelection, fallbackSelection, isFanwaiIdeaCoolingDown, markFanwaiIdeaFired, FANWAI_IDEA_COOLDOWN_MS } from './fanwaiIdea';

describe('parseFanwaiIdeaTag', () => {
    it('parses the canonical take-type tag and strips it from content', () => {
        const r = parseFanwaiIdeaTag('今天聊完忽然好想写点什么。\n\n[[FANWAI_IDEA:take|想起我们在雨天躲过屋檐，我想把那天写下来。]]');
        expect(r).not.toBeNull();
        expect(r!.type).toBe('take');
        expect(r!.monologue).toContain('雨天躲过屋檐');
        expect(r!.cleaned).toBe('今天聊完忽然好想写点什么。');
    });

    it('parses fantasy type with Chinese type word and full-width colon', () => {
        const r = parseFanwaiIdeaTag('[[FANWAI_IDEA：fantasy|我总幻想自己是深夜书店的守夜人。]]');
        expect(r).not.toBeNull();
        expect(r!.type).toBe('fantasy');
        expect(r!.monologue).toContain('守夜人');
    });

    it('defaults missing type to take', () => {
        const r = parseFanwaiIdeaTag('[[FANWAI_IDEA|没有写类型的独白]]');
        expect(r).not.toBeNull();
        expect(r!.type).toBe('take');
        expect(r!.monologue).toBe('没有写类型的独白');
    });

    it('returns null when no tag is present', () => {
        expect(parseFanwaiIdeaTag('普通聊天内容')).toBeNull();
        expect(parseFanwaiIdeaTag('')).toBeNull();
    });
});

describe('parseIdeaSelection', () => {
    it('parses a valid selection JSON', () => {
        const s = parseIdeaSelection('{"title":"雨屋檐","outline":"那天躲雨……","styleId":"healing","wordCount":1000,"pov":"third","worldSetting":"夏末","summary":"躲雨的那天"}');
        expect(s).not.toBeNull();
        expect(s!.title).toBe('雨屋檐');
        expect(s!.pov).toBe('third');
    });

    it('tolerates markdown fences and surrounding chatter', () => {
        const raw = '好的，这是我的构思：\n```json\n{"title":"书","outline":"大纲","styleId":"ancient","wordCount":2000,"pov":"first","worldSetting":"","summary":""}\n```';
        const s = parseIdeaSelection(raw);
        expect(s).not.toBeNull();
        expect(s!.styleId).toBe('ancient');
        expect(s!.wordCount).toBe(2000);
    });

    it('falls back to defaults on invalid styleId / wordCount / pov', () => {
        const s = parseIdeaSelection('{"title":"书","outline":"大纲","styleId":"sweet","wordCount":99999,"pov":"sideways"}');
        expect(s).not.toBeNull();
        expect(s!.styleId).toBe('healing');
        expect(s!.wordCount).toBe(1000);
        expect(s!.pov).toBe('third');
    });

    it('returns null on garbage / missing title', () => {
        expect(parseIdeaSelection('完全不是 JSON')).toBeNull();
        expect(parseIdeaSelection('{"outline":"没有标题"}')).toBeNull();
        expect(parseIdeaSelection('')).toBeNull();
    });
});

describe('fallbackSelection', () => {
    it('keeps the chain alive when the selection call fails', () => {
        const s = fallbackSelection({ type: 'fantasy', monologue: '深夜书店的守夜人幻想' });
        expect(s.outline).toContain('守夜人');
        expect(['healing', 'daily', 'ancient', 'suspense']).toContain(s.styleId);
    });
});

describe('fanwai idea cooldown (P1-B)', () => {
    const CHAR_A = 'char-cool-a';
    const CHAR_B = 'char-cool-b';

    afterEach(() => {
        vi.useRealTimers();
        localStorage.clear();
    });

    it('is not cooling down before any idea fired', () => {
        expect(isFanwaiIdeaCoolingDown(CHAR_A)).toBe(false);
    });

    it('enters cooldown after firing and exits once the window passes', () => {
        const now = 1_700_000_000_000;
        vi.useFakeTimers();
        vi.setSystemTime(now);
        markFanwaiIdeaFired(CHAR_A);
        expect(isFanwaiIdeaCoolingDown(CHAR_A)).toBe(true);
        vi.setSystemTime(now + FANWAI_IDEA_COOLDOWN_MS);
        expect(isFanwaiIdeaCoolingDown(CHAR_A)).toBe(false);
    });

    it('cooldown is per character', () => {
        vi.useFakeTimers();
        markFanwaiIdeaFired(CHAR_A);
        expect(isFanwaiIdeaCoolingDown(CHAR_B)).toBe(false);
    });
});

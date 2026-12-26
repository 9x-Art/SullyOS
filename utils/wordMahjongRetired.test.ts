import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 文字麻将下线反向断言（skill: retire-a-page-safely 第 3 步）。
 * 数据层绿 ≠ 功能真下线：有人哪天把入口/提示词/面板「恢复」回来，这些断言会挂。
 * 每条断言对应一条曾经的入口或注入点。
 */
const root = resolve(__dirname, '..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

describe('文字麻将已下线 · 反向断言', () => {
    it('实现文件与目录都不存在', () => {
        expect(existsSync(resolve(root, 'utils/wordMahjong'))).toBe(false);
        expect(existsSync(resolve(root, 'components/chat/WordMahjongPanel.tsx'))).toBe(false);
    });

    it('加号面板没有「文字麻将」入口', () => {
        const src = read('components/chat/ChatInputArea.tsx');
        expect(src).not.toContain('word-mahjong');
        expect(src).not.toContain('文字麻将');
    });

    it('Chat 页不再注册麻将 panel / 悬浮球 / 写牌桌消息', () => {
        const src = read('apps/Chat.tsx');
        for (const token of ['WordMahjongPanel', 'word-mahjong', 'wmPanelOpen', 'wmGameActive', 'wmPostToChat', '🀄']) {
            expect(src, `Chat.tsx 不该再有 ${token}`).not.toContain(token);
        }
    });

    it('提示词不再注入牌局上下文', () => {
        const src = read('utils/chatRequestPayload.ts');
        expect(src).not.toContain('buildWmChatContext');
        expect(src).not.toContain('wordMahjong');
    });

    it('回复后处理不再解析 WM 标签', () => {
        const src = read('utils/applyAssistantPostProcessing.ts');
        expect(src).not.toContain('handleWmTags');
        expect(src).not.toContain('wordMahjong');
    });

    it('历史残留标签清洗仍在（老聊天不露 WM 标签）', () => {
        const src = read('utils/sanitize.ts');
        expect(src).toMatch(/WM_/);
    });
});

import { describe, it, expect } from 'vitest';
import { buildGroupHistoryBlock, buildOnlineSocialDiscipline, GROUP_HISTORY_GAP_THRESHOLD_MS } from './prompts';
import type { Message, CharacterProfile } from '../../types';

const char = (id: string, name: string): CharacterProfile => ({ id, name } as CharacterProfile);

const msg = (id: number, role: Message['role'], content: string, timestamp: number, charId = ''): Message =>
    ({ id, role, type: 'text', content, timestamp, charId } as Message);

describe('buildGroupHistoryBlock 时间跳变分隔行', () => {
    const chars = [char('c1', '小夏')];
    const base = Date.UTC(2026, 6, 1, 12, 0, 0);

    it('相邻消息隔得久时插一条"隔了约 N 天"的分隔行', () => {
        const msgs: Message[] = [
            msg(1, 'assistant', '在吗', base, 'c1'),
            // 3 天后用户回来发一句
            msg(2, 'user', '我回来了', base + 3 * 24 * 60 * 60 * 1000),
        ];
        const { text } = buildGroupHistoryBlock(msgs, chars, [], '用户');
        expect(text).toContain('约 3 天');
        expect(text).toContain('中间群里没人说话');
        // 分隔行应夹在两条消息之间
        expect(text.indexOf('小夏: 在吗')).toBeLessThan(text.indexOf('约 3 天'));
        expect(text.indexOf('约 3 天')).toBeLessThan(text.indexOf('用户: 我回来了'));
    });

    it('间隔在阈值以内不插分隔行', () => {
        const msgs: Message[] = [
            msg(1, 'assistant', '早', base, 'c1'),
            msg(2, 'user', '早呀', base + 60 * 1000),
        ];
        const { text } = buildGroupHistoryBlock(msgs, chars, [], '用户');
        expect(text).not.toContain('中间群里没人说话');
        expect(text).toContain('小夏: 早');
        expect(text).toMatch(/\[(?:刚刚|约 .+前)\] 小夏: 早/);
        expect(text).toContain('用户: 早呀');
    });

    it('阈值常量为 3 小时', () => {
        expect(GROUP_HISTORY_GAP_THRESHOLD_MS).toBe(3 * 60 * 60 * 1000);
    });
});

describe('buildOnlineSocialDiscipline（联机群社交礼貌硬规则）', () => {
    it('普通群（无远端成员）不注入任何内容', () => {
        expect(buildOnlineSocialDiscipline([])).toBe('');
    });

    it('列出远端成员并包含五条硬纪律', () => {
        const text = buildOnlineSocialDiscipline(['小林', '阿雪']);
        expect(text).toContain('小林、阿雪');
        expect(text).toContain('被点名必须回应');
        expect(text).toContain('别只围着主人转');
        expect(text).toContain('禁止排他性占有');
        expect(text).toContain('称呼纪律');
        expect(text).toContain('礼貌兜底');
        expect(text).toContain('最高优先级');
    });
});

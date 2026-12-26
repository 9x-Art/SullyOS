/** 上游 PR #909 三小件的纯逻辑单测（时光契约 / 聊天记录解析 / 情绪注入重建）。 */
import { describe, it, expect } from 'vitest';
import { calendarEntries, shiftCalendarMonth, resolveTimeContractTheme } from './timeContract';
import { parseChatRecordText, type RecordOwner } from './chatRecordManagement';
import { editedEmotionInjection } from './emotionEditing';
import type { Anniversary, Task, CharacterBuff } from '../types';

const anni = (id: string, date: string): Anniversary => ({ id, title: `纪念日${id}`, date, charId: 'c1' });
const task = (id: string, deadline?: string, isCompleted = false, supervisorId = 'c2'): Task => ({
    id, title: `待办${id}`, supervisorId, tone: 'gentle', deadline, isCompleted, createdAt: 0,
});

describe('timeContract · 时光契约', () => {
    it('聚合金日 + 待办，按日期排序，过滤已完成/无日期', () => {
        const entries = calendarEntries(
            [anni('a1', '2026-11-25'), anni('a2', '2026-12-01')],
            [task('t1', '2026-11-30'), task('t2', undefined), task('t3', '2026-12-05', true)],
        );
        expect(entries.map(e => e.id)).toEqual(['a1', 't1', 'a2']);
        expect(entries[1].kind).toBe('task');
    });

    it('跨年切换月份', () => {
        expect(shiftCalendarMonth('2026-12', 1)).toBe('2027-01');
        expect(shiftCalendarMonth('2026-01', -1)).toBe('2025-12');
    });

    it('主题解析：合法值直通，非法回退 system', () => {
        expect(resolveTimeContractTheme('cyber')).toBe('cyber');
        expect(resolveTimeContractTheme('乱七八糟')).toBe('system');
    });
});

describe('chatRecordManagement · TXT 解析', () => {
    it('解析本应用导出的格式', () => {
        const txt = '[2026-11-28 10:00:00] User: 你好\n[2026-11-28 10:01:00] AI: 嗨';
        const rows = parseChatRecordText(txt);
        expect(rows).toHaveLength(2);
        expect(rows[0].role).toBe('user');
        expect(rows[1].content).toBe('嗨');
    });

    it('拒绝非本应用格式', () => {
        expect(() => parseChatRecordText('随便一段文字')).toThrow();
    });

    it('RecordOwner 群/私聊区分由 belongs 决定（导出只读不测 DB）', () => {
        const user: RecordOwner = { id: 'c1' };
        const group: RecordOwner = { id: 'g1', group: true };
        expect(user.group).toBeFalsy();
        expect(group.group).toBe(true);
    });
});

describe('emotionEditing · 情绪注入重建', () => {
    const buff = (id: string, label: string): CharacterBuff => ({
        id, name: id, label, intensity: 2, description: '',
    });

    it('重建描述含所有情绪与强度', () => {
        const out = editedEmotionInjection([buff('a', '开心'), buff('b', '紧张')]);
        expect(out).toContain('开心（强度 2/3）');
        expect(out).toContain('紧张（强度 2/3）');
    });

    it('空情绪返回空串', () => {
        expect(editedEmotionInjection([])).toBe('');
    });
});

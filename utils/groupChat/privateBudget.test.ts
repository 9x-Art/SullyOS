import { beforeEach, describe, expect, it } from 'vitest';
import {
    PRIVATE_COOLDOWN_MS,
    PRIVATE_DAILY_CAP,
    canSendPrivate,
    createPrivateBudget,
    markPrivateSent,
    getFallbackPrivateBudget,
    resetPrivateLedger,
} from './privateBudget';

/** 本地时区下的固定基准时间，保证测试跨时区都落在同一天 */
const BASE = new Date(2026, 8, 11, 10, 0, 0).getTime();
const MIN = 60_000;

beforeEach(() => resetPrivateLedger());

describe('群聊私聊频道配额闸门', () => {
    it('整轮上限：本轮已有成员发过，其他角色一律被拒', () => {
        const budget = createPrivateBudget();
        expect(canSendPrivate('charA', budget, BASE).ok).toBe(true);
        markPrivateSent('charA', budget, BASE);

        const second = canSendPrivate('charB', budget, BASE);
        expect(second).toEqual({ ok: false, reason: 'round' });
    });

    it('冷却：同角色在冷却期内被拒，越过冷却后放行', () => {
        markPrivateSent('charA', createPrivateBudget(), BASE);

        const during = canSendPrivate('charA', createPrivateBudget(), BASE + 10 * MIN);
        expect(during).toEqual({ ok: false, reason: 'cooldown' });

        const after = canSendPrivate('charA', createPrivateBudget(), BASE + PRIVATE_COOLDOWN_MS + MIN);
        expect(after.ok).toBe(true);
    });

    it('冷却按角色独立，不互相牵连', () => {
        markPrivateSent('charA', createPrivateBudget(), BASE);
        expect(canSendPrivate('charB', createPrivateBudget(), BASE + MIN).ok).toBe(true);
    });

    it('每日上限：同一天第 4 次被拒', () => {
        for (let i = 0; i < PRIVATE_DAILY_CAP; i++) {
            const at = BASE + i * (PRIVATE_COOLDOWN_MS + MIN);
            expect(canSendPrivate('charA', createPrivateBudget(), at).ok).toBe(true);
            markPrivateSent('charA', createPrivateBudget(), at);
        }
        const fourth = BASE + PRIVATE_DAILY_CAP * (PRIVATE_COOLDOWN_MS + MIN);
        expect(canSendPrivate('charA', createPrivateBudget(), fourth)).toEqual({ ok: false, reason: 'daily' });
    });

    it('跨天重置当日计数', () => {
        for (let i = 0; i < PRIVATE_DAILY_CAP; i++) {
            const at = BASE + i * (PRIVATE_COOLDOWN_MS + MIN);
            markPrivateSent('charA', createPrivateBudget(), at);
        }
        const nextDay = new Date(2026, 8, 12, 10, 0, 0).getTime();
        expect(canSendPrivate('charA', createPrivateBudget(), nextDay).ok).toBe(true);
    });

    it('兜底预算：同群短时间内多次调用共享同一轮名额', () => {
        const first = getFallbackPrivateBudget('group-1', BASE);
        markPrivateSent('charA', first, BASE);

        const sameRound = getFallbackPrivateBudget('group-1', BASE + 30_000);
        expect(canSendPrivate('charB', sameRound, BASE + 30_000)).toEqual({ ok: false, reason: 'round' });

        const otherGroup = getFallbackPrivateBudget('group-2', BASE + 30_000);
        expect(canSendPrivate('charB', otherGroup, BASE + 30_000).ok).toBe(true);
    });

    it('存储损坏时不阻塞对话（宁可多放一条）', () => {
        localStorage.setItem('sully_group_private_ledger_v1', '{坏掉的 json');
        expect(canSendPrivate('charA', createPrivateBudget(), BASE).ok).toBe(true);
    });
});

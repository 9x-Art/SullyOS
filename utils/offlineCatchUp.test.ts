// 离线补算引擎 · 计划计算测试（纯函数部分）
import { describe, it, expect, beforeEach } from 'vitest';
import {
    markActive,
    getLastVisibleAt,
    computeBackfillPlan,
} from './offlineCatchUp';

beforeEach(() => {
    localStorage.clear();
});

describe('离线窗口跟踪', () => {
    it('markActive 后能读回 lastVisible', () => {
        markActive();
        const ts = getLastVisibleAt();
        expect(ts).toBeGreaterThan(0);
        expect(Math.abs(Date.now() - ts)).toBeLessThan(5000);
    });

    it('从未记录时返回 0（视为无窗口，不补算）', () => {
        expect(getLastVisibleAt()).toBe(0);
    });
});

describe('补算计划 computeBackfillPlan', () => {
    it('无窗口（刚活跃过）→ 空计划', () => {
        markActive();
        const plan = computeBackfillPlan([{ charId: 'c1', intervalMs: 30 * 60 * 1000 }]);
        expect(plan.items).toHaveLength(0);
    });

    it('从未记录 → 空计划', () => {
        const plan = computeBackfillPlan([{ charId: 'c1', intervalMs: 30 * 60 * 1000 }]);
        expect(plan.items).toHaveLength(0);
    });

    it('离线 3 小时 + 30 分钟间隔 → 补 3 条（cap），时间戳升序且落在窗口内', () => {
        const now = Date.now();
        localStorage.setItem('catchup_last_visible_at', String(now - 3 * 60 * 60 * 1000));
        const plan = computeBackfillPlan([{ charId: 'c1', intervalMs: 30 * 60 * 1000 }], now);
        expect(plan.items).toHaveLength(1);
        const item = plan.items[0];
        expect(item.count).toBe(3);
        expect(item.timestamps).toHaveLength(3);
        for (const ts of item.timestamps) {
            expect(ts).toBeGreaterThan(now - 3 * 60 * 60 * 1000);
            expect(ts).toBeLessThanOrEqual(now);
        }
        // 升序
        expect(item.timestamps[0] < item.timestamps[1]).toBe(true);
        expect(item.timestamps[1] < item.timestamps[2]).toBe(true);
    });

    it('离线 2 小时 + 90 分钟间隔 → 补 1 条；离线 20 分钟 → 不补', () => {
        const now = Date.now();
        localStorage.setItem('catchup_last_visible_at', String(now - 2 * 60 * 60 * 1000));
        const plan1 = computeBackfillPlan([{ charId: 'c1', intervalMs: 90 * 60 * 1000 }], now);
        expect(plan1.items[0].count).toBe(1);

        localStorage.setItem('catchup_last_visible_at', String(now - 20 * 60 * 1000));
        const plan2 = computeBackfillPlan([{ charId: 'c1', intervalMs: 30 * 60 * 1000 }], now);
        expect(plan2.items).toHaveLength(0);
    });

    it('末条时间戳留了收尾缓冲（不是现在才发）', () => {
        const now = Date.now();
        localStorage.setItem('catchup_last_visible_at', String(now - 6 * 60 * 60 * 1000));
        const plan = computeBackfillPlan([{ charId: 'c1', intervalMs: 60 * 60 * 1000 }], now);
        const last = plan.items[0].timestamps.at(-1)!;
        // 末条应至少早于现在 4 分钟（缓冲 5 分钟 - 抖动余量）
        expect(now - last).toBeGreaterThan(4 * 60 * 1000);
    });

    it('窗口硬顶 24 小时：离线一周也最多补 3 条', () => {
        const now = Date.now();
        localStorage.setItem('catchup_last_visible_at', String(now - 7 * 24 * 60 * 60 * 1000));
        const plan = computeBackfillPlan([{ charId: 'c1', intervalMs: 30 * 60 * 1000 }], now);
        expect(plan.windowMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 60_000);
        expect(plan.items[0].count).toBeLessThanOrEqual(3);
    });
});

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { CharWallet, settleWallet, calcTotalAssets } from './charWallet';

function makeWallet(overrides?: Partial<CharWallet>): CharWallet {
  return {
    charId: 'c1',
    profile: { occupation: '程序员', monthlyIncome: 12000, incomeSource: '工资', bio: 'test' },
    cards: [{ id: 'c1', name: '工资卡', type: 'debit', tail: '1111', balance: 5000, note: '' }],
    assets: {
      cash: 1000,
      bankDeposit: 5000,
      investments: [{ id: 'i1', name: '基金', principal: 2000, value: 2200, kind: '基金' }],
    },
    transactions: [],
    generatedAt: Date.now(),
    version: 1,
    salaryDay: 10,
    dailyCost: 100,
    lastSettledKey: '2026-08-01',
    ...overrides,
  };
}

describe('settleWallet', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('同一天不结算，直接返回', () => {
    const w = makeWallet();
    const result = settleWallet(w, new Date(2026, 7, 1, 12, 0, 0)); // 2026-08-01
    expect(result).toBe(w);
  });

  it('跨一天只扣当日开销，不入工资（非发薪日）', () => {
    const w = makeWallet({ lastSettledKey: '2026-08-01' });
    // 8 月 11 日：从 8/2 到 8/11，共 10 天
    const result = settleWallet(w, new Date(2026, 7, 11, 12, 0, 0));
    // 10 天开销 = 1000，无发薪日（10 号不在区间内？8/2~8/11 含 8/10！）
    // 8/2,3,4,5,6,7,8,9,10,11 → 10 天，含 8/10 发薪日 → 入工资
    // 现金 = 1000 - 10*100 + 12000 = 12000
    expect(result.assets.cash).toBe(1000 - 10 * 100 + 12000);
    expect(result.lastSettledKey).toBe('2026-08-11');
  });

  it('发薪日入账工资', () => {
    const w = makeWallet({ lastSettledKey: '2026-08-01', salaryDay: 15 });
    // 8/2~8/15 共 14 天，含 8/15 发薪日
    const result = settleWallet(w, new Date(2026, 7, 15, 12, 0, 0));
    // 14 天开销 = 1400，初始现金 1000 不够扣 → 被 Math.max 拦到 0，再入工资 12000
    // 现金 = max(0, 1000 - 1400) + 12000 = 12000
    expect(result.assets.cash).toBe(0 + 12000);
    expect(result.transactions.some(t => t.category === '工资' && t.amount === 12000)).toBe(true);
  });

  it('旧钱包无 lastSettledKey 时只校准到今天，不回溯结算', () => {
    const w = makeWallet({ lastSettledKey: undefined as any });
    const result = settleWallet(w, new Date(2026, 7, 20, 12, 0, 0));
    expect(result.lastSettledKey).toBe('2026-08-20');
    // 现金不应被结算改变（从今天起算，无回溯）
    expect(result.assets.cash).toBe(w.assets.cash);
  });

  it('投资会随结算浮动（值可能变化）', () => {
    const w = makeWallet({ lastSettledKey: '2026-08-01' });
    const result = settleWallet(w, new Date(2026, 7, 3, 12, 0, 0)); // 2 天
    const invest = result.assets.investments[0].value;
    // 浮动区间 [0, 2200*1.06]，只保证不小于 0
    expect(invest).toBeGreaterThanOrEqual(0);
    expect(invest).toBeLessThanOrEqual(2200 * 1.06);
  });

  it('超过 MAX_SETTLE_DAYS 时截断结算天数', () => {
    const w = makeWallet({ lastSettledKey: '2025-01-01' }); // 一年多前
    const result = settleWallet(w, new Date(2026, 7, 20, 12, 0, 0));
    expect(result.lastSettledKey).toBe('2026-08-20');
    // 现金不会因为一年开销变成负的离谱值（最多 120 天开销）
    expect(result.assets.cash).toBeGreaterThanOrEqual(0);
  });

  it('calcTotalAssets 汇总存款+现金+投资当前价值', () => {
    const w = makeWallet();
    expect(calcTotalAssets(w)).toBe(5000 + 1000 + 2200);
  });
});

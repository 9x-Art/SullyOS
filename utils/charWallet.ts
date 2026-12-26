// 角色钱包 · 存储层
// 参照 letterbox.ts / memoStorage.ts 的模式：按 charId 分开存 localStorage。
// 钱包是「角色的钱包」——每个角色一份，第一次打开该角色钱包时根据其职业/人设用模型生成，
// 之后可动态调整。用户不需要自己的钱包（人设差异大，避免给角色增加负担）。

import { getLocalDateKey, parseLocalDateKey, getCalendarDayDifference, addLocalDays } from './localDate';

const WALLET_KEY_PREFIX = 'char_wallet_';

// 银行卡
export interface WalletCard {
  id: string;
  name: string;        // 卡名：工资卡 / 日常卡 / 梦想储蓄卡 …
  type: 'debit' | 'credit' | 'savings';
  tail: string;        // 卡号后四位
  balance: number;     // 当前余额
  note?: string;       // 这张卡的用途说明
}

// 投资持仓
export interface WalletInvestment {
  id: string;
  name: string;        // 基金 / 股票 / 小店 …
  principal: number;   // 本金
  value: number;       // 当前价值（会浮动）
  kind: string;        // 类型标签：基金 / 股票 / 副业 / 项目
  note?: string;
}

// 资产结构
export interface WalletAssets {
  cash: number;         // 现金
  bankDeposit: number;  // 银行存款（各卡余额之和）
  investments: WalletInvestment[];
}

// 一笔资金流水
export interface WalletTransaction {
  id: string;
  direction: 'in' | 'out';   // 入账 / 出账
  category: string;          // 工资 / 房租 / 吃饭 / 购物 / 给你买礼物 / 投资 …
  amount: number;            // 金额（正数）
  note: string;              // 备注
  timestamp: number;
}

// 职业经济画像（模型生成）
export interface WalletProfile {
  occupation: string;        // 职业名
  monthlyIncome: number;     // 月收入
  incomeSource: string;      // 收入方式：工资 / 稿费 / 副业 …
  bio: string;               // 一句话经济状况（有生活感）
}

export interface CharWallet {
  charId: string;
  profile: WalletProfile;
  cards: WalletCard[];
  assets: WalletAssets;
  transactions: WalletTransaction[];
  generatedAt: number;       // 生成时间戳
  version: number;           // 结构版本（便于以后迁移）
  // ── 动态演化字段 ──
  salaryDay: number;         // 每月发薪日（1-31），生成时由模型定/推断
  dailyCost: number;         // 每日固定开销（房租/生活费摊到每天，元）
  lastSettledKey: string;    // 上次惰性结算到的日期 key（YYYY-MM-DD）
}

// 读某角色的钱包（未生成为 null）
export function getCharWallet(charId: string): CharWallet | null {
  try {
    const raw = localStorage.getItem(WALLET_KEY_PREFIX + charId);
    if (!raw) return null;
    const w = JSON.parse(raw) as CharWallet;
    if (!w || !w.charId) return null;
    return w;
  } catch {
    return null;
  }
}

// 存钱包（覆盖式）
export function saveCharWallet(wallet: CharWallet): void {
  try {
    localStorage.setItem(WALLET_KEY_PREFIX + wallet.charId, JSON.stringify(wallet));
  } catch (e) {
    console.error('【钱包】保存失败:', e);
  }
}

// 计算总资产（存款 + 现金 + 投资当前价值）
export function calcTotalAssets(wallet: CharWallet): number {
  const invest = wallet.assets.investments.reduce((s, i) => s + (i.value || 0), 0);
  return Math.round(wallet.assets.bankDeposit + wallet.assets.cash + invest);
}

// 追加一笔流水（并把入账/出账同步到对应余额 & 资产，供动态调整用）
export function addWalletTransaction(
  wallet: CharWallet,
  tx: Omit<WalletTransaction, 'id' | 'timestamp'>,
): CharWallet {
  const next: CharWallet = {
    ...wallet,
    transactions: [
      { ...tx, id: 'wtx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), timestamp: Date.now() },
      ...wallet.transactions,
    ],
  };
  // 入账 → 增加现金；出账 → 减少现金（不细拆卡，够用即可）
  if (tx.direction === 'in') {
    next.assets = { ...next.assets, cash: next.assets.cash + tx.amount };
  } else {
    next.assets = { ...next.assets, cash: Math.max(0, next.assets.cash - tx.amount) };
  }
  saveCharWallet(next);
  return next;
}

// 惰性结算上限天数：太久没打开时，避免开销/工资无限堆积成天文数字。
const MAX_SETTLE_DAYS = 120;

/**
 * 惰性结算：让钱包随真实日期"活"起来。
 * 每次调用，从 lastSettledKey 结算到今天（最多 MAX_SETTLE_DAYS 天）：
 *  - 每日固定开销逐日扣现金
 *  - 每月发薪日（salaryDay）入账工资
 *  - 投资做一次整体浮动（±区间内随机）
 * 更新 lastSettledKey 并保存。返回新的 wallet（未变化或已保存）。
 */
export function settleWallet(wallet: CharWallet, now: Date = new Date()): CharWallet {
  const todayKey = getLocalDateKey(now);
  if (wallet.lastSettledKey === todayKey) return wallet;

  const hasValidCursor = !!wallet.lastSettledKey && !!parseLocalDateKey(wallet.lastSettledKey);
  let cursor = wallet.lastSettledKey;
  if (!hasValidCursor) cursor = todayKey; // 旧数据/缺字段兜底：从今天开始算，仅校准不回溯

  const days = getCalendarDayDifference(cursor, todayKey);
  if (days === null || days <= 0) {
    // 同一天或时间倒退：只把 key 校准到今天，不做结算（顺便让旧钱包初始化 lastSettledKey）
    if (!hasValidCursor || cursor !== todayKey) {
      const fixed = { ...wallet, lastSettledKey: todayKey };
      saveCharWallet(fixed);
      return fixed;
    }
    return wallet;
  }

  const settleDays = Math.min(days, MAX_SETTLE_DAYS);
  const newTxs: WalletTransaction[] = [];
  let cash = wallet.assets.cash;
  let investments = wallet.assets.investments;

  // 从 cursor 的**后一天**开始，逐日结算
  let dayCursor = cursor;
  for (let i = 0; i < settleDays; i++) {
    dayCursor = addLocalDays(dayCursor, 1);
    const day = parseInt(dayCursor.slice(8, 10), 10);

    // 每日固定开销
    if (wallet.dailyCost > 0) {
      cash = Math.max(0, cash - wallet.dailyCost);
      if (i % 7 === 0) {
        newTxs.push({
          id: 'wtx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
          direction: 'out',
          category: '日常开销',
          amount: Math.round(wallet.dailyCost * 7),
          note: '生活费 / 房租（按周汇总）',
          timestamp: parseLocalDateKey(dayCursor)?.getTime() || Date.now(),
        });
      }
    }

    // 发薪日
    if (wallet.salaryDay > 0 && day === wallet.salaryDay) {
      cash += wallet.profile.monthlyIncome;
      newTxs.push({
        id: 'wtx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        direction: 'in',
        category: '工资',
        amount: wallet.profile.monthlyIncome,
        note: wallet.profile.incomeSource,
        timestamp: parseLocalDateKey(dayCursor)?.getTime() || Date.now(),
      });
    }
  }

  // 投资浮动：整个结算期做一次整体涨跌
  if (investments.length > 0) {
    investments = investments.map(iv => {
      // 3% 内随机浮动，允许小幅亏损/盈利
      const pct = (Math.random() - 0.48) * 0.06;
      const val = Math.max(0, Math.round(iv.value * (1 + pct)));
      return { ...iv, value: val };
    });
  }

  // 入账/出账流水排在前面（倒序）
  const allTxs = [...newTxs.reverse(), ...wallet.transactions].slice(0, 60);
  const next: CharWallet = {
    ...wallet,
    assets: { ...wallet.assets, cash, investments },
    transactions: allTxs,
    lastSettledKey: todayKey,
  };
  saveCharWallet(next);
  console.log(`【钱包】惰性结算 ${settleDays} 天 → 现金 ¥${cash}`);
  return next;
}

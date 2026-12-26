/**
 * utils/presetTypes.ts
 * 预设条目类型系统 —— 参照 ai-virtual-phone 的预设驱动设计，适配 SullyOS 三段式。
 *
 * 核心思想：把「散落在代码里的提示词拼接」升级为「条目化预设」——
 * 每条提示词 = 一个 PresetPromptEntry，有唯一标识、名称、角色、模板内容、
 * 功能标签、开关、三段式归属（stable/volatile/recency）与排序。
 * marker 条目表示「内容由组装器从角色/用户/世界书等数据源动态注入」。
 *
 * 兼容性设计：
 * - section 字段是 SullyOS 特有的（ai-virtual-phone 用 depth/order 双维度，
 *   SullyOS 已证明 stable/volatile/recency 三段式能吃到中转前缀缓存，保留之）
 * - marker 条目内容为空，由 promptAssembler 的 buildMarkerContent 填充
 * - 既有调用方（ContextBuilder/ChatPrompts）不改签名，新管线在内部替换
 */
import type { WorldbookPosition } from '../types';

export type PromptRole = 'system' | 'user' | 'assistant';

/** 三段式归属：stable=稳定前缀（吃缓存），volatile=每轮易变状态（贴生成点），recency=钢印（最后） */
export type PromptSection = 'stable' | 'volatile' | 'recency';

/**
 * 条目注入模式（对齐 SillyTavern 世界书条目的 constant / keyword 开关）：
 * - always（默认）：常驻注入，每轮都进提示词
 * - keyword：关键词触发 —— 最近 keywordScanDepth 条历史命中 keywords 才注入
 */
export type PromptInjectionMode = 'always' | 'keyword';

export interface PresetPromptEntry {
  /** 唯一标识，如 'charIdentity'、'chatBehaviorRules' */
  identifier: string;
  /** 展示名，如「◇ 角色身份」 */
  name: string;
  /** 消息角色（最终会折叠成 system 段或独立消息） */
  role: PromptRole;
  /**
   * 模板内容（可含 {{宏}}）。
   * marker 条目此项留空，由组装器从数据源构建实际内容。
   */
  content: string;
  /**
   * 功能标签（场景过滤）：
   * - 空数组 = 全场景注入（默认，通用条目）
   * - 非空 = 仅当条目 tags 与调用方 appTags（如 ['chat']/['date']）有交集时注入
   * 例：加一条「线下文风」条目，tags: ['date'] → 只有见面注入，聊天不受影响。
   */
  tags: string[];
  /** 注入模式：'always' 常驻（默认）| 'keyword' 关键词触发（对齐酒馆世界书开关） */
  injectionMode?: PromptInjectionMode;
  /** keyword 模式的触发关键词（大小写不敏感，扫描最近 keywordScanDepth 条历史） */
  keywords?: string[];
  /** keyword 模式的扫描深度（默认 10 条） */
  keywordScanDepth?: number;
  enabled: boolean;
  /** true = 内容由组装器注入（身份/世界书/记忆等动态数据） */
  marker?: boolean;
  /** 三段式归属（SullyOS 特有）：stable/volatile/recency */
  section: PromptSection;
  /** 段内相对排序（数字小在前） */
  order: number;
  /**
   * 原位排序值（可选，volatile 条目专用）：
   * deferVolatile=false（见面等「单串 system」场景）时，volatile 条目按此值
   * 插回 stable 段原位（如时间块在自我领悟之前），与 buildCoreContext 全量输出一致。
   * 缺省时按 order + 段偏移处理。
   */
  inlineOrder?: number;
  /**
   * 0 = 段内相对注入（默认，按 order 排进所属段）；
   * 1 = 绝对深度注入（injectionDepth 指定深度，插入聊天记录指定位置，
   *     与 ai-virtual-phone 的 absolute entry 对应，世界书 position=4 用）
   */
  injectionPosition: 0 | 1;
  /** injectionPosition=1 时的注入深度（距消息末尾条数） */
  injectionDepth?: number;
}

export interface PromptOrderEntry {
  identifier: string;
  enabled: boolean;
}

export interface PresetConfig {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  /** 内置预设版本：升版本会用出厂内容重写用户副本，非必要不升 */
  version: number;
  builtInVersion?: number;
  createdAt?: number;
  updatedAt?: number;
  temperature?: number;
  /** 全部条目（组装时按此数组顺序处理；promptOrder 只影响编辑 UI 的展示顺序） */
  prompts: PresetPromptEntry[];
  /** 编辑 UI 的条目顺序与开关（展示层用，组装以 prompts 顺序为准） */
  promptOrder: PromptOrderEntry[];
}

/** 内置预设 ID 与版本 */
export const BUILTIN_PRESET_ID = 'sullyos_builtin_v1';
export const BUILTIN_PRESET_VERSION = 1;

/** marker 条目标识符常量（组装器 buildMarkerContent 的分发键） */
export const PRESET_MARKERS = {
  /** 用户人设（用户画像） */
  USER_PERSONA: 'userPersona',
  /** 角色身份块（名字/用户备注/核心性格/钱包/商城） */
  CHAR_IDENTITY: 'charIdentity',
  /** 钱包背景 */
  WALLET: 'walletBlock',
  /** 商城/购物车背景 */
  SHOP: 'shopBlock',
  /** 内在认知（自我领悟词条） */
  SELF_INSIGHTS: 'selfInsights',
  /** 世界观 */
  WORLDVIEW: 'worldview',
  /** 世界书 · 角色设定前（position 0） */
  WORLDINFO_BEFORE: 'worldInfoBefore',
  /** 世界书 · 角色设定后（position 1） */
  WORLDINFO_AFTER: 'worldInfoAfter',
  /** 世界书 · 作者注释顶部（position 2） */
  WORLDINFO_AUTHOR_TOP: 'worldInfoAuthorTop',
  /** 世界书 · 作者注释底部（position 3） */
  WORLDINFO_AUTHOR_BOTTOM: 'worldInfoAuthorBottom',
  /** 世界书 · 示例消息前（position 5） */
  WORLDINFO_EXAMPLES_BEFORE: 'worldInfoExamplesBefore',
  /** 世界书 · 示例消息后（position 6） */
  WORLDINFO_EXAMPLES_AFTER: 'worldInfoExamplesAfter',
  /** 用户画像（互动对象） */
  USER_PROFILE: 'userProfile',
  /** 私密印象档案 */
  PRIVATE_IMPRESSION: 'privateImpression',
  /** 记忆宫殿门牌（常驻语义层） */
  ROOM_PLATES: 'roomPlates',
  /** 记忆库（长期核心记忆 + 激活详细回忆） */
  MEMORY_BANK: 'memoryBank',
  /** 时间感知块（易变） */
  TIME_AWARENESS: 'timeAwareness',
  /** 记忆宫殿向量召回（易变） */
  MEMORY_PALACE: 'memoryPalace',
  /** 情绪底色 buff（易变） */
  EMOTION_BUFF: 'emotionBuff',
  /** 表达底线 Anti-Filler */
  ANTI_FILLER: 'antiFiller',
  /** 对外关系状态（publicity · 角色自己记的「外面是什么样」） */
  PUBLICITY: 'publicity',
} as const;

export type PresetMarkerIdentifier = (typeof PRESET_MARKERS)[keyof typeof PRESET_MARKERS];

/** 组装器输入：与 ContextBuilder.buildCoreContext 所需数据源对齐 */
export interface MarkerSourceData {
  char: CharacterProfileLike;
  user: UserProfileLike;
  /** 已按关键词激活并解析的世界书条目（调用方复用 resolveWorldbookEntries 产出） */
  worldbookSections?: WorldbookSectionsLike;
  /** 是否跳过用户画像（群聊共享场景已注入时） */
  skipUserProfile?: boolean;
  /** 是否跳过世界观（群聊共享时） */
  skipWorldview?: boolean;
  /** 是否跳过记忆（情绪评估等轻量场景） */
  skipMemories?: boolean;
  /** 时间选项 */
  timeOptions?: { lastInteractionTs?: number; skipTimeAwareness?: boolean };
  /** 群聊共享场景选项 */
  groupOptions?: {
    skipUserProfile?: boolean;
    skipWorldview?: boolean;
    skipWorldbookIds?: Set<string>;
    headerOverride?: string;
  };
}

/** 最小角色类型（避免循环依赖 types.ts 全量） */
export interface CharacterProfileLike {
  name: string;
  description?: string;
  systemPrompt?: string;
  worldview?: string;
  selfInsights?: string[];
  timeAwarenessEnabled?: boolean;
  memoryPalaceEnabled?: boolean;
  roomPlatesInjection?: string;
  memoryPalaceInjection?: string;
  refinedMemories?: Record<string, string>;
  activeMemoryMonths?: string[];
  memories?: Array<{ date: string; mood?: string; summary: string }>;
  impression?: unknown;
  mountedWorldbooks?: Array<{ id: string; title: string; content: string; category?: string }>;
  emotionConfig?: { enabled?: boolean } | null;
  buffInjection?: string;
  activeBuffs?: unknown;
  wallet?: unknown;
  shop?: unknown;
}

/** 最小用户类型 */
export interface UserProfileLike {
  name: string;
  bio?: string;
}

/** 世界书分区结构（复用 utils/worldbook.ts 的形状） */
export interface WorldbookSectionsLike {
  beforeCharacter: WorldbookEntryLike[];
  afterCharacter: WorldbookEntryLike[];
  authorsNoteTop: WorldbookEntryLike[];
  authorsNoteBottom: WorldbookEntryLike[];
  atDepth: WorldbookEntryLike[];
  beforeExamples: WorldbookEntryLike[];
  afterExamples: WorldbookEntryLike[];
}

export interface WorldbookEntryLike {
  book: { category?: string; title: string; sourceUid?: number };
  content: string;
  position: WorldbookPosition;
  order: number;
}

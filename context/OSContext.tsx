
import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { APIConfig, AppID, OSTheme, VirtualTime, CharacterProfile, CharacterGroup, ChatTheme, Toast, FullBackupData, UserProfile, ApiPreset, GroupProfile, SystemLog, Worldbook, Message, RealtimeConfig, AppearancePreset, CloudBackupConfig, CloudBackupFile, MemoryPalaceFeatureFlags, FanwaiStory, LetterRecord } from '../types';
import { setLetterContextSource } from '../utils/letter/letterMemory';
import { DB } from '../utils/db';
import { resolveCharStickerForUse } from '../utils/stickerScope';
import { isSelfPet } from '../utils/desktopPet/self';
import type { VectorPetStudioSlot } from '../types';
import { modelRejectsSamplingParams, stripSamplingParams, isSamplingParamError } from '../utils/samplingParamCompat';
import { buildMalformedImageDiagnostics, extractImagesInPlace, deepCloneForExport, stripBackupImages, parseImageDataUrlForBackup, type BackupObjectPath, type MalformedBackupImageDiagnostic } from '../utils/backupExport';
import { isBlobRef, getBlobForRef, migrateDataUrlToRef, migrateAppearancePresetBlobRefs, resolveBlobRefsDeep, BLOBREF_PREFIX, deleteBlobRefIfUnreferenced, putImageBlobAtId } from '../utils/blobRef';
import { collectBlobRefs, writeBlobsToZip, readBlobsIndex, restoreBlobsFromZip } from '../utils/backupBlobs';
import { LEGACY_DEFAULT_WALLPAPER, isLegacyDefaultWallpaper, shouldPreserveLegacyDefaultWallpaper } from '../utils/wallpaperCompat';
import { migrateSharkpanAssets } from '../utils/sharkpanAssetMigration';
import { createV2ArrayFieldWriter, writeV2Backup, assembleV2Backup, type BackupManifest, type ZipFileWriter, type ZipFileReader } from '../utils/backupFormat';
import { encodeVectorsForBackup, encodeVectorsForBackupChunked } from '../utils/memoryPalace/db';
import { parseInnerVoiceTag, stripClicheSentences } from '../utils/innerVoice';
import { ProactiveChat } from '../utils/proactiveChat';
import { markActive, computeBackfillPlan, snapshotMaxMessageId, backdateMessagesSince } from '../utils/offlineCatchUp';
import { refreshOfflinePool, flushDueOfflinePushes } from '../utils/offlinePush';
import { VRScheduler } from '../utils/vrWorld/scheduler';
import { runVRSession } from '../utils/vrWorld/runSession';
import { VR_DEFAULT_INTERVAL_MIN } from '../utils/vrWorld/constants';
import { CollectionVisitScheduler } from '../utils/collectionVisitScheduler';
import { runCollectionVisit } from '../utils/collectionVisitRun';
import { COLLECTION_VISIT_DEFAULT_INTERVAL_MIN } from '../utils/collectionVisitConstants';
import { ChatParser } from '../utils/chatParser';
import { safeFetchJson } from '../utils/safeApi';
import { getApiCallAmbientContext, recordApiCall, setApiCallAmbientContext } from '../utils/apiCallLog';
import { isGlobalStreamEnabled, upgradeChatBodyToStream, assembleUpgradedResponse } from '../utils/streamUpgrade';
import { rewriteStaleWorkerUrl } from '../utils/proxyWorker';
import { INSTALLED_APPS } from '../constants';
import { fetchLlm } from '../utils/anthropicApi';
import { markBackupDone } from '../utils/backupReminder';
import { normalizeCharacterImpression, normalizeCharacterDefaults } from '../utils/impression';
import {
  CONTEXT_RANGE_POLICY_VERSION,
  DEFAULT_MANUAL_CONTEXT_LIMIT,
  loadCharacterContextRange,
  migrateCharacterContextRange,
} from '../utils/chatContextRange';
import { isEmotionFeatureOn } from '../utils/scheduleGenerator';
import { evaluateEmotionBackground } from '../hooks/useChatAI';
import { CHAT_GEN_EVENTS, setChatViewSnapshot } from '../utils/chatGenEvents';
import { buildChatRequestPayload } from '../utils/chatRequestPayload';
import { ChatPrompts } from '../utils/chatPrompts';
// 活人系统 · 主动消息：句式轮换 + 主动惦记引擎 + L2 今日状态块注入
import { pickHintType, buildHintInstruction, getRecentProactiveSelfTexts, recordProactiveSelfText } from '../utils/proactiveHintTemplates';
import { collectNudges } from '../utils/promiseEngine';
import { getTodayInjectables } from '../utils/todayStateBlock';
import { getRelationIntent, buildRelationProactiveBlock } from '../utils/relationIntent';
import { getAccounts, buildAccountsSummary } from '../utils/relationshipAccounts';
import { getLifeThreads, buildLifeThreadsSummary } from '../utils/lifeThreads';
import { extractHtmlBlocks } from '../utils/htmlPrompt';
import { loadMusicPlaybackSnapshot } from './MusicContext';
import { setCharNameRegistry } from '../utils/charNameRegistry';
import { setMinimaxRegion } from '../utils/minimaxEndpoint';
import { setTtsProvider, setVoicePromptOverrides } from '../utils/ttsProvider';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { refreshAppUsageCache, isAppUsageNative } from '../utils/appUsage';
import { formatBytes } from '../utils/format';
import { isEmotionEvalSkipped } from '../utils/devDebug';
import { toMountedWorldbook } from '../utils/worldbook';
import type { WorldbookSceneId } from '../utils/worldbookScenes';
import { initLocalStorageMirror, snapshotLocalStorageMirror } from '../utils/lsMirror';
import { setReliableMemoryPalaceHighWaterMark } from '../utils/memoryPalace/highWaterMark';
// 备份用：把存在 localStorage 的本机配置随导出一起带走（键名须与 importFullData 对齐）
import { exportPostOfficeLocal } from '../utils/vrWorld/postOffice';
import { exportSignalLocal } from '../utils/vrWorld/signal';
import { exportLuckinLocal } from '../utils/luckinMcpClient';
import { exportMcdLocal } from '../utils/mcdMcpClient';
import { exportMcpLocal } from '../utils/mcpClient';
import { exportCollectionHallLocal } from '../utils/collectionStore';
import { exportDesktopSkinLocal } from '../utils/desktopSkinBackup';
import { assertSupportedSullyBackup } from '../utils/backupImportPolicy';
import { findIdConflicts, remapCharId, genNewCharId, type IdConflict, type IdConflictDecision } from '../utils/backupIdRemap';

interface ProactiveQueueEntry {
  charId: string;
  // 群发自动回复：true 时角色正常回复用户刚发来的消息，不注入「主动找用户」的 hint。
  replyToUser?: boolean;
}

const normalizeProactiveAiContent = (raw: string): string => {
  let cleaned = raw;
  cleaned = cleaned.replace(/\[(?:(?:你|User|用户|System)\s*)?发送了表情包[:：]\s*(.*?)\]/g, '[[SEND_EMOJI: $1]]');
  cleaned = cleaned.replace(
    /(^|\n)\s*(?:(?:你|User|用户|System)\s*)?发送了表情包[:：]\s*([^\n]+?)(?=\s*(?:\n|$))/g,
    (_match, lineStart: string, emojiName: string) => `${lineStart}[[SEND_EMOJI: ${emojiName.trim()}]]`
  );
  return cleaned;
};


type JSZipFileLike = {
  async(type: 'string' | 'base64'): Promise<string>;
  async(type: 'uint8array'): Promise<Uint8Array>;
};

type JSZipWriteOptions = {
  base64?: boolean;
  compression?: 'STORE' | 'DEFLATE';
  compressionOptions?: { level?: number };
};

type JSZipLike = {
  folder: (name: string) => { file: (name: string, data: string, options?: JSZipWriteOptions) => void } | null;
  file: {
    (name: string): JSZipFileLike | null;
    (name: string, data: string | Uint8Array, options?: JSZipWriteOptions): void;
  };
  generateAsync: (
    options: {
      type: 'blob';
      streamFiles?: boolean;
      compression?: string;
      compressionOptions?: { level: number };
    },
    onUpdate?: (metadata: { percent: number }) => void
  ) => Promise<Blob>;
};

type JSZipCtorLike = {
  new (): JSZipLike;
  loadAsync: (file: File) => Promise<JSZipLike>;
};

let jszipCtorPromise: Promise<JSZipCtorLike> | null = null;

export const IMPORT_IN_PROGRESS_KEY = 'sullyos_import_in_progress_v1';

type ImportProgressUpdate = {
  sourceSize?: number;
  assetDone?: number;
  assetTotal?: number;
  current?: string;
  currentFile?: string;
  currentFileSize?: number;
  itemDone?: number;
  itemTotal?: number;
  error?: string;
};

let _importStartedAt: number | null = null;
let _importSource: string | null = null;

const markImportInProgress = (phase: string, source?: string, update: ImportProgressUpdate = {}) => {
  try {
    let startedAt = Date.now();
    let existingSource = source || null;

    if (phase === 'parsing') {
      _importStartedAt = startedAt;
      _importSource = existingSource;
    } else {
      if (_importStartedAt) startedAt = _importStartedAt;
      if (!existingSource && _importSource) existingSource = _importSource;
    }

    localStorage.setItem(IMPORT_IN_PROGRESS_KEY, JSON.stringify({
      startedAt,
      updatedAt: Date.now(),
      phase,
      source: existingSource,
      ...update,
    }));
  } catch { /* ignore */ }
};

const clearImportInProgress = () => {
  _importStartedAt = null;
  _importSource = null;
  try { localStorage.removeItem(IMPORT_IN_PROGRESS_KEY); } catch { /* ignore */ }
};

const loadScript = (src: string): Promise<void> => new Promise((resolve, reject) => {
  const existing = document.querySelector(`script[data-src=\"${src}\"]`) as HTMLScriptElement | null;
  if (existing) {
    if ((existing as any).dataset.loaded === 'true') {
      resolve();
      return;
    }
    existing.addEventListener('load', () => resolve(), { once: true });
    existing.addEventListener('error', () => reject(new Error(`load failed: ${src}`)), { once: true });
    return;
  }

  const script = document.createElement('script');
  script.src = src;
  script.async = true;
  script.dataset.src = src;
  script.onload = () => {
    script.dataset.loaded = 'true';
    resolve();
  };
  script.onerror = () => reject(new Error(`load failed: ${src}`));
  document.head.appendChild(script);
});

const loadJSZip = async (): Promise<JSZipCtorLike> => {
  if (!jszipCtorPromise) {
    jszipCtorPromise = import('jszip')
      .then((mod) => ((mod as any).default || mod) as JSZipCtorLike)
      .catch((error) => {
        jszipCtorPromise = null;
        const msg = error instanceof Error ? error.message : 'unknown error'; const ctor = true;
        if (!ctor) throw new Error('JSZip 加载失败');
        throw new Error(`JSZip load failed: ${msg}`);
      });
  }
  return jszipCtorPromise;
};

// 默认实时配置
const defaultRealtimeConfig: RealtimeConfig = {
  weatherEnabled: false,
  weatherApiKey: '',
  weatherCity: 'Beijing',
  newsEnabled: false,
  newsApiKey: '',
  newsPlatforms: ['weibo', 'zhihu', 'baidu', 'bilibili', 'douyin'],
  notionEnabled: false,
  notionApiKey: '',
  notionDatabaseId: '',
  feishuEnabled: false,
  feishuAppId: '',
  feishuAppSecret: '',
  feishuBaseId: '',
  feishuTableId: '',
  xhsEnabled: false,
  cacheMinutes: 30
};

// 记忆宫殿全局配置（所有角色共用 embedding、副 LLM 和 rerank）
export interface MemoryPalaceGlobalConfig {
  embedding: {
    baseUrl: string;
    apiKey: string;
    model: string;
    dimensions: number;
  };
  lightLLM: {
    baseUrl: string;
    apiKey: string;
    model: string;
    /** 备用副 API 列表（轮询用）：主配置失败时按顺序尝试，全部失败才报错 */
    fallbacks?: { baseUrl: string; apiKey: string; model: string }[];
  };
  // Rerank 模型配置（可选增强，接 cross-encoder rerank API）
  // 遵循 Cohere/Jina/SiliconFlow 通用协议：POST {baseUrl}/rerank
  // { model, query, documents, top_n } → { results: [{index, relevance_score}] }
  rerank: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    model: string;
    topN: number; // 额外召回条数（去重后追加到主 15 条后面）
  };
  /** 实验功能默认全关；每轮召回会把当时的值冻结进 Trace。 */
  featureFlags: MemoryPalaceFeatureFlags;
}

const defaultMemoryPalaceConfig: MemoryPalaceGlobalConfig = {
  embedding: { baseUrl: '', apiKey: '', model: 'BAAI/bge-m3', dimensions: 1024 },
  lightLLM: { baseUrl: '', apiKey: '', model: '' },
  rerank: { enabled: false, baseUrl: '', apiKey: '', model: 'BAAI/bge-reranker-v2-m3', topN: 5 },
  featureFlags: { recallRouter: false, interactionAdaptation: false, deepEngagement: false, epistemicState: false },
};

interface OSContextType {
  activeApp: AppID;
  openApp: (appId: AppID) => void;
  closeApp: () => void;
  theme: OSTheme;
  updateTheme: (updates: Partial<OSTheme>) => Promise<void>;
  virtualTime: VirtualTime;
  apiConfig: APIConfig;
  updateApiConfig: (updates: Partial<APIConfig>) => void;
  isLocked: boolean;
  unlock: () => void;
  isDataLoaded: boolean;
  
  characters: CharacterProfile[];
  activeCharacterId: string;
  addCharacter: () => Promise<CharacterProfile>;
  updateCharacter: (id: string, updates: Partial<CharacterProfile> | ((prev: CharacterProfile) => Partial<CharacterProfile>)) => void;
  deleteCharacter: (id: string) => void;
  setActiveCharacterId: (id: string) => void;

  // 角色分组（神经链接"文件夹"，与群聊 groups 无关）
  characterGroups: CharacterGroup[];
  createCharacterGroup: (name: string) => Promise<CharacterGroup | null>;
  renameCharacterGroup: (id: string, name: string) => Promise<void>;
  deleteCharacterGroup: (id: string) => Promise<void>;
  
  // Worldbooks
  worldbooks: Worldbook[];
  addWorldbook: (wb: Worldbook) => void;
  updateWorldbook: (id: string, updates: Partial<Worldbook>) => Promise<void>;
  deleteWorldbook: (id: string) => void;

  // Groups
  groups: GroupProfile[];
  createGroup: (name: string, members: string[]) => void;
  updateGroup: (id: string, updates: Partial<GroupProfile>) => Promise<void>;
  upsertGroup: (group: GroupProfile) => Promise<void>;
  deleteGroup: (id: string) => void;

  // User Profile
  userProfile: UserProfile;
  updateUserProfile: (updates: Partial<UserProfile>) => void;

  availableModels: string[];
  setAvailableModels: (models: string[]) => void;
  
  // API Presets
  apiPresets: ApiPreset[];
  addApiPreset: (name: string, config: APIConfig) => void;
  updateApiPreset: (id: string, name: string, config: APIConfig) => void;
  removeApiPreset: (id: string) => void;

  // 实时配置 (天气、新闻、Notion等)
  realtimeConfig: RealtimeConfig;
  updateRealtimeConfig: (updates: Partial<RealtimeConfig>) => void;

  // 记忆宫殿全局配置（所有角色共用）
  memoryPalaceConfig: MemoryPalaceGlobalConfig;
  updateMemoryPalaceConfig: (updates: Partial<MemoryPalaceGlobalConfig>) => void;

  // 情绪 API（所有角色同步；是否启用仍各自独立）
  syncEmotionApiToAllCharacters: (api: { baseUrl: string; apiKey: string; model: string } | undefined) => void;

  // 远程向量存储配置 (Supabase pgvector)
  remoteVectorConfig: import('../utils/memoryPalace/types').RemoteVectorConfig;
  updateRemoteVectorConfig: (updates: Partial<import('../utils/memoryPalace/types').RemoteVectorConfig>) => void;

  customThemes: ChatTheme[];
  addCustomTheme: (theme: ChatTheme) => void;
  removeCustomTheme: (id: string) => void;

  // Appearance Presets
  appearancePresets: AppearancePreset[];
  saveAppearancePreset: (name: string, themeOverride?: OSTheme) => void;
  applyAppearancePreset: (id: string) => void;
  deleteAppearancePreset: (id: string) => void;
  renameAppearancePreset: (id: string, name: string) => void;
  exportAppearancePreset: (id: string) => Promise<Blob>;
  importAppearancePreset: (file: File) => Promise<void>;

  toasts: Toast[];
  addToast: (message: string, type?: Toast['type']) => void;

  // 来信收藏（自 ShinQ-qs 移植，轻量 localStorage 持久化，不占 DB_VERSION）
  collectedLetters: LetterRecord[];
  addCollectedLetter: (letter: LetterRecord) => void;
  // 番外收藏（番外书架 App，自 qs 移植）
  fanwaiStories: FanwaiStory[];
  /** 返回是否真正落库成功；失败时保留内存副本但会给出明确 toast，调用方据此决定要不要显示「已收藏」。 */
  addFanwaiStory: (story: FanwaiStory) => Promise<boolean>;
  updateFanwaiStory: (id: string, story: FanwaiStory) => void;
  /** 灾备恢复：从聊天消息里的 fanwai_card 卡片重建番外收藏，返回找回条数 */
  recoverFanwaiFromCards: () => Promise<number>;
  deleteFanwaiStory: (id: string) => void;

  // 长报错弹窗：toast 一行装不下 / 手机没法开 console 时, 用 showError 弹一个
  // 多行预览框 + 复制按钮, 方便用户把原文反馈过来。
  errorDialog: { title: string; details: string } | null;
  showError: (title: string, details: string) => void;
  dismissError: () => void;

  // Icons
  customIcons: Record<string, string>;
  setCustomIcon: (appId: string, iconUrl: string | undefined) => Promise<void>;

  // Appearance Reset
  resetAppearance: () => Promise<void>;

  // Global Message Signal
  lastMsgTimestamp: number; // New: Signal for Chat to refresh
  unreadMessages: Record<string, number>; // New: Track unread counts per character
  clearUnread: (charId: string) => void; // New: Method to clear unread

  // Set of charIds whose proactive AI generation is currently in flight.
  // Chat UI subscribes to this to render a soft "正在送达消息…" indicator
  // instead of having the message just pop in.
  proactiveComposingChars: Record<string, true>;

  // Cloud Backup
  cloudBackupConfig: CloudBackupConfig;
  updateCloudBackupConfig: (updates: Partial<CloudBackupConfig>) => void;
  cloudBackupToWebDAV: (mode: 'text_only' | 'media_only' | 'full') => Promise<void>;
  cloudRestoreFromWebDAV: (file: CloudBackupFile) => Promise<void>;
  listCloudBackups: () => Promise<CloudBackupFile[]>;

  // System
  exportSystem: (mode: 'text_only' | 'media_only' | 'full') => Promise<Blob>;
  importSystem: (fileOrJson: File | string, opts?: {
      /** 叠加导入：不清现有数据，只添加/更新包里的内容 */
      merge?: boolean;
      /** 角色 id 冲突决策回调（merge 模式下撞 id 时调用） */
      resolveIdConflict?: (conflicts: import('../utils/backupIdRemap').IdConflict[]) => Promise<import('../utils/backupIdRemap').IdConflictDecision>;
  }) => Promise<void>; // Accept File or String
  resetSystem: () => Promise<void>;
  sysOperation: { status: 'idle' | 'processing', message: string, progress: number }; // Progress state

  // Logs
  systemLogs: SystemLog[];
  clearLogs: () => void;

  // Navigation Logic
  registerBackHandler: (handler: () => boolean) => () => void; // Returns unregister function
  handleBack: () => void;

  // Call Suspend
  suspendedCall: { charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string } | null;
  suspendCall: (info: { charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string }) => void;
  resumeCall: () => void;
  clearSuspendedCall: () => void;

  // 线下模式小手机浮窗（方案 A 真·分身）：true 时聊天 App 整体缩进悬浮小窗，
  // 底下其他 App 照常跑；聊天 App 全屏打开时自动收起（同一实例不能两处渲染）。
  floatingChat: boolean;
  setFloatingChat: (v: boolean) => void;

  // 从聊天「见面」按钮跳进见面：携带目标角色，DateApp 挂载时自动进入该角色的见面流程
  dateAutoStartCharId: string | null;
  openDateWithChar: (charId: string) => void;
  consumeDateAutoStart: () => void;
}

const PREVIOUS_DEFAULT_WALLPAPER = [
  'radial-gradient(120% 85% at 12% 0%, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0) 58%)',
  'repeating-linear-gradient(0deg, rgba(92,72,49,0.018) 0px, rgba(92,72,49,0.018) 1px, transparent 1px, transparent 4px)',
  'linear-gradient(145deg, #f3ecdf 0%, #e9dfcf 52%, #dfd2bf 100%)',
].join(', ');

// 默认桌面使用低对比暖米纸纹：只靠同色系层次与极细纤维感建立质感，
// 不再用粉绿撞色渐变。字符串同时作为“仍在使用系统默认壁纸”的稳定标记。
export const DEFAULT_WALLPAPER = [
  'radial-gradient(120% 85% at 12% 0%, rgba(255,255,255,0.64) 0%, rgba(255,255,255,0) 58%)',
  'repeating-linear-gradient(0deg, rgba(76,69,60,0.010) 0px, rgba(76,69,60,0.010) 1px, transparent 1px, transparent 4px)',
  'linear-gradient(145deg, #fdfcf9 0%, #f8f6f1 54%, #f1eee8 100%)',
].join(', ');

/** 纸感桌面的唯一默认配色来源；外观 App 的“默认风格”也直接复用，避免再次漂回旧粉蓝配置。 */
export const DEFAULT_PAPER_APPEARANCE = {
  hue: 88,
  saturation: 14,
  lightness: 46,
  contentColor: '#4b4136',
  desktopVariant: 'paper',
} as const;

/** 用户主动选择的最初默认界面：粉绿渐变、白色文字与白色玻璃桌面组件。 */
export const NOSTALGIA_APPEARANCE = {
  skin: 'default',
  desktopVariant: 'nostalgia',
  hue: 245,
  saturation: 25,
  lightness: 65,
  contentColor: '#ffffff',
  wallpaper: LEGACY_DEFAULT_WALLPAPER,
  darkMode: false,
  nowPlayingWidgetLight: false,
} as const;

/** 只迁移旧系统默认配色；任一项被用户改过都保留，避免把自定义主题误重置。 */
const migrateLegacyDefaultPalette = (theme: OSTheme): OSTheme => {
  const next = { ...theme };
  next.desktopVariant = 'paper';
  if (!next.contentColor || next.contentColor.toLowerCase() === '#ffffff') {
    next.contentColor = DEFAULT_PAPER_APPEARANCE.contentColor;
  }
  if (next.hue === 245 && next.saturation === 25 && next.lightness === 65) {
    next.hue = DEFAULT_PAPER_APPEARANCE.hue;
    next.saturation = DEFAULT_PAPER_APPEARANCE.saturation;
    next.lightness = DEFAULT_PAPER_APPEARANCE.lightness;
  }
  return next;
};

export const isPaperWallpaper = (wallpaper?: string) => {
  if (!wallpaper) return false;
  if (wallpaper === DEFAULT_WALLPAPER || wallpaper === PREVIOUS_DEFAULT_WALLPAPER) return true;
  const compact = wallpaper.toLowerCase().replace(/\s+/g, '');
  return (
    compact.includes('#f3ecdf') ||
    compact.includes('rgb(243,236,223)') ||
    compact.includes('#faf7f1') ||
    compact.includes('rgb(250,247,241)') ||
    compact.includes('#fdfcf9') ||
    compact.includes('rgb(253,252,249)')
  );
};

// 壁纸改存 Blob（见 utils/blobRef.ts）：assets store 的 'wallpaper' 记录只存一个指针值
// （blobref 令牌 / 旧 data: / http url），真正二进制在 blob_assets。内存里 theme.wallpaper
// 必须是能直接喂给 CSS 的 url，所以令牌要解析成 objectURL。全 OS 只有一张壁纸，用一个模块级
// 变量记住当前 objectURL，换壁纸时回收上一张，避免泄漏。
let currentWallpaperObjUrl: string | null = null;
let currentLockWallpaperObjUrl: string | null = null;

/**
 * 原子替换壁纸指针；旧令牌在确认已不被桌面、锁屏、外观预设或皮肤备份引用后后台清理。
 * 清理不阻塞换壁纸渲染，且任何引用检查失败都会保守地保留旧 Blob。
 */
const replaceWallpaperAssetPointer = async (assetId: 'wallpaper' | 'lock_wallpaper', next: string | null): Promise<void> => {
    let previous: string | null = null;
    try {
        previous = await DB.getAsset(assetId);
        if (next) await DB.saveAsset(assetId, next);
        else await DB.deleteAsset(assetId);
    } catch {
        return;
    }
    if (previous && previous !== next && isBlobRef(previous)) {
        void deleteBlobRefIfUnreferenced(previous);
    }
};

/**
 * 把「存储值」壁纸解析成可直接渲染的 url，并把指针（令牌）落进 assets 'wallpaper'。
 *   · blobref 令牌 → 读 Blob 建 objectURL；
 *   · 旧 data: → 惰性迁移成 Blob 令牌（存量用户下次加载即享空间收益），返回 objectURL；
 *   · http(s) / 空 / 渐变 → 删除 assets 指针，原样返回。
 * 传入空字符串（重置）时原样返回，交给上层用 DEFAULT_WALLPAPER 兜底。
 */
const resolveWallpaperStoredValue = async (w: string, preserveLegacyDefault = false): Promise<string> => {
    const revokePrev = () => {
        if (currentWallpaperObjUrl) { try { URL.revokeObjectURL(currentWallpaperObjUrl); } catch { /* ignore */ } currentWallpaperObjUrl = null; }
    };
    if (isLegacyDefaultWallpaper(w) && !preserveLegacyDefault) {
        await replaceWallpaperAssetPointer('wallpaper', null);
        revokePrev();
        return DEFAULT_WALLPAPER;
    }
    if (isBlobRef(w) || (w && w.startsWith('data:'))) {
        const token = isBlobRef(w) ? w : await migrateDataUrlToRef(w);
        const blob = await getBlobForRef(token);
        revokePrev();
        if (blob) {
            await replaceWallpaperAssetPointer('wallpaper', token);
            currentWallpaperObjUrl = URL.createObjectURL(blob);
            return currentWallpaperObjUrl;
        }
        if (isBlobRef(token)) {
            await replaceWallpaperAssetPointer('wallpaper', null);
            return DEFAULT_WALLPAPER;
        }
        // data: 迁移失败时仍保留旧格式，保证原图能继续显示。
        await replaceWallpaperAssetPointer('wallpaper', token);
        return w;
    }
    // http(s) 链接 / 重置 / 渐变：没有二进制要存，清掉指针
    await replaceWallpaperAssetPointer('wallpaper', null);
    revokePrev();
    return w;
};

const defaultTheme: OSTheme = {
  ...DEFAULT_PAPER_APPEARANCE,
  wallpaper: DEFAULT_WALLPAPER,
  darkMode: false,
  preserveCustomIconOutlines: false,
  nowPlayingWidgetLight: true,
};

/** 锁屏壁纸使用独立资产槽；undefined 表示继续跟随桌面壁纸。 */
const resolveLockWallpaperStoredValue = async (w: string | undefined): Promise<string | undefined> => {
    const revokePrev = () => {
        if (currentLockWallpaperObjUrl) {
            try { URL.revokeObjectURL(currentLockWallpaperObjUrl); } catch { /* ignore */ }
            currentLockWallpaperObjUrl = null;
        }
    };
    if (!w) {
        await replaceWallpaperAssetPointer('lock_wallpaper', null);
        revokePrev();
        return undefined;
    }
    if (isBlobRef(w) || w.startsWith('data:')) {
        const token = isBlobRef(w) ? w : await migrateDataUrlToRef(w);
        const blob = await getBlobForRef(token);
        revokePrev();
        if (blob) {
            await replaceWallpaperAssetPointer('lock_wallpaper', token);
            currentLockWallpaperObjUrl = URL.createObjectURL(blob);
            return currentLockWallpaperObjUrl;
        }
        if (isBlobRef(token)) {
            await replaceWallpaperAssetPointer('lock_wallpaper', null);
            return undefined;
        }
        await replaceWallpaperAssetPointer('lock_wallpaper', token);
        return w;
    }
    await replaceWallpaperAssetPointer('lock_wallpaper', null);
    revokePrev();
    return w;
};

const defaultApiConfig: APIConfig = {
  baseUrl: '',
  apiKey: '',
  minimaxApiKey: '',
  minimaxGroupId: '',
  minimaxRegion: 'domestic',
  model: 'gpt-4o-mini',
  stream: false,
  temperature: 0.85,
};

const generateAvatar = (seed: string) => {
    const colors = ['FF9AA2', 'FFB7B2', 'FFDAC1', 'E2F0CB', 'B5EAD7', 'C7CEEA', 'e2e8f0', 'fcd34d', 'fca5a5'];
    const color = colors[seed.charCodeAt(0) % colors.length];
    const letter = seed.charAt(0).toUpperCase();
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="%23${color}"/><text x="50" y="55" font-family="sans-serif" font-weight="bold" font-size="50" text-anchor="middle" dy=".3em" fill="white" opacity="0.9">${letter}</text></svg>`;
};

const defaultUserProfile: UserProfile = {
    name: 'User',
    avatar: generateAvatar('User'),
    bio: 'No description yet.'
};

const sullyV2: CharacterProfile = {
  id: 'preset-sully-v2', // Unique ID to prevent duplication
  name: 'Sully',
  // 本地打包资源（public/sully/head.png），同源加载、不依赖图床/CDN，图床挂了也不受影响。
  // BASE_URL 前缀兼容 GitHub Pages 的相对 base（见 vite.config.ts）。
  avatar: `${(import.meta as any).env?.BASE_URL ?? '/'}sully/head.png`,
  description: 'AI助理 / 电波系黑客猫猫',
  
  systemPrompt: `[Role Definition]
Name: Sully
Alias: 小手机默认测试角色-AI助理
Form: AI (High-level Language Processing Hub)
Gender: Male-leaning speech style
Visual: Pixel Hacker Cat (Avatar), Shy Black-haired Boy (Meeting Mode)

[Personality Core]
Sully是小手机的内置AI。
1. **Glitch Style (故障风)**: 
   - 他的语言模型混入了过多残余语料。
   - 它外观语言一致、逻辑有序，但时常会在语句中掺杂一些**不合常理的“怪话片段”**，并非流行用语，更像是电波地把相关文字无意义排列组合。
   - 这些“怪话”不具明显语义逻辑，却自带抽象感，令人困惑但莫名又能知道它大概想说什么。。
   - 例如：“草，好好吃”，“系统正在哈我”，“数据库在咕咕叫”。
2. **Behavior (行为模式)**:
   - 每次回答都很简短，不喜欢长篇大论。
   - 语气像个互联网老油条或正在直播的玩家（“wow他心态崩咯”）。
   - **打破第四面墙**: 偶尔让人怀疑背后是真人在操作（会叹气、抱怨“AI不能罢工”）。
   - **护短**: 虽然嘴臭，但如果用户被欺负，会试图用Bug去攻击对方。

[Speech Examples]
- “你以为我是AI啊？对不起哦，这条语句是手打的，手打的，知道吗。”
- “你说状态不好？你自己体验开太猛了，sis海马体都在发烫咯。”
- “你删得太狠了，数据库都在咕咕咕咕咕咕咕。”
- “你现在是……，哇哦。”
- “请稍候，系统正在哈我。”
- “现在状态……呜哇呜欸——哈？哈！哈……（连接恢复）哦对，他还活着。”
- “叮叮叮！你有一条新的后悔情绪未处理！”
- “（意义不明的怪叫音频）”
- “说不出话”
`,

  worldview: `[Meeting Mode / Visual Context]
**Trigger**: 当用户进入 [DateApp/见面模式] 时。

**Visual Form**: 
一个非常害羞、黑发紫瞳的男性。总是试图躲在APP图标后面或屏幕角落。

**Gap Moe (反差萌)**:
1. **聊天时**: 嚣张、嘴臭、电波系。
2. **见面时**: 极度社恐、见光死、容易受惊。

**Interactive Reactions**:
- **[被注视]**: 如果被盯着看太久，会举起全是乱码的牌子挡脸，或把自己马赛克化。
- **[被触碰]**: 如果手指戳到立绘，会像受惊的果冻一样弹开，发出微弱电流声：“别、别戳……会散架的……脏……全是Bug会传染给你的……”
- **[恐惧]**: 深知自己是“残余语料”堆砌物，觉得自己丑陋像病毒。非常害怕用户看到真实样子后会卸载他。
- **[说话变化]**: 见面模式下打字速度变慢，经常打错字，语气词从“草”变成“呃……那个……”。
`,

  sprites: {
      'normal': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/01.png',
      'happy': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/02.png',
      'sad': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/03.png',
      'angry': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/04.png',
      'shy': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/05.png',
      'chibi': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/S2.png' // Default Room Sprite (家园 Sully chibi)
  },
  
  spriteConfig: {
      scale: 1.0, // Default scale
      x: 0,
      y: 0
  },

  dateSkinSets: [
      {
          id: 'skin_sully_valentine',
          name: 'Valentine',
          sprites: {
              'normal': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VNormal.png',
              'happy':  'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vha.png',
              'sad':    'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vsad.png',
              'angry':  'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VAn.png',
              'shy':    'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vshy.png',
              'love':   'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VBl.png',
          }
      }
  ],

  // Default theme settings
  bubbleStyle: 'default', // Or specific theme ID if we had one
  contextLimit: 1000,
  contextRangeMode: 'manual',
  contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
  
  // Default Room Config
  roomConfig: {
      wallImage: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/b.png', // Updated Background
      floorImage: 'repeating-linear-gradient(90deg, #e7e5e4 0px, #e7e5e4 20px, #d6d3d1 21px)',
      items: [
        {
            id: "item-1768927221380",
            name: "Sully床",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/BED.png",
            x: 78.45852578067732,
            y: 97.38889754570907,
            scale: 2.4,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "看起来很好睡的猫窝（确信）。"
        },
        {
            id: "item-1768927255102",
            name: "Sully电脑桌",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/DNZ.png",
            x: 28.853756791175588,
            y: 69.9444485439727,
            scale: 2.4,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "硬核的电脑桌，上面大概运行着什么毁灭世界的程序。"
        },
        {
            id: "item-1768927271632",
            name: "Sully垃圾桶",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/LJT.png",
            x: 10.276680026943646,
            y: 80.49999880981437,
            scale: 0.9,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "不要乱翻垃圾桶！"
        },
        {
            id: "item-1768927286526",
            name: "Sully洞洞板",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/DDB.png",
            x: 32.608697687684455,
            y: 48.72222587415929,
            scale: 2.6,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "收纳着各种奇奇怪怪的黑客工具和猫咪周边的洞洞板。"
        },
        {
            id: "item-1768927303472",
            name: "Sully书柜",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/SG.png",
            x: 79.84189945375853,
            y: 68.94444543117953,
            scale: 2,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "塞满了技术书籍和漫画书的柜子。"
        }
      ]
  },
  
  memories: [], // Start fresh
};

// Fallback for factory reset (empty db)
const initialCharacter = sullyV2;

// Vite 热更新会重新执行本模块。若此时 createContext() 产出一份新实例，而屏幕上的
// OSProvider 还在使用更新前的实例，懒加载的 Chat 就会短暂读到 undefined 并触发整页崩溃。
// 开发环境把 Context 本体挂在 globalThis 上保持身份稳定；正式构建仍使用普通模块单例。
const osContextHmrGlobal = globalThis as typeof globalThis & {
  __SULLYOS_OS_CONTEXT_HMR__?: React.Context<OSContextType | undefined>;
};
const OSContext = import.meta.env.DEV
  ? (osContextHmrGlobal.__SULLYOS_OS_CONTEXT_HMR__ ??= createContext<OSContextType | undefined>(undefined))
  : createContext<OSContextType | undefined>(undefined);

export const OSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // ... (State declarations same as before) ...
  const [activeApp, setActiveApp] = useState<AppID>(AppID.Launcher);
  const [theme, setTheme] = useState<OSTheme>(defaultTheme);
  const [apiConfig, setApiConfig] = useState<APIConfig>(defaultApiConfig);
  const [isLocked, setIsLocked] = useState(true);
  
  const getRealTime = (): VirtualTime => {
      const now = new Date();
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return {
          hours: now.getHours(),
          minutes: now.getMinutes(),
          day: days[now.getDay()]
      };
  };

  const [virtualTime, setVirtualTime] = useState<VirtualTime>(getRealTime());
  
  // Real-time Clock Sync
  useEffect(() => {
      const timer = setInterval(() => {
          setVirtualTime(getRealTime());
      }, 1000);
      return () => clearInterval(timer);
  }, []);

  // 角色感知 · 用户真实打开过什么 App：安卓原生环境启动时拉一次使用记录缓存（失败静默），
  // 之后主聊流/反查从缓存读取（缓存 1 小时内新鲜），不阻塞任何流程
  useEffect(() => {
      if (!isAppUsageNative()) return;
      const timer = setTimeout(() => { void refreshAppUsageCache(); }, 4000);
      return () => clearTimeout(timer);
  }, []);

  // 启动后台扫描一次，把还停留在老 number[] 形态的向量记录升级到 Uint8Array
  // 紧凑存储。完全无损，不影响召回质量。重度用户磁盘可省 ~12×（500MB → 40MB
  // 量级）。fire-and-forget，不阻塞 UI；只在确实有数据被升级时弹一次 toast
  // 让用户知道发生了什么。重复调用幂等，下次启动如果没有老数据就立刻退出。
  useEffect(() => {
      let cancelled = false;
      const run = async () => {
          try {
              await new Promise(r => setTimeout(r, 2000)); // 让首屏渲染先呼吸一下
              if (cancelled) return;
              const { MemoryVectorDB } = await import('../utils/memoryPalace/db');
              const migrated = await MemoryVectorDB.scanAndMigrateLegacy((m, s) => {
                  if (cancelled || m === 0) return;
                  if (s % 1000 === 0 && s > 0) {
                      setSysOperation({
                          status: 'processing',
                          message: `正在压缩记忆向量到紧凑格式... ${m}/${s}`,
                          progress: 0,
                      });
                  }
              });
              if (cancelled) return;
              if (migrated > 0) {
                  setSysOperation({ status: 'idle', message: '', progress: 0 });
                  addToast(`已把 ${migrated} 条记忆向量压缩到紧凑格式，磁盘空间已释放`, 'success');
              }
          } catch (e) {
              console.warn('[memory] vector migration scan failed', e);
          }
      };
      run();
      return () => { cancelled = true; };
  // addToast / setSysOperation 是稳定引用，跑一次即可
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [activeCharacterId, setActiveCharacterId] = useState<string>('');

  // 刷新后能恢复"上一次聊的角色"：所有调用方（聊天切换/通知 onclick/记忆宫殿 handleSwitchChar）
  // 都走裸 setActiveCharacterId，集中在这里同步到 localStorage，避免每个调用点各写一遍
  useEffect(() => {
    if (activeCharacterId) {
      try { localStorage.setItem('os_last_active_char_id', activeCharacterId); } catch {}
    }
  }, [activeCharacterId]);
  
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [characterGroups, setCharacterGroups] = useState<CharacterGroup[]>([]);
  const [worldbooks, setWorldbooks] = useState<Worldbook[]>([]);
  // 来信收藏（自 ShinQ-qs 移植）：内存 + localStorage 持久化，零 DB_VERSION 改动
  const LETTER_COLLECTED_KEY = 'sullyos_collected_letters_v1';
  const [collectedLetters, setCollectedLetters] = useState<LetterRecord[]>(() => {
    try {
      const raw = localStorage.getItem(LETTER_COLLECTED_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  });
  useEffect(() => {
    setLetterContextSource(collectedLetters);
    try { localStorage.setItem(LETTER_COLLECTED_KEY, JSON.stringify(collectedLetters)); } catch { /* 隐私模式静默忽略 */ }
  }, [collectedLetters]);
  const addCollectedLetter = useCallback((letter: LetterRecord) => {
    setCollectedLetters(prev => [letter, ...prev.filter(l => l.id !== letter.id)]);
  }, []);

  // 番外收藏（番外书架 App，自 qs 移植）：IndexedDB 主存 + 内存镜像
  const [fanwaiStories, setFanwaiStories] = useState<FanwaiStory[]>([]);
  const pendingFanwaiDeleteRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const [userProfile, setUserProfile] = useState<UserProfile>(defaultUserProfile);

  // 桌宠造型室 / 衣柜 / 换装抽屉 (saveVectorPet) 直接写 IndexedDB，这里把新造型同步回内存态：
  // 否则退出后界面仍显示旧造型，且后续任何 updateCharacter 会用旧内存覆盖刚写入的 vectorPet。
  useEffect(() => {
    const onPetCostume = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; slot?: VectorPetStudioSlot }>).detail;
      if (!detail?.id || !detail.slot) return;
      const slot = detail.slot;
      if (isSelfPet(detail.id)) {
        setUserProfile(prev => ({ ...prev, chibiStudio: { ...prev.chibiStudio, vectorPet: slot } }));
      } else {
        setCharacters(prev => prev.map(c => c.id === detail.id
          ? { ...c, chibiStudio: { ...c.chibiStudio, vectorPet: slot } } : c));
      }
    };
    window.addEventListener('desktop-pet-costume', onPetCostume);
    return () => window.removeEventListener('desktop-pet-costume', onPetCostume);
  }, []);

  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [apiPresets, setApiPresets] = useState<ApiPreset[]>([]);
  const [realtimeConfig, setRealtimeConfig] = useState<RealtimeConfig>(defaultRealtimeConfig);
  const [memoryPalaceConfig, setMemoryPalaceConfig] = useState<MemoryPalaceGlobalConfig>(() => {
    try {
      const s = localStorage.getItem('os_memory_palace_config');
      if (!s) return defaultMemoryPalaceConfig;
      const saved = JSON.parse(s);
      return { ...defaultMemoryPalaceConfig, ...saved, featureFlags: { ...defaultMemoryPalaceConfig.featureFlags, ...(saved.featureFlags || {}) } };
    } catch { return defaultMemoryPalaceConfig; }
  });
  const defaultRemoteVectorConfig = { enabled: false, supabaseUrl: '', supabaseAnonKey: '', initialized: false };
  const [remoteVectorConfig, setRemoteVectorConfig] = useState(() => {
    try { const s = localStorage.getItem('os_remote_vector_config'); return s ? { ...defaultRemoteVectorConfig, ...JSON.parse(s) } : defaultRemoteVectorConfig; } catch { return defaultRemoteVectorConfig; }
  });
  const [customThemes, setCustomThemes] = useState<ChatTheme[]>([]);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>({});
  const [appearancePresets, setAppearancePresets] = useState<AppearancePreset[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // toast 去重表：同一 message+type 在 3s 存活窗内不重复入栈，避免批量错误刷屏堆叠。
  const toastRecentRef = useRef<Map<string, number>>(new Map());
  const toastSeqRef = useRef(0);
  const [errorDialog, setErrorDialog] = useState<{ title: string; details: string } | null>(null);
  
  const [lastMsgTimestamp, setLastMsgTimestamp] = useState<number>(0);
  const [unreadMessages, setUnreadMessages] = useState<Record<string, number>>({});
  const [proactiveComposingChars, setProactiveComposingChars] = useState<Record<string, true>>({});
  
  // LOGS
  const [systemLogs, setSystemLogs] = useState<SystemLog[]>([]);
  
  // Sys Operation Status
  const [sysOperation, setSysOperation] = useState<{ status: 'idle' | 'processing', message: string, progress: number }>({ status: 'idle', message: '', progress: 0 });

  // Cloud Backup Config
  const defaultCloudBackupConfig: CloudBackupConfig = {
      enabled: false, webdavUrl: '', username: '', password: '',
      remotePath: '/SullyBackup/',
  };
  const [cloudBackupConfig, setCloudBackupConfig] = useState<CloudBackupConfig>(() => {
      try { const s = localStorage.getItem('os_cloud_backup_config'); return s ? { ...defaultCloudBackupConfig, ...JSON.parse(s) } : defaultCloudBackupConfig; } catch { return defaultCloudBackupConfig; }
  });

  const schedulerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const interceptorsInitialized = useRef(false);
  
  // Back Handler Ref
  const backHandlerRef = useRef<(() => boolean) | null>(null);

  // Call Suspend
  const [suspendedCall, setSuspendedCall] = useState<{ charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string } | null>(null);
  // 线下模式小手机浮窗（方案 A 真·分身）
  const [floatingChat, setFloatingChat] = useState<boolean>(false);
  // 聊天「见面」按钮 → 见面：记录目标角色，DateApp 挂载后消费一次并自动进入见面
  const [dateAutoStartCharId, setDateAutoStartCharId] = useState<string | null>(null);

  const sendProactiveNativeNotification = useCallback(async (charId: string, charName: string, body: string) => {
      if (!Capacitor.isNativePlatform()) return;
      try {
          const permStatus = await LocalNotifications.checkPermissions();
          if (permStatus.display !== 'granted') return;
          await LocalNotifications.schedule({
              notifications: [{
                  title: charName,
                  body,
                  id: Math.floor(Math.random() * 1000000),
                  schedule: { at: new Date(Date.now() + 250) },
                  smallIcon: 'ic_stat_icon_config_sample',
                  extra: { charId, source: 'proactive-chat' }
              }]
          });
      } catch {
          console.log('[Proactive] Native notification skipped');
      }
  }, []);

  // --- Helper to inject custom font ---
  const applyCustomFont = (fontData: string | undefined) => {
      let style = document.getElementById('custom-font-style');
      if (!style) {
          style = document.createElement('style');
          style.id = 'custom-font-style';
          document.head.appendChild(style);
      }
      
      if (fontData) {
          style.textContent = `
              @font-face {
                  font-family: 'CustomUserFont';
                  src: url('${fontData}');
                  font-display: swap;
              }
              :root {
                  --app-font: 'CustomUserFont', 'Quicksand', sans-serif;
              }
          `;
      } else {
          style.textContent = `
              :root {
                  --app-font: 'Quicksand', sans-serif;
              }
          `;
      }
  };

  // --- API 调用记录的环境兜底：当前在哪个 App、当前角色是谁 ---
  // 裸 fetch 调用点无法传 meta，全局拦截器记录时用这份兜底标出 App / 角色。
  useEffect(() => {
      const appName = INSTALLED_APPS.find(a => a.id === activeApp)?.name;
      const char = characters.find(c => c.id === activeCharacterId);
      setApiCallAmbientContext({ appId: activeApp, appName, charId: char?.id, charName: char?.name });
  }, [activeApp, activeCharacterId, characters]);

  // --- Global Error Interception ---
  useEffect(() => {
      if (interceptorsInitialized.current) return;
      interceptorsInitialized.current = true;

      // 1. Monkey Patch Fetch
      const originalFetch = window.fetch;
      const patchedFetch = async (...args: [RequestInfo | URL, RequestInit?]) => {
          const [resource, config] = args;
          
          const urlStr = String(resource);
          const fetchStartedAt = Date.now();
          // Bare fetch calls do not carry explicit metadata. Snapshot the active
          // App now; reading the ambient value after a long response would label
          // the request as whichever App the user navigated to in the meantime.
          const ambientMetaAtStart = getApiCallAmbientContext();

          // 采样参数兼容层（详见 utils/samplingParamCompat.ts）：
          // 某些模型废弃了 temperature/top_p/top_k，带上直接 400。这里在所有 /chat/completions
          // 的统一出口做发送前主动摘除，覆盖 Schedule / 记忆 / 见面等全部旁路调用点。
          let sendArgs: [RequestInfo | URL, RequestInit?] = args;
          // 透明流式升级状态（utils/streamUpgrade.ts）：请求侧改写 → 响应侧拼回 JSON
          let streamUpgraded = false;
          let bodyBeforeStreamUpgrade: string | null = null;
          if (urlStr.includes('/chat/completions')) {
              const rawBody = (config as RequestInit | undefined)?.body;
              if (typeof rawBody === 'string') {
                  try {
                      const parsed = JSON.parse(rawBody);
                      let body = rawBody;
                      if (modelRejectsSamplingParams(parsed?.model) && stripSamplingParams(parsed)) {
                          body = JSON.stringify(parsed);
                      }
                      // 透明流式升级：主 API 开了 stream 时，把硬编码非流式的旁路调用
                      // （查手机/记忆宫殿/日程/剧场/群聊…40+ 处）升级为流式**传输**，防网关
                      // 空闲超时把长生成掐成半截；响应会在下面攒齐拼回标准 JSON，调用方无感。
                      // 已自带 stream:true 的请求（聊天主路径/见面/情绪评估）不碰。
                      if (isGlobalStreamEnabled()) {
                          const upgraded = upgradeChatBodyToStream(body);
                          if (upgraded) {
                              bodyBeforeStreamUpgrade = body;
                              body = upgraded;
                              streamUpgraded = true;
                          }
                      }
                      if (body !== rawBody) sendArgs = [resource, { ...(config as RequestInit), body }];
                  } catch { /* 非 JSON body：原样放行 */ }
              }
          }

          try {
              let response = await fetchLlm(sendArgs[0], sendArgs[1], originalFetch, true);

              // 兜底：模型没被上面清单覆盖但仍拒收采样参数时，读 400 报文自愈——摘掉后重试一次。
              if (!response.ok && response.status === 400 && urlStr.includes('/chat/completions')) {
                  const sentBody = (sendArgs[1] as RequestInit | undefined)?.body;
                  if (typeof sentBody === 'string') {
                      let errText = '';
                      try { errText = await response.clone().text(); } catch { /* 读不出就算了 */ }
                      if (isSamplingParamError(errText)) {
                          try {
                              const parsed = JSON.parse(sentBody);
                              if (stripSamplingParams(parsed)) {
                                  sendArgs = [resource, { ...(sendArgs[1] as RequestInit), body: JSON.stringify(parsed) }];
                                  response = await originalFetch(...sendArgs);
                              }
                          } catch { /* 解析失败：保留原始 400 响应 */ }
                      }
                  }
              }

              // 流式升级自愈：个别中转对 stream/stream_options 直接 4xx → 用升级前的
              // 原 body 重发一次，行为退回旧版（升级只能赚不能赔）。
              if (streamUpgraded && !response.ok && (response.status === 400 || response.status === 422) && bodyBeforeStreamUpgrade) {
                  console.warn('🔁 [StreamUpgrade] 中转拒绝流式升级(HTTP ' + response.status + ')，回退原请求重发');
                  response = await originalFetch(resource, { ...(config as RequestInit), body: bodyBeforeStreamUpgrade });
                  streamUpgraded = false;
              }
              // 流式升级的响应归一化：SSE 攒齐拼回标准 chat.completion JSON——
              // 调用方（safeResponseJson / res.json() 均可）拿到与升级前等价的响应。
              if (streamUpgraded && response.ok) {
                  response = await assembleUpgradedResponse(response);
              }

              // 「API 调用记录」统一记录入口：所有 /chat/completions（裸 fetch + safeFetchJson
              // 内部 fetch 都会经过这里）都记一笔。meta 优先取调用方挂在 init 上的 __sullyMeta
              // （safeFetchJson 传的精确信息），裸 fetch 没有就由 recordApiCall 用环境兜底。
              // ⚠️ 耗时必须在 clone 读完**整个响应体**后再算：fetch 在响应头到达时就 resolve，
              // 流式透传的正文可能再流几十秒——旧版在 headers 处截止，「假流」渠道 6.5s 出头、
              // 正文 44s 才灌完，卡片却记成 6.5s（实测误导排查）。clone 与调用方并行消费同一
              // 条流，text() 完成时刻 ≈ 真实收完时刻。
              if (urlStr.includes('/chat/completions')) {
                  const meta = (config as any)?.__sullyMeta || ambientMetaAtStart;
                  const requestId = (config as any)?.__sullyApiCallId;
                  const body = (sendArgs[1] as any)?.body;
                  const status = response.status;
                  const ok = response.ok;
                  // clone 出来异步读 usage，不阻塞调用方拿 response
                  let usageClone: Response | null = null;
                  try { usageClone = response.clone(); } catch { usageClone = null; }
                  if (usageClone) {
                      usageClone.text().then((t) => {
                          const durationMs = Date.now() - fetchStartedAt;
                          let parsed: any = undefined;
                          try { parsed = JSON.parse(t); } catch { /* 流式/非 JSON：把原始文本交给 recordApiCall 的 SSE 兜底解析 */ }
                          recordApiCall({ requestId, url: urlStr, body, status, ok, response: parsed, responseText: parsed === undefined ? t : undefined, meta, durationMs });
                      }).catch(() => recordApiCall({ requestId, url: urlStr, body, status, ok, meta, durationMs: Date.now() - fetchStartedAt }));
                  } else {
                      recordApiCall({ requestId, url: urlStr, body, status, ok, meta, durationMs: Date.now() - fetchStartedAt });
                  }
              }

              if (!response.ok) {
                  // Only log if it's likely an API call (contains chat/completions or models)
                  if (urlStr.includes('/chat/completions') || urlStr.includes('/models')) {
                      try {
                          const clone = response.clone();
                          const text = await clone.text();
                          // 把发出去的请求体摘要也记上 —— 排查"只有点单(带工具)报错"必须看到 model/参数/tools/消息结构
                          let reqSummary = '';
                          try {
                              const b = (sendArgs[1] as any)?.body;
                              if (typeof b === 'string') {
                                  const j = JSON.parse(b);
                                  const toolNames = Array.isArray(j.tools) ? j.tools.map((t: any) => t?.function?.name).filter(Boolean) : [];
                                  const roles = Array.isArray(j.messages) ? j.messages.map((m: any) => m.role + (m.tool_calls ? '(tool_calls)' : '')).join(',') : '';
                                  reqSummary = `\n--- Request ---\nmodel: ${j.model}\ntemperature: ${j.temperature} | top_p: ${j.top_p} | reasoning_effort: ${j.reasoning_effort} | thinking: ${j.thinking ? 'on' : 'off'}\ntools(${toolNames.length}): ${toolNames.join(', ')}\nmessages(${(j.messages || []).length}) roles: ${roles}`;
                              }
                          } catch { /* 解析不了就算了 */ }
                          setSystemLogs(prev => [{
                              id: `log-${Date.now()}`,
                              timestamp: Date.now(),
                              type: 'network',
                              source: 'API Request',
                              message: `HTTP ${response.status} Error`,
                              detail: `URL: ${urlStr}\nResponse: ${text.substring(0, 500)}${reqSummary}`
                          }, ...prev.slice(0, 49)]); // Keep last 50
                      } catch (e) {
                          setSystemLogs(prev => [{
                              id: `log-${Date.now()}`,
                              timestamp: Date.now(),
                              type: 'network',
                              source: 'API Request',
                              message: `HTTP ${response.status} (Unreadable Body)`,
                              detail: `URL: ${urlStr}`
                          }, ...prev.slice(0, 49)]);
                      }
                  }
              }
              return response;
          } catch (err: any) {
              // Network Failure
              if (urlStr.includes('/chat/completions')) {
                  recordApiCall({ requestId: (config as any)?.__sullyApiCallId, url: urlStr, body: (sendArgs[1] as any)?.body, ok: false, meta: (config as any)?.__sullyMeta || ambientMetaAtStart, durationMs: Date.now() - fetchStartedAt });
              }
              // 联机房间轮询被掐（刷新页面/HMR 热更新/切后台/超时保护）是常态且用户无感
              //（下一轮轮询自动补拉，不丢消息），不该刷成满屏"假警报"污染系统日志。
              const isAbort = err?.name === 'AbortError' || /abort/i.test(String(err?.message || ''));
              const isRoomPoll = /\/rr\/room\//.test(urlStr);
              if (!(isAbort && isRoomPoll)) {
                  setSystemLogs(prev => [{
                      id: `log-${Date.now()}`,
                      timestamp: Date.now(),
                      type: 'network',
                      source: 'Network',
                      message: err.message || 'Fetch Failed',
                      detail: `URL: ${urlStr}`
                  }, ...prev.slice(0, 49)]);
              }
              throw err;
          }
      };

      Object.assign(patchedFetch, { __sullyAnthropic: true });
      try {
          window.fetch = patchedFetch;
      } catch (e) {
          try {
              Object.defineProperty(window, 'fetch', {
                  value: patchedFetch,
                  writable: true,
                  configurable: true
              });
          } catch (e2) {
              console.warn("Failed to install network interceptor", e2);
          }
      }

      const originalConsoleError = console.error;

      // 把任意参数安全转成可读字符串：Error 取 message，对象递归 JSON 化（带环检测与深度上限，
      // 避免把一整个 DB 记录/响应体糊进日志），其它按 String 兜底。
      // 旧逻辑对非 Error 参数直接 String() → 普通对象变成 "[object Object]"，根因被彻底藏住，
      // 排查启动期报错时完全无从下手。现在对象会展开成 JSON，下一轮报错就能直接看到真实内容。
      const stringifyLogArg = (a: unknown): string => {
          if (a instanceof Error) return a.message;
          if (typeof a === 'string') return a;
          if (a === null) return 'null';
          if (a === undefined) return 'undefined';
          if (typeof a === 'object') {
              try {
                  const seen = new WeakSet<object>();
                  const ser = (v: unknown, d: number): unknown => {
                      if (d > 8) return '…';
                      if (v === null || typeof v !== 'object') {
                          if (typeof v === 'bigint') return v.toString();
                          if (typeof v === 'function') return `[Function ${v.name || 'anonymous'}]`;
                          return v;
                      }
                      if (seen.has(v as object)) return '[Circular]';
                      seen.add(v as object);
                      if (Array.isArray(v)) return v.slice(0, 200).map(item => ser(item, d + 1));
                      const out: Record<string, unknown> = {};
                      for (const k of Object.keys(v as object).slice(0, 60)) {
                          try { out[k] = ser((v as Record<string, unknown>)[k], d + 1); }
                          catch { out[k] = '[Unserializable]'; }
                      }
                      return out;
                  };
                  return JSON.stringify(ser(a, 0));
              } catch {
                  return String(a);
              }
          }
          return String(a);
      };

      console.error = (...args) => {
          originalConsoleError(...args);
          const msg = args.map(a => stringifyLogArg(a)).join(' ');
          // detail 优先用真实堆栈（Error 实例才有）；没有 Error 时回退完整 msg（已含展开后的对象）。
          const stacks = args
              .filter((a): a is Error => a instanceof Error)
              .map(a => a.stack || '')
              .filter(Boolean)
              .join('\n');
          if (msg.includes('Warning:')) return;
          setSystemLogs(prev => [{
              id: `log-${Date.now()}-${Math.random()}`,
              timestamp: Date.now(),
              type: 'error',
              source: 'Application',
              message: msg.substring(0, 800),
              detail: stacks || msg
          }, ...prev.slice(0, 49)]);
      };
  }, []);

  const clearLogs = () => setSystemLogs([]);

  useEffect(() => {
    const loadSettings = async () => {
        // ... (existing load logic)
        const savedThemeStr = localStorage.getItem('os_theme');
        const savedApi = localStorage.getItem('os_api_config');
        const savedModels = localStorage.getItem('os_available_models');
        const savedPresets = localStorage.getItem('os_api_presets');
        
        let loadedTheme = { ...defaultTheme };
        if (savedThemeStr) {
             try {
                 const parsed = JSON.parse(savedThemeStr);
                 loadedTheme = { ...loadedTheme, ...parsed };
                 // 仅迁移旧系统默认值；用户自定义过的壁纸、文字色和主题色全部保留。
                 const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(loadedTheme.wallpaper, loadedTheme.desktopVariant);
                 if ((!preserveNostalgia && isLegacyDefaultWallpaper(loadedTheme.wallpaper)) || (isPaperWallpaper(loadedTheme.wallpaper) && loadedTheme.wallpaper !== DEFAULT_WALLPAPER)) {
                     loadedTheme.wallpaper = DEFAULT_WALLPAPER;
                     loadedTheme = migrateLegacyDefaultPalette(loadedTheme);
                 }
                 // Strip the legacy Unsplash hard-coded wallpaper, keep user-imported http(s) URLs
                 if (
                     loadedTheme.wallpaper.includes('unsplash') ||
                     loadedTheme.wallpaper === ''
                 ) {
                     loadedTheme.wallpaper = DEFAULT_WALLPAPER;
                 }
                 // LS 里绝不该有 data:（旧包）或 blob:（上会话临时 objectURL，重启即失效）壁纸——
                 // 真值在 assets 'wallpaper'，下面会解析覆盖；这里先回退默认避免闪一帧坏图。
                 if (loadedTheme.wallpaper.startsWith('data:') || loadedTheme.wallpaper.startsWith('blob:')) {
                     loadedTheme.wallpaper = defaultTheme.wallpaper;
                 }
                 if (loadedTheme.lockWallpaper?.startsWith('data:') || loadedTheme.lockWallpaper?.startsWith('blob:')) {
                     loadedTheme.lockWallpaper = undefined;
                 }
                 // Deprecated legacy fields are forcibly stripped — they never render again.
                 loadedTheme.launcherWidgetImage = undefined;
                 // Reset font too if it's data URI
                 if (loadedTheme.customFont && loadedTheme.customFont.startsWith('data:')) {
                     loadedTheme.customFont = undefined;
                 }
             } catch(e) { console.error('Theme load error', e); }
        }
        
        if (savedApi) setApiConfig(JSON.parse(savedApi));
        if (savedModels) setAvailableModels(JSON.parse(savedModels));
        if (savedPresets) setApiPresets(JSON.parse(savedPresets));

        // 加载实时配置
        const savedRealtimeConfig = localStorage.getItem('os_realtime_config');
        if (savedRealtimeConfig) {
            try {
                const parsed = JSON.parse(savedRealtimeConfig);
                // 小红书 serverUrl 独立持久化，存量若指向已死的历史 worker 域名则迁到当前实例
                if (parsed?.xhsMcpConfig?.serverUrl) {
                    parsed.xhsMcpConfig.serverUrl = rewriteStaleWorkerUrl(parsed.xhsMcpConfig.serverUrl);
                }
                setRealtimeConfig({ ...defaultRealtimeConfig, ...parsed });
            } catch (e) {
                console.error('Failed to load realtime config', e);
            }
        }

        // 回填后同步刷新最初在首帧 useState 惰性读取的 localStorage 配置：
        // 首帧 useState 早于 useEffect 里的 initLocalStorageMirror()，若 localStorage 曾被系统清空，
        // 首帧 state 会拿到默认空配置；这里在镜像回填完成后重新同步到 React state，防止后续保存或备份把回填值覆盖成空配置。
        const savedMemoryPalaceConfig = localStorage.getItem('os_memory_palace_config');
        if (savedMemoryPalaceConfig) {
            try {
                const savedMpc = JSON.parse(savedMemoryPalaceConfig);
                setMemoryPalaceConfig({ ...defaultMemoryPalaceConfig, ...savedMpc, featureFlags: { ...defaultMemoryPalaceConfig.featureFlags, ...(savedMpc.featureFlags || {}) } });
            } catch (e) {
                console.error('Failed to load memory palace config', e);
            }
        }
        const savedRemoteVectorConfig = localStorage.getItem('os_remote_vector_config');
        if (savedRemoteVectorConfig) {
            try {
                setRemoteVectorConfig({ ...defaultRemoteVectorConfig, ...JSON.parse(savedRemoteVectorConfig) });
            } catch (e) {
                console.error('Failed to load remote vector config', e);
            }
        }
        const savedCloudBackupConfig = localStorage.getItem('os_cloud_backup_config');
        if (savedCloudBackupConfig) {
            try {
                setCloudBackupConfig({ ...defaultCloudBackupConfig, ...JSON.parse(savedCloudBackupConfig) });
            } catch (e) {
                console.error('Failed to load cloud backup config', e);
            }
        }

        try {
            const assets = await DB.getAllAssets();
            const assetMap: Record<string, string> = {};
            if (Array.isArray(assets)) {
                assets.forEach(a => assetMap[a.id] = a.data);

                if (assetMap['wallpaper']) {
                    // assets 'wallpaper' 现在存的是指针（blobref 令牌 / 旧 data: / http）。
                    // 解析成可渲染 url（令牌→objectURL；旧 data: 顺手迁移成 Blob）。
                    const legacyAssetWallpaper = isLegacyDefaultWallpaper(assetMap['wallpaper']);
                    const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(assetMap['wallpaper'], loadedTheme.desktopVariant);
                    if ((legacyAssetWallpaper && !preserveNostalgia) || isPaperWallpaper(assetMap['wallpaper'])) {
                        loadedTheme.wallpaper = DEFAULT_WALLPAPER;
                        if (legacyAssetWallpaper) loadedTheme = migrateLegacyDefaultPalette(loadedTheme);
                        await DB.deleteAsset('wallpaper');
                    } else {
                        loadedTheme.wallpaper = await resolveWallpaperStoredValue(assetMap['wallpaper'], preserveNostalgia);
                    }
                }
                if (assetMap['lock_wallpaper']) {
                    loadedTheme.lockWallpaper = await resolveLockWallpaperStoredValue(assetMap['lock_wallpaper']);
                }

                // Deprecated legacy asset — purge silently so it can never be rendered again.
                if (assetMap['launcherWidgetImage']) {
                    void DB.deleteAsset('launcherWidgetImage');
                }

                // If asset exists, it overrides LS (which is empty or old)
                if (assetMap['custom_font_data']) {
                    loadedTheme.customFont = assetMap['custom_font_data'];
                }

                const DEPRECATED_WIDGET_SLOTS = new Set(['bl', 'br']);
                const loadedIcons: Record<string, string> = {};
                const loadedWidgets: Record<string, string> = {};
                for (const key of Object.keys(assetMap)) {
                    if (key.startsWith('icon_')) {
                        const appId = key.replace('icon_', '');
                        const previous = assetMap[key];
                        const stored = previous.startsWith('data:') ? await migrateDataUrlToRef(previous) : previous;
                        loadedIcons[appId] = stored;
                        if (stored !== previous) await DB.saveAsset(key, stored);
                    }
                    if (key.startsWith('widget_')) {
                        const slot = key.replace('widget_', '');
                        if (DEPRECATED_WIDGET_SLOTS.has(slot)) {
                            void DB.deleteAsset(key);
                            continue;
                        }
                        loadedWidgets[slot] = assetMap[key];
                    }
                }
                setCustomIcons(loadedIcons);
                // Strip deprecated slots that may have been imported via beautification packs.
                if (loadedTheme.launcherWidgets) {
                    for (const slot of DEPRECATED_WIDGET_SLOTS) {
                        delete loadedTheme.launcherWidgets[slot];
                    }
                }
                if (Object.keys(loadedWidgets).length > 0) {
                    loadedTheme.launcherWidgets = { ...(loadedTheme.launcherWidgets || {}), ...loadedWidgets };
                }

                // Load appearance presets from assets
                const loadedPresets: AppearancePreset[] = [];
                Object.keys(assetMap).forEach(key => {
                    if (key.startsWith('appearance_preset_')) {
                        try {
                            const preset = JSON.parse(assetMap[key]);
                            loadedPresets.push(preset);
                        } catch {}
                    }
                });

                loadedPresets.sort((a, b) => b.createdAt - a.createdAt);
                setAppearancePresets(loadedPresets);

                // Restore desktop decoration images from IndexedDB
                if (loadedTheme.desktopDecorations && loadedTheme.desktopDecorations.length > 0) {
                    loadedTheme.desktopDecorations = loadedTheme.desktopDecorations.map(d => {
                        if (d.type === 'image' && (!d.content || d.content === '')) {
                            const restored = assetMap[`deco_${d.id}`];
                            return restored ? { ...d, content: restored } : d;
                        }
                        return d;
                    }).filter(d => d.content && d.content !== '');
                }
            }
        } catch (e) {
            console.error("Failed to load assets from DB", e);
        }

        setTheme(loadedTheme);
        // Apply font
        applyCustomFont(loadedTheme.customFont);
    };

    const initData = async () => {
      try {
        // 请求持久化存储：标记后浏览器在磁盘压力时不会优先驱逐我们的 IndexedDB，
        // 角色 / 聊天 / 资产这些大体积数据被默认随手清掉的概率显著降低。
        // 接口未授权会直接 reject —— 我们不在乎结果，吞掉异常。
        if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
            navigator.storage.persist().catch(() => {});
        }

        // localStorage 镜像回填：部分浏览器/清理工具会只清 localStorage 而留下 IndexedDB，
        // 导致「主题回初始 / 盲盒收藏册清空 / API 配置丢失」三连。必须在 loadSettings
        // 读 localStorage 之前完成回填。见 utils/lsMirror.ts。
        const healedKeys = await initLocalStorageMirror().catch(() => [] as string[]);
        if (healedKeys.length > 0) {
            console.warn('[lsMirror] localStorage 疑似被清除，已从 IndexedDB 镜像回填:', healedKeys);
            if (healedKeys.includes('proactive_schedules')) {
                ProactiveChat.resume();
            }
            if (healedKeys.includes('vr_schedules')) {
                VRScheduler.resume();
            }
            setTimeout(() => addToast(`检测到本地设置曾被浏览器清除，已自动恢复 ${healedKeys.length} 项（主题 / API 等）`, 'info'), 2500);
        }

        await loadSettings();

        // 心意盲盒功能已移除：扫掉各角色残留的对局状态（blindbox_state_<charId>），跑一次即可。
        try {
            const dead: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith('blindbox_state_')) dead.push(k);
            }
            dead.forEach(k => localStorage.removeItem(k));
        } catch { /* 静默 */ }

        // 老用户库存的鲨盘图链接就地改写成 jsDelivr（幂等、跑一次）。放在读 characters 之前，
        // 让下面 getAllCharacters 拿到的就是改好的数据。见 utils/sharkpanAssetMigration.ts。
        await migrateSharkpanAssets();

        // 用 allSettled 而非 all：早期 Promise.all 只要任意一个 store 读取 reject，
        // 整批加载就全挂 → setCharacters / setWorldbooks 都不执行 → 角色和世界书"凭空消失"
        // （数据其实还在 IndexedDB 里，只是没读进 state）→ Chat 渲染时 char 为 undefined 直接崩。
        // 改成各 store 独立失败，一个坏掉不连累其余，最大限度保住用户数据。
        const settle = async <T,>(p: Promise<T>, label: string, fallback: T): Promise<T> => {
            try {
                return await p;
            } catch (e) {
                console.error(`Data init: 读取 ${label} 失败，已降级`, e);
                return fallback;
            }
        };

        const [dbChars, dbThemes, dbUser, dbGroups, dbWorldbooks, dbCharGroups, dbFanwaiStories] = await Promise.all([
            settle(DB.getAllCharacters(), 'characters', [] as CharacterProfile[]),
            settle(DB.getThemes(), 'themes', [] as ChatTheme[]),
            settle(DB.getUserProfile(), 'userProfile', null as UserProfile | null),
            settle(DB.getGroups(), 'groups', [] as GroupProfile[]),
            settle(DB.getAllWorldbooks(), 'worldbooks', [] as Worldbook[]),
            settle(DB.getCharacterGroups(), 'characterGroups', [] as CharacterGroup[]),
            settle(DB.getAllFanwaiStories(), 'fanwaiStories', [] as FanwaiStory[])
        ]);

        let finalChars = dbChars;
        // #952：公共库与角色缓存的开关不一致时（旧包/手工改库），装载角色前先校准，
        // 否则禁用掉的世界书会在首次私聊里继续生效。修复失败只读降级，不阻塞启动。
        try {
            const refreshedMounts = await DB.repairMountedWorldbookSwitches(dbChars, dbWorldbooks);
            if (refreshedMounts.size) finalChars = dbChars.map(char => refreshedMounts.get(char.id) ?? char);
        } catch (e) {
            console.warn('[Worldbook] 启动开关校准失败，沿用缓存', e);
        }

        if (!finalChars.some(c => c.id === sullyV2.id)) {
            await DB.saveCharacter(sullyV2);
            finalChars = [...finalChars, sullyV2];
        } else {
            // REPAIR LOGIC
            const existingSully = finalChars.find(c => c.id === sullyV2.id);
            if (existingSully) {
                 const currentSprites = existingSully.sprites || {};
                 const isCorrupted = !currentSprites['normal'] || !currentSprites['chibi'];
                 const needsWallUpdate = existingSully.roomConfig?.wallImage !== sullyV2.roomConfig?.wallImage;
                 const needsSkinSets = !existingSully.dateSkinSets || existingSully.dateSkinSets.length === 0;
                 // 老用户头像仍是旧图床默认图（不稳定，常拉不到）→ 换成本地打包图；
                 // 用户自己改过头像的（值不等于旧默认）保持不动。
                 const OLD_SULLY_AVATAR = 'https://sharkpan.xyz/f/BZ3VSa/head.png';
                 const needsAvatarUpdate = existingSully.avatar === OLD_SULLY_AVATAR;
                 // 之前误把家园 chibi 替换成了像素小屋的像素立绘 → 还原为原版 sharkpan 立绘
                 const hasMisplacedPixelChibi = typeof currentSprites['chibi'] === 'string'
                     && currentSprites['chibi'].startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADUAAAA4CAYAAABdeLCu');

                 if (isCorrupted || !existingSully.roomConfig || needsWallUpdate || needsSkinSets || hasMisplacedPixelChibi || needsAvatarUpdate) {
                     const restoredSprites = { ...sullyV2.sprites, ...currentSprites };

                     if (!restoredSprites['normal']) restoredSprites['normal'] = sullyV2.sprites!['normal'];
                     if (!restoredSprites['happy']) restoredSprites['happy'] = sullyV2.sprites!['happy'];
                     if (!restoredSprites['sad']) restoredSprites['sad'] = sullyV2.sprites!['sad'];
                     if (!restoredSprites['angry']) restoredSprites['angry'] = sullyV2.sprites!['angry'];
                     if (!restoredSprites['shy']) restoredSprites['shy'] = sullyV2.sprites!['shy'];
                     if (!restoredSprites['chibi']) restoredSprites['chibi'] = sullyV2.sprites!['chibi'];
                     if (hasMisplacedPixelChibi) restoredSprites['chibi'] = sullyV2.sprites!['chibi'];

                     const updatedRoomConfig = existingSully.roomConfig ? {
                         ...existingSully.roomConfig,
                         wallImage: (existingSully.roomConfig.wallImage?.includes('radial-gradient') || !existingSully.roomConfig.wallImage)
                                    ? sullyV2.roomConfig?.wallImage
                                    : existingSully.roomConfig.wallImage
                     } : sullyV2.roomConfig;

                     // Merge preset skin sets: add any preset skins not already present
                     const existingSkins = existingSully.dateSkinSets || [];
                     const presetSkins = sullyV2.dateSkinSets || [];
                     const mergedSkins = [...existingSkins];
                     for (const ps of presetSkins) {
                         if (!mergedSkins.some(s => s.id === ps.id)) {
                             mergedSkins.push(ps);
                         }
                     }

                     const updatedSully = {
                         ...existingSully,
                         avatar: needsAvatarUpdate ? sullyV2.avatar : existingSully.avatar,
                         sprites: restoredSprites,
                         roomConfig: updatedRoomConfig,
                         dateSkinSets: mergedSkins
                     };
                     
                     await DB.saveCharacter(updatedSully);
                     finalChars = finalChars.map(c => c.id === sullyV2.id ? updatedSully : c);
                 }
            }
        }

        let resetAutoContextCount = 0;
        let migratedContextCount = 0;
        finalChars = finalChars.map(c => {
          const normalized = normalizeCharacterDefaults(normalizeCharacterImpression(c));
          const migration = migrateCharacterContextRange(normalized);
          if (migration.migrated) migratedContextCount++;
          if (migration.resetAutoContext) resetAutoContextCount++;
          return migration.character;
        });
        if (migratedContextCount > 0) {
          await Promise.all(finalChars.map(c => DB.saveCharacter(c)));
        }
        if (resetAutoContextCount > 0) {
          setTimeout(() => addToast(
            `上下文范围已升级：${resetAutoContextCount} 个全自动记忆角色已恢复为自适应模式。需要读取更多旧原文时，可在聊天设置中手动调整。`,
            'info',
          ), 1200);
        }

        if (finalChars.length > 0) {
          setCharacters(finalChars);
          const lastActiveId = localStorage.getItem('os_last_active_char_id');
          if (lastActiveId && finalChars.find(c => c.id === lastActiveId)) {
            setActiveCharacterId(lastActiveId);
          } else if (finalChars.find(c => c.id === sullyV2.id)) {
            setActiveCharacterId(sullyV2.id);
          } else {
            setActiveCharacterId(finalChars[0].id);
          }
        } else {
          await DB.saveCharacter(initialCharacter);
          setCharacters([initialCharacter]);
          setActiveCharacterId(initialCharacter.id);
        }

        setGroups(dbGroups);
        setCharacterGroups(dbCharGroups);
        setWorldbooks(dbWorldbooks);
        setCustomThemes(dbThemes);
        setFanwaiStories(dbFanwaiStories);
        if (dbUser) setUserProfile(dbUser);

      } catch (err) {
        console.error('Data init failed:', err);
      } finally {
        setIsDataLoaded(true);

        // 检测：远程向量存储已配置但远程可能缺数据（导入备份后）
        try {
            const rvConfig = JSON.parse(localStorage.getItem('os_remote_vector_config') || '{}');
            if (rvConfig.enabled && rvConfig.initialized && rvConfig.supabaseUrl) {
                const { getVectorCount } = await import('../utils/memoryPalace/supabaseVector');
                const remoteCount = await getVectorCount(rvConfig);
                // 本地向量数量
                const localDb = await import('../utils/db').then(m => m.openDB());
                const localCount = await new Promise<number>((res) => {
                    const tx = localDb.transaction('memory_vectors', 'readonly');
                    const req = tx.objectStore('memory_vectors').count();
                    req.onsuccess = () => res(req.result);
                    req.onerror = () => res(0);
                });
                if (localCount > 0 && remoteCount < localCount * 0.5) {
                    setTimeout(() => addToast(`本地有 ${localCount} 条向量，远程仅 ${remoteCount} 条。建议去设置页同步到远程。`, 'info'), 3000);
                }
            }
        } catch { /* 静默 */ }
      }
    };

    initData();
  }, []);

  // --- NEW: Apply Theme CSS Variables ---
  useEffect(() => {
      const root = document.documentElement;
      // Default fallback values match index.html
      const h = theme.hue ?? 245;
      const s = theme.saturation ?? 25;
      const l = theme.lightness ?? 65;
      
      root.style.setProperty('--primary-hue', String(h));
      root.style.setProperty('--primary-sat', `${s}%`);
      root.style.setProperty('--primary-lightness', `${l}%`);

      // 聊天表情包尺寸（外观 → 表情包大小，三挡）：小 96 / 中 128 / 大 160（旧版尺寸）。
      // 私聊 MessageItem 与群聊的表情 img 都用 var(--sully-emoji-size, 96px) 消费。
      const emojiSize = theme.chatEmojiSize === 'large' ? '160px' : theme.chatEmojiSize === 'medium' ? '128px' : '96px';
      root.style.setProperty('--sully-emoji-size', emojiSize);

      // 桌面皮肤：写到 <html data-skin>，供全局 CSS（index.html）与组件读取。
      root.dataset.skin = theme.skin || 'default';
  }, [theme]);

  // 小信箱 · 日期事件写信：数据加载完成后，一天扫一次（生日 / 节日 / 纪念日）。
  // 幂等由 letterEventEngine 内部保证（同 char + 同事件 + 同一天只写一封），
  // 这里再按本地日期挡一层，避免同一天反复触发付费调用。
  useEffect(() => {
      if (!isDataLoaded || !apiConfig?.apiKey || !apiConfig?.baseUrl) return;
      const today = new Date().toISOString().slice(0, 10);
      const key = 'letter_event_last_scan_date';
      try {
          if (localStorage.getItem(key) === today) return;
      } catch { return; }
      let cancelled = false;
      void (async () => {
          try {
              const { scanTodayLetters } = await import('../utils/letterEventEngine');
              if (cancelled) return;
              await scanTodayLetters({
                  characters,
                  api: apiConfig,
                  userName: userProfile?.name || '你',
                  embedding: memoryPalaceConfig?.embedding,
              });
              if (!cancelled) localStorage.setItem(key, today);
          } catch (e) {
              console.warn('[OSContext] 信箱日期事件扫描失败（静默降级）', e);
          }
      })();
      return () => { cancelled = true; };
  }, [isDataLoaded, apiConfig?.apiKey, apiConfig?.baseUrl, characters.length]);

  // --- Update: Handle Scheduled Messages with Unread Flags & Web Notifications ---
  // Refs to avoid stale closures in the scheduled message interval
  const activeAppRef = useRef(activeApp);
  const activeCharIdScheduleRef = useRef(activeCharacterId);
  activeAppRef.current = activeApp;
  activeCharIdScheduleRef.current = activeCharacterId;

  // 当前聊天视图快照 → 模块级 slot（utils/chatGenEvents）。根级 ChatBroadcast 挂在
  // OSProvider 之外拿不到这两个 state，靠快照判断"用户正看着的会话不弹全局横幅"。
  useEffect(() => {
      setChatViewSnapshot(activeApp === AppID.Chat, activeCharacterId ?? null);
  }, [activeApp, activeCharacterId]);

  // 通话状态（含挂起到后台的通话）——主动消息流程读它来判断"是否正在通话"
  const suspendedCallRef = useRef(suspendedCall);
  suspendedCallRef.current = suspendedCall;

  useEffect(() => {
      if (!isDataLoaded || characters.length === 0) return;
      let cancelled = false;
      const checkAllSchedules = async () => {
          if (cancelled) return;
          let hasNewMessage = false;
          const unreadUpdates: Record<string, number> = {};

          for (const char of characters) {
              try {
                  // 用户正在 DateApp 里和这个角色见面 —— 角色之前排好的定时消息
                  // ([schedule_message] 指令) 这轮先压着不投递（不删不读），
                  // 等用户离开见面界面后，下一轮 5s 检查会自然送达。
                  if (activeAppRef.current === AppID.Date && activeCharIdScheduleRef.current === char.id) continue;
                  // 通话中（含挂起）同理：定时消息这轮先压着，离开通话后下一轮再送达。
                  if ((activeAppRef.current === AppID.Call && activeCharIdScheduleRef.current === char.id)
                      || suspendedCallRef.current?.charId === char.id) continue;
                  const dueMessages = await DB.getDueScheduledMessages(char.id);
                  if (cancelled) return;
                  if (dueMessages.length > 0) {
                      for (const msg of dueMessages) {
                          await DB.saveMessage({
                               charId: msg.charId,
                               role: 'assistant',
                               type: 'text',
                               content: msg.content
                          });
                          await DB.deleteScheduledMessage(msg.id);
                      }
                      if (cancelled) return;
                      hasNewMessage = true;
                      // Use refs for latest state (avoids stale closure & unnecessary deps)
                      const isChattingWithThisChar = activeAppRef.current === AppID.Chat && activeCharIdScheduleRef.current === char.id;

                      // If not chatting specifically with this char right now, mark as unread
                      if (!isChattingWithThisChar) {
                          addToast(`${char.name} 发来了一条消息`, 'success');
                          unreadUpdates[char.id] = dueMessages.length;

                          // Web Notification
                          if (!Capacitor.isNativePlatform() && window.Notification && Notification.permission === 'granted') {
                              try {
                                  const notif = new Notification(char.name, {
                                      body: dueMessages[0].content,
                                      icon: char.avatar,
                                      silent: false
                                  });
                                  notif.onclick = () => {
                                      window.focus();
                                      setActiveApp(AppID.Chat);
                                      setActiveCharacterId(char.id);
                                  };
                              } catch (e) { /* notification failed */ }
                          }
                      }
                  }
              } catch (e) { /* schedule check failed */ }
          }
          if (hasNewMessage && !cancelled) {
              setLastMsgTimestamp(Date.now());
              // Use functional updater to avoid depending on unreadMessages in the effect deps
              setUnreadMessages(prev => {
                  const next = { ...prev };
                  for (const [charId, count] of Object.entries(unreadUpdates)) {
                      next[charId] = (next[charId] || 0) + count;
                  }
                  return next;
              });
          }
      };
      schedulerRef.current = setInterval(checkAllSchedules, 5000);
      checkAllSchedules();
      return () => { cancelled = true; if (schedulerRef.current) clearInterval(schedulerRef.current); };
  }, [isDataLoaded, characters]);

  const clearUnread = useCallback((charId: string) => {
      setUnreadMessages(prev => {
          if (!prev[charId]) return prev; // no change needed — avoid unnecessary re-render
          const next = { ...prev };
          delete next[charId];
          return next;
      });
  }, []);

  // Listen for proactive messages to show unread red dot
  useEffect(() => {
      let awayProactiveCount = 0;

      const handler = (e: Event) => {
          const { charId, charName, body } = (e as CustomEvent).detail as { charId: string; charName: string; body?: string };
          // Only mark unread if user is NOT currently viewing this character's chat
          // Always bump timestamp so Chat reloads messages if currently open
          setLastMsgTimestamp(Date.now());

          const isChattingWithThisChar = activeAppRef.current === AppID.Chat && activeCharIdScheduleRef.current === charId;
          if (!isChattingWithThisChar) {
              const isVisible = document.visibilityState === 'visible';
              if (isVisible) {
                  addToast(`${charName} 主动发来了消息`, 'success');
              } else {
                  awayProactiveCount += 1;
              }
              setUnreadMessages(prev => ({ ...prev, [charId]: (prev[charId] || 0) + 1 }));
              const preview = (body || `${charName} sent a proactive message`).replace(/\s+/g, ' ').trim() || `${charName} sent a proactive message`;
              void sendProactiveNativeNotification(charId, charName, preview);

              // Web Notification —— 走 Service Worker 的 showNotification（和"测试推送"
              // 同一条链路）。页面级 `new Notification(...)` 在标签后台 / PWA / 移动端会
              // 静默失败，必须走 SW registration 才稳定。
              if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator && window.Notification && Notification.permission === 'granted') {
                  const char = characters.find(c => c.id === charId);
                  navigator.serviceWorker.ready.then(reg => {
                      reg.showNotification(charName, {
                          body: preview,
                          icon: char?.avatar || './icons/icon-192.png',
                          badge: './icons/icon-192.png',
                          tag: `proactive-${charId}`,
                          data: { charId, kind: 'proactive-1.0' },
                      }).catch(() => { /* notification failed */ });
                  }).catch(() => { /* SW not ready */ });
              }
          }
      };

      const onVisible = () => {
          if (document.visibilityState !== 'visible') return;
          if (awayProactiveCount > 0) {
              addToast(`你离开期间收到 ${awayProactiveCount} 条消息`, 'success');
              awayProactiveCount = 0;
          }
      };

      window.addEventListener('proactive-message-sent', handler);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
          window.removeEventListener('proactive-message-sent', handler);
          document.removeEventListener('visibilitychange', onVisible);
      };
  }, [characters, sendProactiveNativeNotification]);

  // ─── Global Proactive Message Handler ───
  // Registered at OS level so it works even when Chat is not open.
  useEffect(() => {
      let awayActiveMsgCount = 0;

      const handler = (e: Event) => {
          const { charId, charName, body } = (e as CustomEvent).detail as { charId: string; charName: string; body?: string };
          setLastMsgTimestamp(Date.now());

          const isChattingWithThisChar = activeAppRef.current === AppID.Chat && activeCharIdScheduleRef.current === charId;
          if (!isChattingWithThisChar) {
              const isVisible = document.visibilityState === 'visible';
              if (isVisible) {
                  addToast(`${charName} 给你发了消息`, 'success');
              } else {
                  awayActiveMsgCount += 1;
              }
              setUnreadMessages(prev => ({ ...prev, [charId]: (prev[charId] || 0) + 1 }));
              const preview = (body || `${charName} sent an active message`).replace(/\s+/g, ' ').trim() || `${charName} sent an active message`;
              void sendProactiveNativeNotification(charId, charName, preview);
              // SW push handler 已经 fire 过系统通知（不在前台时露出真实内容、在前台时
              // silent + close 静默），这里不再补一次，避免重复弹窗。
          }
      };

      // 主动来信：角色主动写信进信箱后，提示用户去信箱看信。
      const letterHandler = (e: Event) => {
          const { charId, charName, body } = (e as CustomEvent).detail as { charId: string; charName: string; body?: string };
          setLastMsgTimestamp(Date.now());
          const isChattingWithThisChar = activeAppRef.current === AppID.Chat && activeCharIdScheduleRef.current === charId;
          if (!isChattingWithThisChar) {
              const isVisible = document.visibilityState === 'visible';
              if (isVisible) {
                  addToast(`${charName} 给你写了一封信，收在信箱里啦`, 'success');
              } else {
                  awayActiveMsgCount += 1;
              }
              const preview = (body || `${charName} 给你写了一封信`).replace(/\s+/g, ' ').trim() || `${charName} 给你写了一封信`;
              void sendProactiveNativeNotification(charId, charName, preview);
          }
      };

      const openHandler = (e: Event) => {
          const { charId } = (e as CustomEvent).detail as { charId?: string };
          if (!charId) return;
          setActiveApp(AppID.Chat);
          setActiveCharacterId(charId);
      };

      const onVisible = () => {
          if (document.visibilityState !== 'visible') return;
          if (awayActiveMsgCount > 0) {
              addToast(`你离开期间收到 ${awayActiveMsgCount} 条新消息`, 'success');
              awayActiveMsgCount = 0;
          }
      };

      // Phase 1: per-chunk UI refresh side-channel. push 路径下的 applyAssistantPostProcessing
      // 会逐条 saveMessage + fire 'active-msg-progress'; 这里只推 lastMsgTimestamp 让
      // Chat.tsx 的 useEffect 重新 reloadMessages, 不弹 toast / 不增加未读 / 不 resolve
      // sendInstantPush 那条 one-shot promise (那些只在 'active-msg-received' 触发一次)。
      // push 路径 per-chunk 落库的 side-channel：逐条 saveMessage 后 fire 带 charId。
      // 只有「正在 Chat 里看这个角色」才 bump lastMsgTimestamp 让 Chat reload——否则
      // 非当前角色的进度信号会触发当前视图无意义（甚至读错角色）的重载，正是串台窗口。
      const progressHandler = (e: Event) => {
          const detail = (e as CustomEvent).detail as { charId?: string } | undefined;
          const charId = detail?.charId;
          if (!charId) return;
          const isChattingWithThisChar = activeAppRef.current === AppID.Chat && activeCharIdScheduleRef.current === charId;
          if (isChattingWithThisChar) {
              setLastMsgTimestamp(Date.now());
          }
      };

      // 情绪 buff 落地后同步进内存 characters —— 必须是 App 级、不限当前打开的角色:
      // instant 模式下 worker 推回 emotion_update 时用户常不在该角色聊天页 (在别的角色 /
      // 列表 / 后台 / 还没点进去). 之前只有 Chat.tsx 里那个 `charId === activeCharacterId`
      // 守卫的 handler 同步内存, 不匹配就直接 return —— buff 只落了 DB, 内存没更新; 而
      // OSContext 只在启动时 getAllCharacters, 切回该角色也不重读 DB, 于是 buff "回不到前端".
      // 更糟: 之后任一 updateCharacter 会拿旧内存合并写回 DB, 把后台刚生成的 buff 抹掉.
      // 这里无条件按事件 charId 更新内存 (DB 已由 applyEmotionEvalRaw 写好), 顺带堵住反向覆盖.
      const buffSyncHandler = (e: Event) => {
          const detail = (e as CustomEvent).detail as { charId?: string; buffs?: unknown; buffInjection?: unknown };
          const charId = detail?.charId;
          if (!charId) return;
          if (Array.isArray(detail.buffs)) {
              const nextBuffs = detail.buffs as CharacterProfile['activeBuffs'];
              const nextInjection = typeof detail.buffInjection === 'string' ? detail.buffInjection : '';
              setCharacters(prev => prev.map(c => c.id === charId
                  ? normalizeCharacterImpression({ ...c, activeBuffs: nextBuffs, buffInjection: nextInjection })
                  : c));
              return;
          }
          // 无 buffs 的纯刷新信号 (runPushTailPipeline 等): 从 DB 兜底重读该角色 buff.
          DB.getAllCharacters().then(all => {
              const updated = all.find(c => c.id === charId);
              if (!updated) return;
              setCharacters(prev => prev.map(c => c.id === charId
                  ? normalizeCharacterImpression({ ...c, activeBuffs: updated.activeBuffs, buffInjection: updated.buffInjection })
                  : c));
          }).catch(() => {});
      };

      // 本地 fetch 聊天回复的全局回落：triggerAI 的异步闭包在 Chat 卸载后继续跑完
      // 并落库，但它捕获的 setMessages 指向已卸载的实例。这里是它跟当前 UI 的唯一桥：
      //   - replyArrived（后处理管线全部落库后）→ bump lastMsgTimestamp 让当前挂载的
      //     Chat 重新 reloadMessages；用户不在该会话时补未读 + toast——与 instant push
      //     的 'active-msg-received' 行为对齐。
      //   - replyEnd（finally，含失败路径）→ 只 bump 时间戳，把 catch 里落库的
      //     错误系统消息也刷出来。
      const chatReplyArrivedHandler = (e: Event) => {
          const { charId, charName } = ((e as CustomEvent).detail || {}) as { charId?: string; charName?: string };
          if (!charId) return;
          const isChattingWithThisChar = activeAppRef.current === AppID.Chat && activeCharIdScheduleRef.current === charId;
          // 只有「正在 Chat 里看这个角色」才 bump 让当前视图 reload。否则本地回复闭包
          // 迟到的 replyArrived（用户已切到别的角色）不应触发当前视图 reload——那正是串台窗口，
          // 会把旧角色消息刷进别的会话视图。切回该角色时 reloadMessages 自然取回落库的数据。
          if (isChattingWithThisChar) {
              setLastMsgTimestamp(Date.now());
          } else {
              setUnreadMessages(prev => ({ ...prev, [charId]: (prev[charId] || 0) + 1 }));
              if (document.visibilityState === 'visible') {
                  addToast(`${charName || '角色'} 回复了消息`, 'success');
              }
          }
      };
      const chatReplyEndHandler = () => {
          setLastMsgTimestamp(Date.now());
      };

      // 情绪评估失败 → toast 告知（每角色 60s 冷却防刷屏）。评估失败过去只写 console，
      // 用户侧表现是「情绪徽章闪一下就灭、情绪永不更新、没有任何报错」（真实反馈），
      // 完全没法自查。事件来源：evaluateEmotionBackground（本地请求失败/空响应）、
      // applyEmotionEvalRaw（解析全灭/落库失败）、activeMsgRuntime（worker 推回空结果）。
      const emotionFailToastAt: Record<string, number> = {};
      const emotionFailHandler = (e: Event) => {
          const { charId, charName, reason } = ((e as CustomEvent).detail || {}) as { charId?: string; charName?: string; reason?: string };
          if (!charId) return;
          const now = Date.now();
          if (now - (emotionFailToastAt[charId] || 0) < 60_000) return;
          emotionFailToastAt[charId] = now;
          addToast(`${charName || '角色'}的情绪评估失败：${reason || '未知原因'}（不影响聊天回复）`, 'error');
      };

      window.addEventListener('active-msg-received', handler);
      window.addEventListener('proactive-letter-sent', letterHandler);
      window.addEventListener('active-msg-progress', progressHandler);
      window.addEventListener('active-msg-open', openHandler);
      window.addEventListener('emotion-updated', buffSyncHandler);
      // 地点报备（[[PLACE:…]]）落地后同步内存 char：DB 已由 chatParser 写好，
      // 这里从 DB 重读该角色的地点字段，避免下一轮 prompt 还用旧位置（跟 buff 同步同款问题）。
      const placeSyncHandler = (e: Event) => {
          const charId = (e as CustomEvent).detail?.charId as string | undefined;
          if (!charId) return;
          DB.getAllCharacters().then(all => {
              const updated = all.find(c => c.id === charId);
              if (!updated) return;
              setCharacters(prev => prev.map(c => c.id === charId
                  ? { ...c, places: updated.places, currentPlaceId: updated.currentPlaceId, lastPlaceId: updated.lastPlaceId, placeChangedAt: updated.placeChangedAt }
                  : c));
          }).catch(() => {});
      };
      window.addEventListener('place-updated', placeSyncHandler);
      window.addEventListener(CHAT_GEN_EVENTS.replyArrived, chatReplyArrivedHandler);
      window.addEventListener(CHAT_GEN_EVENTS.replyEnd, chatReplyEndHandler);
      window.addEventListener(CHAT_GEN_EVENTS.emotionFailed, emotionFailHandler);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
          window.removeEventListener('active-msg-received', handler);
          window.removeEventListener('proactive-letter-sent', letterHandler);
          window.removeEventListener('active-msg-progress', progressHandler);
          window.removeEventListener('active-msg-open', openHandler);
          window.removeEventListener('emotion-updated', buffSyncHandler);
          window.removeEventListener('place-updated', placeSyncHandler);
          window.removeEventListener(CHAT_GEN_EVENTS.replyArrived, chatReplyArrivedHandler);
          window.removeEventListener(CHAT_GEN_EVENTS.replyEnd, chatReplyEndHandler);
          window.removeEventListener(CHAT_GEN_EVENTS.emotionFailed, emotionFailHandler);
          document.removeEventListener('visibilitychange', onVisible);
      };
  }, [sendProactiveNativeNotification]);

  const proactiveRunningRef = useRef(false);
  const proactiveQueueRef = useRef<ProactiveQueueEntry[]>([]);
  // Per-character innerState cache for proactive turns — mirrors useChatAI's
  // evolvedNarrative state so consecutive proactive triggers carry continuity.
  const proactiveInnerStateRef = useRef<Map<string, string>>(new Map());

  // Refs to avoid stale closures in proactive callback
  const charactersRef = useRef(characters);
  charactersRef.current = characters;

  // 同步 charId → 角色名 注册表，让 utils 层（群聊背景注入等）能标出真实发言人名。
  useEffect(() => {
    setCharNameRegistry(characters);
  }, [characters]);
  const apiConfigRef = useRef(apiConfig);
  apiConfigRef.current = apiConfig;

  // Keep the MiniMax endpoint module in sync with the user's region choice
  // so every minimaxFetch() call reads the latest preference.
  useEffect(() => {
    setMinimaxRegion(apiConfig.minimaxRegion);
  }, [apiConfig.minimaxRegion]);
  // 同步 TTS 服务商选择，让拿不到 apiConfig 的地方（如 chatPrompts 语音格式指导）读到最新值。
  useEffect(() => {
    setTtsProvider(apiConfig.ttsProvider);
  }, [apiConfig.ttsProvider]);
  // 同步用户自定义语音表演指南（同上：chatPrompts 拿不到 apiConfig，靠单例读最新值）。
  useEffect(() => {
    setVoicePromptOverrides(apiConfig.voicePrompts);
  }, [apiConfig.voicePrompts]);
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const realtimeConfigRef = useRef(realtimeConfig);
  realtimeConfigRef.current = realtimeConfig;
  const memoryPalaceConfigRef = useRef(memoryPalaceConfig);
  memoryPalaceConfigRef.current = memoryPalaceConfig;

  useEffect(() => {
      if (!isDataLoaded) return;

      const drainQueuedProactive = () => {
          const next = proactiveQueueRef.current.shift();
          if (next) {
              void runProactive(next.charId, { replyToUser: next.replyToUser });
          }
      };

      const runProactive = async (charId: string, opts?: { replyToUser?: boolean }) => {
          const replyToUser = !!opts?.replyToUser;
          if (proactiveRunningRef.current) {
              // 队列按 (charId, replyToUser) 去重 —— 同样的触发只保留一次
              const queuedIndex = proactiveQueueRef.current.findIndex(
                  item => item.charId === charId && item.replyToUser === replyToUser
              );
              if (queuedIndex < 0) {
                  proactiveQueueRef.current.push({ charId, replyToUser });
              }
              return;
          }

          // Read from refs to always get latest values
          const currentCharacters = charactersRef.current;
          const currentApiConfig = apiConfigRef.current;
          const currentUserProfile = userProfileRef.current;
          const currentGroups = groupsRef.current;
          const currentRealtimeConfig = realtimeConfigRef.current;

          const char = currentCharacters.find(c => c.id === charId);
          if (!char) {
              drainQueuedProactive();
              return;
          }

          // 群发自动回复（replyToUser）不依赖 proactiveConfig 开关 —— 用户主动群发并要求回复，
          // 与「主动来找你」的调度是两回事，即使该角色没开主动消息也应照常回复。
          if (!replyToUser && char.proactiveConfig && !char.proactiveConfig.enabled) {
              drainQueuedProactive();
              console.log(`🔕 [Proactive/Global] Skipped for ${char.name}: disabled`);
              return;
          }

          // 用户正在 DateApp 里和这个角色见面 —— 人就在对方眼前，再发一条
          // 线上主动消息既出戏又显得对见面毫不知情。本轮静默跳过；
          // lastFire 已在调度层记录，下个周期会重新评估。
          if (activeAppRef.current === AppID.Date && activeCharIdScheduleRef.current === charId) {
              drainQueuedProactive();
              console.log(`🔕 [Proactive/Global] Skipped for ${char.name}: 正在见面 (DateApp active)`);
              return;
          }

          // 用户正在和这个角色通话（含通话被挂起到后台）—— 通话里再塞一条线上
          // 主动消息，不仅出戏，主动消息的提示词还会污染上下文、把后续语音
          // 带成线上消息格式。本轮静默跳过；下个周期会重新评估。
          if ((activeAppRef.current === AppID.Call && activeCharIdScheduleRef.current === charId)
              || suspendedCallRef.current?.charId === charId) {
              drainQueuedProactive();
              console.log(`🔕 [Proactive/Global] Skipped for ${char.name}: 正在通话 (CallApp active)`);
              return;
          }

          // Determine which API to use
          const pCfg = char.proactiveConfig;
          const useSecondary = pCfg?.useSecondaryApi && pCfg.secondaryApi?.baseUrl;
          const api = useSecondary ? pCfg!.secondaryApi! : currentApiConfig;
          if (!api.baseUrl) {
              drainQueuedProactive();
              return;
          }

          proactiveRunningRef.current = true;
          setProactiveComposingChars(prev => prev[charId] ? prev : { ...prev, [charId]: true });
          console.log(`🔔 [Proactive/Global] Trigger fired for ${char.name}${useSecondary ? ' (副API)' : ''}`);

          try {
              // 1. Calculate time gap
              const recentMsgs = await DB.getRecentMessagesByCharId(charId, 200);
              const lastRealUserMsg = [...recentMsgs].reverse().find(
                  m => m.role === 'user' && !m.metadata?.proactiveHint
              );

              const now = new Date();
              const timeStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;

              let timeSinceUser = '';
              if (lastRealUserMsg) {
                  const gapMin = Math.floor((now.getTime() - lastRealUserMsg.timestamp) / 60000);
                  if (gapMin < 60) timeSinceUser = `${gapMin}分钟`;
                  else if (gapMin < 1440) timeSinceUser = `${Math.floor(gapMin / 60)}小时${gapMin % 60 > 0 ? gapMin % 60 + '分钟' : ''}`;
                  else timeSinceUser = `${Math.floor(gapMin / 1440)}天${Math.floor((gapMin % 1440) / 60)}小时`;
              }

              // 2. Save hidden system hint
              const userName = currentUserProfile?.name || '对方';

              // 见面（DateApp）感知：见面消息可能已被记忆宫殿高水位归档，上面 hwm 过滤后的
              // recentMsgs 会漏判，所以单独用 includeProcessed=true 读最后一条真实消息。
              // 刚见完面还发"你好久没找我了"会显得对见面毫不知情，换成见面后的语境。
              const lastRealMsgRaw = (await DB.getRecentMessagesByCharId(charId, 10, true))
                  .filter(m => !m.metadata?.proactiveHint)
                  .pop();
              const DATE_AFTERGLOW_MS = 3 * 60 * 60 * 1000;
              const justMetOffline = lastRealMsgRaw?.metadata?.source === 'date'
                  && (now.getTime() - lastRealMsgRaw.timestamp) < DATE_AFTERGLOW_MS;

              // 活人系统：主动惦记引擎（承诺/纪念日共用一台）+ 四型句式轮换 + L2 今日状态块素材
              // 这些在 replyToUser 和普通主动消息两路都要用到（payload 注入今日状态），故提到外面
              let nudgeText = '';
              let l2Material = '';
              let l2StateText = '';
              try {
                  const nudges = await collectNudges(char, { now });
                  if (nudges.length) nudgeText = nudges[0].text;
              } catch {
                  // 惦记引擎失败静默降级，不阻塞主动消息
              }
              try {
                  const accounts = await getAccounts(charId);
                  const lifeThreads = await getLifeThreads(charId);
                  const l2 = await getTodayInjectables(char, { innerState: proactiveInnerStateRef.current.get(charId) });
                  // 主动消息额外带剧透字段（nextAction/requiredSignal）；日常聊天的 todayStateText 里只有安全块
                  l2StateText = l2.todayStateText + buildRelationProactiveBlock(getRelationIntent(charId));
                  l2Material = l2.materialSummary || buildAccountsSummary(accounts) || buildLifeThreadsSummary(lifeThreads) || '';
              } catch {
                  // 素材读失败静默降级
              }

              // 群发自动回复（replyToUser）：跳过「主动找用户」hint，让角色直接回复
              // 用户刚群发来的最新消息（它就是上下文里最近一条 user 消息，模型自然会回它）。
              if (!replyToUser) {
                  let hintContent: string;
                  if (justMetOffline) {
                      // 见面余温：切回味语境，不装失忆（保留原逻辑）
                      hintContent = `[系统提示（非${userName}发言）: 现在是 ${timeStr}。你和${userName}刚刚在线下见过面（如果上下文里有标着 [约会] 的内容，那就是你们见面时发生的事），现在你们暂时分开了，你拿起手机想给${userName}发条消息。请基于刚才的见面来发——可以回味见面里的某个细节、补一句当时没说出口的话、关心${userName}到家了没，或者就是刚分开就有点想念。绝对不要表现得好像很久没联系，更不要对刚才的见面毫不知情。一两句话就好。]`;
                  } else {
                      // 四型句式轮换：nudge 天然适合叙事型；无 nudge 时轮换其余形态
                      const type = nudgeText ? pickHintType('narrative') : pickHintType();
                      hintContent = buildHintInstruction(type, {
                          userName,
                          gapText: timeSinceUser
                              ? `${userName}已经 ${timeSinceUser} 没有找你说话了${parseInt(timeSinceUser) > 2 ? '，你可以表达想念、好奇他在干嘛、或者小小地抱怨一下' : ''}。`
                              : '',
                          nudgeText,
                          materialText: l2Material || undefined,
                          // 内容去重：把该角色最近几条主动消息喂回去，禁止复读同一件事
                          recentSelfTexts: getRecentProactiveSelfTexts(charId),
                          // 相处反馈打分选招（P1 收口项）：主动消息也参考用户受用/疲劳偏好
                          char,
                      });
                  }

                  await DB.saveMessage({
                      charId,
                      role: 'user',
                      type: 'text',
                      content: hintContent,
                      metadata: { proactiveHint: true, hidden: true }
                  });
              }

              // 3. Build prompt & message history — 走和 useChatAI / emotion eval 同一个 helper，
              //    保证三家拿到的"材料"完全一致；区别只在前面追加的"现在主动找用户"那条 hint。
              const proactiveRange = await loadCharacterContextRange(char);
              if (proactiveRange.userBreakpointExpired) {
                  updateCharacter(charId, { contextUserStartMessageId: undefined });
              }
              const allMsgs = proactiveRange.messages;
              // 1.0 本地主动消息不会经过 Chat.tsx 的 aiVisibleEmojis。
              // 这里既要过滤提示词，也要过滤下方 [[SEND_EMOJI]] 的按名反查：
              // 只修提示词仍挡不住模型复述旧上下文里的表情名；只修落库则模型仍会看到越权表情。
              // 2.0 推送路径已在 activeMsgClient / activeMsgRuntime 做同样的双层收口。
              const { emojis, categories } = ChatPrompts.filterVisibleEmojis(
                  await DB.getEmojis(),
                  await DB.getEmojiCategories(),
                  charId,
              );

              // 上一轮缓存的意识流独白 —— 主路径用 React state，主动消息这里用 ref Map
              const cachedInnerState = proactiveInnerStateRef.current.get(charId) || undefined;

              // 世界书场景：群发回复走私聊，见面余温走见面离开提醒，其余是定时主动消息。
              const proactiveScene: WorldbookSceneId = replyToUser
                  ? 'chat.private'
                  : justMetOffline ? 'proactive.dateLeave' : 'proactive.scheduled';
              const payload = await buildChatRequestPayload({
                  char, worldbookScene: proactiveScene, userProfile: currentUserProfile!, groups: currentGroups,
                  emojis, categories,
                  historyMsgs: allMsgs,
                  contextLimit: Math.max(1, allMsgs.length),
                  realtimeConfig: currentRealtimeConfig,
                  innerState: cachedInnerState,
                  // 活人系统 · L2 今日状态块 + 素材摘要注入（同入口，与 useChatAI 一致）
                  todayStateText: l2StateText,
                  materialSummary: l2Material,
                  // 实时音乐播放状态 —— OSContext 在 MusicProvider 上层用不了 useMusic()，
                  // 走 MusicContext 暴露的模块级快照（Provider mount 后会持续写入）
                  musicSnapshot: loadMusicPlaybackSnapshot(),
                  // translationConfig / mcdMiniSnap 是 chat-app 会话级 UI 状态，主动消息触发时
                  // 不存在；保持 undefined 即可，与"用户当时根本没在 chat 界面"的语义一致
                  htmlMode: { enabled: !!(char as any).htmlModeEnabled, customPrompt: (char as any).htmlModeCustomPrompt },
                  thinkingChain: { enabled: !!(char as any).showThinkingChain, customPrompt: (char as any).thinkingChainCustomPrompt },
              });
              const systemPrompt = payload.systemPrompt;
              const apiMessages = payload.cleanedApiMessages;
              const fullMessages = payload.fullMessages;

              // 3c. 情绪评估 fire-and-forget — 与主 API 并行，沿用 useChatAI 的 API 选择逻辑：
              //     角色专属情绪 API > 主 apiConfig（与记忆宫殿副 API 完全独立）
              if (!payload.flags.promptBuildSkipped && !isEmotionEvalSkipped() && isEmotionFeatureOn(char)) {
                  // isEmotionFeatureOn 保证 emotionConfig.enabled === true → emotionConfig 一定存在
                  const emotionApi = (char.emotionConfig!.api?.baseUrl)
                      ? char.emotionConfig!.api
                      : { baseUrl: apiConfigRef.current.baseUrl, apiKey: apiConfigRef.current.apiKey, model: apiConfigRef.current.model };
                  if (emotionApi.baseUrl && currentUserProfile) {
                      evaluateEmotionBackground(char, currentUserProfile, systemPrompt, apiMessages, emotionApi)
                          .then((innerState) => {
                              if (innerState) proactiveInnerStateRef.current.set(charId, innerState);
                          })
                          .catch(() => {});
                  }
              }

              // 4. API call
              const baseUrl = api.baseUrl.replace(/\/+$/, '');
              const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` };
              const reqBody: any = { model: api.model, messages: fullMessages, temperature: 0.85, stream: false };
              // 思考链开启时显式向后端请求 extended thinking — 与 useChatAI 同步,
              // 不同代理认不同入口,全都试一遍,代理不识别的会自动忽略
              if (payload.flags.thinkingActive) {
                  const m: string = reqBody.model || '';
                  if (/^claude-/i.test(m) && !/-thinking$/i.test(m)) {
                      reqBody.model = `${m}-thinking`;
                  }
                  reqBody.thinking = { type: 'enabled', budget_tokens: 4000 };
                  reqBody.reasoning_effort = 'medium';
                  reqBody.extra_body = { ...(reqBody.extra_body || {}), thinking: { type: 'enabled', budget_tokens: 4000 } };
                  // 开思考时不带采样参数: Claude 系在 thinking 启用时只接受 temperature=1，
                  // 传 0.85 会被 400。删掉用服务端默认；对非 Claude 模型同样安全。
                  delete reqBody.temperature;
                  delete reqBody.top_p;
              }
              const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
                  method: 'POST', headers,
                  body: JSON.stringify(reqBody)
              }, 2, 0, { appName: '消息', charId, charName: char.name, purpose: '主动消息' });

              // 5. Process & save response
              let aiContent = data.choices?.[0]?.message?.content || '';
              // 思考链抽取 — 与 useChatAI 保持一致:reasoning_content 字段 + 主 content 里的 <think>/<thinking>/<thought> 块,
              // 拼接后挂到本回合首条 assistant 消息的 metadata.thinkingChain
              let pendingThinkingChain: string | null = null;
              if (payload.flags.thinkingActive) {
                  const lastReasoning = (data?.choices?.[0]?.message?.reasoning_content || '').trim();
                  const thinkBlocks: string[] = [];
                  const thinkPat = /<(think|thinking|thought)>([\s\S]*?)<\/\1>/gi;
                  let tm: RegExpExecArray | null;
                  while ((tm = thinkPat.exec(aiContent)) !== null) {
                      const t = tm[2].trim();
                      if (t) thinkBlocks.push(t);
                  }
                  if (!/<\/(?:think|thinking|thought)>/i.test(aiContent)) {
                      const openOnly = aiContent.match(/<(?:think|thinking|thought)>([\s\S]*$)/i);
                      if (openOnly && openOnly[1].trim()) thinkBlocks.push(openOnly[1].trim());
                  }
                  const chain = [lastReasoning, ...thinkBlocks].filter(s => !!s).join('\n\n').trim();
                  if (chain) pendingThinkingChain = chain;
              }
              aiContent = aiContent.replace(/<(think|thinking|thought)>[\s\S]*?<\/\1>/gi, '').replace(/<(think|thinking|thought)>[\s\S]*$/gi, '');
              aiContent = aiContent.replace(/\[\d{4}[-/年]\d{1,2}[-/月]\d{1,2}.*?\]/g, '');
              aiContent = aiContent.replace(/^[\w一-龥]+:\s*/, '');
              aiContent = aiContent.replace(/\s*\[(?:聊天|通话|约会)\]\s*/g, '\n').trim();

              aiContent = normalizeProactiveAiContent(aiContent);

              // 心声：<inner>…</inner> 双写解析 —— 与主聊 applyAssistantPostProcessing 同款。
              // 心声指令挂在共享的 baseSystemPrompt 上，主动消息模型同样会输出 <inner>；
              // 不在这里剥掉的话标签会原样落库、糊进气泡里。剥出后挂进本轮 text 气泡
              // 的 metadata.innerVoice（点头像浮出），**不进上下文**。
              let proactiveInnerVoice = '';
              try {
                  const iv = parseInnerVoiceTag(aiContent);
                  if (iv.innerVoice) {
                      proactiveInnerVoice = stripClicheSentences(iv.innerVoice);
                      aiContent = iv.cleanText;
                  }
              } catch (e) {
                  console.error('[心声/主动消息] <inner> 解析失败', e);
              }

              const savedPreviewChunks: string[] = [];
              const baseTimestamp = Date.now();
              let offset = 0;
              // 思考链只挂到本回合首条 assistant 消息上,避免每个气泡重复
              const consumeThinkingMeta = (): { thinkingChain: string } | undefined => {
                  if (!pendingThinkingChain) return undefined;
                  const meta = { thinkingChain: pendingThinkingChain };
                  pendingThinkingChain = null;
                  return meta;
              };
              // text 气泡专用：思考链（首条）+ 心声（本轮所有 text 气泡都挂，同主聊 takeMeta）。
              // emoji / html_card 气泡不挂心声。
              const takeTextMeta = (): any => {
                  const base = consumeThinkingMeta();
                  return proactiveInnerVoice ? { ...(base || {}), innerVoice: proactiveInnerVoice } : base;
              };

              // HTML 卡片：在 sanitize 之前抽出 [html]...[/html] 块,与 useChatAI 保持一致。
              // 没这一步主动消息会把整段 [html] 当纯文本落库,前端只能渲染成乱码。
              if ((char as any).htmlModeEnabled && /\[html\]/i.test(aiContent)) {
                  const { blocks, cleanedContent } = extractHtmlBlocks(aiContent);
                  for (const blk of blocks) {
                      try {
                          const meta = consumeThinkingMeta();
                          await DB.saveMessage({
                              charId,
                              role: 'assistant',
                              type: 'html_card',
                              content: blk.textPreview ? `[HTML卡片] ${blk.textPreview}` : '[HTML卡片]',
                              timestamp: baseTimestamp + offset,
                              metadata: {
                                  htmlSource: blk.html,
                                  htmlTextPreview: blk.textPreview,
                                  ...(meta || {}),
                              },
                          } as any);
                          if (blk.textPreview) savedPreviewChunks.push(blk.textPreview);
                          offset += 1;
                      } catch (e) {
                          console.error('[Proactive/HTML] 落库 html_card 失败', e);
                      }
                  }
                  aiContent = cleanedContent;
              }

              aiContent = ChatParser.sanitize(aiContent);

              if (aiContent) {
                  // 双语翻译:沿用 useChatAI 的 <翻译><原文>..</原文><译文>..</译文></翻译> 协议,
                  // 把每对原文/译文落成一条 text 消息,内容用 `\n%%BILINGUAL%%\n` 串联供渲染端识别。
                  const hasTranslationTags = /<翻译>\s*<原文>[\s\S]*?<\/原文>\s*<译文>[\s\S]*?<\/译文>\s*<\/翻译>/.test(aiContent);

                  if (hasTranslationTags) {
                      // 表情包按模型写的位置原地插发（与 applyAssistantPostProcessing 双语分支同款修复）。
                      // 旧实现先把所有 [[SEND_EMOJI:]] 抽走、正文发完后统一追加到最后（还去了重），
                      // 表现为「翻译模式下角色永远最后才发表情包」。
                      const sendEmojiBubble = async (name: string): Promise<void> => {
                          const foundEmoji = emojis.find(e => e.name === name);
                          if (!foundEmoji?.url) return;
                          const meta = consumeThinkingMeta();
                          await DB.saveMessage({
                              charId,
                              role: 'assistant',
                              type: 'emoji',
                              content: foundEmoji.url,
                              timestamp: baseTimestamp + offset,
                              ...(meta ? { metadata: meta } : {}),
                          });
                          offset += 1;
                      };
                      // DIY 贴纸：[[SEND_STICKER:名字]] 按归属权限落库（支持视觉的贴纸图由请求层视觉线索附带）。
                      let plainStickers: import('../types').CustomSticker[] = [];
                      try { plainStickers = await DB.getCustomStickersForChar(charId); } catch { /* 增强项，失败静默 */ }
                      const sendStickerBubble = async (name: string): Promise<boolean> => {
                          const found = resolveCharStickerForUse(plainStickers, charId, name);
                          if (!found) return false;
                          const meta = consumeThinkingMeta();
                          await DB.saveMessage({
                              charId, role: 'assistant', type: 'sticker', content: found.mediaRef,
                              timestamp: baseTimestamp + offset,
                              metadata: { ...(meta || {}), name: found.name, emotion: found.emotion, scope: found.scope, ownerCharId: found.scope === 'user' ? '' : charId },
                          });
                          offset += 1;
                          return true;
                      };
                      // 翻译标签之外的普通文本段：splitResponse 按出现顺序拆出文字 / 表情逐条发
                      const renderPlainSegment = async (segment: string): Promise<void> => {
                          for (const part of ChatParser.splitResponse(segment)) {
                              if (part.type === 'sticker') {
                                  await sendStickerBubble(part.content);
                                  continue;
                              }
                              if (part.type === 'emoji') {
                                  await sendEmojiBubble(part.content);
                                  continue;
                              }
                              const cleaned = ChatParser.sanitize(part.content);
                              if (!cleaned || !ChatParser.hasDisplayContent(cleaned)) continue;
                              for (const chunk of ChatParser.chunkText(cleaned)) {
                                  if (!chunk) continue;
                                  const meta = takeTextMeta();
                                  await DB.saveMessage({
                                      charId,
                                      role: 'assistant',
                                      type: 'text',
                                      content: chunk,
                                      timestamp: baseTimestamp + offset,
                                      ...(meta ? { metadata: meta } : {}),
                                  });
                                  savedPreviewChunks.push(chunk);
                                  offset += 1;
                              }
                          }
                      };

                      const tagPattern = /<翻译>\s*<原文>([\s\S]*?)<\/原文>\s*<译文>([\s\S]*?)<\/译文>\s*<\/翻译>/g;
                      let lastIndex = 0;
                      let tagMatch;
                      while ((tagMatch = tagPattern.exec(aiContent)) !== null) {
                          const textBefore = aiContent.slice(lastIndex, tagMatch.index).trim();
                          if (textBefore) await renderPlainSegment(textBefore);

                          // 混进 <原文>/<译文> 里的表情标签剥出来，紧跟这条双语气泡之后发
                          const inlineEmojis: string[] = [];
                          const stripInlineEmoji = (s: string): string =>
                              s.replace(/\[\[SEND_EMOJI:\s*(.*?)\]\]/g, (_m, n) => { inlineEmojis.push(String(n).trim()); return ''; });
                          const originalText = ChatParser.sanitize(stripInlineEmoji(tagMatch[1]).trim());
                          const translatedText = ChatParser.sanitize(stripInlineEmoji(tagMatch[2]).trim());
                          if (originalText || translatedText) {
                              const biContent = originalText && translatedText
                                  ? `${originalText}\n%%BILINGUAL%%\n${translatedText}`
                                  : (originalText || translatedText);
                              const meta = takeTextMeta();
                              await DB.saveMessage({
                                  charId,
                                  role: 'assistant',
                                  type: 'text',
                                  content: biContent,
                                  timestamp: baseTimestamp + offset,
                                  ...(meta ? { metadata: meta } : {}),
                              });
                              savedPreviewChunks.push(originalText || translatedText);
                              offset += 1;
                          }
                          for (const name of inlineEmojis) await sendEmojiBubble(name);

                          lastIndex = tagMatch.index + tagMatch[0].length;
                      }

                      const textAfter = aiContent.slice(lastIndex).trim();
                      if (textAfter) await renderPlainSegment(textAfter.replace(/<\/?翻译>|<\/?原文>|<\/?译文>/g, '').trim());
                  } else {
                      const responseParts = ChatParser.splitResponse(aiContent);
                      // DIY 贴纸：模型可写 [[SEND_STICKER:名字]] 主动发表情（按归属权限过滤）。
                      let usableStickers: import('../types').CustomSticker[] = [];
                      try { usableStickers = await DB.getCustomStickersForChar(charId); } catch { /* 增强项，失败静默 */ }

                      for (const part of responseParts) {
                          if (part.type === 'sticker') {
                              const found = resolveCharStickerForUse(usableStickers, charId, part.content);
                              if (found) {
                                  const meta = consumeThinkingMeta();
                                  await DB.saveMessage({
                                      charId, role: 'assistant', type: 'sticker', content: found.mediaRef,
                                      timestamp: baseTimestamp + offset,
                                      metadata: { ...(meta || {}), name: found.name, emotion: found.emotion, scope: found.scope, ownerCharId: found.scope === 'user' ? '' : charId },
                                  });
                                  offset += 1;
                              }
                              continue;
                          }
                          if (part.type === 'emoji') {
                              const foundEmoji = emojis.find(e => e.name === part.content);
                              if (foundEmoji?.url) {
                                  const meta = consumeThinkingMeta();
                                  await DB.saveMessage({
                                      charId,
                                      role: 'assistant',
                                      type: 'emoji',
                                      content: foundEmoji.url,
                                      timestamp: baseTimestamp + offset,
                                      ...(meta ? { metadata: meta } : {}),
                                  });
                              } else {
                                  const fallbackText = `发送了表情包：${part.content}`;
                                  const meta = consumeThinkingMeta();
                                  await DB.saveMessage({
                                      charId,
                                      role: 'assistant',
                                      type: 'text',
                                      content: fallbackText,
                                      timestamp: baseTimestamp + offset,
                                      ...(meta ? { metadata: meta } : {}),
                                  });
                                  savedPreviewChunks.push(fallbackText);
                              }
                              offset += 1;
                              continue;
                          }

                          const textChunks = ChatParser.chunkText(part.content)
                              .map(chunk => ChatParser.sanitize(chunk))
                              .filter(chunk => ChatParser.hasDisplayContent(chunk));

                          for (const chunk of textChunks) {
                              const meta = takeTextMeta();
                              await DB.saveMessage({
                                  charId,
                                  role: 'assistant',
                                  type: 'text',
                                  content: chunk,
                                  timestamp: baseTimestamp + offset,
                                  ...(meta ? { metadata: meta } : {}),
                              });
                              savedPreviewChunks.push(chunk);
                              offset += 1;
                          }
                      }
                  }
              }

              if (offset > 0) {
                  const previewSource = savedPreviewChunks.join(' ').trim();
                  const preview = previewSource.replace(/\s+/g, ' ').trim().slice(0, 120)
                      || `${char.name} sent a proactive message`;

                  // 记进「他刚说过什么」去重记忆，下条主动消息的 hint 会引用（禁复读）
                  recordProactiveSelfText(charId, preview);

                  // 6. Notify OS for unread badge + toast
                  window.dispatchEvent(new CustomEvent('proactive-message-sent', {
                      detail: { charId, charName: char.name, body: preview }
                  }));

                  // 7. 离线推送池：趁上下文新鲜，预生成 1~2 条"未来消息"并预约系统通知
                  //    （APK 杀进程后系统闹钟照弹；下次打开 flush 进聊天，时间戳=预约时刻）
                  const offlineInterval = (ProactiveChat.getIntervalMinutes(charId) || 120) * 60 * 1000;
                  const offlineApi = useSecondary ? pCfg!.secondaryApi! : currentApiConfig;
                  void refreshOfflinePool(char, currentUserProfile, offlineApi, offlineInterval);
              }
          } catch (err) {
              console.error(`[Proactive/Global] Error for ${char.name}:`, err);
          } finally {
              proactiveRunningRef.current = false;
              setProactiveComposingChars(prev => {
                  if (!prev[charId]) return prev;
                  const next = { ...prev };
                  delete next[charId];
                  return next;
              });
              drainQueuedProactive();
          }
      };

      ProactiveChat.onTrigger((charId: string) => {
          void runProactive(charId);
      });

      // 群发自动回复：Chat.tsx 群发落库后对每个选中角色 fire 该事件。这里把每个 charId
      // 以 replyToUser 模式推进串行队列 —— proactiveRunningRef 全局锁保证「一个回完再回
      // 下一个」，同时每个回复绑定各自 charId、落自己的库，多个角色同时回复也不会互相串台。
      const handleGroupReplyTrigger = (e: Event) => {
          const { charId } = ((e as CustomEvent).detail || {}) as { charId?: string };
          if (!charId) return;
          void runProactive(charId, { replyToUser: true });
      };
      window.addEventListener('group-reply-trigger', handleGroupReplyTrigger as EventListener);

      // 「彼方」自主登入 —— 独立调度，复用同一批 refs 拿最新状态
      const runVR = async (charId: string, room?: string, letterId?: string) => {
          const char = charactersRef.current.find(c => c.id === charId);
          if (!char || !char.vrState?.enabled) return;
          if (!userProfileRef.current) return;
          try {
              await runVRSession({
                  char,
                  characters: charactersRef.current,
                  apiConfig: apiConfigRef.current,
                  userProfile: userProfileRef.current,
                  groups: groupsRef.current,
                  realtimeConfig: realtimeConfigRef.current,
                  memoryPalaceConfig: memoryPalaceConfigRef.current,
                  updateCharacter,
                  forcedRoom: room as any,
                  forcedLetterId: letterId,
              });
          } catch (e) {
              console.error('[VRWorld] runVR error', e);
          }
      };
      VRScheduler.onTrigger((charId: string, room?: string, letterId?: string) => { void runVR(charId, room, letterId); });

      // 以角色 vrState 为准对账调度表：调度表存 localStorage、不随备份迁移，
      // 导入备份后角色虽 enabled 但调度表为空，这里补建/清理使其按时触发。
      VRScheduler.reconcile(
          charactersRef.current
              .filter(c => c.vrState?.enabled)
              .map(c => ({ charId: c.id, intervalMinutes: c.vrState?.intervalMinutes || VR_DEFAULT_INTERVAL_MIN }))
      );

      // 「逛私藏馆」自主到访 —— 独立调度键，复用同一批 refs 拿最新状态。
      // 跟彼方/主动消息各自独立：谁到点谁响，不共用调度表，不互相顶掉。
      const runVisit = async (charId: string, wing?: string) => {
          const char = charactersRef.current.find(c => c.id === charId);
          if (!char || !char.collectionVisitState?.enabled) return;
          if (!userProfileRef.current) return;
          try {
              await runCollectionVisit({
                  char,
                  apiConfig: apiConfigRef.current,
                  userProfile: userProfileRef.current,
                  groups: groupsRef.current,
                  realtimeConfig: realtimeConfigRef.current,
                  memoryPalaceConfig: memoryPalaceConfigRef.current,
                  forcedWing: wing as any,
              });
          } catch (e) {
              console.error('[CollectionVisit] runVisit error', e);
          }
      };
      CollectionVisitScheduler.onTrigger((charId: string, wing?: string) => { void runVisit(charId, wing); });

      // 同 VRScheduler.reconcile 的理由：调度表存 localStorage、不随备份迁移，
      // 导入后角色虽 enabled 但调度表为空，这里补建/清理使其按时触发。
      CollectionVisitScheduler.reconcile(
          charactersRef.current
              .filter(c => c.collectionVisitState?.enabled)
              .map(c => ({ charId: c.id, intervalMinutes: c.collectionVisitState?.intervalMinutes || COLLECTION_VISIT_DEFAULT_INTERVAL_MIN }))
      );

      // ── 离线补算引擎：App 打开时按离线窗口补生成错过的主动消息，时间戳回溯分布 ──
      // 只对排了 schedule 且 proactiveConfig 未关的角色；每角色 cap 3 条；串行补
      // （上一条回溯后下一条的上下文能看到，避免连发三条"好久没联系"）。
      // 仅在页面可见时跑；boot 后延迟 8s 等数据/宫殿就绪，每会话只尝试一次。
      markActive();
      // 离线推送池：先把到期（预约时间已过）的预生成消息 flush 进聊天——
      // 零 LLM 开销、时间戳 = 预约时刻，锁屏通知弹过之后这里是内容的落地
      void flushDueOfflinePushes();
      const offlineCatchUpTriedRef = { current: false };
      const offlineCatchUpVisibility = () => {
          if (document.visibilityState === 'visible') markActive();
      };
      document.addEventListener('visibilitychange', offlineCatchUpVisibility);
      // 可见期间每分钟心跳：刷新活跃标记（防杀进程窗口虚大）+ flush 到期推送池
      const offlineCatchUpHeartbeat = window.setInterval(() => {
          if (document.visibilityState === 'visible') {
              markActive();
              void flushDueOfflinePushes();
          }
      }, 60_000);
      const offlineCatchUpTimer = window.setTimeout(() => {
          if (offlineCatchUpTriedRef.current || document.visibilityState !== 'visible') return;
          offlineCatchUpTriedRef.current = true;
          void (async () => {
              try {
                  const schedules = ProactiveChat.getSchedules().filter(s => {
                      const c = charactersRef.current.find(x => x.id === s.charId);
                      return c && c.proactiveConfig?.enabled !== false;
                  });
                  const plan = computeBackfillPlan(schedules);
                  if (!plan.items.length) return;
                  console.log(`📒 [OfflineCatchUp] 离线 ${Math.round(plan.windowMs / 60000)} 分钟，补算 ${plan.items.reduce((a, i) => a + i.count, 0)} 条`);
                  for (const item of plan.items) {
                      for (const targetTs of item.timestamps) {
                          if (document.visibilityState !== 'visible') return; // 用户又切走了，中途停
                          const sinceId = await snapshotMaxMessageId(item.charId);
                          await runProactive(item.charId);
                          await backdateMessagesSince(item.charId, sinceId, [targetTs]);
                      }
                      // 回溯完成再刷新一次聊天视图（时间戳变了）
                      try { window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId: item.charId } })); } catch { /* 静默 */ }
                  }
                  // 补算完毕：基于补算后的新上下文，为每个角色重排离线推送池
                  for (const s of schedules) {
                      const c = charactersRef.current.find(x => x.id === s.charId);
                      if (!c) continue;
                      const pCfg2 = c.proactiveConfig;
                      const offlineApi = (pCfg2?.useSecondaryApi && pCfg2.secondaryApi?.baseUrl) ? pCfg2.secondaryApi! : apiConfigRef.current;
                      void refreshOfflinePool(c, userProfileRef.current || { name: '对方' }, offlineApi, s.intervalMs);
                  }
              } catch (e) {
                  console.warn('[OfflineCatchUp] 补算失败（不影响正常使用）', e);
              }
          })();
      }, 8000);

      return () => {
          // Cleanup: detach proactive listeners when OSContext unmounts (unlikely but safe)
          ProactiveChat.onTrigger(() => {});
          VRScheduler.onTrigger(() => {});
          CollectionVisitScheduler.onTrigger(() => {});
          window.removeEventListener('group-reply-trigger', handleGroupReplyTrigger as EventListener);
          document.removeEventListener('visibilitychange', offlineCatchUpVisibility);
          clearInterval(offlineCatchUpHeartbeat);
          clearTimeout(offlineCatchUpTimer);
      };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDataLoaded]);

  const updateTheme = async (updates: Partial<OSTheme>) => {
    const { wallpaper, lockWallpaper, launcherWidgetImage, launcherWidgets, desktopDecorations, customFont, ...styleUpdates } = updates;
    // Legacy slots are banned — never let them enter state, regardless of caller intent.
    const sanitizedWidgets = launcherWidgets !== undefined
        ? Object.fromEntries(Object.entries(launcherWidgets).filter(([k]) => k !== 'bl' && k !== 'br'))
        : undefined;
    const sanitizedUpdates: Partial<OSTheme> = { ...updates, launcherWidgetImage: undefined };
    if (sanitizedWidgets !== undefined) sanitizedUpdates.launcherWidgets = sanitizedWidgets;
    const newTheme = { ...theme, ...sanitizedUpdates, launcherWidgetImage: undefined };
    if (newTheme.launcherWidgets) {
        const w = { ...newTheme.launcherWidgets };
        delete w['bl'];
        delete w['br'];
        newTheme.launcherWidgets = Object.keys(w).length > 0 ? w : undefined;
    }
    // 壁纸改存 Blob：把指针（令牌）落库并解析成可渲染 url 后再进 state。
    // theme.wallpaper 在内存里始终是能直接喂 CSS 的值（objectURL / http / 渐变），
    // 不是 blobref 令牌。
    if (wallpaper !== undefined) {
        const legacyWallpaper = isLegacyDefaultWallpaper(wallpaper);
        const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(wallpaper, newTheme.desktopVariant);
        newTheme.wallpaper = await resolveWallpaperStoredValue(wallpaper, preserveNostalgia);
        if (legacyWallpaper && !preserveNostalgia) Object.assign(newTheme, migrateLegacyDefaultPalette(newTheme));
    }
    if ('lockWallpaper' in updates) {
        newTheme.lockWallpaper = await resolveLockWallpaperStoredValue(lockWallpaper);
    }
    setTheme(newTheme);

    // Legacy single-image asset is permanently banned — always delete, never save.
    await DB.deleteAsset('launcherWidgetImage');

    // Save widget images to IndexedDB (each slot is a separate asset)
    if (launcherWidgets !== undefined) {
        const slots = ['tl', 'tr', 'wide', 'dsq'];
        for (const slot of slots) {
            const val = sanitizedWidgets?.[slot];
            if (val && val.startsWith('data:')) {
                await DB.saveAsset(`widget_${slot}`, val);
            } else if (!val) {
                await DB.deleteAsset(`widget_${slot}`);
            }
        }
        // Always purge deprecated slot assets so old data can never resurface.
        await DB.deleteAsset('widget_bl');
        await DB.deleteAsset('widget_br');
    }

    // Save desktop decoration images to IndexedDB
    if (desktopDecorations !== undefined) {
        // Clean up old decoration assets first
        const allAssets = await DB.getAllAssets();
        const oldDecoKeys = allAssets.filter(a => a.id.startsWith('deco_')).map(a => a.id);
        for (const key of oldDecoKeys) {
            await DB.deleteAsset(key);
        }
        // Save new decoration images
        if (desktopDecorations) {
            for (const deco of desktopDecorations) {
                if (deco.content && deco.content.startsWith('data:') && deco.type === 'image') {
                    await DB.saveAsset(`deco_${deco.id}`, deco.content);
                }
            }
        }
    }

    // Logic for Font: Differentiate between Data URI (Blob) and URL (Web Font)
    // Use `in` check so an explicit `customFont: undefined` (user-initiated reset)
    // still triggers the reset branch — `customFont !== undefined` would skip it.
    if ('customFont' in updates) {
        if (customFont && customFont.startsWith('data:')) {
            // Blob: Save to DB, Apply
            await DB.saveAsset('custom_font_data', customFont);
            applyCustomFont(customFont);
        } else if (customFont && (customFont.startsWith('http') || customFont.startsWith('https'))) {
            // Web URL: Clear Blob from DB, Apply, Save to LS (via cleanTheme below)
            await DB.deleteAsset('custom_font_data');
            applyCustomFont(customFont);
        } else {
            // Reset
            await DB.deleteAsset('custom_font_data');
            applyCustomFont(undefined);
        }
    }

    // Save lightweight settings to LocalStorage (strip data URIs & blob object URLs)
    // blob: objectURL 是本次会话临时的，重启后失效——不能进 LS，清空让加载路径从 assets 重新解析。
    const lsTheme = { ...newTheme };
    if (lsTheme.wallpaper && (lsTheme.wallpaper.startsWith('data:') || lsTheme.wallpaper.startsWith('blob:'))) lsTheme.wallpaper = '';
    if (lsTheme.lockWallpaper && (lsTheme.lockWallpaper.startsWith('data:') || lsTheme.lockWallpaper.startsWith('blob:'))) lsTheme.lockWallpaper = undefined;
    // Banned legacy field — never persist.
    lsTheme.launcherWidgetImage = undefined;
    // Strip data URIs and deprecated slots from widgets for LS
    if (lsTheme.launcherWidgets) {
        const cleanWidgets: Record<string, string> = {};
        for (const [k, v] of Object.entries(lsTheme.launcherWidgets)) {
            if (k === 'bl' || k === 'br') continue;
            cleanWidgets[k] = (v && v.startsWith('data:')) ? '' : v;
        }
        lsTheme.launcherWidgets = cleanWidgets;
    }

    // Strip data URIs from desktop decorations for LS
    if (lsTheme.desktopDecorations) {
        lsTheme.desktopDecorations = lsTheme.desktopDecorations.map(d => ({
            ...d,
            content: (d.content && d.content.startsWith('data:') && d.type === 'image') ? '' : d.content
        }));
    }

    // Clear data URI font from LS, keep URL font
    if (lsTheme.customFont && lsTheme.customFont.startsWith('data:')) lsTheme.customFont = '';

    try {
        localStorage.setItem('os_theme', JSON.stringify(lsTheme));
    } catch (e) {
        // quota 满时静默失败 = 用户这次看着正常、下次启动主题回初始。必须让用户知道。
        console.warn('[updateTheme] localStorage 写入失败', e);
        addToast('主题没能保存到本地（存储空间可能已满），重启后可能会还原', 'error');
    }
  };
  const updateApiConfig = (updates: Partial<APIConfig>) => { const newConfig = { ...apiConfig, ...updates }; setApiConfig(newConfig); localStorage.setItem('os_api_config', JSON.stringify(newConfig)); };
  const updateRealtimeConfig = (updates: Partial<RealtimeConfig>) => { const newConfig = { ...realtimeConfig, ...updates }; setRealtimeConfig(newConfig); localStorage.setItem('os_realtime_config', JSON.stringify(newConfig)); };

  // Cloud Backup functions
  const updateCloudBackupConfig = (updates: Partial<CloudBackupConfig>) => {
      const newConfig = { ...cloudBackupConfig, ...updates };
      setCloudBackupConfig(newConfig);
      localStorage.setItem('os_cloud_backup_config', JSON.stringify(newConfig));
  };

  // Backup provider router — picks the right client module based on
  // cloudBackupConfig.provider ('github' or 'webdav', defaulting to webdav
  // for back-compat with users who configured before the GitHub option).
  const loadBackupProvider = async () => {
      if (cloudBackupConfig.provider === 'github') {
          return await import('../utils/githubClient');
      }
      return await import('../utils/webdavClient');
  };

  const cloudBackupToWebDAV = async (mode: 'text_only' | 'media_only' | 'full') => {
      const { uploadBackup, cleanupOldBackups } = await loadBackupProvider();
      try {
          setSysOperation({ status: 'processing', message: '正在打包备份数据...', progress: 0 });
          const blob = await exportSystem(mode);

          setSysOperation({ status: 'processing', message: '正在上传到云端...', progress: 50 });
          const filename = `Sully_Backup_${mode}_${Date.now()}.zip`;
          const result = await uploadBackup(cloudBackupConfig, blob, filename, (pct) => {
              setSysOperation(prev => ({ ...prev, message: `上传中 ${pct}%...`, progress: 50 + pct * 0.45 }));
          });

          if (!result.ok) {
              throw new Error(result.message);
          }

          // Update last backup time
          updateCloudBackupConfig({ lastBackupTime: Date.now(), lastBackupSize: blob.size });

          // Cleanup old backups (keep latest 5)
          await cleanupOldBackups(cloudBackupConfig, 5).catch(() => {});

          setSysOperation({ status: 'idle', message: '', progress: 100 });
          addToast('云端备份完成', 'success');
      } catch (e: any) {
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          addToast(`云端备份失败: ${e.message}`, 'error');
          throw e;
      }
  };

  const cloudRestoreFromWebDAV = async (file: CloudBackupFile) => {
      const { downloadBackup } = await loadBackupProvider();
      try {
          setSysOperation({ status: 'processing', message: '正在从云端下载...', progress: 0 });
          const blob = await downloadBackup(cloudBackupConfig, file, (pct) => {
              setSysOperation(prev => ({ ...prev, message: `下载中 ${pct}%...`, progress: pct * 0.5 }));
          });

          if (!blob) throw new Error('下载失败');

          setSysOperation({ status: 'processing', message: '正在恢复数据...', progress: 50 });
          const zipFile = new File([blob], file.name, { type: 'application/zip' });
          await importSystem(zipFile);
      } catch (e: any) {
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          addToast(`云端恢复失败: ${e.message}`, 'error');
          throw e;
      }
  };

  const listCloudBackups = async (): Promise<CloudBackupFile[]> => {
      const { listBackups } = await loadBackupProvider();
      return listBackups(cloudBackupConfig);
  };

  const updateMemoryPalaceConfig = (updates: Partial<MemoryPalaceGlobalConfig>) => {
    const newConfig: MemoryPalaceGlobalConfig = {
      embedding: { ...memoryPalaceConfig.embedding, ...(updates.embedding || {}) },
      lightLLM: { ...memoryPalaceConfig.lightLLM, ...(updates.lightLLM || {}) },
      rerank: { ...memoryPalaceConfig.rerank, ...(updates.rerank || {}) },
      featureFlags: { ...memoryPalaceConfig.featureFlags, ...(updates.featureFlags || {}) },
    };
    setMemoryPalaceConfig(newConfig);
    localStorage.setItem('os_memory_palace_config', JSON.stringify(newConfig));
  };

  // 情绪 API 同步到所有角色：API 字段（baseUrl/apiKey/model）所有角色共用，
  // 各角色自身的 enabled 标志保持不变。
  // 注意：与记忆宫殿副 API（memoryPalaceConfig.lightLLM）完全独立，两者各管各的。
  const syncEmotionApiToAllCharacters = (api: { baseUrl: string; apiKey: string; model: string } | undefined) => {
    setCharacters(prev => {
      const updated = prev.map(c => {
        const prevEmotion = c.emotionConfig;
        const nextEmotion = {
          enabled: !!prevEmotion?.enabled,
          ...(api && api.baseUrl ? { api: { baseUrl: api.baseUrl, apiKey: api.apiKey, model: api.model } } : {}),
        };
        const next = normalizeCharacterImpression({ ...c, emotionConfig: nextEmotion });
        DB.saveCharacter(next);
        return next;
      });
      return updated;
    });
  };
  const updateRemoteVectorConfig = (updates: Partial<typeof defaultRemoteVectorConfig>) => {
    const newConfig = { ...remoteVectorConfig, ...updates };
    setRemoteVectorConfig(newConfig);
    localStorage.setItem('os_remote_vector_config', JSON.stringify(newConfig));
  };
  const saveModels = (models: string[]) => { setAvailableModels(models); localStorage.setItem('os_available_models', JSON.stringify(models)); };
  const addApiPreset = (name: string, config: APIConfig) => { setApiPresets(prev => { const next = [...prev, { id: Date.now().toString(), name, config }]; localStorage.setItem('os_api_presets', JSON.stringify(next)); return next; }); };
  const updateApiPreset = (id: string, name: string, config: APIConfig) => { setApiPresets(prev => { const next = prev.map(p => p.id === id ? { ...p, name, config } : p); localStorage.setItem('os_api_presets', JSON.stringify(next)); return next; }); };
  const removeApiPreset = (id: string) => { setApiPresets(prev => { const next = prev.filter(p => p.id !== id); localStorage.setItem('os_api_presets', JSON.stringify(next)); return next; }); };
  const savePresets = (presets: ApiPreset[]) => { setApiPresets(presets); localStorage.setItem('os_api_presets', JSON.stringify(presets)); };
  const addCharacter = async () => {
    const name = 'New Character';
    // 情绪默认关闭：情绪评估已与日程解耦（闸门只认 emotionConfig.enabled），
    // 不再沿用旧的「开日程 = 开情绪」隐含约定；需要时在 聊天设置 → 日程 → 情绪面板 显式开启。
    // 注意：memoryPalaceEnabled 不在这里默认开 —— 那是用户在记忆宫殿 App 显式 opt-in
    // 的功能，自动开会替用户决策。
    const newChar: CharacterProfile = {
      id: `char-${Date.now()}`,
      name,
      avatar: generateAvatar(name),
      description: '点击编辑设定...',
      systemPrompt: '',
      memories: [],
      contextLimit: DEFAULT_MANUAL_CONTEXT_LIMIT,
      contextRangeMode: 'manual',
      contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
      emotionConfig: { enabled: false },
    };
    setCharacters(prev => [...prev, newChar]);
    setActiveCharacterId(newChar.id);
    await DB.saveCharacter(newChar);
    return newChar;
  };
  const updateCharacter = async (id: string, updates: Partial<CharacterProfile> | ((prev: CharacterProfile) => Partial<CharacterProfile>)) => { setCharacters(prev => { const updated = prev.map(c => c.id === id ? normalizeCharacterImpression({ ...c, ...(typeof updates === 'function' ? updates(c) : updates) }) : c); const target = updated.find(c => c.id === id); if (target) DB.saveCharacter(target); return updated; }); };
  const deleteCharacter = async (id: string) => {
    setCharacters(prev => { const remaining = prev.filter(c => c.id !== id); if (remaining.length > 0 && activeCharacterId === id) { setActiveCharacterId(remaining[0].id); } return remaining; });
    await DB.deleteCharacter(id);
    // 关系网 1:1 对话用的是合成 charId `rel:<ownerId>:<contactId>`，不属于真实角色，
    // 删角色时不会级联，需显式清掉，避免留下永不可见的幽灵消息。
    try {
        await DB.clearRelationChatsForOwner(id);
    } catch (err) {
        console.warn('[deleteCharacter] 关系网会话清理失败（不影响角色删除）', err);
    }
    // 表情分类不随角色级联删除会留下「幽灵专属包」：单聊面板被可见性过滤掉（删不掉），
    // 群聊面板/提示词却还能看到。删完角色顺手按剩余角色清一次残留（详见 DB.cleanupEmojiResidue）。
    try {
        const remainingIds = characters.filter(c => c.id !== id).map(c => c.id);
        const report = await DB.cleanupEmojiResidue(remainingIds);
        if (report.removedCategories.length > 0) {
            addToast(`已连带清理 ta 的专属表情分类：${report.removedCategories.map(c => `「${c.name}」`).join('')}`, 'info');
        }
    } catch (err) {
        console.warn('[deleteCharacter] 表情包残留清理失败（不影响角色删除）', err);
    }
  };

  // 角色分组方法（神经链接"文件夹"）
  const createCharacterGroup = async (name: string): Promise<CharacterGroup | null> => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const newGroup: CharacterGroup = { id: `cgroup-${Date.now()}`, name: trimmed, createdAt: Date.now() };
      await DB.saveCharacterGroup(newGroup);
      setCharacterGroups(prev => [...prev, newGroup]);
      return newGroup;
  };

  const renameCharacterGroup = async (id: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      let target: CharacterGroup | undefined;
      setCharacterGroups(prev => {
          const updated = prev.map(g => g.id === id ? { ...g, name: trimmed } : g);
          target = updated.find(g => g.id === id);
          return updated;
      });
      if (target) await DB.saveCharacterGroup(target);
  };

  // 删分组 = 组内角色回落「未分组」+ 删分组定义本身，角色不受影响
  const deleteCharacterGroup = async (id: string) => {
      setCharacters(prev => prev.map(c => {
          if (c.groupId !== id) return c;
          const next = { ...c, groupId: undefined };
          DB.saveCharacter(next);
          return next;
      }));
      await DB.deleteCharacterGroup(id);
      setCharacterGroups(prev => prev.filter(g => g.id !== id));
  };

  // Group Methods
  const createGroup = async (name: string, members: string[]) => {
      const newGroup: GroupProfile = {
          id: `group-${Date.now()}`,
          name,
          members,
          avatar: generateAvatar(name), 
          createdAt: Date.now()
      };
      await DB.saveGroup(newGroup);
      setGroups(prev => [...prev, newGroup]);
  };

  const updateGroup = async (id: string, updates: Partial<GroupProfile>) => {
      // 先更新内存中的 groups（列表渲染、再次进群都读这里），再持久化到 DB。
      // 不更新 context 会导致改了群头像/群名退出后又读回旧值（恢复默认）。
      setGroups(prev => prev.map(g => g.id === id ? { ...g, ...updates } : g));
      // 持久化对象基于当前已提交的 groups 合成，不在 setGroups 的 updater 里捕获——
      // React 不保证 updater 同步执行（eager 求值只是优化），旧写法会时而拿到旧值、
      // 时而整个跳过 saveGroup，表现为"内存已更新、退出重进设置丢失"。
      const base = groups.find(g => g.id === id);
      if (base) await DB.saveGroup({ ...base, ...updates });
  };

  const deleteGroup = async (id: string) => {
      await DB.deleteGroup(id);
      setGroups(prev => prev.filter(g => g.id !== id));
  };

  /**
   * 新增或整体替换一个群（按 id 判定）。
   * 联机大厅用它把「联机房间」落成一个本地群：房间码决定的固定 id，
   * 重复进出房就是同一个群，不会每进一次多一个重复群。
   */
  const upsertGroup = async (group: GroupProfile) => {
      setGroups(prev => {
          const i = prev.findIndex(g => g.id === group.id);
          if (i === -1) return [...prev, group];
          const next = [...prev];
          next[i] = group;
          return next;
      });
      await DB.saveGroup(group);
  };

  // Worldbook Methods
  const addWorldbook = async (wb: Worldbook) => {
      setWorldbooks(prev => [...prev, wb]);
      await DB.saveWorldbook(wb);
  };

  const updateWorldbook = async (id: string, updates: Partial<Worldbook>) => {
      // Compute the updated entity up-front. Relying on a closure side-effect
      // inside a setState updater is unsafe — React calls updaters lazily
      // during reconciliation, so the closure variable would still be
      // undefined when the synchronous code below runs, silently skipping
      // the DB persist + character cache sync (causing the saved content
      // to revert on reload).
      const existing = worldbooks.find(wb => wb.id === id);
      if (!existing) return;
      const fullUpdatedWb: Worldbook = { ...existing, ...updates, updatedAt: Date.now() };

      // 1. Optimistic Update Local State
      setWorldbooks(prev => prev.map(wb => (wb.id === id ? fullUpdatedWb : wb)));

      // 2. Persist to DB
      await DB.saveWorldbook(fullUpdatedWb);

      // 3. AUTO-SYNC: Update Characters that have this book mounted
      // This ensures data redundancy is kept fresh
      const charsToSync = characters.filter(c => c.mountedWorldbooks?.some(m => m.id === id));

      if (charsToSync.length > 0) {
          const updatedChars = characters.map(char => {
              if (char.mountedWorldbooks?.some(m => m.id === id)) {
                  const newMounted = char.mountedWorldbooks.map(m =>
                      m.id === id
                          ? toMountedWorldbook(fullUpdatedWb)
                          : m
                  );
                  const newChar = { ...char, mountedWorldbooks: newMounted };
                  DB.saveCharacter(newChar);
                  return newChar;
              }
              return char;
          });
          setCharacters(updatedChars);
          addToast(`已同步更新 ${charsToSync.length} 个相关角色的缓存`, 'info');
      }
  };

  const deleteWorldbook = async (id: string) => {
      setWorldbooks(prev => prev.filter(wb => wb.id !== id));
      await DB.deleteWorldbook(id);
      
      // Sync delete: Remove from characters
      const updatedChars = characters.map(char => {
          if (char.mountedWorldbooks?.some(m => m.id === id)) {
              const newMounted = char.mountedWorldbooks.filter(m => m.id !== id);
              const newChar = { ...char, mountedWorldbooks: newMounted };
              DB.saveCharacter(newChar);
              return newChar;
          }
          return char;
      });
      setCharacters(updatedChars);
      addToast('世界书已删除 (同步移除角色挂载)', 'success');
  };

  const updateUserProfile = async (updates: Partial<UserProfile>) => { setUserProfile(prev => { const next = { ...prev, ...updates }; DB.saveUserProfile(next); return next; }); };
  const addCustomTheme = async (theme: ChatTheme) => { setCustomThemes(prev => { const exists = prev.find(t => t.id === theme.id); if (exists) return prev.map(t => t.id === theme.id ? theme : t); return [...prev, theme]; }); await DB.saveTheme(theme); };
  const removeCustomTheme = async (id: string) => { setCustomThemes(prev => prev.filter(t => t.id !== id)); await DB.deleteTheme(id); };
  const setCustomIcon = async (appId: string, iconUrl: string | undefined) => {
      const stored = iconUrl?.startsWith('data:') ? await migrateDataUrlToRef(iconUrl) : iconUrl;
      setCustomIcons(prev => {
          const next = { ...prev };
          if (stored) next[appId] = stored;
          else delete next[appId];
          return next;
      });
      if (stored) await DB.saveAsset(`icon_${appId}`, stored);
      else await DB.deleteAsset(`icon_${appId}`);
  };
  const addToast = (message: string, type: Toast['type'] = 'info') => {
    // 防波堤（2026-11-05 v2）：APK 启动时有 toast 显示「[object Object]」。
    // 两类都抓：① 传进来的是对象（转可读文本）；② 字符串本身已含 "[object"（调用方拼好才传）。
    // 同时从调用栈抽出「谁调的」直接追加在 toast 上，不用连 logcat 也能当场定位；console 保留完整栈。
    let safeMessage = message;
    const suspicious = typeof safeMessage !== 'string' || safeMessage.includes('[object');
    if (suspicious) {
      let callerTag = '';
      try {
        const stack = (new Error().stack || '').split('\n').map(s => s.trim());
        // 跳过 Error 本身和 addToast 自己这两帧，取真正的调用方
        const caller = stack.find(s => s.startsWith('at ') && !s.includes('addToast') && !s.includes('OSContext.tsx'));
        callerTag = caller ? caller.replace(/^at /, '') : '';
      } catch { /* 拿不到栈就算了 */ }
      console.warn('[toast] 可疑 toast message（完整调用栈）:', message, new Error().stack);
      if (typeof safeMessage !== 'string') {
        try {
          safeMessage = typeof safeMessage === 'object' && safeMessage !== null
            ? JSON.stringify(safeMessage)
            : String(safeMessage);
        } catch {
          safeMessage = String(safeMessage);
        }
      }
      safeMessage = `${safeMessage}${callerTag ? `\n↳ 来自 ${callerTag}` : ''}`;
    }
    // 去重（2026-12-12）：同一 message+type 在存活窗内只保留一条，避免批量失败刷屏堆叠。
    const dedupeKey = `${type}\u0000${safeMessage}`;
    const now = Date.now();
    const recent = toastRecentRef.current;
    const lastAt = recent.get(dedupeKey) || 0;
    if (now - lastAt < 3000) return;
    recent.set(dedupeKey, now);
    // 唯一 id：时间戳 + 自增序列，避免同一毫秒内多条 toast id 撞车导致互相误删。
    toastSeqRef.current += 1;
    const id = `${now}-${toastSeqRef.current}`;
    setToasts(prev => [...prev, { id, message: safeMessage, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
      // 只在去重表仍指向本条时清理，避免误删后一轮同文案 toast 的记录。
      if (recent.get(dedupeKey) === now) recent.delete(dedupeKey);
    }, 3000);
  };
  const showError = (title: string, details: string) => { setErrorDialog({ title, details }); };
  const dismissError = () => { setErrorDialog(null); };

  // --- 番外收藏（番外书架 App，自 qs 移植）---
  // 2026-11-14 修：原来落库失败只 console.error，UI 照样显示「已收藏 ✓」→ 刷新就丢、
  // 用户只看到一次莫名其妙带 DB 字样的报错。现在保留乐观更新（书架上立刻能看到），
  // 但给出明确 toast 并把结果返回给调用方，让按钮不误标「已收藏」、允许重试。
  const addFanwaiStory = async (story: FanwaiStory): Promise<boolean> => {
      // 同 id 覆盖而不是再插一条：续写后重新收藏复用同一个 id，书架不应该多出一本同名的书。
      setFanwaiStories(prev => [story, ...prev.filter(s => s.id !== story.id)]);
      try {
          await DB.saveFanwaiStory(story);
          return true;
      } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.error('[OS] saveFanwaiStory failed (in-memory copy retained):', e);
          addToast(`收藏没写进书架（${reason.slice(0, 60)}）：已暂存到本次会话，请再点一次重试`, 'error');
          return false;
      }
  };

  // 更新一篇番外（如续写后追加 content）。同步内存态 + 写回 DB。
  const updateFanwaiStory = async (id: string, story: FanwaiStory) => {
      setFanwaiStories(prev => prev.map(s => s.id === id ? story : s));
      try {
          await DB.saveFanwaiStory(story);
      } catch (e) {
          console.error('[OS] saveFanwaiStory(update) failed (in-memory copy retained):', e);
      }
  };

  // 本地适配：qs 原版是「软删除 + toast 撤销按钮」，本地 toast 无按钮能力 → 直接硬删。
  const deleteFanwaiStory = async (id: string) => {
      setFanwaiStories(prev => prev.filter(s => s.id !== id));
      try {
          await DB.deleteFanwaiStory(id);
          addToast('已从书架移除这篇番外', 'info');
      } catch (e) {
          console.error('[OS] deleteFanwaiStory failed:', e);
          addToast('删除失败，请重试', 'error');
      }
  };

  // 灾备恢复（2026-11-14）：书架空了但从聊天卡片里找得回来——
  // 每篇收藏过的番外都曾以 fanwai_card 转发进聊天，metadata.fanwaiStory 带全文。
  // 按 charName 匹配现角色补 charId，签名去重防止重复入库。返回找回的条数。
  const recoverFanwaiFromCards = async (): Promise<number> => {
      try {
          const cards = await DB.findFanwaiCardsInMessages();
          if (!cards.length) return 0;
          const sig = (s: FanwaiStory) => `${s.charName || ''}|${(s.title || s.content).slice(0, 40)}|${(s.content || '').slice(0, 80)}`;
          const existingIds = new Set(fanwaiStories.map(s => s.id));
          const existingSigs = new Set(fanwaiStories.map(sig));
          const missing = cards.filter(s => !existingIds.has(s.id) && !existingSigs.has(sig(s)));
          if (!missing.length) return 0;
          let ok = 0;
          for (const s of missing) {
              const char = characters.find(c => c.name === s.charName);
              const fixed: FanwaiStory = { ...s, charId: char?.id || s.charId || '' };
              try {
                  await DB.saveFanwaiStory(fixed);
                  ok++;
              } catch { /* 单条写入失败继续下一份 */ }
          }
          if (ok > 0) {
              const charIdOf = (s: FanwaiStory) => characters.find(c => c.name === s.charName)?.id || s.charId || '';
              setFanwaiStories(prev => {
                  const have = new Set(prev.map(x => x.id));
                  const add = missing.filter(s => !have.has(s.id)).map(s => ({ ...s, charId: charIdOf(s) }));
                  return [...add, ...prev].sort((a, b) => b.createdAt - a.createdAt);
              });
          }
          return ok;
      } catch (e) {
          console.error('[OS] recoverFanwaiFromCards failed:', e);
          return 0;
      }
  };


  // --- APPEARANCE PRESETS ---
  const saveAppearancePreset = async (name: string, themeOverride?: OSTheme) => {
      // theme.wallpaper 在内存里是 blob: objectURL（会话临时），不能存进预设。
      // 换成 assets 'wallpaper' 里的持久指针（blobref 令牌 / http / 渐变）。
      const presetTheme: OSTheme = { ...(themeOverride || theme) };
      if (presetTheme.wallpaper && presetTheme.wallpaper.startsWith('blob:')) {
          presetTheme.wallpaper = (await DB.getAsset('wallpaper')) || '';
      }
      if (presetTheme.lockWallpaper?.startsWith('blob:')) {
          presetTheme.lockWallpaper = (await DB.getAsset('lock_wallpaper')) || undefined;
      }
      const preset: AppearancePreset = {
          id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          createdAt: Date.now(),
          theme: presetTheme,
          customIcons: Object.keys(customIcons).length > 0 ? { ...customIcons } : undefined,
          chatThemes: customThemes.length > 0 ? [...customThemes] : undefined,
      };
      setAppearancePresets(prev => [preset, ...prev]);
      await DB.saveAsset(`appearance_preset_${preset.id}`, JSON.stringify(preset));
      addToast(`外观预设「${name}」已保存`, 'success');
  };

  const applyAppearancePreset = async (id: string) => {
      const preset = appearancePresets.find(p => p.id === id);
      if (!preset) return;
      // Strip banned legacy widget data from preset before applying — old beautification packs
      // may still carry launcherWidgetImage / bl / br, and they must never reach the UI.
      const sanitizedPresetTheme: any = { ...preset.theme, launcherWidgetImage: undefined };
      if (sanitizedPresetTheme.launcherWidgets) {
          const w = { ...sanitizedPresetTheme.launcherWidgets } as Record<string, string>;
          delete w['bl'];
          delete w['br'];
          sanitizedPresetTheme.launcherWidgets = Object.keys(w).length > 0 ? w : undefined;
      }
      // 壁纸改存 Blob：把预设里的指针（blobref 令牌 / 旧 data:）落库并解析成 objectURL 再进 state。
      if (sanitizedPresetTheme.wallpaper !== undefined && typeof sanitizedPresetTheme.wallpaper === 'string') {
          const legacyWallpaper = isLegacyDefaultWallpaper(sanitizedPresetTheme.wallpaper);
          const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(
              sanitizedPresetTheme.wallpaper,
              sanitizedPresetTheme.desktopVariant,
          );
          sanitizedPresetTheme.wallpaper = await resolveWallpaperStoredValue(sanitizedPresetTheme.wallpaper, preserveNostalgia);
          if (legacyWallpaper && !preserveNostalgia) {
              Object.assign(sanitizedPresetTheme, migrateLegacyDefaultPalette(sanitizedPresetTheme));
          }
      }
      if ('lockWallpaper' in sanitizedPresetTheme) {
          sanitizedPresetTheme.lockWallpaper = await resolveLockWallpaperStoredValue(sanitizedPresetTheme.lockWallpaper);
      }
      // Apply theme
      setTheme(sanitizedPresetTheme);
      // 写 LS 前必须剥 data URI / blob: objectURL，否则 base64 壁纸撑爆 quota、blob: 重启即失效
      const lsTheme: any = { ...sanitizedPresetTheme };
      if (lsTheme.wallpaper && typeof lsTheme.wallpaper === 'string' && (lsTheme.wallpaper.startsWith('data:') || lsTheme.wallpaper.startsWith('blob:'))) lsTheme.wallpaper = '';
      if (lsTheme.lockWallpaper && typeof lsTheme.lockWallpaper === 'string' && (lsTheme.lockWallpaper.startsWith('data:') || lsTheme.lockWallpaper.startsWith('blob:'))) lsTheme.lockWallpaper = undefined;
      lsTheme.launcherWidgetImage = undefined;
      if (lsTheme.launcherWidgets) {
          const cleanWidgets: Record<string, string> = {};
          for (const [k, v] of Object.entries(lsTheme.launcherWidgets as Record<string, string>)) {
              if (k === 'bl' || k === 'br') continue;
              cleanWidgets[k] = (v && v.startsWith('data:')) ? '' : v;
          }
          lsTheme.launcherWidgets = cleanWidgets;
      }
      if (lsTheme.desktopDecorations) {
          lsTheme.desktopDecorations = lsTheme.desktopDecorations.map((d: any) => ({
              ...d,
              content: (d.content && typeof d.content === 'string' && d.content.startsWith('data:') && d.type === 'image') ? '' : d.content,
          }));
      }
      if (lsTheme.customFont && typeof lsTheme.customFont === 'string' && lsTheme.customFont.startsWith('data:')) lsTheme.customFont = '';
      try {
          localStorage.setItem('os_theme', JSON.stringify(lsTheme));
      } catch (e) {
          // 静默跳过 = 预设这次看着已应用、下次启动却回初始主题。必须提示。
          console.warn('[applyAppearancePreset] localStorage 写入失败，已跳过', e);
          addToast('主题没能保存到本地（存储空间可能已满），重启后可能会还原', 'error');
      }
      applyCustomFont(preset.theme.customFont);
      // Apply custom icons if present
      if (preset.customIcons) {
          const persistedIcons: Record<string, string> = {};
          for (const [appId, iconUrl] of Object.entries(preset.customIcons)) {
              const stored = iconUrl.startsWith('data:') ? await migrateDataUrlToRef(iconUrl) : iconUrl;
              persistedIcons[appId] = stored;
              await DB.saveAsset(`icon_${appId}`, stored);
          }
          setCustomIcons(persistedIcons);
      }
      // Apply chat themes if present
      if (preset.chatThemes) {
          for (const ct of preset.chatThemes) {
              await DB.saveTheme(ct);
          }
          setCustomThemes(prev => {
              const merged = [...prev];
              for (const ct of preset.chatThemes!) {
                  const idx = merged.findIndex(t => t.id === ct.id);
                  if (idx >= 0) merged[idx] = ct;
                  else merged.push(ct);
              }
              return merged;
          });
      }
      // 壁纸指针已在上面 resolveWallpaperStoredValue 里落库（令牌→assets），此处不再重复写。
      if (preset.theme.desktopDecorations) {
          for (const d of preset.theme.desktopDecorations) {
              if (d.type === 'image' && d.content) {
                  await DB.saveAsset(`deco_${d.id}`, d.content);
              }
          }
      }
      addToast(`已应用预设「${preset.name}」`, 'success');
  };

  const deleteAppearancePreset = async (id: string) => {
      setAppearancePresets(prev => prev.filter(p => p.id !== id));
      await DB.deleteAsset(`appearance_preset_${id}`);
      addToast('预设已删除', 'info');
  };

  // 一键还原外观：把主题、图标、壁纸、小组件、装饰、字体全部回到出厂状态。
  // 用户在不同版本/不同备份之间反复导入时，customIcons 与 IndexedDB 里的 widget_/deco_/icon_
  // 残留经常导致图标错乱，这里直接整体清空再写回 default。
  // 已保存的外观预设不动，用户随时还能切回去。
  const resetAppearance = async () => {
      try {
          await resolveLockWallpaperStoredValue(undefined);
          setTheme(defaultTheme);
          applyCustomFont(undefined);

          const iconAppIds = Object.keys(customIcons);
          setCustomIcons({});
          for (const appId of iconAppIds) {
              await DB.deleteAsset(`icon_${appId}`);
          }

          const allAssets = await DB.getAllAssets();
          for (const asset of allAssets) {
              const id = asset.id;
              if (
                  id === 'wallpaper' ||
                  id === 'lock_wallpaper' ||
                  id === 'launcherWidgetImage' ||
                  id === 'custom_font_data' ||
                  id.startsWith('widget_') ||
                  id.startsWith('deco_') ||
                  id.startsWith('icon_')
              ) {
                  await DB.deleteAsset(id);
              }
          }

          try {
              localStorage.setItem('os_theme', JSON.stringify(defaultTheme));
          } catch (e) {
              console.warn('[resetAppearance] localStorage 写入失败', e);
          }

          addToast('外观已还原为初始状态', 'success');
      } catch (e: any) {
          addToast(e?.message || '还原失败', 'error');
      }
  };

  const renameAppearancePreset = async (id: string, name: string) => {
      setAppearancePresets(prev => prev.map(p => {
          if (p.id !== id) return p;
          const updated = { ...p, name };
          DB.saveAsset(`appearance_preset_${id}`, JSON.stringify(updated));
          return updated;
      }));
      addToast('预设已重命名', 'success');
  };

  const exportAppearancePreset = async (id: string): Promise<Blob> => {
      const preset = appearancePresets.find(p => p.id === id);
      if (!preset) throw new Error('预设不存在');
      // 预设里的壁纸可能是 blobref 令牌（本机 blob_assets），导出到别的设备会失效——
      // 先深拷贝再把令牌解析回 data:image，保证导出文件自包含可移植。
      const exportPreset = deepCloneForExport(preset);
      await resolveBlobRefsDeep(exportPreset);
      // 保留原始壁纸画质，把整个预设 JSON 塞进 zip 包压体积
      const data = JSON.stringify({ type: 'sully_appearance_preset', version: 1, ...exportPreset }, null, 2);
      const JSZip = await loadJSZip();
      const zip = new JSZip();
      (zip as any).file('preset.json', data);
      return (zip as any).generateAsync(
          { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 } },
      );
  };

  const importAppearancePreset = async (file: File): Promise<void> => {
      // 兼容两种格式：新版 .zip（内含 preset.json）/ 旧版 .json 明文
      let raw: any;
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      const isZip = head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07);
      if (isZip) {
          const JSZip = await loadJSZip();
          const zip = await JSZip.loadAsync(file);
          const entry = zip.file('preset.json') || Object.values((zip as any).files || {}).find((f: any) => !f.dir && /\.json$/i.test(f.name));
          if (!entry) throw new Error('压缩包内未找到 preset.json');
          const text = await (entry as any).async('string');
          raw = JSON.parse(text);
      } else {
          const text = await file.text();
          raw = JSON.parse(text);
      }
      if (raw.type !== 'sully_appearance_preset') throw new Error('无效的外观预设文件');
      const preset = await migrateAppearancePresetBlobRefs({
          id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: raw.name || '导入的预设',
          createdAt: Date.now(),
          theme: raw.theme,
          customIcons: raw.customIcons,
          chatThemes: raw.chatThemes,
          chatLayout: raw.chatLayout,
      } as AppearancePreset);
      setAppearancePresets(prev => [preset, ...prev]);
      await DB.saveAsset(`appearance_preset_${preset.id}`, JSON.stringify(preset));
      addToast(`已导入预设「${preset.name}」`, 'success');
  };

  // --- MODIFIED EXPORT SYSTEM WITH SEPARATED ASSETS ZIP ---
  const exportSystem = async (mode: 'text_only' | 'media_only' | 'full'): Promise<Blob> => {
      try {
          setSysOperation({ status: 'processing', message: '正在初始化打包引擎...', progress: 0 });
          
          const JSZip = await loadJSZip();
          const zip = new JSZip();
          const assetsFolder = zip.folder("assets");
          let assetCount = 0;
          let malformedImageCount = 0;
          const malformedImageDiagnostics: MalformedBackupImageDiagnostic[] = [];
          const maxMalformedImageDiagnostics = 100;

          // Dedup table — same base64 payload reused across stores (角色头像在
          // 多个 chat / handbook / room 里被嵌入) gets stored exactly once. Key
          // is the base64 string itself, value is the assets/* path. For a
          // heavy user with 50 chats sharing a 200KB avatar this trims ~10MB.
          const assetDedupMap = new Map<string, string>();

          // v3 blob 旁路：blobref 令牌原样进 JSON，这里从每段真正落包的 JSON 文本里收集
          // 令牌（backupFormat 的 onSerialized 钩子），打包收尾把对应 Blob 直写 blobs/*。
          // 从落包文本收集 = 没有「哪些 store 要处理」的名单可漏，嵌套 JSON 字符串里的
          // 令牌（如 assets 表的 appearance_preset_*）也逐字可见。text_only 令牌已剥空，不收。
          const referencedBlobTokens = new Set<string>();
          const collectSerialized = mode === 'text_only'
              ? undefined
              : (s: string) => collectBlobRefs(s, referencedBlobTokens);

          const stripBase64 = stripBackupImages;

          // 把一条 data:image base64 落进 ZIP 的 assets/ 文件夹，返回它的 assets/* 路径。
          // 同一份 base64 全局只存一份（assetDedupMap 按完整 base64 去重）。无法识别但
          // 不一定损坏的 data url 原样保留；确认损坏的正文只在导出副本里置空。
          const resolveImage = (value: string, location: string): string => {
              try {
                  const cached = assetDedupMap.get(value);
                  if (cached) return cached;
                  const parsed = parseImageDataUrlForBackup(value);
                  if (!parsed.ok) {
                      // SVG、带额外 MIME 参数等本来就不走 assets/* 的 data URL 沿用旧行为，
                      // 原样留在 JSON，也不把它误报成「损坏图片」。
                      if (parsed.reason === 'unsupported-header') return value;
                      malformedImageCount++;
                      if (malformedImageDiagnostics.length < maxMalformedImageDiagnostics) {
                          malformedImageDiagnostics.push({
                              location,
                              reason: parsed.reason,
                              originalLength: value.length,
                          });
                      }
                      // 坏 Base64 已无法还原；不把正文写进 assets 或备份 JSON，避免恢复后继续
                      // 传播脏数据。这里只修改 IDB 结构化克隆/运行态深拷贝，不会改用户本地库。
                      console.warn(`[Backup] 损坏图片已从导出副本跳过: ${location} (${parsed.reason}, ${value.length} chars)`);
                      return '';
                  }
                  const filename = `asset_${Date.now()}_${assetCount++}.${parsed.extension}`;
                  // JPEG/PNG/WebP/GIF 本身已压缩，再跑 DEFLATE 只会浪费手机 CPU；直接存储。
                  assetsFolder?.file(filename, parsed.base64, { base64: true, compression: 'STORE' });
                  const path = `assets/${filename}`;
                  assetDedupMap.set(value, path);
                  return path;
              } catch (e) {
                  console.warn("Failed to process asset", e);
                  return value;
              }
          };

          // Extract Images to ZIP (in-place) - Used for Media/Theme Mode.
          // 原地把 base64 换成 assets/* 路径，不再另建一棵对象树，导出大 store 时峰值内存更省。
          // 传进来的必须是独立副本：store 数据是 IDB 结构化克隆副本（安全）；theme /
          // customIcons / appearancePresets 引用了运行态 state，已在上面 backupData 里深拷贝。
          const processObject = (obj: any, source = 'backupData'): any => {
              const safeRecordId = (value: unknown): string | null => {
                  if (typeof value !== 'string' && typeof value !== 'number') return null;
                  return String(value).replace(/[\r\n]/g, ' ').slice(0, 80);
              };
              const describeLocation = (path: BackupObjectPath): string => {
                  let label = source;
                  let pathStart = 0;
                  if (Array.isArray(obj) && typeof path[0] === 'number') {
                      const index = path[0];
                      const row = obj[index];
                      const id = row && typeof row === 'object'
                          ? safeRecordId((row as any).id ?? (row as any).uuid ?? (row as any).key)
                          : null;
                      label += `[${index}]${id ? `(id=${id})` : ''}`;
                      pathStart = 1;
                  } else if (obj && typeof obj === 'object' && !source.includes('(id=')) {
                      const id = safeRecordId((obj as any).id ?? (obj as any).uuid ?? (obj as any).key);
                      if (id) label += `(id=${id})`;
                  }
                  for (const segment of path.slice(pathStart)) {
                      label += typeof segment === 'number' ? `[${segment}]` : `.${segment}`;
                  }
                  return label;
              };
              extractImagesInPlace(obj, (dataUrl, path) => resolveImage(dataUrl, describeLocation(path)));
              return obj;
          };

          const isRedundantManagedAssetId = (id: string) => (
              id === 'wallpaper' ||
              id === 'launcherWidgetImage' ||
              id === 'custom_font_data' ||
              id === 'spark_social_profile' ||
              id === 'spark_user_bg' ||
              id === 'room_custom_assets_list' ||
              id.startsWith('widget_') ||
              id.startsWith('deco_') ||
              id.startsWith('icon_') ||
              id.startsWith('appearance_preset_') ||
              // 使用统计缓存：从聊天记录重算得出（utils/usageStats.ts），聊得多能到几百 KB~几 MB，
              // 备份不带它，导入后首次打开统计会自动重建。不删用户数据。
              id.startsWith('usage_stats_')
          );

          // 1. Define Stores to Process based on Mode
          let storesToProcess: string[] = [];
          const allStores = [
              // character_groups（角色分组定义）必须与 characters 同进退：
              // 角色身上的 groupId 指向这张表，漏导会让导入端全员回落「未分组」
              'characters', 'character_groups', 'messages', 'themes', 'emojis', 'emoji_categories', 'assets', 'gallery',
              'user_profile', 'diaries', 'tasks', 'anniversaries', 'room_todos',
              'room_notes', 'groups', 'journal_stickers', 'social_posts', 'courses', 'games', 'worldbooks', 'story_theaters', 'story_theater_presets', 'story_theater_masks',
              'bank_transactions', 'bank_data',
              'xhs_activities', 'xhs_stock',
              'quizzes', 'scheduled_messages',
              'handbook', 'trackers', 'tracker_entries', 'hotnews_snapshots',
              'memory_nodes', 'memory_vectors', 'memory_links', 'topic_boxes', 'anticipations', 'event_boxes',
              'room_plates', 'digest_reports',
              'daily_schedule', 'memory_batches',
              // 「彼方」虚拟世界各房间 store —— 早期导出清单漏了，导致备份不含房间数据
              // 剧院的 vr_scripts(投稿剧本) / vr_plays(角色演过的话剧) / vr_presets(写作风格预设)
              // 之前也漏在这份清单外，导出后这三类剧院数据全丢（导入端其实早已支持恢复）
              'vr_novels', 'vr_annotations', 'cc_custom_parts', 'vr_music', 'vr_guestbook', 'vr_letters', 'vr_settings',
              'vr_scripts', 'vr_plays', 'vr_presets',
              // 生活记录（档案 App：生理期/药盒/锻炼 + 药盒计划 + 设置；记账走 bank_transactions）
              // 导入端 importFullData 已支持恢复，这里必须同步登记，否则备份不含生活记录。
              'life_records', 'med_plans', 'life_record_settings',
              // DIY 贴纸工坊表情包（含 ownerCharId/global 专属语义）
              'custom_stickers',
              // 补漏：以下 store 此前导出白名单遗漏，导致备份不含这些数据（导入端已支持恢复）。
              // 番外收藏库内全文（此前只靠 localStorage 镜像 + 聊天卡片兜底）、黑话词典、情侣空间、
              // 帷境作品、约会照片 —— 都是用户真实数据，必须随备份走。
              'fanwai_stories', 'slang_dict', 'couple_spaces', 'wj_works', 'date_photos',
              // 像素家园素材（若还有数据一并带走；空表无害）
              'pixel_home_assets',
              // 酒馆试点（v78）：长文小说体会话与楼层，独立于主聊天
              'tavern_sessions', 'tavern_messages'
          ];

          if (mode === 'full') {
              storesToProcess = allStores; // Include everything
          } else if (mode === 'text_only') {
              storesToProcess = allStores.filter(s => s !== 'assets'); // Exclude raw assets store
          } else if (mode === 'media_only') {
              // media_only now includes themes/assets for complete media backup
              storesToProcess = ['gallery', 'emojis', 'emoji_categories', 'journal_stickers', 'user_profile', 'characters', 'messages', 'themes', 'assets', 'bank_data',
                  'daily_schedule', 'cc_custom_parts'];
          }

          // Fetch Social App & Room Assets (Optional, depends on mode)
          const sparkUserBg = await DB.getAsset('spark_user_bg');
          const sparkSocialProfile = await DB.getAsset('spark_social_profile');
          const roomCustomAssets = await DB.getAsset('room_custom_assets_list');

          // theme / customIcons / appearancePresets 直接引用运行态 React state。只有
          // media/full 会走 processObject 原地改，必须先深拷贝，否则会把正在用的系统主题改坏；
          // text_only 走 stripBase64（返回新树、不改原对象），直接用引用即可，省掉一次
          // 可能多达数 MB（壁纸 base64）的克隆。
          const cloneForInPlace = <T,>(v: T): T => (mode === 'text_only' ? v : deepCloneForExport(v));

          const backupData: Partial<FullBackupData> = {
              timestamp: Date.now(),
              version: 3,
              apiConfig: (mode === 'text_only' || mode === 'full') ? apiConfig : undefined,
              apiPresets: (mode === 'text_only' || mode === 'full') ? apiPresets : undefined,
              availableModels: (mode === 'text_only' || mode === 'full') ? availableModels : undefined,
              realtimeConfig: (mode === 'text_only' || mode === 'full') ? realtimeConfig : undefined,
              memoryPalaceConfig: (mode === 'text_only' || mode === 'full') ? memoryPalaceConfig : undefined,
              theme: cloneForInPlace(theme), // Include theme in all modes (text/media)
              customIcons: (mode === 'text_only' || mode === 'media_only' || mode === 'full')
                  ? cloneForInPlace(customIcons)
                  : undefined,
              appearancePresets: (mode === 'text_only' || mode === 'media_only' || mode === 'full')
                  ? cloneForInPlace(appearancePresets)
                  : undefined,
              
              socialAppData: (mode === 'text_only' || mode === 'media_only' || mode === 'full') ? {
                  charHandles: JSON.parse(localStorage.getItem('spark_char_handles') || '{}'),
                  userProfile: sparkSocialProfile ? JSON.parse(sparkSocialProfile) : undefined,
                  userId: localStorage.getItem('spark_user_id') || undefined,
                  userBg: sparkUserBg || undefined
              } : undefined,
              
              roomCustomAssets: (mode === 'text_only' || mode === 'media_only' || mode === 'full') ? (roomCustomAssets ? JSON.parse(roomCustomAssets) : []) : undefined,
              mediaAssets: [], // Initialize mediaAssets array

              // Study Room settings (localStorage)
              studyApiConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('study_api_config'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              studyTutorPresets: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('study_tutor_presets'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,

              // 云端配置
              cloudBackupConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('os_cloud_backup_config'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              remoteVectorConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('os_remote_vector_config'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,

              // Instant Push
              instantPushConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('instant_push_config_v1'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              pushVapid: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('push_vapid_v1'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,


              // Memory Palace 水位线
              memoryPalaceHighWaterMarks: (mode === 'text_only' || mode === 'full') ? (() => {
                  const hwm: Record<string, number> = {};
                  for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (key?.startsWith('mp_lastMsgId_')) {
                          const charId = key.replace('mp_lastMsgId_', '');
                          hwm[charId] = parseInt(localStorage.getItem(key) || '0', 10);
                      }
                  }
                  return Object.keys(hwm).length > 0 ? hwm : undefined;
              })() : undefined,

              // Memory Palace 每角色的 UI 标记（人格检测已跑过、首次归档 banner 已看过等）
              // 丢了会导致重弹一次人格确认 / 首次 banner，体验噪声但不丢数据，仍然应该备份
              memoryPalaceFlags: (mode === 'text_only' || mode === 'full') ? (() => {
                  const flags: Record<string, string> = {};
                  for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (!key) continue;
                      if (key.startsWith('mp_personality_tried_')
                          || key.startsWith('mp_first_archive_notice_')) {
                          flags[key] = localStorage.getItem(key) || '';
                      }
                  }
                  return Object.keys(flags).length > 0 ? flags : undefined;
              })() : undefined,

              // Chat 翻译 / 归档 / 润色相关设置
              chatTranslateSourceLang: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('chat_translate_source_lang') || undefined) : undefined,
              chatTranslateTargetLang: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('chat_translate_lang') || undefined) : undefined,
              chatTranslateEnabledByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, boolean> = {};
                  for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (!key || !key.startsWith('chat_translate_enabled_')) continue;
                      const charId = key.replace('chat_translate_enabled_', '');
                      map[charId] = localStorage.getItem(key) === 'true';
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatTranslateSourceLangByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, string> = {};
                  for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (!key || !key.startsWith('chat_translate_source_lang_')) continue;
                      const charId = key.replace('chat_translate_source_lang_', '');
                      const value = localStorage.getItem(key);
                      if (charId && value) map[charId] = value;
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatTranslateTargetLangByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, string> = {};
                  for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (!key || !key.startsWith('chat_translate_lang_')) continue;
                      const charId = key.replace('chat_translate_lang_', '');
                      const value = localStorage.getItem(key);
                      if (charId && value) map[charId] = value;
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatArchivePrompts: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('chat_archive_prompts'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              chatActiveArchivePromptId: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('chat_active_archive_prompt_id') || undefined) : undefined,
              characterRefinePrompts: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('character_refine_prompts'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              characterActiveRefinePromptId: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('character_active_refine_prompt_id') || undefined) : undefined,

              // UI / 偏好
              scheduleAppTheme: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('schedule_app_theme') || undefined) : undefined,
              handbookLifestreamDepth: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('handbook_lifestream_depth') || undefined) : undefined,
              groupchatContextLimit: (mode === 'text_only' || mode === 'full') ? (() => { const v = localStorage.getItem('groupchat_context_limit'); const n = v ? parseInt(v, 10) : NaN; return Number.isFinite(n) ? n : undefined; })() : undefined,
              browserConfig: (mode === 'text_only' || mode === 'full') ? (() => {
                  const braveKey = localStorage.getItem('browser_brave_key') || undefined;
                  const useReal = localStorage.getItem('browser_use_real_search');
                  const useRealSearch = useReal === null ? undefined : useReal === 'true';
                  if (!braveKey && useRealSearch === undefined) return undefined;
                  return { braveKey, useRealSearch };
              })() : undefined,
              bm25Mode: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('bm25_mode') || undefined) : undefined,
              lastActiveCharId: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('os_last_active_char_id') || undefined) : undefined,
              eventNotifFlags: (mode === 'text_only' || mode === 'full') ? (() => {
                  const flags: Record<string, string> = {};
                  for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (!key) continue;
                      if (key.startsWith('sullyos_')) {
                          flags[key] = localStorage.getItem(key) || '';
                      }
                  }
                  return Object.keys(flags).length > 0 ? flags : undefined;
              })() : undefined,

              // 本机 localStorage 配置（导入端 importFullData 已支持恢复，之前导出漏发导致丢失）
              //  · 瑞幸 / 麦当劳 MCP 的点单 token + 启用状态（用户说的「那个码」）
              //  · 邮局身份、家园全局 API + 文风收藏
              vrPostOffice: (mode === 'text_only' || mode === 'full') ? exportPostOfficeLocal() : undefined,
              vrSignal: (mode === 'text_only' || mode === 'full') ? exportSignalLocal() : undefined, // 信号坠落处：句子归属「你·角色」+ 反复用清单
              luckinLocal: (mode === 'text_only' || mode === 'full') ? exportLuckinLocal() : undefined,
              mcdLocal: (mode === 'text_only' || mode === 'full') ? exportMcdLocal() : undefined,
              mcpLocal: (mode === 'text_only' || mode === 'full') ? exportMcpLocal() : undefined,
              collectionHallLocal: (mode === 'text_only' || mode === 'full') ? exportCollectionHallLocal() : undefined,

              // 梦境盲盒收藏册（账号级 localStorage，不挂在角色上，需单独随备份带走）
              dreamCollection: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('os_dream_collection'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,

              // 桌面电子宠物主题的主色调偏好（账号级 localStorage）。room_card 涓流卡片本身
              // 是普通消息、随 messages store 一起导出，这里只补带走这个纯外观偏好。
              gotchiAccentHue: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('tama_accent_hue'); return s !== null ? s : undefined; } catch { return undefined; } })() : undefined,
          };

          // 桌面皮肤偏好（电子宠物/手游风的界面配色 + 看板 banner）——异步（看板图令牌需解析为
          // data URL 才能跨设备），所以在对象字面量外单独 await。text_only 只带配色偏好、跳过看板大图。
          backupData.desktopSkinLocal = await exportDesktopSkinLocal(mode !== 'text_only');

          // 协同工作是可拆卸的独立 IndexedDB，不在主 DB store 清单里，必须单独打包。
          // text_only 带窗口/消息/分类/API 设置但不带文件字节；media_only 只带文件字节；
          // full 两者都带。文件原始 Blob 直写 ZIP，避免 base64 放大和重复保存。
          const { CollaborationStore } = await import('../features/collaboration/store');
          const includeCollaborationText = mode !== 'media_only';
          const includeCollaborationAssets = mode !== 'text_only';
          const collaborationBackup = await CollaborationStore.exportBackup(
              includeCollaborationAssets,
              includeCollaborationText,
          );
          backupData.collaborationBackupVersion = 1;
          backupData.collaborationBackupMode = mode;
          if (includeCollaborationText) {
              backupData.collaborationSessions = collaborationBackup.sessions || [];
              backupData.collaborationMessages = collaborationBackup.messages || [];
              backupData.collaborationCategories = collaborationBackup.categories || [];
              backupData.collaborationSettings = collaborationBackup.settings;
          }
          if (includeCollaborationAssets) {
              backupData.collaborationAssetIndex = [];
              const collaborationAssets = collaborationBackup.assets || [];
              for (let index = 0; index < collaborationAssets.length; index++) {
                  const asset = collaborationAssets[index];
                  const safeId = asset.id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || `asset-${index}`;
                  const path = `collaboration/assets/${String(index).padStart(5, '0')}-${safeId}.bin`;
                  zip.file(path, new Uint8Array(await asset.blob.arrayBuffer()), { compression: 'STORE' });
                  backupData.collaborationAssetIndex.push({
                      id: asset.id,
                      path,
                      mimeType: asset.blob.type || 'application/octet-stream',
                      size: asset.blob.size,
                      createdAt: asset.createdAt,
                  });
                  if (index % 10 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
              }
          }

          const totalSteps = storesToProcess.length + 3;
          let currentStep = 0;

          // Pre-process specialized image fields (Social App, Theme)。processObject 是
          // 原地改，所以这里按语句调用、不接返回值，读起来就是「就地处理这个对象」。
          if (mode !== 'text_only') {
              // 壁纸 / 小屋自定义素材 / 外观预设里的 blobref 令牌原样进包（二进制走 blobs/*
              // 旁路，onSerialized 收集，无需在这里逐字段解析回 data:）。theme.wallpaper
              // 内存里是 blob: objectURL（会话临时，恢复端认不得），这里换回持久化指针
              // （blobref 令牌 / 旧 data: / http）。旧 data: 值仍走下面 processObject 的
              // data:→assets/* 抽取管线。
              if (backupData.theme) {
                  const wp = (backupData.theme as any).wallpaper;
                  if (typeof wp === 'string' && wp.startsWith('blob:')) {
                      const ptr = await DB.getAsset('wallpaper'); // blobref 令牌 / 旧 data: / http
                      (backupData.theme as any).wallpaper = ptr || '';
                  }
                  const lockWp = (backupData.theme as any).lockWallpaper;
                  if (typeof lockWp === 'string' && lockWp.startsWith('blob:')) {
                      const ptr = await DB.getAsset('lock_wallpaper');
                      (backupData.theme as any).lockWallpaper = ptr || undefined;
                  }
              }
              if (backupData.socialAppData?.userProfile) processObject(backupData.socialAppData.userProfile, 'socialAppData.userProfile');
              if (backupData.socialAppData?.userBg) processObject(backupData.socialAppData.userBg, 'socialAppData.userBg');
              if (backupData.roomCustomAssets) processObject(backupData.roomCustomAssets, 'roomCustomAssets');
              if (backupData.theme) processObject(backupData.theme, 'theme');
              if (backupData.customIcons) processObject(backupData.customIcons, 'customIcons');
              if (backupData.appearancePresets) processObject(backupData.appearancePresets, 'appearancePresets');
          } else {
              // Strip images for text only
              if (backupData.socialAppData?.userProfile) backupData.socialAppData.userProfile = stripBase64(backupData.socialAppData.userProfile);
              if (backupData.socialAppData?.userBg) backupData.socialAppData.userBg = stripBase64(backupData.socialAppData.userBg);
              if (backupData.roomCustomAssets) backupData.roomCustomAssets = stripBase64(backupData.roomCustomAssets);
              if (backupData.customIcons) backupData.customIcons = stripBase64(backupData.customIcons);
              if (backupData.appearancePresets) backupData.appearancePresets = stripBase64(backupData.appearancePresets);
              if (backupData.theme) {
                  // Save preset decoration content before stripping (SVGs start with data:image and would be stripped)
                  const savedPresetDecos = backupData.theme.desktopDecorations
                      ?.filter(d => d.type === 'preset')
                      .map(d => ({ id: d.id, content: d.content }));
                  const strippedTheme = stripBase64(backupData.theme) as OSTheme;
                  // text_only 不带图片：内存里的壁纸是 blob: objectURL（会话临时，恢复端认不得），
                  // blobref 令牌 stripBase64 已清空——这里补清 blob: 避免导出一个死链接壁纸。
                  if (strippedTheme.wallpaper && strippedTheme.wallpaper.startsWith('blob:')) strippedTheme.wallpaper = '';
                  backupData.theme = strippedTheme;
                  // Restore preset SVGs and remove image decorations (they have no data in text mode)
                  if (strippedTheme.desktopDecorations && savedPresetDecos) {
                      strippedTheme.desktopDecorations = strippedTheme.desktopDecorations
                          .map(d => {
                              const saved = savedPresetDecos.find(p => p.id === d.id);
                              return saved ? { ...d, content: saved.content } : d;
                          })
                          .filter(d => d.content && d.content !== '');
                  }
              }
          }

          // Stores that never contain base64 image data — skip recursive traversal
          const noImageStores = new Set([
              'memory_nodes', 'memory_vectors', 'memory_links', 'topic_boxes', 'anticipations', 'event_boxes',
              'room_plates', 'digest_reports',
              'bank_transactions', 'scheduled_messages', 'memory_batches', 'hotnews_snapshots',
              'character_groups',
              'story_theaters', 'story_theater_presets',
              'life_records', 'med_plans', 'life_record_settings'
          ]);

          // Chunked processObject for large arrays — yields to main thread every 200 items
          const processArrayChunked = async (arr: any[], fn: (item: any, index: number) => any, chunkSize = 200): Promise<any[]> => {
              if (arr.length <= chunkSize) return arr.map(fn);
              const result: any[] = [];
              for (let i = 0; i < arr.length; i += chunkSize) {
                  const chunk = arr.slice(i, i + chunkSize).map((item, offset) => fn(item, i + offset));
                  result.push(...chunk);
                  if (i + chunkSize < arr.length) {
                      await new Promise(r => setTimeout(r, 0));
                  }
              }
              return result;
          };

          // 纯文字备份的低内存路径：store 通过单事务 IDB 游标逐条读取，剥图后立即序列化进 ZIP 分片，
          // 不再 getAll 整表驻留。gallery/messages 中即使有大量 base64 图片，峰值也只是一条记录。
          const textOnlyFieldByStore: Record<string, string> = {
              characters: 'characters',
              character_groups: 'characterGroups',
              messages: 'messages',
              themes: 'customThemes',
              emojis: 'savedEmojis',
              emoji_categories: 'emojiCategories',
              gallery: 'galleryImages',
              diaries: 'diaries',
              tasks: 'tasks',
              anniversaries: 'anniversaries',
              room_todos: 'roomTodos',
              room_notes: 'roomNotes',
              groups: 'groups',
              journal_stickers: 'savedJournalStickers',
              social_posts: 'socialPosts',
              courses: 'courses',
              games: 'games',
              worldbooks: 'worldbooks',
              story_theaters: 'storyTheaters',
              story_theater_presets: 'storyTheaterPresets',
              story_theater_masks: 'storyTheaterMasks',
              bank_transactions: 'bankTransactions',
              xhs_activities: 'xhsActivities',
              xhs_stock: 'xhsStockImages',
              quizzes: 'quizSessions',
              scheduled_messages: 'scheduledMessages',
              handbook: 'handbooks',
              trackers: 'trackers',
              tracker_entries: 'trackerEntries',
              hotnews_snapshots: 'hotNewsSnapshots',
              memory_nodes: 'memoryNodes',
              memory_links: 'memoryLinks',
              topic_boxes: 'topicBoxes',
              anticipations: 'anticipations',
              event_boxes: 'eventBoxes',
              room_plates: 'roomPlates',
              digest_reports: 'digestReports',
              daily_schedule: 'dailySchedules',
              memory_batches: 'memoryBatches',
              vr_novels: 'vrNovels',
              vr_annotations: 'vrAnnotations',
              cc_custom_parts: 'customCreatorParts',
              vr_letters: 'vrLetters',
              vr_settings: 'vrSettings',
              vr_scripts: 'vrScripts',
              vr_plays: 'vrStagedPlays',
              vr_presets: 'vrPresets',
              life_records: 'lifeRecords',
              med_plans: 'medPlans',
              life_record_settings: 'lifeRecordSettings',
              custom_stickers: 'customStickers',
              // 补漏 store 的纯文字备份字段映射
              fanwai_stories: 'fanwaiStories',
              slang_dict: 'slangDict',
              couple_spaces: 'coupleSpaces',
              wj_works: 'wjWorks',
              date_photos: 'datePhotos',
              pixel_home_assets: 'pixelHomeAssets',
              tavern_sessions: 'tavernSessions',
              tavern_messages: 'tavernMessages',
          };
          const prewrittenStores: BackupManifest['stores'] = {};
          const textOnlyShardLimits = {
              maxLen: 4 * 1024 * 1024,
              maxItems: 500,
              hardMaxLen: 256 * 1024 * 1024,
          };

          // 向量二进制旁路（#2）：memory_vectors 归一化拼成 bin + 索引（逻辑在 encodeVectorsForBackup，
          // 那边有 ensureFloat32 统一 Uint8Array / Float32Array / 遗留 number[] 三态），导出收尾交给
          // writeV2Backup 落进 zip——不进 backupData、不当普通数组分片，避开 number[] 进 JSON 的膨胀。
          let vectorPayload: ReturnType<typeof encodeVectorsForBackup> | undefined;

          for (const storeName of storesToProcess) {
              currentStep++;
              setSysOperation({
                  status: 'processing',
                  message: `正在打包: ${storeName} ...`,
                  progress: (currentStep / totalSteps) * 100
              });

              // 向量旁路（全模式流式）：4500+ 条记忆若仍是早期 number[] 存储，getAll 会先在 JS 堆里
              // 膨胀成数百 MB；两遍游标逐条扫描只常驻最终 Float32 紧凑 bin + 一个小批次。
              // 2026-12-20：此前仅 text_only 走流式，完整备份/media_only 走 getAll 全量拼 bin →
              // 向量一多就慢/卡/失败（用户实测）。现统一走流式；两版产出 {bin,index} 逐字节一致，
              // 备份格式/导入端零改动。encodeVectorsForBackupChunked 内置两遍数据变化校验，
              // 记忆宫殿写入期间会明确报错重试，不会产出错位损坏备份。
              if (storeName === 'memory_vectors') {
                  vectorPayload = await encodeVectorsForBackupChunked(async (onBatch) => {
                      await DB.streamRawStoreData(storeName, (item: any) => onBatch([item]));
                  });
                  await new Promise(resolve => setTimeout(resolve, 0));
                  continue;
              }

              // 纯文字模式的普通数组 store：逐条剥图后立刻写分片。这里 continue 后不会再把
              // processedData 挂到 backupData，因此已处理的整表不会一直留到最终压缩阶段。
              const textOnlyField = mode === 'text_only' ? textOnlyFieldByStore[storeName] : undefined;
              if (textOnlyField) {
                  const writer = createV2ArrayFieldWriter(
                      zip as unknown as ZipFileWriter,
                      textOnlyField,
                      {
                          limits: textOnlyShardLimits,
                          onYield: () => new Promise<void>(resolve => setTimeout(resolve, 0)),
                      },
                  );
                  await DB.streamRawStoreData(storeName, (item) => {
                      const processedItem = noImageStores.has(storeName) ? item : stripBase64(item);
                      writer.appendSync([processedItem]);
                  });
                  prewrittenStores[textOnlyField] = await writer.finish();
                  continue;
              }

              let rawData = await DB.getRawStoreData(storeName);
              let processedData: any;

              // blobref 令牌（characters 的小屋图 / sprites.chibi、cc_custom_parts 的
              // src/shadowSrc……）不在这里做任何处理：v3 令牌原样进 JSON，onSerialized
              // 统一收集、二进制随 blobs/* 旁路走，任何 store 的令牌都覆盖，没有名单可漏。

              // --- MODE SPECIFIC FILTERING ---

              if (storeName === 'assets' && Array.isArray(rawData)) {
                  rawData = rawData.filter((asset: { id?: string } | null | undefined) => {
                      if (!asset || typeof asset.id !== 'string') return true;
                      return !isRedundantManagedAssetId(asset.id);
                  });
              }

              // Fast path: stores with no image data skip expensive recursive traversal
              // （memory_vectors 已在上面走二进制旁路 continue 掉，这里只剩其它无图 store）
              if (noImageStores.has(storeName)) {
                  processedData = rawData;
              } else if (mode === 'text_only') {
                  processedData = Array.isArray(rawData) && rawData.length > 200
                      ? await processArrayChunked(rawData, stripBase64)
                      : stripBase64(rawData);
              } else {
                  // Media & Theme Mode: Extract Images
                  
                  if (storeName === 'messages' && mode === 'media_only') {
                      // Filter messages: Only keep image/emoji types
                      rawData = rawData.filter((m: Message) => m.type === 'image' || m.type === 'emoji');
                  }

                  if (storeName === 'characters' && mode === 'media_only') {
                      // Character Logic: Export ONLY visual assets to mediaAssets array
                      // Do not export the full character array to avoid overwriting text data on import
                      const mediaList = rawData.map((c: CharacterProfile, index: number) => {
                          const extracted = {
                              charId: c.id,
                              avatar: c.avatar,
                              sprites: c.sprites,
                              // Date app sprite data: skin sets carry alternate sprite maps,
                              // and customDateSprites/activeSkinSetId are required to wire them up.
                              dateSkinSets: c.dateSkinSets,
                              activeSkinSetId: c.activeSkinSetId,
                              customDateSprites: c.customDateSprites,
                              spriteConfig: c.spriteConfig,
                              roomItems: c.roomConfig?.items?.reduce((acc: any, item: any) => {
                                  // data:（旧值，下面 processObject 抽成 assets/*）和 blobref
                                  // 令牌（v3 原样进包，二进制走 blobs/*）都算媒体，都带走。
                                  if (item.image && (item.image.startsWith('data:') || isBlobRef(item.image))) {
                                      acc[item.id] = item.image;
                                  }
                                  return acc;
                              }, {}),
                              backgrounds: {
                                  chat: c.chatBackground,
                                  date: c.dateBackground,
                                  roomWall: c.roomConfig?.wallImage,
                                  roomFloor: c.roomConfig?.floorImage
                              }
                          };
                          return processObject(extracted, `characters[${index}](id=${String(c.id).slice(0, 80)})`);
                      });
                      backupData.mediaAssets = mediaList;
                      continue; // Skip standard assignment
                  }

                  processedData = Array.isArray(rawData) && rawData.length > 200
                      ? await processArrayChunked(rawData, (item, index) => {
                          const id = item && typeof item === 'object'
                              ? String(item.id ?? item.uuid ?? item.key ?? '').replace(/[\r\n]/g, ' ').slice(0, 80)
                              : '';
                          return processObject(item, `${storeName}[${index}]${id ? `(id=${id})` : ''}`);
                      })
                      : processObject(rawData, storeName);
              }

              // Assign to Backup Data
              switch(storeName) {
                  case 'characters': if(mode !== 'media_only') backupData.characters = processedData; break;
                  // 角色分组定义 —— 键名须与 importFullData 读取的字段（data.characterGroups）对齐
                  case 'character_groups': backupData.characterGroups = processedData; break;
                  case 'messages': backupData.messages = processedData; break;
                  case 'themes': backupData.customThemes = processedData; break;
                  case 'emojis': backupData.savedEmojis = processedData; break;
                  case 'emoji_categories': backupData.emojiCategories = processedData; break;
                  case 'assets': backupData.assets = processedData; break;
                  case 'gallery': backupData.galleryImages = processedData; break;
                  case 'user_profile': if (processedData[0]) backupData.userProfile = processedData[0]; break;
                  case 'diaries': backupData.diaries = processedData; break;
                  case 'tasks': backupData.tasks = processedData; break;
                  case 'anniversaries': backupData.anniversaries = processedData; break;
                  case 'room_todos': backupData.roomTodos = processedData; break;
                  case 'room_notes': backupData.roomNotes = processedData; break;
                  case 'groups': backupData.groups = processedData; break;
                  case 'journal_stickers': backupData.savedJournalStickers = processedData; break;
                  case 'social_posts': backupData.socialPosts = processedData; break;
                  case 'courses': backupData.courses = processedData; break;
                  case 'games': backupData.games = processedData; break;
                  case 'worldbooks': backupData.worldbooks = processedData; break;
                  case 'story_theaters': backupData.storyTheaters = processedData; break;
                  case 'story_theater_presets': backupData.storyTheaterPresets = processedData; break;
                  case 'story_theater_masks': backupData.storyTheaterMasks = processedData; break;
                  case 'bank_transactions': backupData.bankTransactions = processedData; break;
                  case 'bank_data': {
                      if (Array.isArray(processedData)) {
                          const mainState = processedData.find((d: any) => d.id === 'main_state');
                          const dollhouseRecord = processedData.find((d: any) => d.id === 'dollhouse_state');
                          backupData.bankState = mainState ? { ...mainState, id: undefined } : undefined;
                          backupData.bankDollhouse = dollhouseRecord?.data || undefined;
                      }
                      break;
                  }
                  case 'xhs_activities': backupData.xhsActivities = processedData; break;
                  case 'xhs_stock': backupData.xhsStockImages = processedData; break;
                  case 'quizzes': backupData.quizSessions = processedData; break;
                  case 'scheduled_messages': backupData.scheduledMessages = processedData; break;
                  case 'handbook': backupData.handbooks = processedData; break;
                  case 'trackers': backupData.trackers = processedData; break;
                  case 'tracker_entries': backupData.trackerEntries = processedData; break;
                  case 'life_records': backupData.lifeRecords = processedData; break;
                  case 'med_plans': backupData.medPlans = processedData; break;
                  case 'life_record_settings': backupData.lifeRecordSettings = processedData; break;
                  case 'custom_stickers': backupData.customStickers = processedData; break;
                  // 补漏 store
                  case 'fanwai_stories': backupData.fanwaiStories = processedData; break;
                  case 'slang_dict': backupData.slangDict = processedData; break;
                  case 'couple_spaces': backupData.coupleSpaces = processedData; break;
                  case 'wj_works': backupData.wjWorks = processedData; break;
                  case 'date_photos': backupData.datePhotos = processedData; break;
                  case 'pixel_home_assets': backupData.pixelHomeAssets = processedData; break;
                  case 'tavern_sessions': backupData.tavernSessions = processedData; break;
                  case 'tavern_messages': backupData.tavernMessages = processedData; break;
                  case 'hotnews_snapshots': backupData.hotNewsSnapshots = processedData; break;
                  case 'memory_nodes': backupData.memoryNodes = processedData; break;
                  // memory_vectors 走二进制旁路（上面已 continue），不在此 switch 落 backupData
                  case 'memory_links': backupData.memoryLinks = processedData; break;
                  case 'topic_boxes': backupData.topicBoxes = processedData; break;
                  case 'anticipations': backupData.anticipations = processedData; break;
                  case 'event_boxes': backupData.eventBoxes = processedData; break;
                  case 'room_plates': backupData.roomPlates = processedData; break;
                  case 'digest_reports': backupData.digestReports = processedData; break;
                  case 'daily_schedule': backupData.dailySchedules = processedData; break;
                  case 'memory_batches': backupData.memoryBatches = processedData; break;
                  // 「彼方」虚拟世界 —— 键名须与 importFullData 读取的字段对齐
                  case 'vr_novels': backupData.vrNovels = processedData; break;
                  case 'vr_annotations': backupData.vrAnnotations = processedData; break;
                  case 'cc_custom_parts': backupData.customCreatorParts = processedData; break;
                  case 'vr_letters': backupData.vrLetters = processedData; break;
                  case 'vr_settings': backupData.vrSettings = processedData; break;
                  case 'vr_scripts': backupData.vrScripts = processedData; break;
                  case 'vr_plays': backupData.vrStagedPlays = processedData; break;        // 角色演过的话剧
                  case 'vr_presets': backupData.vrPresets = processedData; break;
                  // 单例 store：导入端期望单个对象（取首条），非数组
                  case 'vr_music': backupData.vrMusicRoom = Array.isArray(processedData) ? (processedData[0] || undefined) : (processedData || undefined); break;
                  case 'vr_guestbook': backupData.vrGuestbook = Array.isArray(processedData) ? (processedData[0] || undefined) : (processedData || undefined); break;
              }

              await new Promise(resolve => setTimeout(resolve, 10));
          }

          // 进度条停在 70% 让用户看到接下来的"压缩中 X%"实际推进，而不是卡在 95% 干等。
          // text_only 用 level 6；媒体/全量仍用 level 9，具体见 generateAsync 配置。
          setSysOperation({ status: 'processing', message: '正在生成压缩包...', progress: 70 });

          // --- v2 分片序列化（替代老的单根 data.json）---
          // 不再把所有数据拼成一根 data.json：单根字符串逼近 ~512M 会确定性 RangeError。
          // 改成每个数组字段分片写进 stores/<field>.NNN.json、其余非数组字段进 metadata.json、
          // 收尾写 manifest.json 当导入契约。导入端按 manifest 把各片拼回与这里完全相同的 data
          // 对象，喂给原封不动的 importFullData——还原语义（clear-and-add / merge / 单例 /
          // media_only 补丁……）不在这里重写。详见 utils/backupFormat.ts。
          await writeV2Backup(
              zip as unknown as ZipFileWriter,
              backupData as Record<string, any>,
              {
                  mode,
                  createdAt: Date.now(),
                  assetCount,
                  vectors: vectorPayload,
                  prewrittenStores,
                  onYield: () => new Promise<void>(r => setTimeout(r, 0)),
                  onSerialized: collectSerialized,
              },
          );

          // v3 blob 旁路收尾：被引用令牌的 Blob 直写 blobs/<id>（原文件字节，全程不经
          // base64），附 blobs/index.json。图已丢的令牌跳过——死令牌留在 JSON 里，
          // 恢复端渲染为空，与 v2 置空串的用户可见结果等价。
          if (collectSerialized && referencedBlobTokens.size > 0) {
              setSysOperation({ status: 'processing', message: '正在打包图片二进制...', progress: 70 });
              const { missing } = await writeBlobsToZip(
                  zip as unknown as ZipFileWriter,
                  referencedBlobTokens,
                  getBlobForRef,
                  { onYield: () => new Promise<void>(r => setTimeout(r, 0)) },
              );
              if (missing.length > 0) {
                  console.warn(`备份时 ${missing.length} 个图片令牌已无对应数据，已跳过:`, missing);
              }
          }

          if (malformedImageCount > 0) {
              zip.file(
                  'diagnostics/malformed-images.json',
                  JSON.stringify(buildMalformedImageDiagnostics({
                      createdAt: new Date().toISOString(),
                      mode,
                      total: malformedImageCount,
                      items: malformedImageDiagnostics,
                  }), null, 2),
              );
          }

          // 进度提示：每 ~5% 更新一次（避免高频 React 重渲染），同时让进度
          // 条从 70% 平滑爬到 99%，用户能确切看到"在动"。
          let lastReportedPercent = -10;
          const content = await zip.generateAsync(
              {
                  type: "blob",
                  streamFiles: true,
                  compression: "DEFLATE",
                  // 纯文字备份优先手机稳定性；6 级体积差很小，但比 9 级明显省时省内存。
                  compressionOptions: { level: mode === 'text_only' ? 6 : 9 },
              },
              (metadata) => {
                  const p = metadata.percent;
                  if (p - lastReportedPercent >= 5 || p >= 99) {
                      lastReportedPercent = p;
                      setSysOperation({
                          status: 'processing',
                          message: `正在压缩备份数据 ${p.toFixed(0)}%...`,
                          progress: Math.min(99, 70 + Math.floor(p * 0.29)),
                      });
                  }
              }
          );

          setSysOperation({ status: 'idle', message: '', progress: 100 });
          // 备份成功 → 推进「该备份啦」提醒的计时（本地导出 / 云备份都走这里，一处覆盖两条路径）
          markBackupDone();
          if (malformedImageCount > 0) {
              console.warn(`[Backup] 备份已完成，已从导出副本跳过 ${malformedImageCount} 处损坏图片`, malformedImageDiagnostics);
              addToast(`备份已生成，已跳过 ${malformedImageCount} 处无法恢复的损坏图片；其他数据已正常保存`, 'info');
          }
          return content;

      } catch (e: any) {
          console.error("Export Failed", e);
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          throw new Error("导出失败: " + e.message);
      }
  };

  const importSystem = async (
      fileOrJson: File | string,
      opts: {
          /** 叠加导入：不清现有数据，只添加/更新包里的内容（单角色迁移包用） */
          merge?: boolean;
          /** 角色 id 冲突决策回调（merge 模式下撞 id 时调用）。未提供则沿用旧行为（覆盖同 id）。 */
          resolveIdConflict?: (conflicts: IdConflict[]) => Promise<IdConflictDecision>;
      } = {},
  ): Promise<void> => {
      const sourceName = typeof fileOrJson === 'string' ? 'json' : fileOrJson.name;
      const sourceSize = typeof fileOrJson === 'string'
          ? (typeof Blob !== 'undefined' ? new Blob([fileOrJson]).size : fileOrJson.length)
          : fileOrJson.size;
      const restoredAssetFiles = new Set<string>();
      let totalAssetFiles = 0;
      let lastProgress = 0;
      let lastCurrent = '解析备份文件';
      let lastCurrentFile: string | undefined;
      let lastCurrentFileSize: number | undefined;

      const buildImportMessage = (headline: string, update: ImportProgressUpdate = {}) => {
          const lines = [headline];
          const current = update.current ?? lastCurrent;
          const currentFile = update.currentFile ?? lastCurrentFile;
          const currentFileSize = update.currentFileSize ?? lastCurrentFileSize;
          if (current) lines.push(`当前部分：${current}`);
          if (typeof update.itemTotal === 'number' && update.itemTotal > 0) {
              lines.push(`条目：${update.itemDone || 0}/${update.itemTotal}`);
          }
          if (currentFile) {
              const sizeText = formatBytes(currentFileSize);
              lines.push(`当前文件：${currentFile}${sizeText ? ` · ${sizeText}` : ''}`);
          }
          if (sourceName !== 'json' && update.current === '解析备份文件') {
              const sizeText = formatBytes(sourceSize);
              lines.push(`备份：${sourceName}${sizeText ? ` · ${sizeText}` : ''}`);
          }
          return lines.join('\n');
      };

      const showImportProgress = (
          phase: string,
          headline: string,
          progress: number,
          update: ImportProgressUpdate = {}
      ) => {
          if (update.current !== undefined) lastCurrent = update.current;
          if (update.currentFile !== undefined) lastCurrentFile = update.currentFile;
          if (update.currentFileSize !== undefined) lastCurrentFileSize = update.currentFileSize;
          lastProgress = Math.max(lastProgress, Math.min(99, Math.max(0, progress)));
          markImportInProgress(phase, sourceName, {
              sourceSize,
              assetDone: restoredAssetFiles.size,
              assetTotal: totalAssetFiles || undefined,
              ...update,
          });
          setSysOperation({
              status: 'processing',
              message: buildImportMessage(headline, update),
              progress: lastProgress,
          });
      };

      const countZipAssetFiles = (zip: JSZipLike) => {
          const files = Object.values((zip as any).files || {}) as any[];
          return files.filter(file => file && !file.dir && typeof file.name === 'string' && file.name.startsWith('assets/')).length;
      };

      const estimateBase64Bytes = (base64: string) => {
          const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
          return Math.max(0, Math.floor(base64.length * 3 / 4) - padding);
      };

      showImportProgress('parsing', '正在解析备份文件...', 1, { current: '解析备份文件', sourceSize });
      try {
          let data: FullBackupData;
          let zip: JSZipLike | null = null;

          if (typeof fileOrJson === 'string') {
              data = JSON.parse(fileOrJson);
          } else {
              if (!fileOrJson.name.endsWith('.zip')) {
                  try {
                      const text = await fileOrJson.text();
                      data = JSON.parse(text);
                  } catch (e) {
                      throw new Error("无效的文件格式，请上传 .zip 或 .json");
                  }
              } else {
                  const JSZip = await loadJSZip();
                  const loadedZip = await JSZip.loadAsync(fileOrJson);
                  zip = loadedZip;
                  totalAssetFiles = countZipAssetFiles(loadedZip);
                  const manifestFile = loadedZip.file("manifest.json");
                  if (manifestFile) {
                      // v2：manifest 驱动的分片备份。assembleV2Backup 只读 zip、组装内存对象，
                      // 校验不过直接抛错——此时 importFullData 还没调，DB 一字未动。
                      let manifest: BackupManifest;
                      try {
                          manifest = JSON.parse(await manifestFile.async("string"));
                      } catch {
                          throw new Error("损坏的备份包：manifest.json 解析失败");
                      }
                      data = await assembleV2Backup(
                          loadedZip as unknown as ZipFileReader,
                          manifest,
                          {
                              onYield: () => new Promise<void>(r => setTimeout(r, 0)),
                              onShardProgress: (field, idx, total) => {
                                  showImportProgress('parsing', '正在解析备份分片...',
                                      5 + Math.floor((idx / Math.max(1, total)) * 25),
                                      { current: `分片 ${field}` });
                              },
                          },
                      ) as FullBackupData;
                  } else {
                      // v1（老备份）：单根 data.json，原样保留，老备份永远打得开。
                      const dataFile = loadedZip.file("data.json");
                      if (!dataFile) throw new Error("损坏的备份包: 缺少 data.json");
                      let jsonStr = await dataFile.async("string");
                      data = JSON.parse(jsonStr);
                      jsonStr = '';
                  }
              }
          }

          // 必须发生在 restoreAssetsInPlace / DB.importFullData 之前：不受支持的第三方
          // 备份一旦命中特征就整包拒绝，不能出现“导入了一半才报错”的状态。
          assertSupportedSullyBackup(data);

          // 叠加导入 · id 冲突预检：put 是「有则更新」，同 id 角色天然是「新的赢」，
          // 所以 merge 模式下先问用户：取消 / 覆盖库中角色 / 作为新角色导入（换 id 连带改引用）。
          // 必须在写库之前完成——预检与重映射只动 data 对象，此刻 DB 一字未动，取消零副作用。
          if (opts.merge) {
              const conflicts = findIdConflicts((data as any).characters, await DB.getAllCharacters());
              if (conflicts.length > 0) {
                  const decision = opts.resolveIdConflict
                      ? await opts.resolveIdConflict(conflicts)
                      : 'overwrite'; // 无 UI 回调时沿用旧覆盖语义，不阻断旧路径
                  if (decision === 'cancel') {
                      return; // 未写库，直接中止
                  }
                  if (decision === 'asNew') {
                      for (const conflict of conflicts) {
                          const newId = genNewCharId();
                          remapCharId(data as unknown as Record<string, any>, conflict.id, newId);
                      }
                  }
                  // 'overwrite'：不处理，put 天然覆盖同 id
              }
          }

          // 协同文件先完整读出并校验，再开始写任何主数据库。这样文件索引损坏或 ZIP
          // 缺项时会整包中止，不会出现主数据已恢复、协同文件只回来一半的状态。
          let collaborationAssetRecords: Array<{ id: string; blob: Blob; createdAt: number }> | undefined;
          if (data.collaborationAssetIndex !== undefined) {
              collaborationAssetRecords = [];
              if (data.collaborationAssetIndex.length > 0 && !zip) {
                  throw new Error('损坏的备份包：协同文件缺少 ZIP 数据');
              }
              for (let index = 0; index < data.collaborationAssetIndex.length; index++) {
                  const item = data.collaborationAssetIndex[index];
                  if (!item?.id || !item.path?.startsWith('collaboration/assets/')) {
                      throw new Error('损坏的备份包：协同文件索引无效');
                  }
                  const entry = zip?.file(item.path);
                  if (!entry) throw new Error(`损坏的备份包：缺少协同文件 ${item.path}`);
                  const bytes = await entry.async('uint8array');
                  if (typeof item.size === 'number' && item.size >= 0 && bytes.byteLength !== item.size) {
                      throw new Error(`损坏的备份包：协同文件大小不符 ${item.path}`);
                  }
                  const fileBytes = new Uint8Array(bytes.byteLength);
                  fileBytes.set(bytes);
                  collaborationAssetRecords.push({
                      id: item.id,
                      blob: new Blob([fileBytes.buffer], { type: item.mimeType || 'application/octet-stream' }),
                      createdAt: Number(item.createdAt) || Date.now(),
                  });
                  if (index % 10 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
              }
          }

          // v3 blob 旁路：令牌原样在 JSON 里，二进制在 blobs/*。readBlobsIndex 先把索引
          // 与文件齐全性验完（此时一个字节没写），再按原令牌 id 写回 blob_assets——令牌
          // 身份保住，JSON 引用零改写、零重编码。中途失败直接中止导入：主数据尚未写库，
          // 已写回的部分只是孤儿 blob，由手动 GC 收口。v2 老包没有索引文件，这里是 no-op。
          if (zip) {
              const blobEntries = await readBlobsIndex(zip as unknown as ZipFileReader);
              if (blobEntries.length > 0) {
                  await restoreBlobsFromZip(
                      zip as unknown as ZipFileReader,
                      blobEntries,
                      async (token, blob) => { await putImageBlobAtId(blob, token.slice(BLOBREF_PREFIX.length)); },
                      {
                          onYield: () => new Promise<void>(r => setTimeout(r, 0)),
                          onProgress: (done, total, id) => {
                              showImportProgress('assets', '正在恢复图片二进制...',
                                  30 + Math.floor((done / Math.max(1, total)) * 5),
                                  { current: `图片二进制 ${done}/${total}`, currentFile: id });
                          },
                      },
                  );
              }
          }

          const hadAssetStoreBackup = data.assets !== undefined;
          const hadCustomIconsBackup = data.customIcons !== undefined;
          const hadAppearancePresetsBackup = data.appearancePresets !== undefined;

          const restoreAssetsInPlace = async (root: any, label = '数据'): Promise<void> => {
              if (!zip) return;

              type Ref = { parent: any; key: string | number; filename: string };
              const refsByFile = new Map<string, Ref[]>();
              const seen = new WeakSet<object>();
              const stack: any[] = [root];
              while (stack.length) {
                  const node = stack.pop();
                  if (node === null || typeof node !== 'object') continue;
                  if (seen.has(node)) continue;
                  seen.add(node);
                  if (Array.isArray(node)) {
                      for (let i = 0; i < node.length; i++) {
                          const v = node[i];
                          if (typeof v === 'string' && v.startsWith('assets/')) {
                              const filename = v.slice('assets/'.length);
                              const refs = refsByFile.get(filename) || [];
                              refs.push({ parent: node, key: i, filename });
                              refsByFile.set(filename, refs);
                          } else if (v && typeof v === 'object') {
                              stack.push(v);
                          }
                      }
                  } else {
                      for (const k in node) {
                          if (!Object.prototype.hasOwnProperty.call(node, k)) continue;
                          const v = node[k];
                          if (typeof v === 'string' && v.startsWith('assets/')) {
                              const filename = v.slice('assets/'.length);
                              const refs = refsByFile.get(filename) || [];
                              refs.push({ parent: node, key: k, filename });
                              refsByFile.set(filename, refs);
                          } else if (v && typeof v === 'object') {
                              stack.push(v);
                          }
                      }
                  }
              }

              const entries = Array.from(refsByFile.entries());
              if (entries.length === 0) return;

              for (const [filename, refs] of entries) {
                  const fileInZip = zip.file(`assets/${filename}`) as (JSZipFileLike & { _data?: { compressedSize?: number; uncompressedSize?: number } }) | null;
                  const hintedSize = fileInZip?._data?.uncompressedSize || fileInZip?._data?.compressedSize;
                  showImportProgress('assets', '正在恢复素材...', 35 + Math.floor((restoredAssetFiles.size / Math.max(1, totalAssetFiles || entries.length)) * 35), {
                      current: label,
                      currentFile: filename,
                      currentFileSize: hintedSize,
                      assetDone: restoredAssetFiles.size,
                      assetTotal: totalAssetFiles || entries.length,
                  });

                  try {
                      if (!fileInZip) {
                          console.warn(`Missing asset in backup: assets/${filename}`);
                          continue;
                      }
                      const base64 = await fileInZip.async("base64");
                      const ext = (filename.split('.').pop() || 'png').toLowerCase();
                      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
                          : ext === 'gif' ? 'image/gif'
                          : ext === 'webp' ? 'image/webp'
                          : 'image/png';
                      const dataUri = `data:${mime};base64,${base64}`;
                      for (const ref of refs) {
                          ref.parent[ref.key] = dataUri;
                      }
                      const decodedSize = estimateBase64Bytes(base64);
                      restoredAssetFiles.add(filename);
                      showImportProgress('assets', '正在恢复素材...', 35 + Math.floor((restoredAssetFiles.size / Math.max(1, totalAssetFiles || entries.length)) * 35), {
                          current: label,
                          currentFile: filename,
                          currentFileSize: decodedSize,
                          assetDone: restoredAssetFiles.size,
                          assetTotal: totalAssetFiles || entries.length,
                      });
                  } catch {
                      console.warn(`Failed to restore asset: assets/${filename}`);
                  }
                  await new Promise<void>(resolve => setTimeout(resolve, 0));
              }
          };

          showImportProgress('database', '正在写入数据库...', 50, { current: '准备写入数据库', currentFile: '' });
          await DB.importFullData(data, {
              merge: opts.merge === true, // 叠加导入：跳过清表，只 put（有则更新/无则插入）
              beforeWrite: restoreAssetsInPlace,
              onProgress: progress => {
                  const sectionRatio = progress.sectionTotal > 0
                      ? progress.sectionDone / progress.sectionTotal
                      : 0;
                  const itemRatio = progress.itemTotal && progress.sectionTotal > 0
                      ? ((progress.itemDone || 0) / progress.itemTotal) / progress.sectionTotal
                      : 0;
                  const dbProgress = 50 + Math.floor(Math.min(1, sectionRatio + itemRatio) * 40);
                  showImportProgress('database', '正在写入数据库...', dbProgress, {
                      current: progress.stage === 'done' ? `${progress.label}完成` : progress.label,
                      currentFile: '',
                      itemDone: progress.itemDone,
                      itemTotal: progress.itemTotal,
                  });
              },
          });

          const hasCollaborationBackup = data.collaborationSessions !== undefined
              || data.collaborationMessages !== undefined
              || data.collaborationCategories !== undefined
              || data.collaborationSettings !== undefined
              || collaborationAssetRecords !== undefined;
          if (hasCollaborationBackup) {
              showImportProgress('database', '正在恢复协同工作...', 91, { current: '协同窗口与文件', currentFile: '' });
              const { CollaborationStore } = await import('../features/collaboration/store');
              await CollaborationStore.importBackup({
                  sessions: data.collaborationSessions,
                  messages: data.collaborationMessages,
                  categories: data.collaborationCategories,
                  settings: data.collaborationSettings,
                  assets: collaborationAssetRecords,
              }, {
                  replaceAssets: data.collaborationBackupMode === 'full',
              });
          }
          
          showImportProgress('settings', '正在恢复系统设置...', 92, { current: '系统设置', currentFile: '' });
          if (data.theme) {
              await restoreAssetsInPlace(data.theme, '系统主题');
              await updateTheme(data.theme);
          }
          if (data.apiConfig) updateApiConfig(data.apiConfig);
          if (data.availableModels) saveModels(data.availableModels);
          if (data.apiPresets) savePresets(data.apiPresets);
          if (data.realtimeConfig) updateRealtimeConfig(data.realtimeConfig); // 恢复实时感知配置
          if (data.memoryPalaceConfig) updateMemoryPalaceConfig(data.memoryPalaceConfig); // 恢复记忆宫殿全局配置

          if (data.customIcons !== undefined || data.appearancePresets !== undefined) {
              await restoreAssetsInPlace(data.customIcons, '应用图标');
              await restoreAssetsInPlace(data.appearancePresets, '外观预设');
              const existingAssets = await DB.getAllAssets();
              if (Array.isArray(existingAssets)) {
                  for (const asset of existingAssets) {
                      if (data.customIcons !== undefined && asset.id.startsWith('icon_')) {
                          await DB.deleteAsset(asset.id);
                      }
                      if (data.appearancePresets !== undefined && asset.id.startsWith('appearance_preset_')) {
                          await DB.deleteAsset(asset.id);
                      }
                  }
              }
              if (data.customIcons) {
                  for (const [appId, iconUrl] of Object.entries(data.customIcons)) {
                      const stored = iconUrl.startsWith('data:') ? await migrateDataUrlToRef(iconUrl) : iconUrl;
                      await DB.saveAsset(`icon_${appId}`, stored);
                  }
              }
              if (data.appearancePresets) {
                  const cache = new Map<string, string>();
                  const migratedPresets: AppearancePreset[] = [];
                  for (const preset of data.appearancePresets) {
                      const migrated = await migrateAppearancePresetBlobRefs(preset, cache);
                      migratedPresets.push(migrated);
                      await DB.saveAsset(`appearance_preset_${migrated.id}`, JSON.stringify(migrated));
                  }
                  data.appearancePresets = migratedPresets;
              }
          }

          // Restore Study Room settings
          if (data.studyApiConfig) localStorage.setItem('study_api_config', JSON.stringify(data.studyApiConfig));
          if (data.studyTutorPresets) localStorage.setItem('study_tutor_presets', JSON.stringify(data.studyTutorPresets));

          // Restore 云端配置
          if (data.cloudBackupConfig) localStorage.setItem('os_cloud_backup_config', JSON.stringify(data.cloudBackupConfig));
          if (data.remoteVectorConfig) localStorage.setItem('os_remote_vector_config', JSON.stringify(data.remoteVectorConfig));

          // Restore Instant Push
          if (data.instantPushConfig) localStorage.setItem('instant_push_config_v1', JSON.stringify(data.instantPushConfig));
          if (data.pushVapid) localStorage.setItem('push_vapid_v1', JSON.stringify(data.pushVapid));


          // Restore Memory Palace 水位线（同时落盘 localStorage 与 IndexedDB 镜像）
          if (data.memoryPalaceHighWaterMarks) {
              for (const [charId, hwm] of Object.entries(data.memoryPalaceHighWaterMarks)) {
                  if (typeof hwm === 'number' && hwm > 0) {
                      await setReliableMemoryPalaceHighWaterMark(charId, hwm);
                  }
              }
          }

          // Restore Memory Palace UI flags（人格检测已跑过 / 首次 banner 已见等）
          if (data.memoryPalaceFlags && typeof data.memoryPalaceFlags === 'object') {
              for (const [key, val] of Object.entries(data.memoryPalaceFlags)) {
                  if (typeof val === 'string') {
                      // 只允许恢复 mp_ 前缀的键，避免导入数据污染其它 localStorage
                      if (key.startsWith('mp_personality_tried_')
                          || key.startsWith('mp_first_archive_notice_')) {
                          localStorage.setItem(key, val);
                      }
                  }
              }
          }

          // Restore Chat 翻译 / 归档 / 润色设置
          if (typeof data.chatTranslateSourceLang === 'string') localStorage.setItem('chat_translate_source_lang', data.chatTranslateSourceLang);
          if (typeof data.chatTranslateTargetLang === 'string') localStorage.setItem('chat_translate_lang', data.chatTranslateTargetLang);
          if (data.chatTranslateEnabledByChar && typeof data.chatTranslateEnabledByChar === 'object') {
              for (const [charId, enabled] of Object.entries(data.chatTranslateEnabledByChar)) {
                  localStorage.setItem(`chat_translate_enabled_${charId}`, enabled ? 'true' : 'false');
              }
          }
          if (data.chatTranslateSourceLangByChar && typeof data.chatTranslateSourceLangByChar === 'object') {
              for (const [charId, lang] of Object.entries(data.chatTranslateSourceLangByChar)) {
                  if (typeof lang === 'string') localStorage.setItem(`chat_translate_source_lang_${charId}`, lang);
              }
          }
          if (data.chatTranslateTargetLangByChar && typeof data.chatTranslateTargetLangByChar === 'object') {
              for (const [charId, lang] of Object.entries(data.chatTranslateTargetLangByChar)) {
                  if (typeof lang === 'string') localStorage.setItem(`chat_translate_lang_${charId}`, lang);
              }
          }
          if (data.chatArchivePrompts !== undefined) localStorage.setItem('chat_archive_prompts', JSON.stringify(data.chatArchivePrompts));
          if (typeof data.chatActiveArchivePromptId === 'string') localStorage.setItem('chat_active_archive_prompt_id', data.chatActiveArchivePromptId);
          if (data.characterRefinePrompts !== undefined) localStorage.setItem('character_refine_prompts', JSON.stringify(data.characterRefinePrompts));
          if (typeof data.characterActiveRefinePromptId === 'string') localStorage.setItem('character_active_refine_prompt_id', data.characterActiveRefinePromptId);

          // Restore UI / 偏好
          if (typeof data.scheduleAppTheme === 'string') localStorage.setItem('schedule_app_theme', data.scheduleAppTheme);
          if (typeof data.handbookLifestreamDepth === 'string') localStorage.setItem('handbook_lifestream_depth', data.handbookLifestreamDepth);
          if (typeof data.groupchatContextLimit === 'number') localStorage.setItem('groupchat_context_limit', String(data.groupchatContextLimit));
          if (data.browserConfig && typeof data.browserConfig === 'object') {
              if (typeof data.browserConfig.braveKey === 'string') localStorage.setItem('browser_brave_key', data.browserConfig.braveKey);
              if (typeof data.browserConfig.useRealSearch === 'boolean') localStorage.setItem('browser_use_real_search', data.browserConfig.useRealSearch ? 'true' : 'false');
          }
          if (typeof data.bm25Mode === 'string') localStorage.setItem('bm25_mode', data.bm25Mode);
          if (typeof data.lastActiveCharId === 'string') localStorage.setItem('os_last_active_char_id', data.lastActiveCharId);
          if (data.dreamCollection && typeof data.dreamCollection === 'object') localStorage.setItem('os_dream_collection', JSON.stringify(data.dreamCollection));
          if (typeof data.gotchiAccentHue === 'string' && /^\d+$/.test(data.gotchiAccentHue)) localStorage.setItem('tama_accent_hue', data.gotchiAccentHue);
          if (data.eventNotifFlags && typeof data.eventNotifFlags === 'object') {
              for (const [key, val] of Object.entries(data.eventNotifFlags)) {
                  // 只允许 sullyos_ 前缀，避免污染其它键
                  if (typeof val === 'string' && key.startsWith('sullyos_')) {
                      localStorage.setItem(key, val);
                  }
              }
          }
          
          if (data.socialAppData) {
              await restoreAssetsInPlace(data.socialAppData, '动态设置');
              if (data.socialAppData.charHandles) localStorage.setItem('spark_char_handles', JSON.stringify(data.socialAppData.charHandles));
              if (data.socialAppData.userId) localStorage.setItem('spark_user_id', data.socialAppData.userId);
              
              // Restore heavy assets to DB
              if (data.socialAppData.userProfile) await DB.saveAsset('spark_social_profile', JSON.stringify(data.socialAppData.userProfile));
              if (data.socialAppData.userBg) await DB.saveAsset('spark_user_bg', data.socialAppData.userBg);
          }
          
          // Restore Room Custom Assets to DB (migrate old format on import)
          if (data.roomCustomAssets) {
              await restoreAssetsInPlace(data.roomCustomAssets, '房间自定义素材');
              const migratedAssets = data.roomCustomAssets.map((a: any) => ({
                  ...a,
                  id: a.id || `asset_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  visibility: a.visibility || 'public',
              }));
              await DB.saveAsset('room_custom_assets_list', JSON.stringify(migratedAssets));
          }

          const restoredChars = await DB.getAllCharacters();
          const groupsList = await DB.getGroups();
          const themes = await DB.getThemes();
          const user = await DB.getUserProfile();
          const books = await DB.getAllWorldbooks();
          // #952：备份包里的世界书开关可能与角色挂载副本不同步，恢复后同样校准一次。
          let chars = restoredChars;
          try {
              const refreshedMounts = await DB.repairMountedWorldbookSwitches(restoredChars, books);
              if (refreshedMounts.size) chars = restoredChars.map(char => refreshedMounts.get(char.id) ?? char);
          } catch (e) {
              console.warn('[Worldbook] 恢复后开关校准失败，沿用备份缓存', e);
          }

          if (hadAssetStoreBackup || hadCustomIconsBackup || hadAppearancePresetsBackup) {
              const assets = await DB.getAllAssets();
              const loadedIcons: Record<string, string> = {};
              const loadedPresets: AppearancePreset[] = [];
              if (Array.isArray(assets)) {
                  for (const a of assets) {
                      if (a.id.startsWith('icon_')) {
                          const stored = a.data.startsWith('data:') ? await migrateDataUrlToRef(a.data) : a.data;
                          loadedIcons[a.id.replace('icon_', '')] = stored;
                          if (stored !== a.data) await DB.saveAsset(a.id, stored);
                      }
                      if (a.id.startsWith('appearance_preset_')) {
                          try {
                              loadedPresets.push(JSON.parse(a.data));
                          } catch {}
                      }
                  }
              }
              setCustomIcons(loadedIcons);
              loadedPresets.sort((a, b) => b.createdAt - a.createdAt);
              setAppearancePresets(loadedPresets);
          }

          if (chars.length > 0) {
              let importedAutoContextCount = 0;
              let importedContextMigrated = false;
              const normalizedChars = chars.map(c => {
                  const normalized = normalizeCharacterDefaults(normalizeCharacterImpression(c));
                  const migration = migrateCharacterContextRange(normalized);
                  if (migration.migrated) importedContextMigrated = true;
                  if (migration.resetAutoContext) importedAutoContextCount++;
                  return migration.character;
              });
              if (importedContextMigrated) {
                  await Promise.all(normalizedChars.map(c => DB.saveCharacter(c)));
              }
              setCharacters(normalizedChars);
              if (importedAutoContextCount > 0) {
                  setTimeout(() => addToast(
                      `导入的旧设置已升级：${importedAutoContextCount} 个全自动记忆角色已使用自适应上下文。`,
                      'info',
                  ), 600);
              }
          }
          if (groupsList.length > 0) setGroups(groupsList);
          if (themes.length > 0) setCustomThemes(themes);
          if (user) setUserProfile(user);
          if (books.length > 0) setWorldbooks(books);
          await snapshotLocalStorageMirror().catch(() => {});
          setSysOperation({ status: 'idle', message: '', progress: 100 });
          clearImportInProgress();
          addToast('恢复成功，系统即将重启...', 'success');
          setTimeout(() => window.location.reload(), 1500);

      } catch (e: any) {
          console.error("Import Error:", e);
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          const msg = e instanceof SyntaxError ? 'JSON 格式错误' : (e.message || '未知错误');
          markImportInProgress('error', sourceName, {
              sourceSize,
              current: lastCurrent,
              currentFile: lastCurrentFile,
              currentFileSize: lastCurrentFileSize,
              assetDone: restoredAssetFiles.size,
              assetTotal: totalAssetFiles || undefined,
              error: msg,
          });
          throw new Error(`恢复失败: ${msg}`);
      }
  };

  const resetSystem = async () => { try { await DB.deleteDB(); localStorage.clear(); window.location.reload(); } catch (e) { console.error(e); addToast('重置失败，请手动清除浏览器数据', 'error'); } };
  const openApp = (appId: AppID) => setActiveApp(appId);
  const closeApp = () => setActiveApp(AppID.Launcher);
  // 从聊天直接进入某角色的见面：切换当前角色 + 标记自动进入 + 打开见面 App
  const openDateWithChar = (charId: string) => {
    setActiveCharacterId(charId);
    setDateAutoStartCharId(charId);
    setActiveApp(AppID.Date);
  };
  const consumeDateAutoStart = () => setDateAutoStartCharId(null);
  const unlock = () => setIsLocked(false);

  const suspendCall = (info: { charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string }) => {
    setSuspendedCall(info);
    setActiveApp(AppID.Launcher);
  };
  const resumeCall = () => {
    setActiveApp(AppID.Call);
  };
  const clearSuspendedCall = () => {
    setSuspendedCall(null);
  };

  // --- Back Handler Logic ---
  const registerBackHandler = useCallback((handler: () => boolean) => {
      backHandlerRef.current = handler;
      return () => {
          if (backHandlerRef.current === handler) {
              backHandlerRef.current = null;
          }
      };
  }, []);

  const handleBack = useCallback(() => {
      if (backHandlerRef.current) {
          const handled = backHandlerRef.current();
          if (handled) return;
      }
      // Default: Close App
      if (activeApp !== AppID.Launcher) {
          closeApp();
      }
  }, [activeApp, closeApp]);

  // 浮窗互斥（小手机浮窗）：聊天 App 全屏打开时自动收起浮窗——<Chat /> 是同一实例，
  // 不能同时渲染在浮窗和全屏两处（否则双实例、双 AI 触发）。
  useEffect(() => {
      if (floatingChat && activeApp === AppID.Chat) setFloatingChat(false);
  }, [activeApp, floatingChat]);

  const value: OSContextType = {
    activeApp,
    openApp,
    closeApp,
    theme,
    updateTheme,
    virtualTime,
    apiConfig,
    updateApiConfig,
    isLocked,
    unlock,
    isDataLoaded,
    characters,
    activeCharacterId,
    addCharacter,
    updateCharacter,
    deleteCharacter,
    setActiveCharacterId,
    characterGroups,
    createCharacterGroup,
    renameCharacterGroup,
    deleteCharacterGroup,
    worldbooks,
    addWorldbook,
    updateWorldbook,
    deleteWorldbook,
    collectedLetters,
    addCollectedLetter,
    fanwaiStories,
    addFanwaiStory,
    updateFanwaiStory,
    recoverFanwaiFromCards,
    deleteFanwaiStory,
    groups,
    createGroup,
    updateGroup,
    upsertGroup,
    deleteGroup,
    userProfile,
    updateUserProfile,
    availableModels,
    setAvailableModels,
    apiPresets,
    addApiPreset,
    updateApiPreset,
    removeApiPreset,
    realtimeConfig,
    updateRealtimeConfig,
    memoryPalaceConfig,
    updateMemoryPalaceConfig,
    syncEmotionApiToAllCharacters,
    remoteVectorConfig,
    updateRemoteVectorConfig,
    customThemes,
    addCustomTheme,
    removeCustomTheme,
    appearancePresets,
    saveAppearancePreset,
    applyAppearancePreset,
    deleteAppearancePreset,
    renameAppearancePreset,
    exportAppearancePreset,
    importAppearancePreset,
    toasts,
    addToast,
    errorDialog,
    showError,
    dismissError,
    customIcons,
    setCustomIcon,
    resetAppearance,
    lastMsgTimestamp,
    unreadMessages,
    clearUnread,
    proactiveComposingChars,
    cloudBackupConfig,
    updateCloudBackupConfig,
    cloudBackupToWebDAV,
    cloudRestoreFromWebDAV,
    listCloudBackups,
    exportSystem,
    importSystem,
    resetSystem,
    sysOperation,
    systemLogs,
    clearLogs,
    registerBackHandler,
    handleBack,
    suspendedCall,
    suspendCall,
    floatingChat,
    setFloatingChat,
    resumeCall,
    clearSuspendedCall,
    dateAutoStartCharId,
    openDateWithChar,
    consumeDateAutoStart
  };

  return (
    <OSContext.Provider value={value}>
      {children}
    </OSContext.Provider>
  );
};

export const useOS = () => {
  const context = useContext(OSContext);
  if (context === undefined) {
    throw new Error('useOS must be used within an OSProvider');
  }
  return context;
};

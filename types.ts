
export enum AppID {
  Launcher = 'launcher',
  Settings = 'settings',
  Character = 'character',
  Chat = 'chat',
  GroupChat = 'group_chat', 
  OnlineLobby = 'online_lobby', // 联机 — 多真人联机群聊大厅（建房/输房间码；进房后复用群聊本体渲染）
  Gallery = 'gallery',
  Memo = 'memo', // 心记 — char 自己写的备忘录，用户只读
  Music = 'music',
  Browser = 'browser',
  ThemeMaker = 'thememaker',
  Appearance = 'appearance',
  Date = 'date',
  User = 'user',
  Journal = 'journal',
  Schedule = 'schedule',
  Room = 'room',
  CheckPhone = 'check_phone',
  FriendFeed = 'friend_feed',
  Social = 'social',
  Study = 'study',
  CollectionHall = 'collection-hall',
  FAQ = 'faq',
  Game = 'game',
  Worldbook = 'worldbook',
  XhsStock = 'xhs_stock', // XHS image stock for publishing
  ImageGenSettings = 'image_gen_settings', // 生图设置 - 锁脸描述 + 副API配置
  SpecialMoments = 'special_moments', // Valentine's Day & future events
  XhsFreeRoam = 'xhs_free_roam', // Character autonomous XHS activity
  Call = 'call', // 语音电话测试（MiniMax TTS）
  VoiceDesigner = 'voice_designer', // 捏声音 — MiniMax 音色设计器
  MemoryPalace = 'memory_palace', // 记忆宫殿 — 七个房间可视化
  Handbook = 'handbook', // 手账 — 跨角色聚合的生活留痕本（LLM 代笔 + 角色生活流陪伴）
  QQBridge = 'qq_bridge', // QQ 桥接 — 通过 NapCat 把 QQ 私聊接入当前角色，共享 IndexedDB 上下文
  WeChatBridge = 'wechat_bridge', // 微信桥 — 多角色微信公众号测试号接入（每角色一号，攒批+静默触发回复）
  HotNews = 'hot_news', // 热点 — 分时段召回的多平台热榜可视化（决定角色可能聊起的话题）
  VRWorld = 'vrworld', // 彼方 — 角色自主登入的虚拟世界（定时驱动，房间里看小说/听歌/留言，产出活动卡注入聊天+记忆）
  CharCreatorDev = 'char_creator_dev', // 捏脸系统开发模式 — 仅开发模式可见，向捏人器指定类目追加自定义部件
  Letterbox = 'letterbox',
  SlangDict = 'slang_dict', // 私人黑话词典 — 双人专属暗号与黑历史百科（按角色分档案）
  Weijing = 'weijing', // 帷境 — 私密小说空间（平行世界/别的时间节点，默认角色不知情）
  Fanwai = 'fanwai', // 拾光 — 番外书架：私聊生成的小说式番外，收藏后可转发给角色（写入记忆+注入私聊）
  Resonance = 'resonance', // 共振 — 蓝牙玩具(小怪兽 Ori)联动：按角色授权 / 强度上限 / 安全词
  LifeRecord = 'life_record', // 生活记录 — 独立全景日历与日常健康轻打卡（饮食/锻炼跟练/饮水/睡眠/生理期/药盒/待办/记账）
  Bank = 'bank', // 存钱罐（生活记录面板「打开存钱罐」入口；本地银行功能内嵌，暂无独立 App）
  SpaceManager = 'space_manager', // 空间管家 — 本机图片清理（上游 #986）：扫描散落图片、按应用/角色筛选安全删除
  StickerWorkshop = 'sticker_workshop', // 表情工坊 — 捏人造型导出动态表情/GIF/透明立绘（上游 #989）
  DIYStickerWorkshop = 'diy_sticker_workshop', // 贴纸工坊 — AI 锁脸生图 → 3×2 切片表情（sleepy 移植，独立于桌宠表情工坊）
  Tavern = 'tavern', // 酒馆 — SillyTavern 式长文小说体沙盒试点：正则渲染 + 独立预设（P0，与主聊天完全隔离）
  DesktopPet = 'desktop_pet', // 随行桌宠 — 桌面宠物 SVG 养成/陪伴/造型/旅行（上游 P0 底座，零 three/pixi 依赖）
}

/** 共振（蓝牙玩具）· 角色级配置。存 CharacterProfile.toyConfig，跟 xhsEnabled 同属本地偏好。 */
export interface ToyCharacterConfig {
  /** 该角色是否被授权使用玩具；默认 false（未授权） */
  enabled: boolean;
  /** 该角色自己的安全词；命中立即全停。空 = 未设置（则只有全局一键全停可用） */
  safeWord?: string;
  /** 自主模式：角色可随对话情绪主动调用玩具；关闭则只能用户手动触发 */
  autoMode?: boolean;
  /** 该角色的强度上限（0-100），会再和全局上限取较小值；缺省跟随全局 */
  levelCap?: number;
}

export interface SystemLog {
    id: string;
    timestamp: number;
    type: 'error' | 'network' | 'system';
    source: string;
    message: string;
    detail?: string;
}

export interface AppConfig {
  id: AppID;
  name: string;
  icon: string;
  color: string;
}

export interface DesktopDecoration {
  id: string;
  type: 'image' | 'preset';
  content: string; // data URI for image, SVG data URI or emoji for preset
  x: number;       // percentage 0-100
  y: number;       // percentage 0-100
  scale: number;   // multiplier (0.2 - 3)
  rotation: number; // degrees (-180 to 180)
  opacity: number;  // 0-1
  zIndex: number;
  flip?: boolean;
}

export type ScheduleCardPresetId =
  | 'original'
  | 'cream'
  | 'sakura'
  | 'mint'
  | 'twilight'
  | 'midnight'
  | 'custom';

/** 全局日程卡片皮肤：所有桌面组件、房间页与聊天日程弹窗共用。 */
export interface ScheduleCardAppearance {
  preset?: ScheduleCardPresetId;
  /** preset='custom' 时使用；支持颜色或 CSS 渐变。 */
  background?: string;
  textColor?: string;
  accentColor?: string;
  /** 仅允许 .sully-schedule-* 作用域的进阶美化。 */
  customCss?: string;
}

export type JournalAppearancePresetId =
  | 'original'
  | 'letterpress'
  | 'sakura'
  | 'forest'
  | 'midnight';

/** 交换日记 App 的全局皮肤。预设负责开箱即用，自定义 CSS 最后注入并可覆盖预设。 */
export interface JournalAppearance {
  preset?: JournalAppearancePresetId;
  /** 仅允许 .sully-journal-* 作用域，避免样式影响其它 App。 */
  customCss?: string;
}

export interface OSTheme {
  hue: number;
  saturation: number;
  lightness: number;
  wallpaper: string;
  /** 独立锁屏壁纸；未设置时跟随桌面 wallpaper。 */
  lockWallpaper?: string;
  darkMode: boolean;
  contentColor?: string;
  /** 桌面整体皮肤。'animalcrossing' = 动森风格（NookPhone 彩色圆角图标 + 暖色界面）；
   *  'mobilegame' = 二次元手游首页风格（角色卡 + 等级经验条 + 货币栏 + 网格卡 + 罗盘 dock）；
   *  'tamagotchi' = 电子宠物养成机（桌面即角色的小屋舞台 + 四颗糖果实体键）。默认 'default'。 */
  skin?: 'default' | 'animalcrossing' | 'mobilegame' | 'tamagotchi';
  /** 默认桌面的视觉版本：纸感是现行默认，nostalgia 是用户主动选择的最初粉绿白玻璃界面。 */
  desktopVariant?: 'paper' | 'nostalgia';
  /** 动森皮肤下，聊天 App 是否也跟随换成动森界面。默认 true（undefined 视为 true）。关掉则聊天保持原样式。 */
  acnhChatSync?: boolean;
  launcherWidgetImage?: string; // DEPRECATED: always stripped on load — never renders.
  launcherWidgets?: Record<string, string>; // slots: 'tl' | 'tr' | 'wide' | 'dsq' (legacy 'bl' / 'br' are banned)
  /** 默认桌面长按编辑后的 App / Dock / 第二页风车组件顺序。 */
  launcherAppOrder?: string[];
  launcherDockOrder?: string[];
  /** 3D 家园配色方案（P1）。 */
  homelyPalette?: 'apricot' | 'blue' | 'rose' | 'lilac' | 'oat';
  launcherPinwheelOrder?: Array<'music' | 'appsA' | 'appsB' | 'image'>;
  /** 桌面每页 App 数量（默认 8）。 */
  appsPerPage?: number;
  /** 自由分页：每页一个 App id 数组（普通 App 页）。用户拖动决定每个 App 放哪一页，每页数量不限。 */
  launcherGrid?: string[][];
  /** 自定义透明图标是否保留原始轮廓并移除系统圆角底框。默认 false。 */
  preserveCustomIconOutlines?: boolean;
  /** 默认皮肤桌面「正在播放」音乐卡片改用浅色系样式（新安装默认 true）。 */
  nowPlayingWidgetLight?: boolean;
  /** 日程卡片统一皮肤：桌面、全屏、房间与聊天内同步。 */
  scheduleCardAppearance?: ScheduleCardAppearance;
  /** 交换日记 App 全局皮肤与自定义 CSS。 */
  journalAppearance?: JournalAppearance;
  desktopDecorations?: DesktopDecoration[];
  customFont?: string;
  /** 顶部时间栏布局：安全显示（安全区下方）/ 紧凑显示（嵌入安全区）/ 完全隐藏。 */
  statusBarMode?: 'standard' | 'compact' | 'hidden';
  hideStatusBar?: boolean;
  // Chat UI customization (global)
  chatAvatarShape?: 'circle' | 'rounded' | 'square';
  chatAvatarSize?: 'small' | 'medium' | 'large';
  /** 聊天表情包大小三挡：小 96px（默认）/ 中 128px / 大 160px（旧版尺寸）。经 --sully-emoji-size CSS 变量生效 */
  chatEmojiSize?: 'small' | 'medium' | 'large';
  chatAvatarMode?: 'grouped' | 'every_message';
  /** 头像位置：气泡旁（默认）/ 每轮消息组上方（固定每轮一次） */
  chatAvatarPlacement?: 'beside' | 'above_group';
  // ── 聊天细节微调（外观 → 聊天细节）。收编自社区白框美化 CSS，全部可选，缺省 = 现状。
  //    经 utils/chatFineTuneCss.ts 生成 CSS 注入 .sully-chat-root；用户自定义白框 CSS 排在其后可覆盖。
  /** 头像显示：双侧 / 隐藏角色侧 / 隐藏用户侧 / 全部隐藏 */
  chatAvatarVisibility?: 'both' | 'hide_ai' | 'hide_user' | 'hide_both';
  /** 头像与气泡的对齐：底部（默认）/ 顶部 / 垂直居中 */
  chatAvatarAlign?: 'bottom' | 'top' | 'center';
  /** 头像垂直微调 px（负上正下），0/undefined = 不调 */
  chatAvatarOffsetY?: number;
  /** 气泡正文字号 px，0/undefined = 默认 */
  chatBubbleFontSize?: number;
  /** 气泡正文行距（如 1.35），0/undefined = 默认 */
  chatBubbleLineHeight?: number;
  /** 气泡与头像侧的间距 px，0/undefined = 默认（48px） */
  chatBubbleIndent?: number;
  /** 隐藏头像的一侧是否贴边（收回头像空位） */
  chatSnapToEdge?: boolean;
  /** HTML 卡片 / 心象卡片 / 音乐卡片的出现位置：缺省/'center' = 水平居中（默认），'anchor' = 贴气泡列
   *  （头像位，不随贴边/缩进挪动，即旧版观感）。经 MessageItem 布局属性生效（不走注入 CSS），
   *  同属聊天细节微调字段、可按角色覆盖 */
  chatModuleAlign?: 'anchor' | 'center';
  chatBubbleStyle?: 'modern' | 'flat' | 'outline' | 'shadow' | 'wechat' | 'ios';
  chatMessageSpacing?: 'compact' | 'default' | 'spacious';
  chatShowTimestamp?: 'always' | 'hover' | 'never';
  chatHeaderStyle?: 'default' | 'minimal' | 'gradient' | 'wechat' | 'telegram' | 'discord' | 'pixel';
  chatInputStyle?: 'default' | 'rounded' | 'flat' | 'wechat' | 'ios' | 'telegram' | 'discord' | 'pixel';
  chatChromeStyle?: 'soft' | 'flat' | 'floating' | 'pixel';
  chatBackgroundStyle?: 'plain' | 'grid' | 'paper' | 'mesh';
  chatHeaderAlign?: 'left' | 'center';
  chatHeaderDensity?: 'compact' | 'default' | 'airy';
  chatStatusStyle?: 'subtle' | 'pill' | 'dot';
  chatSendButtonStyle?: 'circle' | 'pill' | 'minimal';
  /** Instant Push 用户气泡左侧的"准备中"圆点动画。默认开启。 */
  chatPendingIndicator?: boolean;
  /** 聊天「白框」自定义 CSS：作用于 .sully-chat-root 下的顶栏、输入栏与消息布局钩子。
   *  可换色 / 贴图 / 改外形 / 挪位；稳定选择器清单见 ChromeCssEditor。 */
  chatChromeCustomCss?: string;
  /** 全局默认「白框提示音」：某角色未单独设提示音时回落到这里。src 同角色版（内置 key / 音频直链 / data:audio）。 */
  chatSound?: { src: string; volume?: number };
  /** 隐藏顶栏的情绪 buff 栏。 */
  chatHideHeaderBuffs?: boolean;
}

/** 聊天细节微调字段（外观 App「聊天细节微调」区块），可整组按角色覆盖。
 *  与 OSTheme 同名字段一一对应，经 utils/chatFineTuneCss.ts 生成 CSS。 */
export type ChatFineTuneFields = Pick<OSTheme,
  'chatAvatarVisibility' | 'chatAvatarPlacement' | 'chatAvatarAlign' | 'chatAvatarOffsetY' |
  'chatBubbleFontSize' | 'chatBubbleLineHeight' | 'chatBubbleIndent' | 'chatSnapToEdge' |
  'chatModuleAlign'>;

/** 角色级「聊天装扮」覆盖：enabled=true 才生效；生效时已定义的字段逐个覆盖全局，
 *  未定义的字段跟随全局（合并规则见 utils/chatFineTuneCss.ts 的 mergeChatFineTune）。 */
export interface ChatFineTuneOverride extends ChatFineTuneFields {
  enabled?: boolean;
}

export interface AppearancePreset {
  id: string;
  name: string;
  createdAt: number;
  theme: OSTheme;
  customIcons?: Record<string, string>;
  chatThemes?: ChatTheme[];
  chatLayout?: ChatLayoutPreset;
}

export interface ChatLayoutPreset {
  id: string;
  name: string;
  createdAt: number;
  chatBg?: string;
  chatBgOpacity?: number;
  headerStyle?: 'default' | 'minimal' | 'immersive';
  inputStyle?: 'default' | 'rounded' | 'flat';
  avatarShape?: 'circle' | 'rounded' | 'square';
  avatarSize?: 'small' | 'medium' | 'large';
  messageLayout?: 'default' | 'compact' | 'spacious';
  showTimestamp?: 'always' | 'hover' | 'never';
  bubbleThemeId?: string;
}

export interface TranslationConfig {
  enabled: boolean;
  sourceLang: string; // e.g. '日本語' - the language messages are displayed in (选)
  targetLang: string; // e.g. '中文' - the language to translate into (译)
}

export interface VirtualTime {
  hours: number;
  minutes: number;
  day: string;
}

export type MinimaxRegion = 'domestic' | 'overseas';

// 语音合成（TTS）服务商。'minimax'（默认）走 MiniMax T2A；'fishaudio' 走鱼声 Fish Audio。
// 全局二选一：切换后所有语音场景（聊天语音条 / 约会 / 电话）统一用同一家。
export type TtsProvider = 'minimax' | 'fishaudio';

// 语音转文字（STT）服务商（2026-12-06 豆包 ASR 同步）。'doubao'=火山引擎流式识别，
// 'browser'=本地 webkitSpeechRecognition / Capacitor 插件（免费）；'minimax'/'fishaudio'=各家 API STT。
// 与 TTS 独立配置：电话/同行/私聊语音条共用这份设置。
export type SttProvider = 'minimax' | 'fishaudio' | 'doubao';

/** 豆包流式语音识别配置（与 Ark 对话/视频凭据不同，这是语音控制台的 Key）。 */
export interface CompanionSttConfig {
  provider: 'browser' | 'doubao';
  apiKey: string;
  resourceId: 'volc.seedasr.sauc.duration' | 'volc.seedasr.sauc.concurrent';
}

export interface VisionApiConfig {
  /** 开启后，聊天图片先由独立视觉模型转成文字，再交给主对话模型。 */
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** A complete dialogue endpoint, separate from TTS/vision configuration. */
export type DialogueApiConfig = Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model' | 'stream' | 'temperature' | 'maxTokens' | 'apiType'>;

export interface APIConfig {
  apiType?: 'openai' | 'anthropic';
  /** 私聊单次生成上限；未设置沿用 8000，不改变历史范围。 */
  maxTokens?: number;
  baseUrl: string;
  apiKey: string;
  // 以下 sub* 是 qs 移植时带过来的残留字段：SullyOS 设置页没有「副 API」入口，
  // 番外 / 拾光统一使用上面的主 API（baseUrl / apiKey / model）。
  // 保留字段仅为兼容可能带这些键的旧配置存档，新代码请勿读取。
  subBaseUrl?: string;
  subApiKey?: string;
  subModel?: string;
  subStream?: boolean;
  // 可选识图中转：给不支持 image_url 的主模型补视觉能力。
  visionApi?: VisionApiConfig;
  /** 3D 家园（P1）情绪识别独立 API 槽位；缺省回退主 API。 */
  emotionApi?: DialogueApiConfig;
  minimaxApiKey?: string;
  minimaxGroupId?: string;
  // 'domestic' → https://api.minimaxi.com (国内站)
  // 'overseas' → https://api.minimax.io  (海外站)
  // Missing / unknown falls back to domestic.
  minimaxRegion?: MinimaxRegion;
  // 语音服务商二选一。缺省 → 'minimax'。
  ttsProvider?: TtsProvider;
  // 语音转文字服务商（2026-12-06 豆包 ASR）：'doubao'=豆包流式识别（需 companionStt.apiKey），
  // 'browser'=本地识别；未设置沿用浏览器识别（保持旧行为）。
  sttProvider?: SttProvider | 'browser';
  /** 豆包流式识别 Key 与规格（电话/同行/私聊语音条共用） */
  companionStt?: CompanionSttConfig;
  // 鱼声 Fish Audio API Key（https://fish.audio/）。仅 ttsProvider === 'fishaudio' 时使用。
  fishAudioApiKey?: string;
  // 鱼声默认模型（s2.1-pro / s2-pro / s1）。缺省 → 's2.1-pro'。
  // 角色 voiceProfile.fishModel 优先于这个全局默认。
  fishAudioModel?: string;
  // 用户自定义「语音表演指南」——注入到角色 system prompt、教模型怎么写出有情绪的语音台词。
  // minimax / fishaudio：聊天 + 电话共用，按 TTS 服务商分别存（两家标记体系不同，不能共用一份）；
  //   留空 → 用内置默认（minimaxTts.VOICE_ACTING_GUIDE / fishAudioTts.FISH_VOICE_ACTING_GUIDE）。
  // dateVoice：见面（DateApp）专用的 [v:xxx] 语音情绪规则，与服务商无关、单独一份；
  //   留空 → 用内置默认（datePrompts.DATE_VOICE_GUIDE）。
  // 在「设置 → 其他 API → 语音提示词」里二次编辑，存 localStorage（随 apiConfig）。
  voicePrompts?: {
    minimax?: string;
    fishaudio?: string;
    dateVoice?: string;
  };
  // Replicate token (r8_xxx) for ACE-Step song generation in 写歌 App.
  aceStepApiKey?: string;
  model: string;
  // Per-API streaming toggle. Some endpoints only support stream:true.
  // Missing → false (默认非流式).
  stream?: boolean;
  // Per-API temperature for chat / 约会 main calls. Missing → 0.85.
  temperature?: number;
  // 约会（DateApp）输出端正则替换词库：模型生成正文后，把高频八股词/短语替换成一组
  // 朴素的候选表达（随机取一个），不写进 prompt（避免粉色大象），也不破坏句意。
  // 每条：from 为要匹配的短语，to 为候选替换数组（空数组 = 删除）。
  // Missing → 用内置默认词库。在「设置 → 陪伴 / 约会高级设置」里可增删，存 localStorage（随 apiConfig）。
  antiClicheRules?: { from: string; to: string[] }[];
}

export interface InstantPushConfig {
  enabled: boolean;
  workerUrl: string;        // https://your-instant.workers.dev
  // VAPID 公私钥已迁移到 utils/pushVapid.ts (push_vapid_v1)，与 Proactive Push
  // 共享同一份，避免两边互相 unsubscribe 抢同一个 pushManager 订阅。
  clientToken?: string;     // 对应 Worker 的 AMSG_CLIENT_TOKEN
  // 发送文本后是否自动触发 AI 回复 (worker 端跑 + push 回写). 仅控制"自动触发"这件事,
  // 不改变 instant push 本身的开关含义. 关闭时 instant 模式也保留手动 ⚡, 跟本地模式一致.
  // 缺省 (undefined) 视为关闭 — 避免"启用 instant = 自动回复"的反直觉强绑定.
  autoTriggerOnSend?: boolean;
  // 大 payload 的传输方式默认走 multipart。只有连接测试确认 Worker 绑定了可用 D1 后,
  // 前台才允许用户打开 D1 envelope。
  useD1BlobStore?: boolean;
  d1Available?: boolean;
  d1CheckedAt?: number;
  d1CheckedWorkerUrl?: string;
  updatedAt?: number;
}

export type InstantOversizeTransport = 'multipart' | 'd1';

export type ActiveMsg2DbDriver = 'pg' | 'neon';
export type ActiveMsg2Mode = 'fixed' | 'auto' | 'prompted';
export type ActiveMsg2Recurrence = 'none' | 'daily' | 'weekly';

export interface ActiveMsg2ApiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ActiveMsg2GlobalConfig {
  /** Confirmed by /config-check, scoped to the Worker URL that was checked. */
  anthropicMessagesSupported?: boolean;
  anthropicMessagesWorkerUrl?: string;
  userId: string;
  driver: ActiveMsg2DbDriver;
  databaseUrl: string;
  initSecret?: string;
  tenantId?: string;
  tenantToken?: string;
  cronToken?: string;
  cronWebhookUrl?: string;
  masterKeyFingerprint?: string;
  initializedAt?: number;
  updatedAt?: number;
}

export interface ActiveMsg2CharacterConfig {
  enabled: boolean;
  tasks?: ActiveMsg2TaskRecord[];
  mode: ActiveMsg2Mode;
  firstSendTime: string;
  recurrenceType: ActiveMsg2Recurrence;
  userMessage?: string;
  promptHint?: string;
  maxTokens?: number;
  taskUuid?: string;
  remoteStatus?: 'idle' | 'scheduled' | 'sent' | 'error';
  useSecondaryApi?: boolean;
  secondaryApi?: ActiveMsg2ApiConfig;
  lastSyncedAt?: number;
  lastError?: string;
}

export interface ActiveMsg2InboxMessage {
  messageId: string;
  charId: string;
  charName: string;
  body: string;
  previewBody?: string;
  avatarUrl?: string;
  source?: string;
  messageType?: string;
  messageSubtype?: string;
  taskId?: string | null;
  metadata?: Record<string, any>;
  sentAt?: number;
  receivedAt: number;
}

// Phase 2 Round 1 — Instant Push agentic loop session state, written client-side
// before /instant and consumed by /continue. See plans/instant-push-agentic-loop-phase2.md
export interface InstantPushOutboundSession {
  sessionId: string;
  charId: string;
  /** Conversation messages snapshot at /instant call time — fed to /continue as agentic-loop history. */
  messages: any[];
  /** API credentials needed to resume via /continue when worker calls back. */
  apiCredentials: { baseUrl: string; apiKey: string; model: string };
  createdAt: number;
}

// Phase 2 Round 2 — SW will populate these stores; Round 1 just defines schema (empty).
export interface InstantPushPendingToolCall {
  sessionId: string;
  charId: string;
  /** OpenAI-shape tool_calls from worker LLM emit, ready to dispatch via agenticTools. */
  toolCalls: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  /** Pre-tool-call LLM text output, used to prefix assistant-side content if needed. */
  llmOutputText: string;
  /**
   * Agentic-loop iteration that produced this tool_request (0-indexed at worker side, see
   * amsg-instant SessionContext.iteration). Client POST /continue must use iteration + 1,
   * worker rejects non-incrementing values with HTTP 400. Default 0 for safety when the
   * push didn't carry metadata.iteration (e.g. legacy worker).
   */
  iteration: number;
  createdAt: number;
}

/**
 * SW writes reasoning_buffer when amsg-instant emits ReasoningPush.
 * 0.8.0-next.2 起, ReasoningPush 自带 (messageIndex, totalMessages, chunkIndex,
 * totalChunks) 四个字段 — long reasoning_content 会被 amsg-instant 按 UTF-8
 * 字节自动切多 push (默认 reasoningChunkBytes=2000), 多 push 通过 chunks[]
 * 累积, claimReasoning 按 (messageIndex, chunkIndex) 排序后拼接成完整 reasoning.
 *
 * `reasoningContent` 字段是 claimReasoning 输出 (向后兼容老 Round 1 buffer 形态).
 * `chunks` 字段是 SW 累积形态 (新 push 进来 read-modify-write 追加一条).
 */
export interface InstantPushReasoningBufferEntry {
  sessionId: string;
  charId: string;
  /** 拼接后的完整 reasoning. claimReasoning 输出时填这个字段; SW 写入时可省略. */
  reasoningContent?: string;
  /** SW 累积式 buffer — 每条 ReasoningPush 进来追加一条. */
  chunks?: Array<{
    messageIndex: number;
    chunkIndex: number;
    reasoningContent: string;
  }>;
  receivedAt: number;
}

export interface ApiPreset {
  group?: string;
  id: string;
  name: string;
  config: APIConfig;
}

export interface CharacterBuff {
  id: string;
  name: string;      // internal key, e.g. 'reconciliation_fragile'
  label: string;     // display text, e.g. '脆弱的和好'
  intensity: 1 | 2 | 3;
  emoji?: string;
  color?: string;    // hex, e.g. '#f87171'
  description?: string;  // 用户可读的简短说明（给用户看的，不是给AI的）
  /** 3D 家园（P1）行为倾向与时间戳。 */
  homeBehavior?: string;
  homeBehaviorAt?: number;
}

// 实时上下文配置 - 让AI角色感知真实世界
export interface RealtimeConfig {
  // 天气配置
  weatherEnabled: boolean;
  weatherApiKey: string;  // OpenWeatherMap API Key（可选；留空走免 key 的 Open-Meteo）
  weatherCity: string;    // 城市名（如 "北京"、"Beijing"）
  weatherCities?: Record<string, string>; // 按角色覆盖天气城市；缺省/留空继承上面的 weatherCity

  // 新闻配置
  newsEnabled: boolean;
  newsApiKey?: string;
  newsPlatforms?: string[];  // hot_news 热榜平台 key 列表（默认主源，免鉴权），留空用内置默认

  // Notion 配置
  notionEnabled: boolean;
  notionApiKey: string;   // Notion Integration Token
  notionDatabaseId: string; // 日记数据库ID
  notionNotesDatabaseId?: string; // 用户笔记数据库ID（可选，让角色读取用户的日常笔记）

  // 飞书配置 (中国区 Notion 替代)
  feishuEnabled: boolean;
  feishuAppId: string;      // 飞书应用 App ID
  feishuAppSecret: string;  // 飞书应用 App Secret
  feishuBaseId: string;     // 多维表格 App Token
  feishuTableId: string;    // 数据表 Table ID

  // 小红书配置 (MCP / Skills 双模式浏览器自动化)
  xhsEnabled: boolean;
  xhsMcpConfig?: XhsMcpConfig;

  // 缓存配置
  cacheMinutes: number;
}

// 热点单条（与 realtimeContext 的 NewsItem 结构一致，单独放在 types 里避免循环依赖）
export interface HotNewsItem {
  title: string;
  source?: string;  // 平台展示名，如「微博」
  url?: string;
  desc?: string;    // 热点简介（API 的 desc 字段，可能为空）
}

// 分时段热点快照：每天每时段（0-8/8-16/16-24）最多拉一次，全角色共享
export interface HotNewsSnapshot {
  id: string;          // `${date}#${slot}`，如 2026-05-20#1
  date: string;        // YYYY-MM-DD
  slot: number;        // 0=早间 1=午间 2=晚间
  slotLabel: string;   // 早间 / 午间 / 晚间
  items: HotNewsItem[];
  platforms: string[]; // 本次召回用的平台 key 列表
  fetchedAt: number;   // 拉取时间戳
}

export interface MemoryPalaceBackupConfig {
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
  };
  rerank: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    model: string;
    topN: number;
  };
  /**
   * 实验管线总开关。旧备份没有这一块时按全部关闭处理，确保升级后行为不突变。
   */
  featureFlags?: MemoryPalaceFeatureFlags;
}

export interface MemoryPalaceFeatureFlags {
  recallRouter: boolean;
  interactionAdaptation: boolean;
  deepEngagement: boolean;
  /** 预留的薄事实约束层，不属于 M3 Deep Engagement。 */
  epistemicState: boolean;
}

/**
 * 角色在 ChatApp 里愿意向用户当前交流步伐靠近多少。每维 0..1；这是角色属性，
 * 不是用户状态。缺省时使用保守默认值，且不会从角色实际回复中自动学习。
 */
export interface CharacterAccommodationPolicy {
  length?: number;
  rhythm?: number;
  energy?: number;
  punctuation?: number;
  emoji?: number;
}

export interface MemoryFragment {
  id: string;
  date: string;
  summary: string;
  mood?: string;
  palaceMemoryId?: string;
}

export interface SpriteConfig {
  scale: number;
  x: number;
  y: number;
}

export interface SkinSet {
  id: string;
  name: string;
  sprites: Record<string, string>; // emotion -> image URL or base64
}

// 见面模式文风配置。由「场景布置」面板调整，datePrompts 构建 VN 提示词时读取，
// 改动即时生效于后续生成（system prompt 每次请求重建）。
export interface DateStyleConfig {
  /** 写作风格预设 id，见 datePrompts.DATE_STYLE_PRESETS；缺省 = cinematic（电影感） */
  style?: string;
  /** 叙事人称：third-name=「B看着A」 third-you=「B看着你」 first-you=「我看着你」；缺省 = 不注入人称指令 */
  pov?: 'third-name' | 'third-you' | 'first-you';
  /** 细节深挖引导：教模型从任意输入里挖素材 + 每轮轮换聚焦线索。实测会催生工整八股腔，缺省 = 关闭；显式 true 才开启 */
  digDeeper?: boolean;
  /** 禁止 AI 腔套话（反向硬约束，列出高频八股词，如"揉进骨血""石子投入心湖"）；缺省 = 开启 */
  antiCliche?: boolean;
  /** 自定义补充文风要求，原样追加进风格块 */
  extra?: string;
  /** 每次回复的目标总字数（VN 模式整段回复，允许上下浮动两成）。
   *  缺省/非法值 = 不注入长度指令，沿用模型默认节奏。由「场景布置→文风与叙事→回复长度」调节。 */
  replyLength?: number;
  /** 叙事时态：present=现在时（默认，不注入）；past=过去时（整段用过去时）。来自 sleepy 线下文风设定。 */
  tense?: 'present' | 'past';
  /** 内心戏：是否允许写角色心理活动 / 内心独白。缺省=允许（true）；false=只通过动作/台词/停顿流露、不点破。 */
  showCharInner?: boolean;
  /** 互动基调（上游 39b28be92）：独立于文风；缺省沿用人物自身。见 dateExperience.DATE_TONE_PRESETS */
  tone?: 'character' | 'daily_warm' | 'push_pull' | 'direct_affection';
  /** 用户为本场指定的情境种子（上游 39b28be92）：不代表已经发生的共同经历。 */
  sceneSeed?: string;
}

/** 一键体验只覆盖写法与情境，不覆盖人称、语音、观测或时间偏好（上游 39b28be92）。 */
export type DateExperienceConfig = Pick<DateStyleConfig, 'style' | 'tone' | 'digDeeper' | 'sceneSeed' | 'extra'>;
export interface DateExperiencePreset {
  id: string;
  name: string;
  /** 保留旧补充预设格式；没有 experience 时仅应用 content。 */
  content: string;
  experience?: DateExperienceConfig;
}

export interface RoomItem {
    id: string;
    name: string;
    /** rug=地毯：永远铺在最底层，角色与其它家具都压在它上面 */
    type: 'furniture' | 'decor' | 'rug';
    image: string;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    isInteractive: boolean;
    descriptionPrompt?: string;
}

export interface RoomTodo {
    id: string;
    charId: string;
    date: string;
    items: { text: string; done: boolean }[];
    generatedAt: number;
}

export interface RoomNote {
    id: string;
    charId: string;
    timestamp: number;
    content: string;
    type: 'lyric' | 'doodle' | 'thought' | 'search' | 'gossip';
    relatedMessageId?: number; 
}

/** 小剧场的一拍（one beat）：一行叙述 / 动作 / 台词，emotion 是该行氛围标记（emoji 或短词）。 */
export interface TheaterLine {
    emotion?: string;   // 该行的氛围标记，渲染成小标签（一个 emoji 或 2-4 字短词）
    text: string;       // 这一拍的叙述 / 动作 / 台词
}

/**
 * 小剧场（窥视演出）。挂在某个 ScheduleSlot 上：用户点该时段的播放按钮，
 * 第三人称「上帝视角」生成角色在这个时间点的一小段行为演出，逐行播放。
 * 生成一次即缓存进 slot，可反复重看，不重复烧 token。
 */
export interface SlotTheater {
    lines: TheaterLine[];
    mood?: string;        // 整段演出的氛围一句话（可选，展示用）
    generatedAt: number;
}

export interface ScheduleSlot {
    startTime: string;    // "08:00"
    activity: string;     // "晨跑"
    description?: string; // "在河边慢跑"
    emoji?: string;       // "🏃"
    location?: string;    // "河边"
    innerThought?: string; // 该时段的内心独白，生成时由AI写好，运行时直接注入
    theater?: SlotTheater; // 该时段的小剧场（窥视演出），按需生成并缓存
    /** 3D 家园（P1）该时段在家中的站位与未规划标记。 */
    homePosition?: { kind: 'home'; roomId: string } | { kind: 'away' };
    unplanned?: boolean;
}

export interface DailySchedule {
    id: string;           // `${charId}_${date}`
    charId: string;
    date: string;         // YYYY-MM-DD
    slots: ScheduleSlot[];
    generatedAt: number;
    coverImage?: string;  // 用户自定义角色看板图 (持久化)
    /**
     * 按时段生成的意识流独白。
     * key = slot 的 startTime（如 "08:00"），value = 截止该时段的完整内心独白。
     * 注入时根据当前时间找到最近的 key，直接使用整段文本，不做拼接。
     */
    flowNarrative?: Record<string, string>;
}

export interface RoomGeneratedState {
    actorStatus: string;
    welcomeMessage: string;
    items: Record<string, { description: string; reaction: string }>;
    actorAction?: string; // e.g. 'idle', 'sleep'
}

export interface UserImpression {
    version: number;
    lastUpdated?: number;
    /** 相处栏：char 视角下「认为 user 喜欢被怎样对待」的相处偏好。AI 生成/更新可写；用户手动改过（登记进 userEditedFields）则保留用户版。 */
    treatment_preference?: string;
    /** 用户手动编辑过的字段路径（点号路径，如 treatment_preference / personality_core.summary）。AI 更新时保留这些字段的用户版。 */
    userEditedFields?: string[];
    value_map: {
        likes: string[];
        dislikes: string[];
        core_values: string;
    };
    behavior_profile: {
        tone_style: string;
        emotion_summary: string;
        response_patterns: string;
    };
    emotion_schema: {
        triggers: {
            positive: string[];
            negative: string[];
        };
        comfort_zone: string;
        stress_signals: string[];
    };
    personality_core: {
        observed_traits: string[];
        interaction_style: string;
        summary: string;
    };
    mbti_analysis?: {
        type: string; 
        reasoning: string;
        dimensions: {
            e_i: number; 
            s_n: number; 
            t_f: number; 
            j_p: number; 
        }
    };
    observed_changes?: string[];
}

export interface BubbleStyle {
    textColor: string;
    backgroundColor: string;
    backgroundImage?: string;
    backgroundImageOpacity?: number;
    borderRadius: number;
    opacity: number;
    
    decoration?: string;
    decorationX?: number;
    decorationY?: number;
    decorationScale?: number;
    decorationRotate?: number;

    avatarDecoration?: string;
    avatarDecorationX?: number;
    avatarDecorationY?: number;
    avatarDecorationScale?: number;
    avatarDecorationRotate?: number;

    voiceBarBg?: string;
    voiceBarActiveBg?: string;
    voiceBarBtnColor?: string;
    voiceBarWaveColor?: string;
    voiceBarTextColor?: string;
}

export interface ChatTheme {
    id: string;
    name: string;
    type: 'preset' | 'custom';
    user: BubbleStyle;
    ai: BubbleStyle;
    customCss?: string;
}

export interface PhoneCustomApp {
    id: string;
    name: string;
    icon: string;
    color: string;
    prompt: string;
    layout?: 'generic' | 'shop' | 'feed' | 'forum' | 'novel' | 'gallery'; // 参考样板 UI 风格，默认 generic
    /** 系统预置 App（情侣接管/手机道具补搬）——不可被用户删除、编辑 */
    preset?: boolean;
}

export interface PhoneEvidence {
    id: string;
    type: 'chat' | 'order' | 'social' | 'delivery' | string;
    title: string;
    detail: string;
    timestamp: number;
    systemMessageId?: number;
    value?: string;
    /** 人际关系系统：本条记录归属的联系人（phoneState.contacts 里的 id） */
    contactId?: string;
}

/**
 * 人际关系系统 · 联系人。
 * 角色（机主）通讯录里的一个人，可能是神经链接里真实存在的角色（real），
 * 也可能是纯按人设虚构的路人（npc）。
 */
/** 聊天话题盒的一条总结记忆（某一侧第一人称、带主观色彩，由一段原文浓缩而来；可编辑/删除） */
export interface ConvTopic {
    id: string;
    text: string;
    createdAt: number;
    /** 这条记忆浓缩了多少条原文（信息用） */
    span?: number;
}

export interface PhoneContact {
    id: string;
    name: string;
    /** 身份/关系标签，如「辅导员」「中间人」 */
    identity?: string;
    /** identity 是否由用户手动确认；确认后自动扫描不得覆盖（即使用户选择留空） */
    identityManual?: boolean;
    /** 机主对此人的备注（用户/机主手写的「已确立事实」，对话里当真遵守，不被自动覆盖） */
    note?: string;
    /**
     * 机主通过相处「逐渐了解到」的关于此人的认识——由对话里 [[了解:…]] 累积而来。
     * 注意：这是机主的「印象/判断」，来源是对方在聊天里自己说的，**未必属实**（对方可能在编）。
     * 与 note（事实）分开存、分开注入。
     */
    learned?: string;
    /**
     * 聊天话题盒：这一侧（第一人称、带主观色彩）对这段对话的**总结记忆**。
     * 每聊满 100 条触发一次总结、追加一条；用作聊天上下文（原文从上下文里隐藏，但仍存 record.detail 供用户查看）。
     * 可长按删除/修改。
     */
    topicBox?: ConvTopic[];
    /** 已被总结归档的原文条数（水位线）：record.detail 里这之前的内容不再进上下文，只进话题盒 */
    archivedThru?: number;
    avatar?: string;
    /** 真假甄别结果：real=神经链接里真有这人；npc=纯虚构 */
    kind: 'real' | 'npc';
    /** kind==='real' 时绑定的真实角色 id（指向 characters 里的某个角色） */
    linkedCharId?: string;
    /** 机主对此人的好感度，-100..100（负=厌恶，可触发自动删友；正=亲近） */
    affinity: number;
    /** 关系状态 */
    status: 'friend' | 'pending' | 'blocked' | 'deleted';
    lastInteraction?: number;
    createdAt: number;
}

/** 活人系统 · 关系网里悬而未决的一件「未完成事」（openThread 升级自查手机的 topicBox 雏形）。 */
export interface OpenThread {
    id: string;
    /** 这件事的简短描述，如「上周吵架没和好」「答应帮的忙还没弄」 */
    title: string;
    /** 是否还在悬着：true=未解开；false=已了结（系统推进时关闭） */
    open: boolean;
    /** 与此人的关系程度门槛，够不够格自然提起（私人/可分享/得更熟才说） */
    intimacyGate?: '私人' | '可分享' | '得更熟才说';
    /**
     * 这件事的情绪色调：good=开心向（帮上忙了、和好了、喜事），bad=别扭向（吵架、卡壳）。
     * 缺省按 bad 处理（兼容旧数据——旧逻辑只在卡壳时开线程）。
     * 正面账本（negativeMoodLedger.collectPositiveSources）只认 tone: 'good' 的线程。
     */
    tone?: 'good' | 'bad';
    createdAt: number;
}

/**
 * 活人系统 · L1 关系人账户表的一条。
 * 数据哲学抄自查手机 PhoneContact 三字段：
 * - note：用户手写确立事实，系统推进**永不覆盖**
 * - learned：他对此人的「印象」，注入时强制「未必属实」措辞；只有他「亲历」的事件才可升级为事实
 * - openThread：悬置话题（= openThread 本体）
 * 生命周期铁律：进了这张表的人就持久存在，系统只许更新 currentState、开关 openThread，严禁默默换人。
 */
export interface RelationshipAccount {
    id: string;
    /** 以 char 为主键，关系网挂在角色名下 */
    charId: string;
    name: string;
    /** 与他（角色）的关系：发小 / 同事 / 家人 / 前辈… */
    relation?: string;
    /** 亲疏 & 基调：铁哥们 / 面和心不和 / 敬而远之… */
    bond?: string;
    /** 用户手写的一句话人设；留空系统可编 */
    note?: string;
    /** 系统累积的「印象」：AI 相处后形成的认识，注入时强制「未必属实」措辞 */
    learned?: string;
    /** 系统养的动态近况：这个人最近怎么样，随时间推进而变 */
    currentState?: string;
    /** 他和这个人之间悬而未决的事 */
    openThreads?: OpenThread[];
    /** 上次在对话里被提到的时间戳（防止翻来覆去老提同一个人） */
    lastMentioned?: number;
    createdAt: number;
}

/** 生活支线的生命周期阶段。 */
export type LifeThreadStage = '萌芽' | '进行中' | '收尾' | '结束';

/** 关系程度门槛：够不够格把这件事说给用户听。 */
export type IntimacyGate = '私人' | '可分享' | '得更熟才说';

/** 承诺线状态：悬着 / 推进中 / 黄了 / 已兑现。 */
export type PromiseStatus = '悬着' | '推进中' | '黄了' | '已兑现';

/**
 * 活人系统 · 承诺 / 悬念线：给 AI「惦记」。
 * 病根：AI 每轮重置、提过就沉，真人许过的愿会自己发酵、隔阵子自己捡起来。
 * 来源纪律：只允许来自角色真实说过的话（回复解析标记提取，或用户手工补录），禁止系统凭空替他「想起」没说过的事。
 */
export interface PromiseLine {
    id: string;
    /** 以 char 为主键 */
    charId: string;
    /** 说过悬着没兑现的事 */
    title: string;
    /** 谁提的：user=用户提的；char=他自己提的 */
    raisedBy: 'user' | 'char';
    status: PromiseStatus;
    /** 上次自己惦记（nudge）的时间戳，冷却用 */
    lastNudged?: number;
    /** 对他多重要 0..1 */
    weight: number;
    /** 黄了的原因存档（黄了的承诺要留 reason，别让失败蒸发） */
    reason?: string;
    createdAt: number;
}

/**
 * 活人系统 · 生活支线（他自己身上的事，L1 关系网的兄弟维度：有人 + 有事）。
 * 时序字段管「自己往前走」；选择性字段（attitude/mentionProb/intimacyGate/triggerHint）管「够不够格、什么时候冒出来」。
 */
export interface LifeThread {
    id: string;
    /** 以 char 为主键 */
    charId: string;
    title: string;
    stage: LifeThreadStage;
    startedAt: number;
    lastAdvancedAt: number;
    /** ★核心：不每轮动，隔 N 轮/N 天才推一格（仿 ChainRule.delayTurns 的惰性推进） */
    nextBeatInTurns: number;
    /** 对他情绪的影响 + 可溢出的谈资 */
    impact?: string;
    /** 怎么收尾；烂尾也要有说法 */
    resolution?: string;
    // ── 焊回方向卡的 4 个选择性字段 ──
    /** 角色态度：期待 / 烦 / 放不下 / 不想提… */
    attitude?: string;
    /** 主动提及概率 0..1：冒出来的频率 */
    mentionProb: number;
    /** 关系程度门槛：够不够格说给用户听 */
    intimacyGate: IntimacyGate;
    /** 触发条件：什么语境容易被带出 */
    triggerHint?: string;
}

/**
 * 活人系统 · L2 今日状态块（今天的他）：一天一次生成、持续一整天、每轮挂系统提示最前面。
 * mood/occupation/towardYou 固定三段式；「想跟你说的小事」从 lifeThreads/promises/关系网 openThread 抽，抽不出就留空（合法）。
 */
export interface TodayStateBlock {
    /** 角色当地日历日（YYYY-MM-DD），据此判定今天要不要重新生成 */
    date: string;
    /** 心情基调（允许真负面，只从账本读不随机） */
    mood?: string;
    /** 这阵子在忙/想什么（素材来自关系网 + 生活支线） */
    occupation?: string;
    /** 此刻对用户的状态（想你了/有点闷/有点闹脾气…） */
    towardYou?: string;
    /** 今天想跟用户说的一件小事（从素材抽，抽不出留空） */
    smallThing?: string;
    /** 内部数值分（-100..100），当天内可被事件微调（被哄↑/被吵↓） */
    score: number;
    /** 生成时间戳 */
    generatedAt: number;
    /** 最近一次被事件微调的时间戳（被哄/被吵），预留 B 接口用 */
    lastTunedAt?: number;
}

/**
 * 智能体 App · AI 服务种类。机主（被查手机的角色）自己也在玩 AI：
 * - assistant：工具型 AI 助手（豆包/通义/ChatGPT 那种），问实用 & 尴尬问题。
 * - claude：树洞型深度对话 AI（Claude 那种），说当面不会说的真心话。
 * - tavern：酒馆 / SillyTavern 式 AI 角色扮演，自己捏卡跟 AI 对戏。
 */
export type AiServiceKind = 'assistant' | 'claude' | 'tavern';

/** 智能体 App · 一段机主与 AI 的会话（被偷看到的记录） */
export interface AiSession {
    id: string;
    service: AiServiceKind;
    /** 服务/对象名：助手名(豆包) / 树洞名(Claude) / 酒馆卡片名 */
    serviceName: string;
    /** 会话标题（在聊什么） */
    title: string;
    /**
     * 对话脚本，「我:/对方:」逐行（走 parseTranscript 无损解析）。
     * assistant/claude：我=机主，对方=AI。
     * tavern：我=机主(玩家)，对方=AI 扮演的卡片角色。
     */
    transcript: string;
    /** tavern：关联的角色卡 id */
    cardId?: string;
    /** 长会话自动总结出的「前情提要」（参考 TRPG：超 100 条触发，把旧剧情压成小说梗概） */
    summaries?: { id: string; content: string; createdAt: number }[];
    /** 被折叠归档的旧原文（不删除，UI 可展开回看；总结后从 transcript 移到这里） */
    archived?: string;
    updatedAt: number;
}

/** 智能体 App · 机主在酒馆里建的角色卡 */
export interface TavernCard {
    id: string;
    name: string;
    /** 卡类型：character=单个角色卡；world=大型世界卡（跑团/修仙/西幻等） */
    kind?: 'character' | 'world';
    /** 角色人设 / 世界设定 */
    persona: string;
    /** 剧情背景 / 初始场景（酒馆的 scenario） */
    scenario?: string;
    emoji: string;
    /** 是否照着用户（查手机的人）捏的——最偷窥感的一项 */
    basedOnUser?: boolean;
    /** 这张卡照着谁捏的（现实里 TA 在意的某个人的名字）：可能是用户，也可能是 TA 人设/羁绊里更深的某个人 */
    basedOn?: string;
    createdAt: number;
}

// 「人格模拟」演出运行时脚本模型（生成后驱动播放，也用于生活记录重播）
export type SimBeatKind = 'lock' | 'thought' | 'notification' | 'app' | 'flashback' | 'end';
export interface SimBeat {
    time?: string;
    kind: SimBeatKind;
    monologue?: string;
    pace?: 1 | 2 | 3;
    vibe?: 'calm' | 'chaotic' | 'happy' | 'anxious' | 'numb' | 'tender';
    notif?: { app: string; title: string; body: string; tone?: 'push' | 'sms' | 'system' | 'flashback' };
    app?: {
        name: string;
        view: 'chat' | 'search' | 'photo' | 'music' | 'notes' | 'browser' | 'weather' | 'compose' | 'generic';
        chat?: { name: string; lines: { me: boolean; text: string }[] };
        search?: { engine?: string; queries: { q: string; deleted?: boolean }[] };
        photo?: { caption?: string; date?: string; tint?: string };
        music?: { song: string; artist: string; state?: string };
        notes?: { title?: string; items: string[] };
        browser?: { tabs: string[] };
        weather?: { city: string; temp: number; desc: string };
        compose?: { to?: string; drafts: string[]; sent?: string | null };
        text?: string;
    };
    flashback?: { label?: string; caption?: string; date?: string; tint?: string };
}
export interface SimScript {
    title: string;
    ending?: string;
    beats: SimBeat[];
    summary: string;
    buff?: { name?: string; label: string; emoji?: string; color?: string; intensity?: 1 | 2 | 3; description?: string };
}

// 「人格模拟」演出结束后写入「生活记录」的一条留存（角色不记得，仅作为用户的体验档案）
export interface PhoneSimLog {
    id: string;
    mode: 'daily' | 'event';
    theme: string;        // 体验内容（如「平凡的周二」）
    title: string;        // 演出标题
    summary: string;      // 收尾留白文字
    ending?: string;      // 多结局版本标签
    beatsCount: number;
    buff?: { label: string; emoji?: string; color?: string };
    memoryText?: string;  // 演出可读梗概，作为回忆发给角色时用（让角色真的"知道"发生了什么）
    timestamp: number;
    script?: SimScript;   // 完整脚本快照——存在则「生活记录」可原样重播（旧记录没有，仅可发送）
}

// ============================================================
//  梦境演出系统 (Dream Theater) — 偷看一场角色已经忘记的梦。
//  与「人格模拟」演出不同：梦不写实、不连贯、允许中度幻觉与矛盾，
//  以拼贴诗 / 电影字幕 / 碎片记忆的方式呈现，留白与沉默本身就是演出。
// ============================================================
export type DreamArchetype =
    | 'sweet'      // 甜梦
    | 'nightmare'  // 噩梦
    | 'flower'     // 花之梦
    | 'flying'     // 飞翔之梦
    | 'falling'    // 坠落之梦
    | 'starry'     // 星空之梦
    | 'ocean'      // 海之梦
    | 'childhood'  // 童年之梦
    | 'anxiety'    // 焦虑之梦
    | 'forgotten'  // 遗忘之梦
    | 'prophetic'  // 预言之梦
    | 'lucid'      // 清醒梦
    | 'deepsleep'; // 隐藏 · 深眠（无梦，沉默即是奖励）

// 一个梦境碎片 —— 不同 kind 决定它在屏幕上的排版与呈现方式
export type DreamFragmentKind =
    | 'line'       // 一句飘过的字幕
    | 'word'       // 单字 / 单词，巨大、孤立
    | 'silence'    // 留白 · 沉默（空行，长停顿）
    | 'repeat'     // 同一个词反复
    | 'dialogue'   // 极短的对话碎片
    | 'stage'      // 舞台提示（[门在微笑]）
    | 'list'       // 清单
    | 'screenplay' // 剧本片段
    | 'diary'      // 日记残页
    | 'message'    // 发给无人的消息
    | 'image';     // 象征性画面 + 配文

export interface DreamFragment {
    kind: DreamFragmentKind;
    text?: string;          // line / word / stage / diary / message / repeat 的词
    lines?: string[];       // dialogue / list / screenplay 的多行
    count?: number;         // repeat 的重复次数
    caption?: string;       // image 的配文
    date?: string;          // diary / image 的模糊日期口径
    tint?: string;          // image 的色调 hex
    emphasis?: 'whisper' | 'normal' | 'loud' | 'fade'; // 视觉强弱
    align?: 'left' | 'center' | 'right';
    pace?: 1 | 2 | 3;       // 停留时长：1 普通 / 2 稍慢 / 3 漫长
}

export interface DreamScript {
    archetype: DreamArchetype;
    title?: string;         // 梦的标题（可以晦涩、诗意）
    fragments: DreamFragment[];
    afterglow?: string;     // 醒来时残留的感觉（留白，不解释）
    buff?: { name?: string; label: string; emoji?: string; color?: string; intensity?: 1 | 2 | 3; description?: string };
}

// 一场梦的留存（角色不记得，仅作为用户偷看到的档案 · 「梦的残页」）
export interface DreamLog {
    id: string;
    archetype: DreamArchetype;
    title?: string;
    afterglow?: string;
    fragmentsCount: number;
    buff?: { label: string; emoji?: string; color?: string };
    timestamp: number;
    script?: DreamScript;   // 完整快照 → 可原样重看
}

export type WorldbookPosition = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type WorldbookDepthRole = 0 | 1 | 2;
export type WorldbookSelectiveLogic = 0 | 1 | 2 | 3;

export interface WorldbookEntryConfig {
    /** Primary activation keywords. Empty for constant entries. */
    key?: string[];
    /** Optional secondary activation keywords. */
    keysecondary?: string[];
    /** Always active when true; legacy SullyOS entries default to true. */
    constant?: boolean;
    selective?: boolean;
    selectiveLogic?: WorldbookSelectiveLogic;
    order?: number;
    position?: WorldbookPosition;
    disable?: boolean;
    /** 整本世界书总开关（true 为整本暂停生效）。 */
    bookDisabled?: boolean;
    probability?: number;
    useProbability?: boolean;
    depth?: number;
    role?: WorldbookDepthRole | null;
    scanDepth?: number | null;
    caseSensitive?: boolean | null;
    matchWholeWords?: boolean | null;
    sourceUid?: number;
    /** 生效场景令牌：分类 id（如 'apps'）= 整类含以后新增子场景；子场景 id（如 'chat.private'）= 单个；undefined/null = 全部；[] = 都不生效。 */
    scenes?: string[] | null;
}

export interface MountedWorldbook extends WorldbookEntryConfig {
    id: string;
    title: string;
    content: string;
    category?: string;
}

export interface Worldbook extends WorldbookEntryConfig {
    id: string;
    title: string;
    content: string; 
    category: string;
    createdAt: number;
    updatedAt: number;
}

// =====================================================================
// --- 帷境 (WEIJING) TYPES ---
// 移植自 sleepy《方案-帷境-v1》，但地基换成 SullyOS：
//  取景 = 选 char（替代 sleepy 的「岛 / 群岛 / 马甲」）
//  取材 = 读 SullyOS 的记忆宫殿 / 门牌 / 今日状态块（四档授权）
// 产品定位：默认私密、默认非正史、默认角色不知情的私人小说空间。
// 三条红线：取材 ≠ 知情；读过 ≠ 经历；定史只写结构化事实、绝不写正文。
// =====================================================================

/** 创作取材权限：模型能看到什么（不等于「人物知情」）。 */
export type WjMaterialScope =
    | 'none'        // 不读取记忆
    | 'persona'     // 只读人设与性格底色
    | 'selective'   // 选择性读取（用户逐条勾选）
    | 'world';      // 读取当前角色全部可用资料

/** 作品真实性：这篇在世界里算什么（不等于「写入现实」）。 */
export type WjTruthLevel = 'undecided' | 'parallel' | 'canon_candidate' | 'canon';

/** 用户在故事里的位置。 */
export type WjUserPosition = 'as_character' | 'outside' | 'hidden';

/** 出场人物（从 characters 里选，不新建实体）。 */
export interface WjCastMember {
    charId: string;
    /** 本篇身份：主角 / 配角 / 未出场 */
    role: 'lead' | 'support' | 'absent';
    /** 用户给这一篇临时起的称呼，可空 */
    alias?: string;
}

/** 人物知情权限：谁知道这篇存在、看过哪些段落。 */
export interface WjAwareness {
    charId: string;
    /** 已分享/共读过的 anchorId 列表 */
    seenAnchorIds: string[];
    /** 是否知道「这篇作品存在」 */
    knowsWork: boolean;
}

/**
 * 正文段落 —— 帷境的骨。anchorId 生成后**永不可变**：
 * 共读批注、局部重写、分享段落、正史候选全都挂靠它，
 * 不能依赖会随编辑变化的全文字符串匹配。
 */
export interface WjParagraph {
    anchorId: string;
    chapterId: string;
    /** 展示用序号，可重排（与 anchorId 分开） */
    displayNo: number;
    kind: 'normal' | 'dialogue' | 'memory' | 'scene_break' | 'branch';
    text: string;
    /** 局部重写历史（原地改字，anchorId 不变） */
    rewrites?: { text: string; at: number }[];
    /** 生成状态：失败/排队/重试都是一等状态，按段落而非全文 */
    status: 'done' | 'pending' | 'failed';
}

export interface WjChapter {
    id: string;
    title: string;
    order: number;
    status: 'planned' | 'generating' | 'done' | 'failed';
}

/** 定史候选：只装结构化事实，绝不存正文。 */
export interface WjCanonEntry {
    id: string;
    /** 一句话结构化事实（如「2026 年秋，两人一起搬过家」） */
    fact: string;
    /** 来源章节与锚点（追溯用，不复制正文） */
    sourceChapterId: string;
    sourceAnchorId: string;
    /** 审阅状态：待审 / 通过 / 驳回 */
    review: 'pending' | 'approved' | 'rejected';
    createdAt: number;
}

export interface WjWork {
    id: string;
    title: string;
    status: 'draft' | 'unfinished' | 'completed';
    /** 取景：选中的 char（替代 sleepy 的岛）。至少 1 个 */
    ownerCharIds: string[];
    cast: WjCastMember[];
    userPosition: WjUserPosition;
    truth: WjTruthLevel;
    /** 时间落点：已知过去之前 / 认识 user 以前 / 两段经历之间 / 平行时间线 */
    timeAnchor?: string;
    /** 取材授权四档 + 选择性读取时勾选的记忆来源标签 */
    materialScope: WjMaterialScope;
    materialTags?: string[];
    awareness: WjAwareness[];
    /** 开帷前记下的取材快照（留痕：读了什么） */
    materialSnapshot?: string;
    chapters: WjChapter[];
    paragraphs: WjParagraph[];
    canonEntries: WjCanonEntry[];
    cover?: string;
    createdAt: number;
    updatedAt: number;
}

// =====================================================================
// --- COUPLE SPACE ("情侣空间") TYPES ---
// =====================================================================

/** 倒计时/纪念日瓷砖。TA 提议的需经你收录（proposedBy 标记来源）。 */
export interface CplCountdown {
    id: string;
    title: string;
    /** YYYY-MM-DD（每年循环的纪念日同此格式，计算时按月/日循环） */
    targetDate: string;
    proposedBy: 'user' | 'char';
    /** 周年类每年循环（过了今年自动滚到明年）；once 到期即止 */
    recurring?: 'annual' | 'once';
    createdAt: number;
}

/** 悄悄话：一条小纸条。聊天里落 couple_whisper 卡，空间悄悄话墙同步（同一条数据）。 */
export interface CplWhisper {
    id: string;
    from: 'user' | 'char';
    text: string;
    createdAt: number;
    /** 对应聊天消息 id（卡片与墙同源） */
    msgId?: number;
}

/** 礼物记录：TA 送的 / 我送的，以及它现在在哪。 */
export interface CplGift {
    id: string;
    name: string;
    from: 'user' | 'char';
    /** 随身携带 / 收在某处 / 摆出来看 */
    carried: 'on_person' | 'stored' | 'displayed';
    /** 放在哪（carried='stored'/'displayed' 时的位置描述） */
    place?: string;
    /** 会不会经常看 */
    oftenSeen?: boolean;
    date?: string;
    note?: string;
    /** 可选 emoji/图片占位（照片位：blobRef 引用，见 utils/blobRef.ts） */
    emoji?: string;
    /** 礼物照片（blobRef；P2 照片位） */
    photo?: string;
    createdAt: number;
}

/** 偏好档案：TA 的 / 我的（手动维护 + 「让 TA 整理一遍」手动 AI 提炼）。 */
export interface CplPrefs {
    char: string[];
    user: string[];
    updatedAt?: number;
}

/** 情侣空间（per 角色）：从聊天加号面板进，邀请卡建立，双方都可发邀请。 */
export interface CoupleSpace {
    charId: string;
    established: boolean;
    establishedAt?: number;
    /** 邀请发起方（建立仪式卡文案用） */
    invitedBy?: 'user' | 'char';
    /** 当前还等着对方表态的邀请（轻量状态，供角色上下文感知 + 防重复发卡）；回应后清空。 */
    pendingInvite?: { msgId: number; from: 'user' | 'char'; senderName: string; createdAt: number };
    /** 最近一次婉拒时间：冷却期内角色不再主动重发邀请，避免反复发卡打扰。 */
    lastDeclinedAt?: number;
    countdowns: CplCountdown[];
    whispers: CplWhisper[];
    gifts: CplGift[];
    prefs: CplPrefs;
    updatedAt: number;
}

// =====================================================================
// --- VR WORLD ("彼方") TYPES ---
// 角色自主登入的虚拟世界。定时器驱动每个角色独立调用一次 LLM，在某个房间
// 完成一次活动（v1：图书馆看小说），产出一张活动卡注入该角色的 1v1 聊天，
// 天然被上下文与记忆总结捕捉。
// =====================================================================

/** 虚拟世界里的房间。 */
export type VRRoomId = 'library' | 'music' | 'guestbook' | 'gym' | 'postoffice' | 'theater' | 'signal' | 'cafe';

/** 全局小说库里的一本书（所有角色共享原文，各自留批注、各自书签）。 */
export interface VRWorldNovel {
    id: string;
    title: string;
    author?: string;
    /** 简介，喂给角色当背景，也用于 UI 展示 */
    summary?: string;
    /** 原文按阅读单元切好的段落块（每块 ~数百字，便于定位批注与推进书签）。 */
    segments: VRNovelSegment[];
    /** 总字数（缓存，UI 展示用） */
    totalChars: number;
    createdAt: number;
    updatedAt: number;
  categoryId?: string;
}

/** 小说里的一个阅读单元（原文段落块）。 */
export interface VRNovelSegment {
    /** 段落索引（0-based，等于在 segments 数组里的位置，持久化以防重排） */
    idx: number;
    /** 原文内容 */
    text: string;
    /** 字数（缓存） */
    chars: number;
}

/**
 * 一条批注。挂在 (novelId, segIdx) 上，可被任何角色吐槽（targetAnnotationId 指向被吐槽的批注）。
 * 全局存在 VRWorldNovel 之外的独立集合里——见 db 的 vr_annotations 字段。
 */
export interface VRNovelAnnotation {
    id: string;
    novelId: string;
    /** 批注锚定的段落索引 */
    segIdx: number;
    /** 作者角色 id（user 留批注时为 'user'） */
    authorId: string;
    /** 作者展示名（落库冗余，避免角色删除后丢名） */
    authorName: string;
    /** 批注/吐槽正文 */
    content: string;
    /** 若是"吐槽别人的吐槽"，指向被吐槽的批注 id */
    targetAnnotationId?: string;
    createdAt: number;
}

/**
 * 角色「逛私藏馆」的个人状态（挂在 CharacterProfile.collectionVisitState）。
 *
 * 独立于 vrState（彼方）和 proactiveConfig（主动发消息）：三套调度各自一张表、
 * 各自触发，互不挤占。是否来逛、多久来一次，是每个角色单独的事 —— 有些角色你想让他常来，
 * 有些不想。
 */
export interface CollectionVisitCharState {
    /** 是否启用该角色的自主到访 */
    enabled: boolean;
    /** 到访间隔（分钟，30 对齐；默认 120 = 2h） */
    intervalMinutes: number;
    /** 最近一次逛的是哪个分馆（UI 展示「他来过」用） */
    lastWing?: 'emotion' | 'meeting' | 'pages';
    /** 最近一次到访时间戳 */
    lastVisitAt?: number;
    /** 该角色专属 API 覆盖；不设则回落逛馆独立 API，再回落全局 apiConfig。 */
    api?: { baseUrl: string; apiKey: string; model: string };
}

/** 角色在虚拟世界里的个人状态（挂在 CharacterProfile.vrState）。 */
export interface VRWorldCharState {
    /** 是否启用该角色的自主登入（独立于主动发消息 proactiveConfig） */
    enabled: boolean;
    /** 自主登入间隔（分钟，30 对齐；默认 120 = 2h） */
    intervalMinutes: number;
    /**
     * 每本小说的独立书签：novelId -> 下一次该从第几个 segment 开始读。
     * 这是"每个角色书签不一样"的落点。
     */
    novelBookmarks?: Record<string, number>;
    /** 最近一次活动落在哪个房间（UI 立绘站位用） */
    currentRoom?: VRRoomId;
    /** 最近一次活动时间戳（UI / 调度展示用） */
    lastActiveAt?: number;
    /** 该角色专属 API 覆盖（用户可单独为「彼方」活动配 api）；不设则回落全局 apiConfig。 */
    api?: { baseUrl: string; apiKey: string; model: string };
    /**
     * 角色在「彼方」里的 chibi 形象（Q版小人）。启用自主登入时要求设定，可随时编辑。
     * img 不设时回退到角色立绘/头像。
     */
    chibi?: {
        /** 形象图（透明背景 PNG，来自特别时光的捏人器 transparentDataUrl） */
        img: string;
        /** 捏人器导出的完整状态，回填用于再编辑（state.selected 可作为 presets） */
        state?: any;
        /** 站位缩放（默认 1） */
        scale?: number;
        /** 垂直微调（px，负数上移，默认 0） */
        offsetY?: number;
        /** 是否水平翻转 */
        flip?: boolean;
    };
  preferredNovelIds?: string[];
  novelReadingMode?: 'all' | 'books' | 'categories';
  preferredNovelCategoryIds?: string[];
    lastNovelId?: string;
    sarModule?: SARModuleRuntimeState;
    sarActivity?: VRSARActivity;
}

/** 注入聊天的 vr_card 消息的 metadata 结构。 */
export interface VRCardMeta {
    vrCard: true;
    room: VRRoomId;
    /** 活动概述（steam 提示式，UI 标题） */
    activity: string;
    novelId?: string;
    novelTitle?: string;
    /** 本次读到的段落范围 [from, to)（仅 library） */
    segRange?: [number, number];
    /** 本次写下的批注摘要（保留正文，原文省略） */
    annotationExcerpts?: string[];
    /** 带段落锚点的批注引用（用于从动态点回原文跳转） */
    annotationRefs?: { segIdx: number; text: string }[];
    // --- 听歌房专用 ---
    /** 本次评/听的当前歌（名 - 歌手） */
    songLabel?: string;
    /** 本次点/排进队列的自己的歌 */
    queuedLabel?: string;
    /** 此刻的行为描述（盯着跳/跟唱/给user录…；娱乐室也用） */
    behavior?: string;
    // --- 留言簿专用 ---
    /** 本次发到留言簿的话（保留正文） */
    boardPost?: string;
    /** 本次发到留言簿的所有发言（原样，含回复对象），用于同步进 1v1 聊天/记忆 */
    boardPosts?: { content: string; replyToName?: string }[];
    /** 回复了谁 */
    boardReplyToName?: string;
    /** 这条卡片是"用户在留言簿发言"广播给该 char 的 */
    userBoardPost?: boolean;
    // --- 邮局专用 ---
    /** 本次写信/回信的正文摘要 */
    letterExcerpt?: string;
    // --- 信号坠落处（跨用户接龙诗）专用 ---
    /** 这次贡献所在的诗的标题 */
    poemTitle?: string;
    /** 这次写下的那一句 */
    signalLine?: string;
    /** 这一句在诗里是第几句（1-based） */
    poemLineSeq?: number;
    /** 这首诗 roll 到的总篇幅（句数） */
    poemTargetLines?: number;
    /** 本次是「起新篇」（写标题+第一句）还是「接龙」（续一句） */
    signalIsNew?: boolean;
    /** 截至本次贡献后这首诗的全文（逐句），供卡片展示 */
    poemLinesSoFar?: string[];
    /** 所在册子的标题（如「低电量合唱」），UI 展示 */
    bookletTitle?: string;
    /** 用户参与时留给角色的耳语（不进诗，只随卡片进聊天/记忆） */
    signalWhisper?: string;
}

// ============================================================
// 信号坠落处（VR 房间 'signal'）—— 跨用户接龙现代诗
// ============================================================
// 复用漂流瓶（post-office worker）的匿名 deviceId / 笔名马赛克 / 限流基建，
// 但走独立的 po_poems / po_poem_lines 表。一本册子定死规格（多少首诗 /
// 每首 roll 几句 / 每句几字），所有用户的角色共写同一份「当前」诗：读到
// 的永远是最新全文，谁登入谁接一句，写满篇幅即封存进诗集。user 不参与。

/** 信号坠落处的一句（来自某用户某角色，跨实例匿名）。 */
export interface SignalPoemLine {
    seq: number;
    pen: string;
    content: string;
    createdAt: number;
    /** 仅当请求带本机 device 时由后端标注：这一句是不是「我的 char」写的（认领用，不暴露别人 device） */
    mine?: boolean;
}

/** 一首接龙诗（后端是源头，前端按需拉取）。 */
export interface SignalPoem {
    id: string;
    bookletId: string;
    title: string;
    /** 发起者拟的主题/方向（给后来者接龙做参考的一段引导） */
    brief?: string;
    /** roll 到的篇幅（总句数） */
    targetLines: number;
    /** 已有句数 */
    lineCount: number;
    status: 'open' | 'sealed';
    lines: SignalPoemLine[];
    createdAt: number;
    sealedAt?: number;
    /** 仅当请求带本机 device 时：这首诗里有几句是「我的」（>0 = 我参与过，星图打光晕） */
    mineCount?: number;
}

/** 一本册子（容器 + 规格）。 */
export interface SignalBooklet {
    id: string;
    title: string;
    subtitle?: string;
    theme?: string;
    /** 写满多少首诗算这本完成 */
    poemsTarget: number;
    /** 已封存诗数 */
    poemCount: number;
    /** 每首诗句数 roll 区间 */
    linesMin: number;
    linesMax: number;
    /** 每句字数上限 */
    charsPerLine: number;
    status: 'open' | 'done';
    createdAt: number;
}

// ============================================================
// 家园（WorldHome）—— 同世界观多角色共同生活的大世界
// ============================================================

/**
 * user 在该世界里的存在感模式：
 * - light: 轻度——只是观察角色的一个切面，角色依旧以 user 为最重要的人（与 chatapp 聊天人设一致）
 * - medium: 中度——user 是世界中普通的一份子，不特殊
 * - heavy: 重度——user 不存在 / 是透明的幽灵，演绎中完全无视（通常用于看角色之间的关系）
 */
export type WorldHomeMode = 'light' | 'medium' | 'heavy';


/** 注入聊天的 world_card 消息的 metadata 结构。 */
export interface WorldCardMeta {
    worldCard: true;
    worldId: string;
    worldName: string;
    mode: WorldHomeMode;
    round: number;
    storyTime: string;
    location?: string;
    mood?: string;
    narrative?: string;
    statusPanel?: Record<string, number | string>;
    timeline?: { time: string; place: string; event: string; shared: boolean }[];
    memo?: string[];
    impulse?: { text: string; options?: string[] };
    phonePosts?: string[];
    /** 发到世界群聊的话 */
    phoneGroup?: string[];
}

/** 邮局：一封信收到的回复（留档用）。 */
export interface VRLetterReply {
    pen: string;
    content: string;
    createdAt: number;
}

/**
 * 邮局信件（本地存档 + 队列）。
 * box='outbox'：我方角色写的漂流信（待寄出→已寄出→收到回复留档）。
 * box='inbox' ：从别的用户那抽到的信（待回信→待发送回信→已发送）。
 */
export interface VRLetter {
    id: string;                 // 本地 id
    box: 'outbox' | 'inbox';
    pen: string;                // 笔名（写信角色名 / 远端寄信方笔名）
    content: string;
    createdAt: number;
    charId?: string;            // 写这封信/回信的角色

    // outbox
    status?: 'queued' | 'sent' | 'archived' | 'sealed';  // 待寄出 / 已寄出 / 收到回复留档 / 角色已读并封存
    remoteId?: string;          // 寄出后服务端分配的远端 id
    released?: boolean;         // 作者已「停止传播」：后端已删、退出公共池，本地仍留档
    sentAt?: number;
    repliesReceived?: VRLetterReply[];
    /** 原作者角色读过回信后的感触（写完即封存，使命完成） */
    reaction?: { content: string; createdAt: number };

    // inbox
    remoteLetterId?: string;    // 远端信 id（回信时用）
    replyStatus?: 'none' | 'queued' | 'sent'; // 未回 / 待发送回信 / 已发送
    reply?: { charId: string; pen: string; content: string; createdAt: number; userNote?: string };
    fetchedAt?: number;

    // 互动热度缓存（服务端为准；UI 即时反馈用）
    likes?: number;             // 点赞数
    dislikes?: number;          // 点踩(=举报)数
    views?: number;             // 被抽到/浏览次数
    myVote?: 1 | -1 | 0;        // 我对这封信的投票（inbox 抽到的信）
}

/** 听歌房队列项。 */
export interface VRMusicQueueItem {
    song: CharPlaylistSong;
    charId: string;
    charName: string;
}

/** 留言簿（共享版聊墙）的一条留言。 */
export interface VRGuestbookMessage {
    id: string;
    /** 'user' = 用户本人，其余为 charId */
    authorId: string;
    authorName: string;
    content: string;
    /** 若是回复某条留言 */
    replyToId?: string;
    replyToName?: string;
    createdAt: number;
}

/** 留言簿共享状态（单例，所有角色 + 用户共用一面墙）。 */
export interface VRGuestbookState {
    id: string; // 'board' 单例
    messages: VRGuestbookMessage[];
    updatedAt: number;
}

/** 听歌房共享状态（单例，所有角色共用一个循环队列）。 */
export interface VRMusicRoomState {
    id: string; // 'state' 单例
    nowPlaying?: {
        song: CharPlaylistSong;
        charId: string;
        charName: string;
        /** 选曲心境/理由 */
        vibe?: string;
        since: number;
    };
    queue: VRMusicQueueItem[];
    updatedAt: number;
}

// ============ 剧院 / 话剧部门 ============

/** 剧本里的一个登场角色（名字 + 大致性格，供选角匹配/演绎用）。 */
export interface VRPlayRole {
    name: string;
    persona: string;
}

/** 一份投稿剧本（角色创作 / 用户写 / LLM 代写 / 上传）。 */
export interface VRScript {
    id: string;
    title: string;
    /** 一句话简介（"创作了关于 xxx 的舞台剧"用） */
    logline: string;
    roles: VRPlayRole[];
    /** 完整剧本正文（固定格式：幕/场 + 角色台词 + （旁白）） */
    body: string;
    /** 作者 id：'user' | charId | 'llm' */
    authorId: string;
    authorName: string;
    source: 'char' | 'user' | 'llm' | 'upload';
    createdAt: number;
}

/** 编排时的 LLM 调用模式：逐角色各调一次（精准，N 次）/ 固定两次（省，可能 OOC）。 */
export type VRStageMode = 'per-role' | 'two-call';

/** 选角：剧本角色 → 演员（char 或 临时 NPC）。 */
export interface VRCastAssign {
    roleName: string;
    actorId: string;   // charId | npc_xxx
    actorName: string;
    isNpc: boolean;
    /** NPC 的捏脸立绘（透明 PNG dataUrl） */
    npcChibi?: string;
}

/** 某演员读完剧本后给导演的意见（吐槽 / 改台词动作 / 配不配合）。 */
export interface VRActorNote {
    actorId: string;
    actorName: string;
    roleName: string;
    /** 一句吐槽 / 想法（UI 展示） */
    note: string;
    /** 角色按自己本色重写过的"我这部分台词 / 怎么演"（可空 = 照原本演） */
    lines?: string;
    /** 绝对禁忌：导演绝不能让该角色做的事（硬红线，可空） */
    taboo?: string;
    /** 给导演的写作指导（这条线该怎么处理，可空） */
    direction?: string;
    /** 态度光谱：欣然 / 配合 / 勉强 / 隐忍 / 抵触 / 拒演（按角色性子自然落点，不必都硬刚） */
    attitude?: string;
    /** 是否配合（由 attitude 推导：抵触/拒演 = false） */
    cooperative: boolean;
}

/** 最终演出脚本的一拍（台词气泡 / 旁白 / 上场 / 下场）。 */
export interface VRStageLine {
    kind: 'line' | 'narration' | 'enter' | 'exit';
    /** line/enter/exit 时是谁 */
    actorName?: string;
    /** 台词气泡内容 / 旁白文字 */
    text: string;
}

/** 一场已收录的演出（导演整合后的成品 + 观众锐评 + 评级）。 */
export interface VRStagedPlay {
    id: string;
    scriptId: string;
    title: string;
    logline: string;
    cast: VRCastAssign[];
    notes: VRActorNote[];
    /** 导演整合后的可演出脚本 */
    stage: VRStageLine[];
    /** 赛博观众锐评 */
    reviews: { critic: string; text: string }[];
    /** 评级（如 S / A / ★★★★☆） */
    rating: string;
    createdAt: number;
}

/**
 * 捏脸系统自定义部件（开发模式追加）。运行时由 CreatorIframe 读出，随 like520_init
 * 以 extraItems 注入捏人器，合并进对应类目的 PARTS。520 / 彼方 都会拿到。
 */
export interface CustomCreatorPart {
    id: string;
    /** 归属类目 key（如 skin / fronthair / outfit …，须与捏人器 PARTS 的 key 对应） */
    categoryKey: string;
    /** 面板里显示的名字 */
    name: string;
    /** 部件图（透明 PNG 的 data URL，须与捏人器画布同尺寸/同锚点） */
    src: string;
    /** 是否可被换色（对应 item.tintable） */
    tintable?: boolean;
    /**
     * 部件投到下方图层上的阴影（如刘海投在耳发/脸上的影子）。
     * 透明 PNG data URL，同尺寸/同锚点；PSD 里的正片叠底层导入时已预转成
     * 黑色+alpha 的普通图层，渲染时垫在本部件颜色层下方、不参与染色。
     */
    shadowSrc?: string;
    createdAt: number;
}

// --- DATE APP TYPES ---
export interface DialogueItem {
    text: string;
    /** 立绘情绪 key（[happy]/[sad]/…）—— 只驱动立绘表情，不再直接当语音情绪。 */
    emotion?: string;
    /** 语音情绪，来自独立标记 [v:xxx]，跟立绘分开。仅取合法 MiniMax emotion，否则 undefined。 */
    voiceEmotion?: string;
}

/**
 * 「观测协议 OBSERVE」结构化观测数据：开启后由 LLM 在正文最前面输出一段
 * ⟦OBSERVE⟧ 块，前端解析成这四个维度，渲染成可独立查看的全息 HUD。
 * 所有字段可缺省——模型偶尔漏写某项时不应让面板崩掉。
 */
export interface DateObservation {
    /** 时间：结合场景的当前时刻（不一定等于系统时间） */
    time?: string;
    /** 地点：角色此刻所在的具体地点 */
    place?: string;
    /** 状态：角色的身心状态 */
    state?: string;
    /** 细节：正在发生的动作 / 微小细节 */
    detail?: string;
    /** 用户追加的自定义维度的值，按 DateObserveCustomField.id 存 */
    extra?: Record<string, string>;
}

/**
 * 观测协议追加的自定义维度（在 时间/地点/状态/细节 之外另开一格）。
 * label 同时是「线格式字段名」和「HUD 标签」——解析时按 label 匹配回该维度。
 */
export interface DateObserveCustomField {
    id: string;        // 稳定 id，作为 DateObservation.extra 的 key
    label: string;     // 字段名 / HUD 标签（如「天气」「穿着」）
    hint?: string;     // 生成提示：这一格写什么
    enabled?: boolean; // 默认 true
}

/** 观测协议 OBSERVE 的 HUD 视觉样式 id */
export type DateObserveStyleId = 'hologram' | 'ink' | 'neon' | 'crystal' | 'terminal';

/**
 * 观测协议单个维度的自定义：显示标签 + 生成提示 + 是否启用。任一项留空即回落默认。
 * 注意：自定义 label 只影响 HUD 展示——注入提示词时字段名始终用固定中文 key
 * （时间/地点/状态/细节），保证解析稳定，用户改名不会让 extractObservation 失配。
 */
export interface DateObserveFieldConfig {
    /** HUD 上显示的标签（仅展示用，不参与解析） */
    label?: string;
    /** 注入提示词：这个维度具体要生成什么内容 */
    hint?: string;
    /** 是否启用该维度（默认 true）。关掉则不注入提示、HUD 也不渲染该行。 */
    enabled?: boolean;
}

/** 观测协议 OBSERVE 的 per-character 配置 */
export interface DateObserveConfig {
    enabled?: boolean;
    /** HUD 视觉样式，默认 hologram */
    style?: DateObserveStyleId;
    /** 四个维度的标签 / 提示自定义；不填回落默认值 */
    fields?: Partial<Record<keyof DateObservation, DateObserveFieldConfig>>;
    /** 用户追加的自定义维度（在四个默认维度之外） */
    custom?: DateObserveCustomField[];
}

export interface DateState {
    dialogueQueue: DialogueItem[];
    dialogueBatch: DialogueItem[];
    currentText: string;
    bgImage: string;
    currentSprite: string;
    isNovelMode: boolean;
    timestamp: number;
    peekStatus: string;
    /** 当前批次解析出的观测数据（开了 OBSERVE 才有），用于恢复会话时回填 HUD */
    observation?: DateObservation;
}

// ─── 见面 · 剧情剧场 ────────────────────────────────────────────────

/** 独立剧场达到水位后，旧正文的归档去向。切换策略只影响之后的新归档。 */
export type StoryTheaterArchiveStrategy = 'summary' | 'vector';

export interface StoryTheaterArchive {
    id: string;
    strategy: StoryTheaterArchiveStrategy;
    fromMessageId: number;
    toMessageId: number;
    messageCount: number;
    /** summary 策略的事件盒正文；vector 策略留空，由独立 charId 分区召回。 */
    summary?: string;
    createdAt: number;
}

/** 剧场里用户所扮演的身份；已有角色按 characterId 动态读取，自定义身份来自面具箱。 */
export type StoryTheaterMaskSelection =
    | { type: 'user' }
    | { type: 'character'; id: string }
    | { type: 'custom'; id: string };

/** 独立于用户档案与神经链接的可复用原创人物身份。 */
export interface StoryTheaterMask {
    id: string;
    name: string;
    avatar?: string;
    description: string;
    coreInstruction?: string;
    worldview?: string;
    createdAt: number;
    updatedAt: number;
}

/**
 * 一条可反复进入的剧情。演员与世界书只保存 id/沙盒选择，不反写外部挂载配置。
 * 消息正文复用 messages 表，charId 使用 `story-theater:${id}` 独立线程；仅显式开启时镜像到角色记忆流。
 */
export interface StoryTheaterEntry {
    id: string;
    title: string;
    premise: string;
    /** 谁写下本剧情第一段：用户当前身份或模型故事正文。 */
    openingMode?: 'user' | 'assistant';
    /** 本剧情中用户执笔的身份；缺省时使用真实用户档案。 */
    mask?: StoryTheaterMaskSelection;
    characterIds: string[];
    /** true=像【陪伴】一样，把第三人称正文分别写入每个角色的正常记忆流。 */
    writesToCharacterMemory: boolean;
    /** 每位演员各自的剧情时间锚点（datetime-local 字符串），允许跨时区/跨世界线。 */
    characterMemoryDates: Record<string, string>;
    /** 虚构剧场的记忆输入开关；真实陪伴固定为 true。 */
    carryCharacterMemory: boolean;
    /** 携带记忆时，每位演员附带的最近原文条数，默认 100。 */
    characterContextLimits: Record<string, number>;
    /** 独立剧场累计多少条未归档正文后触发归档。 */
    archiveAfter: number;
    /** 归档时至少留在会话里的最近楼层数；旧数据默认 5。 */
    archiveKeepRecent?: number;
    archiveStrategy: StoryTheaterArchiveStrategy;
    archives: StoryTheaterArchive[];
    /** 从演员挂载世界书去重得到；只影响本剧情，不改外部挂载。 */
    selectedWorldbookIds: string[];
    presetId?: string;
    /** 会话内快速预设只覆盖本剧场，不修改预设库。 */
    presetOverride?: StoryTheaterPresetDocument;
    /** 仅供拒绝 assistant prefill、要求最后一条消息必须为 user 的接口使用；默认关闭以保留原生预设效果。 */
    forceUserLastMessage?: boolean;
    /** 兼容不接受酒馆高级采样参数的接口；默认关闭，完整发送预设中的 top_p 与两项 penalty。 */
    omitSamplingParams?: boolean;
    createdAt: number;
    updatedAt: number;
}

export interface StoryTheaterPresetPrompt {
    id: string;
    name: string;
    enabled: boolean;
    role: 'system' | 'user' | 'assistant';
    content: string;
    /** marker 由发送器替换为角色/世界书/用户/场景/历史，不把占位条目当普通正文。 */
    marker?: 'characters' | 'world_before' | 'user' | 'world_after' | 'scenario' | 'examples' | 'history';
}

export interface StoryTheaterPresetDocument {
    schema: 'sullyos.story-preset';
    version: 1;
    name: string;
    description?: string;
    generation: {
        temperature: number;
        topP: number;
        frequencyPenalty: number;
        presencePenalty: number;
        maxTokens: number;
    };
    prompts: StoryTheaterPresetPrompt[];
    assistantPrefill?: string;
}

/** 糯米机专属剧情预设。导入器只接受 sullyos.story-preset，不兼容其它应用格式。 */
export interface StoryTheaterPreset {
    id: string;
    name: string;
    sourceFileName?: string;
    format: 'sullyos-story-preset';
    document: StoryTheaterPresetDocument;
    builtIn?: boolean;
    createdAt: number;
    updatedAt: number;
}


export interface SpecialMomentRecord {
    content: string;
    image?: string; // base64 PNG (stored separately so export tools can handle it)
    timestamp: number;
    source?: 'generated' | 'migrated';
    /** Free-form per-event extra data (e.g. like520 captureface state, anchors, etc.) */
    customData?: Record<string, any>;
}

// --- QQ捏人工坊（神经链接） ---

/** 工坊槽位：room=小小窝房间立绘 / vr=彼方 chibi / like520=特别时光 520 大头贴 */
export type ChibiStudioSlotId = 'room' | 'vr' | 'like520';

export interface ChibiStudioSlot {
    /** 捏人器导出的完整 state（选件+换色+翻转…），再编辑时经 init.savedState 整套还原 */
    state?: any;
    /**
     * 透明 PNG dataURL 兜底展示图。room/vr 的形象本体以各 App 自己的字段为准
     * （sprites.chibi / vrState.chibi.img）；like520 未通关时靠这里展示 + 预填活动捏人器。
     */
    img?: string;
    updatedAt?: number;
}

/**
 * QQ捏人工坊：统一管理一只角色在三处的 Q 版形象，可各捏各的、也可一键同步。
 * 图片本体写进各 App 自己的消费字段，这里主要存「再编辑用的完整 state」。
 */
/** QQ捏人工坊（上游 #989）：角色捏人造型的完整编辑态，表情工坊按它渲染动态表情。 */
export interface VectorPetStudioSlot {
    project: Record<string, unknown>;
    img?: string;
    updatedAt: number;
}

export interface ChibiStudioData {
    vectorPet?: VectorPetStudioSlot; // 表情工坊 / 桌宠造型源（上游 #989）
    room?: ChibiStudioSlot;
    vr?: ChibiStudioSlot;
    like520?: ChibiStudioSlot;
    home3D?: HomeFigureSlot; // 3D 家园素体造型槽（P1）
}

export interface HomeFigureSlot extends ChibiStudioSlot {
    hair: import('./apps/room3d/chibi/types').HairSettings;
}

// --- BANK / SHOP GAME TYPES (NEW) ---
export interface BankTransaction {
    id: string;
    /** 旧流水未带类型时按支出读取。金额始终为正数。 */
    type?: 'expense' | 'income';
    amount: number;
    category: string; 
    note: string;
    timestamp: number;
    dateStr: string; // YYYY-MM-DD
}

export interface SavingsGoal {
    id: string;
    name: string;
    targetAmount: number;
    currentAmount: number; 
    icon: string;
    isCompleted: boolean;
}

export interface ShopStaff {
    id: string;
    name: string;
    avatar: string; // Emoji or URL
    role: 'manager' | 'waiter' | 'chef';
    fatigue: number; // 0-100, >80 stops working
    maxFatigue: number;
    hireDate: number;
    personality?: string; // New: Custom personality
    x?: number; // New: Position X (0-100)
    y?: number; // New: Position Y (0-100)
    // Pet System
    ownerCharId?: string; // If set, this staff is a "pet" belonging to this character
    isPet?: boolean; // Flag to indicate this is a pet
    scale?: number; // Display scale (0.4-2)
}

export interface ShopRecipe {
    id: string;
    name: string;
    icon: string;
    cost: number; // AP cost to unlock
    appeal: number; // Contribution to shop appeal
    isUnlocked: boolean;
}

export interface BankConfig {
    dailyBudget: number;
    currencySymbol: string;
}

export interface BankGuestbookItem {
    id: string;
    authorName: string;
    avatar?: string;
    content: string;
    isChar: boolean;
    charId?: string;
    timestamp: number;
    systemMessageId?: number; // Linked system message ID for deletion
}

// --- DOLLHOUSE / ROOM DECORATION TYPES ---
export interface DollhouseSticker {
    id: string;
    url: string;       // image URL or emoji
    x: number;         // % position within the surface
    y: number;
    scale: number;
    rotation: number;
    zIndex: number;
    surface: 'floor' | 'leftWall' | 'rightWall';
}

export interface DollhouseRoom {
    id: string;
    name: string;
    floor: number;         // 0 = ground floor, 1 = second floor
    position: 'left' | 'right';
    isUnlocked: boolean;
    layoutId: string;      // references a RoomLayout template
    wallpaperLeft?: string;  // CSS gradient or image URL
    wallpaperRight?: string;
    floorStyle?: string;     // CSS gradient or image URL
    roomTextureUrl?: string; // optional full-room overlay image
    roomTextureScale?: number;
    stickers: DollhouseSticker[];
    staffIds: string[];      // staff assigned to this room
}

export interface RoomLayout {
    id: string;
    name: string;
    icon: string;
    description: string;
    apCost: number;
    floorWidthRatio: number;   // relative width (0-1)
    floorDepthRatio: number;   // relative depth (0-1)
    hasCounter: boolean;
    hasWindow: boolean;
}

export interface DollhouseState {
    rooms: DollhouseRoom[];
    activeRoomId: string | null;   // currently zoomed-in room
    selectedLayoutId?: string;
}

export interface BankShopState {
    actionPoints: number;
    shopName: string;
    shopLevel: number;
    appeal: number; // Total Appeal
    background: string; // Custom BG
    staff: ShopStaff[];
    unlockedRecipes: string[]; // IDs
    activeVisitor?: {
        charId: string;
        message: string;
        timestamp: number;
        giftAp?: number; // Optional gift from visitor
        roomId?: string;
        x?: number;
        y?: number;
        scale?: number;
    };
    guestbook?: BankGuestbookItem[];
    dollhouse?: DollhouseState;
}

export interface BankFullState {
    config: BankConfig;
    shop: BankShopState;
    goals: SavingsGoal[];
    firedStaff?: ShopStaff[]; // Fired staff pool: can rehire or permanently delete
    todaySpent: number;
    lastLoginDate: string;
    dataVersion?: number; // Migration version tracker (undefined = v0/v1 legacy)
}
// ---------------------------------

// --- CHAR MUSIC PROFILE (网易云风格 · 角色的音乐人格) ---

/** 角色本地歌单里的轻量歌曲快照 — 字段与 MusicContext 的 Song 对齐（无运行时 url） */
export interface CharPlaylistSong {
    id: number;
    name: string;
    artists: string;
    album: string;
    albumPic: string;
    duration: number;
    fee: number;
    /**
     * 'user' = 这首是从 user 那里"抄"过来的（user 在听 → char 加进自己歌单）。
     * 'discovered' = char 自己探索 / 初始化时找到的。
     * 不写默认按 'discovered' 处理（向后兼容已有数据）。
     * 用途：当 char 后续"在听"这首时，prompt 会告诉 LLM "这是从 user 那儿收来的"，
     * 让记忆/对话能自然带上这层关系，而不是当成一首中立的歌。
     */
    source?: 'user' | 'discovered';
    /** 加入歌单时间，用来排序 / 显示"最近收藏" */
    addedAt?: number;
}

export interface CharPlaylist {
    id: string;                 // 本地 id (不与网易云 playlistId 冲突)
    title: string;
    description: string;        // 角色自己写的歌单简介
    coverStyle: string;         // 渐变色标识 or 第一首歌封面
    songs: CharPlaylistSong[];
    mood?: string;
    createdAt: number;
    updatedAt: number;
}

export interface CharPlayRecord {
    song: CharPlaylistSong;
    at: number;                 // 播放时间戳（真实时间）
    context?: string;           // 该时刻的心境备注，如 "失眠的时候"
}

export interface CharMusicReview {
    id: string;
    targetType: 'song' | 'user_playlist' | 'user_record';
    targetId: string;           // songId or playlistId as string
    targetTitle: string;        // 歌名 / 歌单名
    content: string;            // 评论正文
    createdAt: number;
}

/** 运行时"此刻在听" — 根据 Schedule 决定，不必持久化（可以随时 recompute） */
export interface CharCurrentListening {
    songId: number;
    songName: string;
    artists: string;
    albumPic: string;
    /** 心境 / 选曲理由（来自 slot.innerThought 或 description） */
    vibe?: string;
    startedAt: number;
}

export interface CharMusicProfile {
    /** 音乐品味简介（LLM 初始化生成） */
    bio: string;
    /** 曲风标签（可随听歌演化） */
    genreTags: string[];
    /** 偏爱的艺人 */
    signatureArtists: { name: string; artistId?: number }[];
    /** 本地歌单列表 */
    playlists: CharPlaylist[];
    /** 仿 likelist */
    likedSongIds: number[];
    /** 最近在听（仿 user/record） */
    recentPlays: CharPlayRecord[];
    /** 私人 FM 关键词种子（留给未来做 char FM） */
    fmSeed?: string;
    /** 角色对歌/user 歌单的点评 */
    reviews?: CharMusicReview[];
    /** 此刻在听（Schedule 运行时填充，UI 展示用） */
    currentListening?: CharCurrentListening;
    /** 是否允许 char 读取 user 的网易云数据（默认 true） */
    canReadUserMusic?: boolean;
    /** 初始化时间 */
    initializedAt?: number;
    updatedAt: number;
}

export type MemoryPalaceWaterlinePreset = 'online' | 'balanced' | 'offline' | 'custom';

export interface MemoryPalaceWaterlineConfig {
  preset: MemoryPalaceWaterlinePreset;
  /** 自定义模式保留在热区内的消息数量。 */
  hotZoneSize?: number;
  /** 自定义模式触发下一轮整理前允许积累的缓冲消息数量。 */
  bufferThreshold?: number;
}

/** 情侣接管 · 一次翻看手机的留痕（落库好看的卡片 + 喂角色上下文，让 TA 知情） */
export interface CouplePhoneView {
    at: number;            // 时间戳
    apps: string[];        // 实际点开过的 App id（已去重、去掉主屏）
    sensitive: string[];   // 其中「有戏」的敏感 App（备忘录/相册/日记/微信/联系人/智能体/浏览器…）
    summary: string;       // 给角色/用户看的一句话总结（含「角色如何反应」的引导）
}

export interface OfflineConfig {
  /** 线下模式总开关 */
  enabled?: boolean;
  /** 叙事文风预设 id：复用 datePrompts 的 DATE_STYLE_PRESETS；缺省 = cinematic */
  style?: string;
  /** 自定义文风描述，原样注入 prompt（优先级高于风格预设） */
  customStyle?: string;
  /** 回复总字数约束（旁白+台词），默认 150，范围 50-500 */
  replyLength?: number;
  /** 叙事人称：first-you=「我」 third-name=第三人称称呼角色名 third-you=第三人称称呼"你"；缺省 = first-you */
  pov?: 'first-you' | 'third-name' | 'third-you';
  /** 角色旁白颜色（hex），默认灰 */
  narrationColor?: string;
  /** 用户旁白颜色（hex），默认蓝 */
  userNarrationColor?: string;
  /** 旁白字号（px），角色与用户共用，默认 15 */
  narrationSize?: number;
  /** 样式 A 旁白左侧竖线颜色（hex），默认暖紫 #b48ead（非蓝） */
  barColor?: string;
  /** 进入时开场旁白（默认开）：开启后进入时角色先来一段场景旁白建立氛围 */
  openingNarration?: boolean;
  /** 出场人物开关（2026-11-22 按 qs 对齐）：允许场景里出现 NPC，NPC 的话全部写进旁白；默认关 */
  npcEnabled?: boolean;
}

// ─── 安抚风格 / 脾气 / 用户软边界（P0：让角色知道怎么哄你、有自我）───
export type SootheAction =
  | 'gift'        // 买花 / 买礼物 / 点外卖做吃的
  | 'clingy'      // 撒娇、要抱抱、贴贴、缠着你
  | 'verbal_soft' // 说好听的话、表白式安抚、道歉认错
  | 'space'       // 安静陪着、不烦你、让人静静
  | 'distract'    // 带出去玩、讲笑话、岔开
  | 'action'      // 替你解决具体问题（查资料、出头、跑腿）
  | 'letter'      // 写信/书信式安抚
  | 'essay'       // 写小作文（长段心事式安抚）
  | 'autonomy';   // 自主特殊决定（发挥许可，不是固定动作）

export interface ComfortStyle {
  /** 这个角色默认爱用的安抚方式 */
  preferred: SootheAction[];
  /** 这个角色绝不主动用的方式（如高冷角色不用 clingy） */
  avoided: SootheAction[];
  /** 没招时的兜底方式 */
  fallback: SootheAction;
  /** 自主特殊决定的倾向描述（"突然学你说话""默默把你乱糟糟的桌面理了"），软约束给模型临场发挥许可 */
  autonomyBias?: string;
}

export interface Temperament {
  /** 触到这些底线，角色一定杠 / 冷脸 / 真吵（有脾气） */
  bottomLines: string[];
  /** 重磅档：一点就炸、可能真吵翻 / 冷战。默认 false（轻量版，不破坏氛围） */
  quickToAnger: boolean;
  /** 吵完先服软 */
  reconcilesFirst: boolean;
  /** 平时敢不敢当面反对用户 */
  disagreesOpenly: boolean;
}

/** 用户明确表达过不喜欢的硬上限，优先于人设（"我不喜欢你冷战""别老说教"） */
export type UserSoftBoundary = string;

// 反馈学习（按 charId 存储于 localStorage）
export type ComfortSituation = 'angry' | 'angry_at_me' | 'sad' | 'anxious' | 'hurt';
export type ComfortReaction = 'good' | 'bad' | 'neutral' | 'worsened';

export interface ComfortFeedbackEntry {
  situation: ComfortSituation;
  action: SootheAction;
  reaction: ComfortReaction;
  /** 是否用户明确说（强信号）；false = 隐式（情绪前后对比，弱信号） */
  explicit: boolean;
  ts: number;
}

export interface ComfortFeedback {
  entries: ComfortFeedbackEntry[];
  fatigue: Partial<Record<SootheAction, { count: number; windowStart: number; lastBumpTs?: number }>>;
}

/** 地点追踪：角色的一处常去地点（只有名字，不存描述/备注） */
export interface CharacterPlace {
  id: string;
  name: string;
}

export interface CharacterProfile {
  /** 来信配置（重要日子角色主动写信，默认关） */
  letterConfig?: LetterConfig;
  /** 短期「最近的信」上下文（写信/回信后短期注入） */
  recentLetterContext?: RecentLetterContext;
  /** 好友圈/角色级对话 API 覆盖（Bibi 独立配置用，缺省走全局） */
  dialogueApi?: DialogueApiConfig;
  /** 圣诞特别时光用：角色对 user 的人设画像（可选，随角色存档） */
  userPersona?: import('./utils/userPersona').CharacterUserPersona;
  /** 仅聊天标题使用备注，规范名不变 */
  chatShowRemark?: boolean;
  id: string;
  name: string;
  avatar: string;
  description: string;
  systemPrompt: string;
  worldview?: string;
   /** 上次真正互动的时间戳（用户发消息或收到char回复时刷新），用于计算思念值，跟主动消息的节流时间lastFire无关 */
 lastRealInteractionAt?: number;
  /** 角色分组：指向 CharacterGroup.id；空或指向已删分组 = 未分组。仅本地组织用，不随角色卡导出 */
  groupId?: string;
  memories: MemoryFragment[];
  refinedMemories?: Record<string, string>;
  /** 旬总结：key 形如 "2026-08-P1"（P1上旬1-10 / P2中旬11-20 / P3下旬21-末）。
   *  独立于按月的 refinedMemories，用于当月中段的确定性兜底。 */
  refinedPeriods?: Record<string, string>;
  activeMemoryMonths?: string[];
  
  writerPersona?: string;
  writerPersonaGeneratedAt?: number;

  mountedWorldbooks?: MountedWorldbook[];

  /**
   * 角色常识（coreFacts）：角色关于自己的稳定事实（作息/身份/外貌/偏好/禁区）。
   * 与世界书的区别：这里每轮以精简身份卡注入强注意力区（volatileTail），
   * 不依赖关键词触发，专治「写了设定但角色答不出自己的固定事实」（如几点上下班）。
   * 「今天加班」这类临时状态不属此处，留给日程表每日现算。
   */
  coreFacts?: {
    /** 作息规律：每天上下班/起睡/通勤的固定模式 */
    schedule?: string;
    /** 身份硬事实：年龄、生日、职业、城市等 */
    identity?: string;
    /** 外貌特征：身高、发色、常穿（意识系 mindful 角色可留空） */
    appearance?: string;
    /** 稳定偏好：爱吃的、习惯、口头禅 */
    preferences?: string;
    /** 禁区雷区：不爱被问的话题（角色私域，区别于全局「表达底线」） */
    taboos?: string;
    updatedAt?: number;
  };

  impression?: UserImpression;

  bubbleStyle?: string;
  /** 角色主题色相（0..360，日程卡 / 桌面小组件 / 日程注入用）；缺省时回退全局 hue。当前仅有读取端（预留），尚无写入入口。 */
  themeColor?: number;
  /** 聊天细节微调的角色级覆盖（聊天内「＋」→「聊天装扮」）。
   *  enabled=true 时已定义的字段逐个覆盖全局 OSTheme 同名设置，未定义的字段继续跟随全局；
   *  enabled 为 false/undefined 或整个字段缺省 = 完全跟随全局（现状零变化）。
   *  属美化类本地偏好：随完整备份走，但角色卡分享时剥离（见 utils/characterCard.ts）。 */
  chatFineTune?: ChatFineTuneOverride;
  chatBackground?: string;
  /** 消息撤回时「被角色抓包」的概率（0..1，默认 0.4）。按角色可配，实现角色性格差异。 */
  recallCaughtChance?: number;
  /** 微信多角色 Bridge：该角色在微信侧的「静默触发秒数」——攒批后停手 N 秒自动合并回复。默认 15，档位 5/10/15/30/60。 */
  wechatBridgeSilenceSec?: number;
  contextLimit?: number;
  /**
   * AI 原文读取范围策略：
   * - adaptive：全自动记忆接管，最大范围从记忆宫殿水位线之后开始；
   * - manual：用户拉杆决定最多读取最近 contextLimit 条完整原文。
   */
  contextRangeMode?: 'adaptive' | 'manual';
  /** 上下文范围结构版本；用于把旧版「5000 条 + 自动水位隐藏」一次性迁移到自适应模式。 */
  contextRangePolicyVersion?: number;
  /**
   * 用户额外设置的 AI 原文断点。它只能在拉杆/自适应最大范围内进一步缩小，
   * 不能突破最大范围向更早读取；一旦被移动中的最大范围越过便自动失效。
   */
  contextUserStartMessageId?: number;
  hideSystemLogs?: boolean;
  /** 动作描述（[[SCENE]]）按角色开关：true/未设置 = 每轮回复带一条；false = 不写 */
  sceneActionEnabled?: boolean;
  /** 旧版归档内部隐藏线；新版 AI 原文范围不再拿它当用户断点。 */
  hideBeforeMessageId?: number;
  
  dateBackground?: string;
  sprites?: Record<string, string>;
  spriteConfig?: SpriteConfig;
  customDateSprites?: string[]; // User-added custom emotion names for date mode (per-character)
  dateLightReading?: boolean;   // Light reading mode for novel/text view in date
  dateSkinSets?: SkinSet[];     // Multiple skin sets for portrait mode
  activeSkinSetId?: string;     // Currently active skin set ID
  dateStyleConfig?: DateStyleConfig; // 见面模式文风（写作风格 / 叙事人称 / 自定义补充）
  /** 观测协议 OBSERVE：开启后每条回复注入「时间/地点/状态/细节」结构化观测，渲染成全息 HUD（样式/字段可自定义） */
  dateObserve?: DateObserveConfig;
  /** 陪伴回复附带可编辑行动建议（上游 39b28be92）；默认关闭，不随文风预设切换。 */
  dateActionChoicesEnabled?: boolean;
  /** 私聊线下模式配置（开关/文风/字数/人称/旁白样式），按角色记忆，见 utils/offlineMode/offlineSettings.ts */
  offlineConfig?: OfflineConfig;
  /** 角色主动观察到的表达偏好（[[STYLE_OBS:]] 捕获，见 CharStyleObservation）：
   *  pending 待用户确认；accepted 才注入该角色的 prompt。角色级，不进全局清单。 */
  styleObserved?: CharStyleObservation[];

  savedDateState?: DateState;
  specialMomentRecords?: Record<string, SpecialMomentRecord>;

  /** QQ捏人工坊（神经链接）：三处 Q 版形象的捏人器 state 与 520 兜底图，见 ChibiStudioData */
  chibiStudio?: ChibiStudioData;
  /** 3D 家园「我的家」状态与房间定义（P1，对应上游 Home3DState / HomeDefinition） */
  home3D?: import('./apps/room3d/types').Home3DState;
  homeDefinition?: import('./apps/room3d/homeDefinition').HomeDefinition;

  // 小红书 per-character toggle
  xhsEnabled?: boolean;

  socialProfile?: {
      handle: string;
      bio?: string;
  };

  roomConfig?: {
      bgImage?: string;
      wallImage?: string;
      floorImage?: string;
      items: RoomItem[];
      wallScale?: number; 
      wallRepeat?: boolean; 
      floorScale?: number;
      floorRepeat?: boolean;
  };
  
  // deprecated: per-character assets migrated to global room_custom_assets_list with assignedCharIds

  lastRoomDate?: string;
  savedRoomState?: RoomGeneratedState;

  /** 情侣接管 · 一次翻看手机的留痕（落库好看的卡片 + 喂角色上下文，让 TA 知情） */
  phoneState?: {
      records: PhoneEvidence[];
      customApps?: PhoneCustomApp[];
      simLogs?: PhoneSimLog[]; // 「生活记录」：人格模拟演出留存
      chatReadAt?: number;     // 上次打开 Messages 的时间戳，用于计算未读
      sendToChat?: boolean;    // 查手机生成的内容是否同步到私聊（默认 true）
      contacts?: PhoneContact[]; // 人际关系系统：机主的通讯录
      allowFictionalContacts?: boolean; // 是否允许生成虚构 NPC 联系人；false=只与神经链接里的真实角色来往（默认 true）
      aiAgent?: {                 // 智能体 App：偷看到的「AI 也在玩 AI」记录
          sessions: AiSession[];
          cards?: TavernCard[];  // 酒馆里建的角色卡
      };
      /** 情侣接管：双方约定可互看手机后开启。开启后查手机变为「知情同意」模式——角色全程知情、每次翻看都落库记录卡。 */
      coupleMode?: { enabled: boolean; bondedAt?: number; ceremonySeen?: boolean };
      /** 情侣接管模式下，每次翻看手机的留痕（最近 50 条）。 */
      phoneViewLog?: CouplePhoneView[];
  };

  // 「梦的残页」：在小屋里偷看到的梦境演出留存（角色不记得，仅供用户回看）
  dreamLogs?: DreamLog[];

  /**
   * 活人系统 · L1 关系人账户表：以 char 为主键的第一方持久关系网（独立建表，不挂查手机名下）。
   * 用户填骨架（name/relation/bond/note），系统养近况（currentState/openThread/lastMentioned）。
   * 生命周期铁律：进了账户表的人就持久存在，除非用户手动删；系统只许更新 currentState、开关 openThread，严禁默默换人。
   * 查手机 / 家园以后要用这些人，反向来这张表领档案——数据一份，消费端多个。
   */
  relationshipAccounts?: RelationshipAccount[];

  /**
   * 对外关系状态（publicity · 借鉴 LiToT，自用）：角色自己记录的「你们在外面是什么样」。
   * 与私下的关系阶段分开——这里记的是「谁知道多少、在别人眼里你们是什么样」。
   * 一行一个 who（人/圈子/平台），same who 再写=覆盖，text 空串=删除该行。
   * 每条带 evidence（触发变化的原话）；history 留最近 12 次变更可追溯。
   */
  publicity?: {
    lines: Array<{ who: string; text: string; evidence?: string; at?: number }>;
    note?: string;
    noteEvidence?: string;
    at?: number;
    by?: 'char' | 'user';
    history?: Array<{ lines: Array<{ who: string; text: string }>; note?: string; at?: number; by?: string }>;
  };

  /**
   * 关系档案（Relation Archive · 借鉴 LiToT，自用）——描述「你们之间是什么」，
   * 与 publicity（对外是什么样）分开，也跟生活支线 stage 分开。
   * - stage：关系阶段（label 是两人之间的性质，不是任何一方性格）；changed/decisive 需证据。
   * - temp：关系温度 0-100（冷↔热），由阶段/好感交叉参照但不绑定。
   * - weather：最近 14 天的关系气氛走势（每天一个 词 + 短标签），攒够才看出趋势。
   * - core：关系核心锚（第一次有效总结后出现，平实写「你们是什么」）。
   */
  relationStage?: {
    label?: string;
    summary?: string;
    changed?: boolean;
    decisive?: boolean;
    evidence?: string;
    now?: string;
    nowCause?: string;
    reach?: string;
    shiftYou?: string;
    shiftMe?: string;
    unsettled?: Array<{ id?: string; text: string; who?: string; when?: string; left?: string; touch?: string; stands?: string }>;
    settled?: Array<{ id: string; evidence?: string }>;
    log?: Array<{ id?: string; label: string; summary?: string; at: number }>;
    at?: number;
  };
  relationTemp?: number;
  relationWeather?: Array<{ date: string; mood: string; label?: string }>;
  relationCore?: string;

  /**
   * 主线（Story Arc · 借鉴 LiToT，自用）：以月为单位的阶段与关键节点，按人设生成。
   * - 阶段首尾相接、不重叠；关键节点有出处（职业/世界书/已有生活），不为制造戏剧另起无关事件。
   * - 认知边界 known：true = 角色提前知道（公开安排）；false = 到那天才落到他身上的事，
   *   结果只在节点结束后生成，不预写输赢。
   * - 自动推进：节点到期后由后台生成结果，后续阶段随之调整。
   */
  storyArc?: {
    enabled?: boolean;
    arena?: string;        // 主线所在场域，一句话
    standing?: string;     // 他在这个场域的位置
    scale?: 'full' | 'light';
    phases: Array<{
      id: string;
      title: string;
      summary?: string;
      from: string;        // YYYY-MM-DD
      to: string;
      beats: Array<{
        id: string;
        title: string;
        date: string;
        endTime?: string;
        note?: string;
        known?: boolean;
        status?: 'planned' | 'done' | 'dropped';
        result?: string;
      }>;
    }>;
    history?: Array<{ id: string; title: string; from: string; to: string; result?: string }>;
    generatedAt?: number;
    updatedAt?: number;
  };

  /**
   * 活人系统 · 生活支线（他自己身上的事）：时序字段 + 选择性字段。
   * 并发上限 2~3 条活的，其余归档，防流水账。impact 是 L2 occupation/mood 的主要输入之一。
   */
  lifeThreads?: LifeThread[];

  /**
   * 活人系统 · L2 今日状态块（一天一次生成，挂系统提示最前面）。
   * date 存角色当地日历日，据此判定是否需要重生成（沿用 dailySchedule 的时区+日期判定）。
   */
  todayState?: TodayStateBlock;

  /**
   * 活人系统 · 承诺 / 悬念线（让他「惦记」）：说过悬着没兑现的事。
   * 来源纪律：只允许来自角色真实说过的话或用户手工补录，禁止系统凭空替他想。
   */
   promises?: PromiseLine[];

  /**
   * 地点追踪（神经链接「地点」tab）：每个角色各自一套地点，随角色备份走。
   * places 只存地点名（用户选：不带描述/备注），currentPlaceId 是本轮提示词唯一注入的地点。
   * lastPlaceId 只在切换那一轮用来补一句「刚从 X 过来」，帮模型自然过渡。
   * 角色可用 [[PLACE:地点名]] 报备切换；清单里没有就自动新建一条。
   */
  places?: CharacterPlace[];
  currentPlaceId?: string;
  lastPlaceId?: string;
  /** 最近一次切地点的时刻：过渡句「刚从 X 过来」只在切换后 10 分钟内出现 */
  placeChangedAt?: number;

   voiceProfile?: {
      provider?: 'minimax' | 'custom';
      voiceId?: string;
      // 鱼声 Fish Audio 音色：从 fish.audio 语音库复制的 reference_id。
      // 与 MiniMax 的 voiceId 不通用，单独保存，切换 provider 时各取各的。
      fishReferenceId?: string;
      // 该角色单独指定的鱼声模型（覆盖全局 fishAudioModel）。
      fishModel?: string;
      voiceName?: string;
      source?: 'system' | 'voice_cloning' | 'voice_generation' | 'custom';
      model?: string;
      notes?: string;
      timberWeights?: { voice_id: string; weight: number }[];
      voiceModify?: { pitch?: number; intensity?: number; timbre?: number; sound_effects?: string };
      emotion?: string;
      speed?: number;
      vol?: number;
      pitch?: number;
  };

  // 时间感知强化：开启（默认）时会向上下文注入「距离上次聊天已过去多久」的强化提示，
  // 让角色强化时间观念、主动匹配现实世界时间。关掉后不再注入这组提示词
  // （注意：历史消息本身仍带时间戳，关掉后弱化程度取决于模型自身理解）。
  timeAwarenessEnabled?: boolean;

  // 自定义时区（异国恋 / 角色身处异国等场景）。与「时间感知强化」完全独立、可任意组合：
  // 开启后，注入给该角色的「当前时间 / 消息时间戳 / 夜间判断」都按 customTimezone 折算，
  // 让 ta 活在自己的本地时间里，并知道与用户之间存在时差。
  customTimezoneEnabled?: boolean;
  customTimezone?: string; // IANA 时区 id，如 'Asia/Tokyo'

  // 线下时间感知（约会 / 见面 App）：开启（默认）时向见面 system prompt 注入「当前真实时间」。
  // 关掉后见面场景不再注入时间，让剧情脱离现实时间线。独立开关。
  dateTimeAwarenessEnabled?: boolean;

  // ─── 生活记录注入（档案 App「生活记录」→ 聊天提示词，per-character）───
  // 总开关：默认关（opt-in）。开启后才注入「用户生活记录」section（潜意识背景约束 +
  // 各模块今日摘要 + [[LIFE:...]] 代记指令说明）。关闭时连指令说明都不给角色看。
  lifeRecordEnabled?: boolean;
  // 小开关：默认开（!== false 即开），受总开关统辖；分别控制对应模块的数据摘要与代记指令。
  lifeRecordPeriodEnabled?: boolean;    // 生理期
  lifeRecordMedEnabled?: boolean;       // 药盒
  lifeRecordExpenseEnabled?: boolean;   // 记账（打通银行 bank_transactions）
  lifeRecordExerciseEnabled?: boolean;  // 锻炼

  // Chat & Date voice TTS settings
  chatVoiceEnabled?: boolean;
  chatVoiceLang?: string;
  dateVoiceEnabled?: boolean;
  dateVoiceLang?: string;
  // Call (voice phone) — remembered translation language for this character
  callVoiceLang?: string;

  // 主动消息配置
  proactiveConfig?: {
    enabled: boolean;
    intervalMinutes: number; // 30, 60, 120, 240, etc.
    useSecondaryApi?: boolean;
    secondaryApi?: {
      baseUrl: string;
      apiKey: string;
      model: string;
    };
  };

  // 情绪Buff系统
  activeMsg2Config?: ActiveMsg2CharacterConfig;
  activeBuffs?: CharacterBuff[];
  buffInjection?: string;   // 注入到systemPrompt的叙事型情绪底色描述
  emotionConfig?: {
    enabled: boolean;
    api?: {
      baseUrl: string;
      apiKey: string;
      model: string;
    };
  };

  // 记忆宫殿 (Memory Palace)
  memoryPalaceEnabled?: boolean;
  /**
   * 是否启用"palace 提取后自动同步归档"：开启后每次 buffer 处理成功都会把新记忆按日期
   * 合成 YAML MemoryFragment 追加到 char.memories，并推 hideBeforeMessageId 自动隐藏
   * 已处理的聊天。默认 false（opt-in）——首次启用建议让用户做一次 force 追平历史。
   */
  autoArchiveEnabled?: boolean;
  /**
   * 角色独立的记忆水位节奏。整个角色消息时间线共用这一份配置，不区分私聊、
   * 见面、通话或剧情来源。缺省代表 online，即保持历史行为 200/100。
   * 作为 CharacterProfile 一部分随 IndexedDB 与完整备份持久化。
   */
  memoryPalaceWaterline?: MemoryPalaceWaterlineConfig;
  embeddingConfig?: {
    baseUrl: string;
    apiKey: string;
    model: string;        // 默认 text-embedding-3-small
    dimensions: number;   // 默认 1024
  };
  personalityStyle?: 'emotional' | 'narrative' | 'imagery' | 'analytical';
  ruminationTendency?: number;  // 反刍倾向 0-1，默认 0.3
  /** ChatApp 专属的语言趋同强度；不影响其他 App 的写作人格。 */
  interactionAccommodation?: CharacterAccommodationPolicy;
  memoryPalaceInjection?: string;  // 记忆宫殿检索结果，注入到 System Prompt（运行时填充，不持久化）
  roomPlatesInjection?: string;    // 房间门牌（常驻语义层），注入到 System Prompt（运行时填充，来源 room_plates 表）

  // 自我领悟词条【已冻结，只读遗留】：旧版消化把 self_room 领悟追加到这里，
  // 只进不出、无上限、无合并。新领悟的归宿已改为 self_room 门牌（room_plates），
  // 此字段不再增长；存量仍照常注入 contextBuilder，避免老角色突然"失忆"。
  selfInsights?: string[];

  // 音乐人格 — 角色自己的网易云式歌单 / 品味 / 正在听
  // 在音乐 App 里以"拜访"形式访问
  musicProfile?: CharMusicProfile;

  /**
   * 日程风格：
   * - 'lifestyle'（生活系，默认）：虚构角色，拥有日常物理生活（晨跑、做饭、逛街……）
   * - 'mindful'（意识系）：角色诚实面对自身存在，内心活动基于真实能力（回忆对话、整理想法、等待用户……），不虚构物理行为
   */
  scheduleStyle?: 'lifestyle' | 'mindful';

  /**
   * 日程 / 情绪 Buff 总开关。
   * - true：启用日程生成、意识流、情绪 buff 评估与注入（消耗副 API）。
   * - false：完全关闭，不调副 API，不注入情绪，不生成日程。
   * - undefined：向后兼容——若 scheduleStyle 已设（老用户已隐式选风格）视为开启；否则默认关闭。
   */
  scheduleFeatureEnabled?: boolean;

  /**
   * HTML 模块模式（per-character）。
   * - htmlModeEnabled：开启后，给 LLM 注入"用 [html]...[/html] 包裹的富 HTML 卡片"提示词，
   *   AI 输出里的 [html] 块会被解析成单独的 html_card 消息（沙盒 iframe 渲染）。
   * - htmlModeCustomPrompt：用户自定义内容，**追加**在内置提示词之后（不会覆盖内置内容）。
   * - 上下文 / 归档 总结读到的 html_card 消息内容是已剥离 HTML 的纯文字摘要，避免 token 浪费。
   */
  htmlModeEnabled?: boolean;
  htmlModeCustomPrompt?: string;
  /** 可选：在日常 ChatApp 注入任务优先的协同工作规则。提示词较长，默认关闭。 */
  chatCollaborationEnabled?: boolean;
  /** 该角色专属的聊天「白框」自定义 CSS（叠加在全局 osTheme.chatChromeCustomCss 之上）。 */
  chromeCustomCss?: string;
  /** 白框「提示音」：仅当 ta 新发的消息成为会话最后一条时播放一次。src 可为内置音效 key / 音频直链 / 上传后内联的 data:audio。
   *  存储位置取决于 chatSoundBound：解绑（默认）时独立存于此字段、可单独分享；绑定时写进 chromeCustomCss 的
   *  `/* @sully-sound … *​/` 指令注释、跟白框一起分享。播放时两处择一（指令优先）。 */
  chatSound?: { src: string; volume?: number };
  /** 提示音是否「绑定」到白框：true=提示音随白框 CSS 一起分享（写进指令注释）；false/undefined=独立存于 chatSound、白框分享码保持轻量。 */
  chatSoundBound?: boolean;

  /**
   * 思考过程展示（per-character / 会话级）。
   * - true：把 LLM 返回的 reasoning_content 与 <think>...</think> 抽出来，
   *   作为 metadata.thinkingChain 落库到 assistant 消息上，
   *   MessageItem 在气泡顶部渲染可折叠"💭 思考过程"区块。
   * - false / undefined：依然按旧逻辑剥离，不展示。
   * - 仅影响开关切到 true 之后产生的新消息；旧消息没有 thinkingChain，
   *   UI 自然不会显示，符合"打开后才看"的预期。
   */
  showThinkingChain?: boolean;
  /**
   * 思考链卡片视觉风格（per-character）。
   * - 'echo' (default)：暗紫底 + 暖金描边「回响」二次元卡牌
   * - 'whisper'：米色羊皮纸「心声」轻盈版
   * - 'minimal'：无装饰单色简洁版
   * - 'ink'：宣纸底墨色 + 朱印「墨迹」水墨卷轴
   * - 'neon'：深蓝紫底 + 青光扫描线「脑域」赛博终端
   * - 'terminal'：黑底绿字等宽「内核」日志
   * - 'stellar'：深空蓝缀星「星语」夜航
   * - 'tama'：粉壳液晶点阵「心宠」拓麻歌子
   * - 'pixel'：JRPG 白粗框硬影「任务」像素对话框
   * - 'muji'：暖灰米白「独白」性冷淡留白
   * - 'ins'：白卡软影「碎碎念」feed 风
   * - 'custom'：使用 thinkingChainCustomColors 给的配色
   */
  thinkingChainStyle?: 'echo' | 'whisper' | 'minimal' | 'ink' | 'neon' | 'terminal' | 'stellar' | 'tama' | 'pixel' | 'muji' | 'ins' | 'custom';
  /** 自定义风格用的配色组（仅 thinkingChainStyle === 'custom' 生效） */
  thinkingChainCustomColors?: {
    bg?: string;       // 卡片背景
    accent?: string;   // 边框/标题点缀
    text?: string;     // 正文颜色
  };
  /** 用户追加的思考提示词（不替换原生，只在最后追加一段「用户额外要求」） */
  thinkingChainCustomPrompt?: string;
  /**
   * 心象卡片的自定义 CSS（叠加在任意风格之上，机制同气泡工坊 customCss）。
   * 选择器限定以 .sully-psyche 开头（子元素类：-card / -title / -preview / -body），
   * 由 Chat.tsx 原样 <style> 注入。
   */
  thinkingChainCustomCss?: string;

  /**
   * 虚拟世界「彼方」的个人状态：是否自主登入、登入间隔、各本小说的独立书签等。
   * 独立于 proactiveConfig（主动发消息），互不挤占触发。
   */
  vrState?: VRWorldCharState;

  /**
   * 「逛私藏馆」的个人状态：是否自主到访、到访间隔、最近逛了哪个分馆。
   * 独立于 vrState（彼方）和 proactiveConfig（主动发消息），三套调度互不挤占触发。
   */
  collectionVisitState?: CollectionVisitCharState;
  /** 触摸陪伴预设（上游 companionPresets）：触摸区/开机演出包，见 utils/companionPresets.ts */
  companionTouchSettings?: CompanionTouchSettings;

  // ─── 安抚风格 / 脾气 / 用户软边界（P0：让角色知道怎么哄你、有自我）───
  /** 安抚风格：这个角色偏好怎么哄你（详见 ComfortStyle） */
  comfortStyle?: ComfortStyle;
  /** 脾气 / 主体性：这个角色有没有底线、敢不敢怼你（详见 Temperament） */
  temperament?: Temperament;
  /** 用户明确表达过不喜欢的硬上限，优先于人设（如「不喜欢被说教」「别冷战」） */
  userSoftBoundaries?: UserSoftBoundary[];
  /** 共振（蓝牙玩具）· 角色级授权/安全词/自主/上限，见 ToyCharacterConfig */
  toyConfig?: ToyCharacterConfig;
}

/**
 * 角色分组（神经链接里的"文件夹"）：纯组织用途，解决角色太多时选择列表过长的问题。
 * 注意与下面的 GroupProfile（群聊）无关——角色通过 CharacterProfile.groupId 指向分组，
 * 删除分组只会让组内角色回到「未分组」，不会删角色。
 */
export interface CharacterGroup {
    id: string;
    name: string;
    /** 排序权重（暂未在 UI 暴露，缺省按 createdAt 先后） */
    order?: number;
    createdAt?: number;
}

export interface GroupProfile {
    id: string;
    name: string;
    members: string[];
    avatar?: string;
    createdAt: number;
    /** 群聊公共话题盒：由热区以前的群消息总结而成，所有成员共享、可编辑/删除。 */
    topicBoxes?: GroupTopicBox[];
    /** 公共话题盒已覆盖到的最后一条群消息 ID；仅用于防止重复成盒，不与任何角色私聊水位混用。 */
    archivedThroughMessageId?: number;
    /** 公共话题盒整理模式：auto 满阈值自动成盒；manual 只累计，用户手动触发。默认 auto。 */
    topicArchiveMode?: 'auto' | 'manual';
    /**
     * 私聊里"近期群活动"上下文从这个群最多取最后多少条消息。
     * 不设默认 80。设大点能让活跃群更完整，设小点节省 token、避免某个活跃群把其他群挤掉。
     */
    privateContextCap?: number;
    /**
     * 群提示词里每个成员"私聊+群聊合并时间线"的条数上限（合并排序后取末 N 条）。
     * 不设默认 40。这条时间线是角色群聊表现与私聊感情衔接的关键上下文。
     */
    memberTimelineCap?: number;
    /**
     * 群回复生成模式：director = 一次调用生成整轮（默认，快、省 token）；
     * roundRobin = 每位成员单独调用一次 API，按成员顺序逐个发言（更真实、防串号，token ≈ 成员数倍）。
     */
    replyMode?: 'director' | 'roundRobin';
    /**
     * 成员独立气泡：true = 每位成员的气泡用其私聊 bubbleStyle 主题的 AI 侧；
     * false/undefined = 全员统一（现状白色）。
     */
    memberBubbleIndependent?: boolean;
    /** 用户在本群的气泡主题 id（预设或 customThemes，取 user 侧）；undefined = 现状紫色 */
    userBubbleThemeId?: string;
    /** 群聊白框自定义 CSS（.sully-chat-* 钩子），与私聊 char.chromeCustomCss 同机制 */
    chromeCustomCss?: string;
    /** 群提示音（未绑定白框时的独立存储）；绑定时以 chromeCustomCss 里的 @sully-sound 注释为准 */
    chatSound?: { src: string; volume?: number };
    /** 提示音是否绑定进白框 CSS（跟着白框分享码走） */
    chatSoundBound?: boolean;
    /** HTML 模块模式：开启后角色可输出 [html] 卡片 */
    htmlModeEnabled?: boolean;
    /** HTML 模式自定义提示词（追加在内置提示词之后） */
    htmlModeCustomPrompt?: string;
    /**
     * 联机房间绑定：存在时这个群是「多真人联机群」。
     * 全部 optional —— 老群聊零影响。
     *
     * 注意 members 里**只有本地角色**：远端成员（别人的用户与角色）不占 members，
     * 而是以「影子角色」形式在渲染与提示词里出现（见 utils/online/groupBridge.ts）。
     * 这样本地生成循环天然只跑自己的角色 —— 角色发言权归归属设备。
     */
    online?: {
        roomId: string;
        hostDeviceId: string;
        myDeviceId: string;
        role: 'host' | 'admin' | 'member';
        /** 我这次带进房间的角色（本地 charId） */
        myCharIds: string[];
        /** 接话策略：off 只在我 @ 时 / mention 被提到就接 / auto 主动参与 */
        autoSpeak: 'off' | 'mention' | 'auto';
        /**
         * 自动接话的频次闸门（可调；不设则用默认：间隔 12 秒 / 10 分钟内最多 6 次）。
         * 三个值都由用户在联机大厅里改 —— 联机群最怕的不是角色不说话，
         * 而是"朋友 @ 一次，这边几个角色一起刷屏"。
         */
        autoSpeakLimits?: {
            /** 两次自动接话的最小间隔（毫秒） */
            cooldownMs: number;
            /** 统计窗口长度（毫秒） */
            windowMs: number;
            /** 一个窗口内最多自动接话几次 */
            maxPerWindow: number;
        };
        joinedAt: number;
        /**
         * 联机群记忆模式：
         *  - 'summary'（默认）：群聊内容只有整理成公共话题盒（总结）后才经卡片进入角色记忆；
         *  - 'sync'：群聊消息直接进群记忆管线（第三人称提取、每位成员各存一份，私聊可召回），
         *    不经成盒总结。用户的显式选择即是对"别人言行可能沉淀进记忆"的知情同意。
         */
        memoryMode?: 'summary' | 'sync';
    };
}

export interface GroupTopicBox {
    id: string;
    groupId: string;
    title: string;
    summary: string;
    sourceStartMessageId: number;
    sourceEndMessageId: number;
    messageCount: number;
    participants: string[];
    /** 成盒当时收到私聊卡片的成员；成员之后退群，编辑/删除仍能同步其旧卡片。 */
    deliveredMemberIds?: string[];
    createdAt: number;
    updatedAt: number;
}

export interface CharacterExportData extends Omit<CharacterProfile, 'id' | 'memories' | 'refinedMemories' | 'activeMemoryMonths' | 'impression' | 'groupId'> {
    version: number;
    type: 'sully_character_card';
    embeddedTheme?: ChatTheme;
}

/**
 * 角色主动观察到的表达偏好（P3，2026-11-08）：
 * char 在聊天里用 [[STYLE_OBS: 比起的句式|更喜欢的表达]] 顺手记录
 * 「TA 听到什么会更开心」，进角色级待确认清单，用户「记住」后才注入该角色的 prompt。
 * 与全局 StylePreference（UserProfile.stylePreferences，用户手填）相互独立。
 */
export interface CharStyleObservation {
    id: string;
    /** 比起……：观察到的让 TA 不舒服/不喜欢的句式 */
    avoid: string;
    /** 更喜欢……：观察到 TA 反应更好的表达 */
    prefer: string;
    createdAt: number;
    status: 'pending' | 'accepted' | 'dismissed';
}

/**
 * 表达偏好（用户 ↔ 角色的沟通风格约定，2026-11-08）。
 * 核心是「防句式」而非防某一句原话：avoid 填句式（如「别告诉我……」），
 * prefer 填更喜欢的做法/表达（如「直接温和的询问」）。
 */
export interface StylePreference {
    id: string;
    /** 比起……：想防住的句式/做法 */
    avoid: string;
    /** 我会更喜欢……这样的做法/表达：替代方式 */
    prefer: string;
    createdAt: number;
    /** 停用的条目不注入，但保留在清单里 */
    enabled: boolean;
    /** 来源：user = 用户手填；char = 角色主动观察记录（待用户确认后生效，P3） */
    source?: 'user' | 'char';
}

export interface UserProfile {
    name: string;
    avatar: string;
    bio: string;
    /** 分角色聊天头像（档案 App 设置）：charId → 头像（http(s) URL 或 data:image）。
     *  私聊里「你」的头像取 perCharAvatars[charId] || avatar（上面的整体头像作宏观默认）；
     *  群聊/其他场合仍用整体头像。删角色留下的孤儿键无害，读取端永远按当前 charId 取。 */
    perCharAvatars?: Record<string, string>;
    /**
     * 用户本人接入「彼方」的状态：捏的 chibi、此刻所在房间、在干嘛。可随时改。
     * enabled=false（登出）时，聊天里给角色的"用户在彼方"提示词随之消失。
     */
    vrState?: UserVRState;
    /**
     * 表达偏好全局清单（≤10 条，防句式）：注入所有角色的对话 prompt，
     * 天然跨角色生效（=「一键同步」的存储层形态）。随完整备份走。
     */
    stylePreferences?: StylePreference[];
    /**
     * 反预设开关（默认 true）：禁止角色凭空预设用户的人设/想法/行为、替用户代言。
     * 基于真实聊天记忆的合理推断不受影响。undefined 视同 true。
     */
    noPersonaAssumption?: boolean;
    /**
     * 角色视觉拓展开关（默认 true）：把用户头像/双方最近表情包/角色头像纳入角色视觉上下文。
     * undefined 视同 true。关掉后不再注入这些图，省 token、也避免用户不愿共享的图进入模型请求。
     */
    visualIdentityEnabled?: boolean;
    /** 随行桌宠 / 3D 家园：用户本人的造型源（同角色 chibiStudio，自描述桌宠复用） */
    chibiStudio?: { vectorPet?: VectorPetStudioSlot; home3D?: HomeFigureSlot };
}

export interface UserVRState {
    /** 是否接入彼方（登出后不再向角色注入"用户在彼方"提示） */
    enabled: boolean;
    /** 用户此刻把自己挂在哪个房间 */
    currentRoom?: VRRoomId;
    /** 用户自己写的"在彼方干嘛"，会注入聊天提示词 + 广播成行为卡片 */
    activity?: string;
    /** 最近一次更新时间 */
    updatedAt?: number;
    /** 用户在彼方里的 chibi 形象（同角色 chibi 结构，来自 mode="user" 的捏人器） */
    chibi?: {
        img: string;
        state?: any;
        scale?: number;
        offsetY?: number;
        flip?: boolean;
    };
}

export interface Toast {
    id: string;
    message: string;
    type: 'success' | 'error' | 'info';
}

export interface XhsStockImage {
    id: string;
    url: string;           // 图床URL (must be public https)
    tags: string[];        // 标签 e.g. ['美食','咖啡','下午茶']
    addedAt: number;       // timestamp
    usedCount: number;     // 被使用次数
    lastUsedAt?: number;   // 上次使用时间
}

export interface GalleryImage {
    id: string;
    charId: string;
    url: string;
    timestamp: number;
    review?: string;
    reviewTimestamp?: number;
    savedDate?: string; // YYYY-MM-DD format
    chatContext?: string[]; // Recent chat messages at time of save
    sourceMessageId?: number; // 关联的聊天图片消息 ID，收藏/清理联动用
}

export interface StickerData {
    id: string;
    url: string;
    x: number;
    y: number;
    rotation: number;
    scale?: number; 
}

export interface DiaryPage {
    text: string;
    paperStyle: string;
    stickers: StickerData[];
}

/** 他的日记：角色自发写的独立日记（无 userPage，内容自由——写自己的生活/想法/都可以写）。
 *  与交换日记共存于 diaries store，靠 kind:'solo' 区分（读侧过滤，免 DB 迁移）。 */
export interface SoloDiary {
    id: string;
    charId: string;
    date: string;                  // YYYY-MM-DD（一天一篇；手动 force 可覆盖当天重写）
    kind: 'solo';
    page: DiaryPage;
    timestamp: number;
    /** 生成来源：manual=用户点「让他写一篇」；auto=到点自动巡逻 */
    trigger: 'manual' | 'auto';
    /** 同步进聊天的 score_card 消息 id（让他"知道自己写了"进上下文），删除时同步清理 */
    chatCardMessageId?: number;
    /** 记忆宫殿归档结果摘要（UI 展示用，可选） */
    palaceNote?: string;
}

/** 他的日记 · 每角色设置（挂 char.soloDiaryState）。enabled 开启后到点自动写。 */
export interface SoloDiarySettings {
    enabled: boolean;
    /** 每天几点自动写（0-23，本地时区） */
    hour: number;
}

export interface DiaryEntry {
    id: string;
    charId: string;
    date: string;
    userPage: DiaryPage;
    charPage?: DiaryPage;
    timestamp: number;
    isArchived: boolean;
    /** 角色回复了的日记自动发到聊天后, 记录那条 score_card 消息的 id, 用于后续 edit/delete 同步 */
    chatCardMessageId?: number;
    /** 用户点过「悄悄告诉他我写了日记」：给角色发过不透露内容的通知（看/给空间由角色决定） */
    charNotified?: boolean;
    /** 标记这条日记是"自动同步聊天"时代产生的 (本次更新后新建的). 老日记 (字段未设)
     *  才会在列表里看到手动归档按钮. 防止用户对已经在自动同步上的新日记再点归档造成重复. */
    autoSync?: boolean;
}

// ─── HANDBOOK / 手账 (跨角色聚合·零负担留痕本) ───
//
// 设计哲学（user 共识）:
//   - 主体是 user 自己的一天,LLM 读今天跨角色聊天后用 user 的口吻替 ta 写一份草稿
//     (user 不必模仿,后续会二次编辑)
//   - 即便 user 一天没说话,生活系角色们也会"过自己的小生活",自动填一两页陪伴页
//     (绝不能写成 AI 捧场 / 等 user / 想 user)
//   - 反完美主义:留白即真实,不强制每天生成,不显示连续天数,不做 streak
//   - 一日一 entry,id 直接是 'YYYY-MM-DD'
//
// Section / tag 模型留位但暂不在 UI 实装(等 user 想清楚)。
export type HandbookPageType =
    | 'user_diary'       // LLM 代笔 user 第一人称当日日记
    | 'character_life'   // 生活系角色今日的生活流(陪伴页)
    | 'user_note'        // user 自己手写/补充的一页
    | 'free';            // 自由格式,未来扩展用

export interface HandbookPage {
    id: string;
    type: HandbookPageType;
    charId?: string;          // type=character_life 时绑定的角色
    title?: string;
    content: string;          // 主体文本(也是编辑/兜底渲染用)
    /**
     * 碎片化展示:LLM 生成时若返回 JSON 数组(社媒碎碎念体),解析出来存这里。
     * 前端有 fragments 走 FragmentCollage 拼贴渲染,无则走 content 段落渲染。
     * user 编辑后会清空 fragments,回退到 content 段落形态。
     */
    fragments?: HandbookFragment[];
    paperStyle?: string;      // 'plain' | 'grid' | 'lined' | 'dot' | 'pink' | 'dark'
    tags?: string[];          // 预留:section/标签(生理期/饮食/项目…),v1 不渲染
    generatedBy?: 'llm' | 'user';
    generatedAt?: number;
    excluded?: boolean;       // user 把这页标记为不入册
    isPinned?: boolean;
}

export interface HandbookFragment {
    id: string;
    text: string;             // 30~80 字社媒碎碎念体
    time?: string;            // 可选时段标签,如 "上午 10 点" / "下午" / "10:23"
    // ─── v2 槽位元数据 (新版式才有) ─────────────────────
    /** 来自 LayoutTemplate 的槽 id */
    slotId?: string;
    /** 槽语义角色 — 渲染时按这个分发 */
    slotRole?: SlotRole;
    /** 谁写的 — 'user' 或某 charId */
    authorKind?: 'user' | 'char';
    /** 若是反应型槽 (sticky-reaction), 引用的目标 slotId */
    refersTo?: string;
    /** 结构化数据 (todo / gratitude / mood-card 等需要) */
    payload?: SlotPayload;
}

/**
 * 结构化 slot 数据。普通文本槽不用,
 * 仅 todo/gratitude/mood-card/timeline-plan 这种"列表/打分"才填。
 */
export type SlotPayload =
    | { kind: 'todo'; items: { text: string; done?: boolean }[] }
    | { kind: 'gratitude'; items: string[] }
    | { kind: 'timeline'; items: { time: string; text: string; emoji?: string }[] }
    | { kind: 'mood'; rating: number; tag?: string }       // rating 1~5
    | { kind: 'photo'; src?: string; caption: string };   // src 由 user 贴, 也可暂缺

// ─── 单页拼贴排版 ──────────────────────────────────────
//
// v2 设计 (2026-05): "版式优先"。先 roll 一份 layout template (pre-baked JSON),
// 它已包含每个槽的 {位置, 视觉角色, 字数预算, 可写者} —— LLM 只填空,不排版。
// 角色按顺序看到 "已填的槽 + 剩余槽 + 自己人格", 选一个槽写,或 pass。
//
// 旧的 'main'|'side'|'corner'|'margin' 仍然保留 (老数据回放兼容),
// 新版式用更语义化的 SlotRole, 渲染时按 role 分发到专门组件。
//
// 坐标都用百分比,固定比例的纸面 → 任意尺寸下都不破。

/** v1 旧角色 — 仅为兼容历史 entry 数据保留, 新版式不要再产出 */
export type LayoutRole =
    | 'main'        // 主区,大块,正放或微旋转
    | 'side'        // 侧栏,中等尺寸
    | 'corner'      // 角落,小卡片,大旋转
    | 'margin';     // 页边,极小尺寸,可以纵向

/**
 * v2 槽角色 —— 一个 role = 一种 "内容类型 + 视觉皮肤 + 写作约束"。
 * Renderer 按 role 分发, prompt 按 role 出 hint。
 *
 * - hero-diary       主日记本体, 当天主叙事 (80~180 字)
 * - timeline-plan    时间表 / 今日计划 (6~10 行)
 * - todo             待办清单 (3~6 项)
 * - gratitude        今日感恩 / 三件好事 (3 项)
 * - mood-card        心情卡 + 评分 (20~50 字 + 1~5 ★)
 * - photo-caption    照片 + 短描述 (8~25 字, 图由 user 贴)
 * - sticky-reaction  反应便签 (15~50 字, char-only, 必须引用已填槽)
 * - corner-note      边角独白小字 (6~20 字)
 */
export type SlotRole =
    | 'hero-diary'
    | 'timeline-plan'
    | 'todo'
    | 'gratitude'
    | 'mood-card'
    | 'photo-caption'
    | 'sticky-reaction'
    | 'corner-note';

/** 谁能填这个槽 */
export type SlotAuthorKind = 'user' | 'char';

/**
 * 槽定义 —— template 里的一个空位, 渲染时也是 placement 的扩展。
 * 比 v1 的 LayoutPlacement 多: charBudget / eligibleAuthors / slotRole / hint
 */
export interface SlotDef {
    /** 槽 id, 在一份 template 内唯一 */
    id: string;
    /** 视觉 + 内容类型 */
    slotRole: SlotRole;
    /** 字数预算 [min, max] —— 给 LLM, 也给渲染器估高度 */
    charBudget: [number, number];
    /** 谁能填: ['user'] / ['char'] / ['user', 'char'] */
    eligibleAuthors: SlotAuthorKind[];
    /** 给 LLM 的一句话目的 (作为 prompt hint) */
    hint: string;
    /** 位置 — 整页百分比 */
    xPct: number;
    yPct: number;
    widthPct: number;
    /** 高度上限 (% of page) — 渲染器超出截断, 估高用 */
    maxHeightPct: number;
    rotate?: number;             // 默认 0
    zIndex?: number;             // 默认 10
    /** 是否本页 hero — 每页 ≤ 1, 字号最大, 视觉权重最高 */
    isHero?: boolean;
    /** 视觉皮肤变体 (例: sticky-reaction 的便签底色) */
    skinVariant?: string;
}

/** 一份预置版式 = 一组 SlotDef + 一些视觉装饰 */
export interface LayoutTemplate {
    id: string;                  // 'plan-day' / 'reflective-day' / 'photo-day' / ...
    name: string;                // 中文显示名
    /** 每页 SlotDef 列表; index 0 = page 1, 1 = page 2 ... */
    pages: SlotDef[][];
    /** 推荐使用条件提示 (orchestrator 选模板用) */
    suitFor?: string;
    /** 默认纸张底纹: 'plain' | 'grid' | 'lined' | 'dot' */
    paperStyle?: string;
}

/** v2 placement —— LayoutPlacement 的扩展, 携带 slot 元数据。
 *  老数据没有 slotRole 时, 渲染器走 v1 的 JournalFragmentCard。 */
export interface LayoutPlacement {
    pageId: string;             // 对应 HandbookPage.id
    fragmentId?: string;        // 对应 HandbookFragment.id;手写整页留空
    xPct: number;               // 0~100,左上角 x
    yPct: number;               // 0~100,左上角 y
    widthPct: number;           // 10~95,卡片宽度占页面百分比
    rotate: number;             // -10 ~ 10,角落可到 ±15
    zIndex: number;             // 越大越压上面
    role: LayoutRole;           // v1 角色 (兼容)
    /** 该页 hero — 字号最大、视觉最显眼。每页最多 1 个。 */
    isHero?: boolean;
    // ─── v2 字段 (新版式才有, 老数据为 undefined) ───
    /** 来自 template 的槽 id */
    slotId?: string;
    /** v2 语义角色 (有则按 SlotRole 分发渲染) */
    slotRole?: SlotRole;
    /** 高度上限 % */
    maxHeightPct?: number;
    /** 视觉变体 (跟随 SlotDef.skinVariant) */
    skinVariant?: string;
}

export interface HandbookLayout {
    pageNumber: number;         // 一张纸,1-based;超量时可有 page 2
    placements: LayoutPlacement[];
    generatedAt: number;
    /** v2 版式来源 template id (用于重生成时复用相同 template) */
    templateId?: string;
}

// ─── HANDBOOK TRACKER（自定义健康/生活打卡引擎）───
//
// 设计:
// - Tracker = 用户自定义的"打卡项"(生理期 / 饮食 / 喝水 / 心情 / 体重 / 服药 / 自定义……)
// - 每个 Tracker 有 schema(字段定义),系统提供模板,user 可改可建
// - TrackerEntry = 某 tracker 在某天的一条打卡记录,values 按 schema 存
// - 跟 HandbookPage 解耦:tracker 是结构化数据,page 是自由文本/碎片
//
export type TrackerFieldKind =
    | 'rating'       // 1~5 等级(滑块 / emoji 选择)
    | 'number'       // 数字(体重 / ml)
    | 'options'      // 多选 / 单选(经期流量:无/少/中/多)
    | 'photo'        // 一张图(饮食拍照)
    | 'text'         // 一句话备注
    | 'boolean';     // 是/否(今天有没有头痛)

export interface TrackerField {
    key: string;                     // values 字典里的 key
    label: string;                   // 显示名("评分" / "备注" / "流量")
    kind: TrackerFieldKind;
    required?: boolean;
    /** rating: 1~max 整数;number: 自由数字 */
    max?: number;
    min?: number;
    unit?: string;                   // 'kg' / 'ml' / '小时'
    /** options 时的可选项 */
    choices?: { value: string; label: string; emoji?: string }[];
    placeholder?: string;
}

export interface Tracker {
    id: string;
    name: string;                    // "心情" / "经期" / "今天有没有偏头痛"
    icon?: string;                   // emoji 或 sticker 名
    color: string;                   // tab/标记 底色
    schema: TrackerField[];
    createdAt: number;
    updatedAt: number;
    /** 系统预设 vs 用户自建（系统预设 user 可禁用但不可彻底删除）*/
    isBuiltin?: boolean;
    /** 在月历单元格上如何"一眼看到"今日 entry —— 默认显示主字段值 */
    cellRenderField?: string;        // schema field key
    sortOrder?: number;              // 在 tab 列表里的排序
}

export interface TrackerEntry {
    id: string;
    trackerId: string;
    date: string;                    // YYYY-MM-DD
    values: Record<string, any>;
    note?: string;
    createdAt: number;
    updatedAt: number;
}

// ─── 节日徽标（手账月历日期格下方小字）─────────────────
// 两层数据分离：法定层（放假/补班）vs 传统层（农历文化节点）。
// 传统节日绝不塞进"放假安排"，只是日历上的文化标记。
export type FestivalKind =
    | 'statutory'   // 法定节假日（放假）
    | 'workday'     // 法定补班（上班）
    | 'traditional'; // 农历传统节日（七夕/元宵/重阳等）

export interface CalendarFestivalBadge {
    date: string;        // YYYY-MM-DD
    name: string;        // "国庆节" / "七夕" / "清明节"
    kind: FestivalKind;  // 见 FestivalKind
    shortName: string;   // 格子里显示的短字："假" / "班" / "节" / 节日短名
}

// ─── 生活记录（档案 App「生活记录」：生理期 / 药盒 / 记账 / 锻炼）───
// 注意：内部标识用 LifeRecord，避开 PersonaSim 已占用的「生活记录 simLogs」概念。
// 记账模块不独立存储——直接读写 BankApp 的 bank_transactions；角色代记的支出
// 会额外落一条 module='expense' 的 LifeRecord（带 bankTxId）以支撑卡片确认/否决回滚。

export type LifeRecordModule = 'todo' | 'diet' | 'exercise' | 'water' | 'sleep' | 'period' | 'med' | 'expense' | 'custom';

export type DietMetricKey = 'kcal' | 'carb' | 'protein' | 'fat' | 'fiber' | 'sugar' | 'sodium' | 'caffeine';

export type LifeRecordThemeId =
    | 'mizuiro'
    | 'lilac'
    | 'sakura'
    | 'mint'
    | 'peach'
    | 'butter'
    | 'starlight'
    | 'ios'
    | 'parchment'
    | 'nocturne';

export interface MealPreset {
    id: string;
    name: string;
    mealSlot?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    metrics?: Partial<Record<DietMetricKey, number>>;
}

export interface BarcodeFoodItem {
    barcode: string;
    name: string;
    brand?: string;
    /** 营养基准：per 100g/ml 或按单份 */
    basis: '100g' | 'serving';
    servingHint?: string;
    defaultAmount?: number;
    metrics: Partial<Record<DietMetricKey, number>>;
    source?: 'openfoodfacts' | 'ai_label' | 'manual';
    updatedAt: number;
}

export interface CustomLifeTracker {
    id: string;
    name: string;
    kind: 'check' | 'number' | 'choice';
    unit?: string;
    choices?: string[];
    /** 是否在「速记」首页展示快捷打卡（默认 true） */
    showInOverview?: boolean;
    /** 是否允许注入给已开启生活记录的角色（默认 false，排便/体重等私密项不默认外露） */
    injectToChar?: boolean;
}

export interface WorkoutMove {
    id: string;
    name: string;
    durationSec: number;
    isRest?: boolean;
    cue?: string;
    tag?: string;
    /** 单张兼容姿势参考缩略图（blobref:...），原视频绝不落库 */
    thumbRef?: string;
    /** 0~4 张分步姿势参考配图（blobref:...），方便记忆起始与发力动作 */
    thumbRefs?: string[];
}

export interface WorkoutRoutine {
    id: string;
    title: string;
    totalDurationSec: number;
    sourceNote?: string;
    moves: WorkoutMove[];
    createdAt: number;
    updatedAt: number;
    lastCompletedAt?: number;
}

export interface LifeRecord {
    id: string;
    module: LifeRecordModule;
    /**
     * period: 'start' | 'end'；med: 'taken'；expense: 'expense' | 'income'；
     * exercise: 'session' | 'band_summary'；diet: 'meal'；water: 'drink'；sleep: 'sleep_log' | 'early_bed' | 'band_sleep'
     */
    kind: string;
    date: string;              // YYYY-MM-DD（事件归属日）
    timestamp: number;
    /**
     * med:      { name, planId?, time? }
     * expense:  { amount, note }（真实流水在 bank_transactions，此处仅镜像展示用）
     * exercise: { activity, duration?, note?, routineId?, steps?, activeKcal?, countsAsWorkout? }
     * diet:     { text, mealSlot?, metrics?, source? }
     * water:    { amountMl, drinkType? }
     * sleep:    { sleepAt?, wakeAt?, durationMin?, quality?, targetBedtime?, note?, source? }
     * period:   {}
     */
    payload: Record<string, any>;
    /** 顶层可选餐食或记录配图令牌（blobref:...），顶层存放以支持媒体包无损合并 */
    photoRef?: string;
    /** 'user' = 用户在生活记录 App 手动记录；否则为代记角色的 charId */
    recordedBy: string;
    recordedByName?: string;
    /**
     * 卡片复核状态（仅角色代记的记录有意义；用户手记直接 'confirmed'）：
     * active = 默认生效（用户未点卡片）；confirmed = 用户点了确认；
     * rejected = 用户否决，不再计入注入摘要，且欠该角色一条反馈。
     */
    reviewStatus: 'active' | 'confirmed' | 'rejected';
    /** 否决后待注入给代记角色的一次性反馈标记，注入后清除 */
    pendingFeedback?: boolean;
    /** expense 专用：对应 bank_transactions 里的流水 id（否决时回滚删除） */
    bankTxId?: string;
    note?: string;
}

/**
 * 药盒「计划」：像设长期闹钟一样只写一次，每天按频率派生"今日待服"
 * （打卡产生 module='med' 的 LifeRecord）。
 * - planKind 'longterm'：长期在服（保健品等），无期限；
 * - planKind 'course'：短期疗程，startDate ~ endDate 之间才生效。
 * - intervalDays：服药频率，1=每天（默认）、2=每隔一天、3=每三天…
 *   锚点日取 startDate（无则取创建当天），按天数差取模判断今天是否该吃。
 * 旧数据无这些字段 → 视为长期 + 每天，行为与旧版一致。
 */
export interface MedPlan {
    id: string;
    name: string;              // 药名
    time: string;              // HH:MM
    dosage?: string;           // 剂量（"1粒" / "5mg"）
    note?: string;
    enabled: boolean;
    createdAt: number;
    planKind?: 'longterm' | 'course';
    intervalDays?: number;     // 默认 1（每天）
    carryForward?: boolean;    // 默认关。未打卡顺延，下一次间隔按实际记录日计算
    startDate?: string;        // YYYY-MM-DD（course 必填；也作为 interval 锚点）
    endDate?: string;          // YYYY-MM-DD（course 专用，含当天）
}

/** 生活记录全局设置（单例 id='main'） */
export interface LifeRecordSettings {
    id: string;                // 'main'
    cycleLength?: number;      // 平均周期天数，默认 28
    periodLength?: number;     // 平均经期天数，默认 5
    /**
     * 全局隐藏的模块（长按模块页签 →「是否不需要这个功能？」）。
     * 隐藏 = 前端不再显示 + 对所有角色断掉该模块注入与代记（优先级高于角色小开关）。
     */
    hiddenModules?: LifeRecordModule[];
    /** 锻炼周计划：每周目标次数（角色会据此监督执行） */
    exerciseWeeklyGoal?: number;
    /** 固定项目仅用于快捷录入，历史打卡保留当时的项目和时长。 */
    exercisePlans?: Array<{ id: string; activity: string; duration?: string }>;
    /** 锻炼周计划：文字规划（如"周一跑步 / 周四力量"），会注入给角色 */
    exercisePlanNote?: string;
    /** 饮食关注的营养指标白名单（未勾选指标前端隐藏、不塞入提示词；空数组 = 纯文字/图片零数字手账模式） */
    dietVisibleMetrics?: DietMetricKey[];
    /** 常吃餐食一键复刻预设 */
    mealPresets?: MealPreset[];
    /** 每日饮水目标（ml，默认 1600） */
    waterDailyGoalMl?: number;
    /** 快捷杯型列表（ml，默认 [200, 350]） */
    waterCupPresetsMl?: number[];
    /** 早睡目标入睡时间（HH:MM，如 "23:30"） */
    sleepTargetBedtime?: string;
    /** 生活记录视觉主题 */
    uiTheme?: LifeRecordThemeId;
    /** 「今日」首页置顶主卡模块（默认 'todo' 待办，用户可自选切换为饮水/饮食/锻炼/睡眠） */
    overviewHeroModule?: 'todo' | 'water' | 'diet' | 'exercise' | 'sleep';
    /** 已扫过的商品条码本地营养缓存（避免同款牛奶/面包重复联网或重复拍表） */
    barcodeFoodCache?: Record<string, BarcodeFoodItem>;
    /** 用户自定义的每日记录模块（如排便、体重、早晚护肤、戒糖等） */
    customTrackers?: CustomLifeTracker[];
}

export interface HandbookEntry {
    id: string;               // = date 'YYYY-MM-DD'
    date: string;
    pages: HandbookPage[];
    /** 二次 LLM 生成的整页排版;一天可能跨多张纸 */
    layouts?: HandbookLayout[];
    generatedAt?: number;     // 最后一次自动生成的时间
    updatedAt: number;
}

export interface Task {
    id: string;
    title: string;
    supervisorId: string;
    tone: 'gentle' | 'strict' | 'tsundere';
    deadline?: string;
    isCompleted: boolean;
    completedAt?: number;
    createdAt: number;
    /** 生活记录个人待办（#985）：起始日 YYYY-MM-DD，与 deadline 组成日期区间。 */
    startDate?: string;
    /** 生活记录个人待办：'personal' = 纯个人待办（无角色监督），其余为契约类型。 */
    pactKind?: 'personal' | 'goal' | 'habit' | 'capsule' | 'appointment';
    /** 生活记录个人待办：时间段 HH:MM（可选）。 */
    timeSlot?: string;
}

export interface Anniversary {
    id: string;
    title: string;
    date: string;
    charId: string;
    aiThought?: string;
    lastThoughtGeneratedAt?: number;
}

export interface SocialComment {
    id: string;
    authorName: string;
    authorAvatar?: string;
    content: string;
    likes: number;
    isCharacter?: boolean;
    authorType?: 'user' | 'character' | 'stranger';
    authorCharId?: string;
}

export interface SocialPost {
    id: string;
    authorName: string;
    authorAvatar: string;
    title: string;
    content: string;
    images: string[];
    likes: number;
    isCollected: boolean;
    isLiked: boolean;
    comments: SocialComment[];
    timestamp: number;
    tags: string[];
    bgStyle?: string;
    authorType?: 'user' | 'character' | 'stranger';
    authorCharId?: string;
}

export interface SubAccount {
    id: string;
    handle: string; 
    note: string;   
}

export interface SocialAppProfile {
    name: string;
    avatar: string;
    bio: string;
}

export interface StudyChapter {
    id: string;
    title: string;
    summary: string;
    difficulty: 'easy' | 'normal' | 'hard';
    isCompleted: boolean;
    rawContentRange?: { start: number, end: number }; 
    content?: string; 
}

export interface StudyCourse {
    id: string;
    title: string;
    rawText: string; 
    chapters: StudyChapter[];
    currentChapterIndex: number;
    createdAt: number;
    coverStyle: string; 
    totalProgress: number; 
    preference?: string; 
}

export interface StudyTutorPreset {
    id: string;
    name: string;
    prompt: string;
}

// --- QUIZ / PRACTICE BOOK TYPES ---
export interface QuizQuestionNote {
    question: string;
    answer: string;
    timestamp: number;
}

export interface QuizQuestion {
    id: string;
    type: 'choice' | 'true_false' | 'fill_blank';
    stem: string;
    options?: string[];
    answer: string;           // For choice: "A"/"B"/etc, true_false: "true"/"false", fill_blank: the text
    explanation: string;
    userAnswer?: string;
    isCorrect?: boolean;
    notes?: QuizQuestionNote[];  // Follow-up Q&A notes per question
}

export interface QuizSession {
    id: string;
    courseId: string;
    chapterId: string;
    chapterTitle: string;
    courseTitle: string;
    questions: QuizQuestion[];
    score: number;
    totalQuestions: number;
    aiReview: string;         // AI review/commentary full text
    status: 'in_progress' | 'graded';
    createdAt: number;
    gradedAt?: number;
}

export type GameTheme = 'fantasy' | 'cyber' | 'horror' | 'modern';

export interface GameActionOption {
    label: string;
    type: 'neutral' | 'chaotic' | 'evil';
}

export interface GameLog {
    id: string;
    role: 'gm' | 'player' | 'character' | 'system';
    speakerName?: string;
    content: string;
    timestamp: number;
    diceRoll?: {
        result: number;
        max: number;
        check?: string;
        success?: boolean;
    };
    // 自动总结后，被归档折叠的日志会标记为 archived（不删除，UI 灰显折叠）
    archived?: boolean;
}

// 自动总结产出的「前情提要」存档，像写小说一样记录起因经过结果与人物关系变化
export interface GameSummary {
    id: string;
    content: string;       // 小说式总结（起因/经过/结果 + 人物关系变化）
    logCount: number;      // 本段总结覆盖了多少条日志
    logIds?: string[];     // 本段总结覆盖的日志 id（用于把原文与总结对应展示）
    createdAt: number;
}

export interface GameSession {
    id: string;
    title: string;
    theme: GameTheme;
    worldSetting: string;
    playerCharIds: string[];
    logs: GameLog[];
    status: {
        location: string;
        health: number;
        sanity: number;
        gold: number;
        inventory: string[];
    };
    sanityLocked?: boolean;
    diceDisabled?: boolean;      // 关闭骰子：行动不再自动骰 D20，默认直接成功
    // 归档模式：'auto' 满20条自动总结并送进角色 chatapp；'manual' 自动总结但不送，仅手动归档时送。
    // 旧存档无此字段，按 'manual' 处理（不污染旧角色的聊天上下文）。
    archiveMode?: 'auto' | 'manual';
    suggestedActions?: GameActionOption[];
    summaries?: GameSummary[];   // 自动总结归档的前情提要
    createdAt: number;
    lastPlayedAt: number;
}

export interface CompanionStartupPreset {
  id: string;
  name: string;
  startup: CompanionStartupSettings;
  createdAt: number;
  updatedAt: number;
}

export interface CompanionStartupSettings {
  enabled: boolean;
  /** User-authored or character-generated line; never supplied by a desktop theme. */
  line: string;
  /** User-authored spoken translation. Empty means speak the source line. */
  translation?: string;
  /** Empty means the source/default language; otherwise a TTS language_boost code. */
  voiceLanguage?: string;
  performance: CompanionTouchReaction['performance'];
  /** Optional LLM-directed beats, scheduled against the actual saved voice duration. */
  performanceCues?: Array<{
    at: number;
    direction: CompanionTouchReaction['performance'];
    endDirection?: CompanionTouchReaction['performance'];
    holdMs?: number;
  }>;
  /** Source + spoken translation signature used to reject stale cue packs. */
  performanceCueText?: string;
  performanceGeneratedAt?: number;
  voiceAssetId?: string;
  voiceMimeType?: string;
  voiceText?: string;
  voiceGeneratedLanguage?: string;
  voiceGeneratedAt?: number;
  generatedAt?: number;
  updatedAt?: number;
}

export interface CompanionTouchPreset {
  id: string;
  name: string;
  enabledZones: CompanionTouchZone[];
  reactions: Partial<Record<CompanionTouchZone, CompanionTouchReaction[]>>;
  voiceLanguage?: string;
  voiceEnabled?: boolean;
  voiceGeneratedCount?: number;
  generatedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface CompanionTouchReaction {
  id: string;
  /** Displayed source line. Newly generated companion packs keep this in Simplified Chinese. */
  text: string;
  /** Spoken translation kept separate from the displayed source line. */
  translation?: string;
  /** Persisted local audio generated together with this reaction. */
  voiceAssetId?: string;
  voiceMimeType?: string;
  voiceText?: string;
  voiceLanguage?: string;
  performance: {
    emotion: 'neutral' | 'happy' | 'sad' | 'angry' | 'fearful' | 'disgusted' | 'surprised' | 'calm' | 'relaxed';
    gesture: 'idle' | 'talk' | 'nod' | 'shake' | 'tilt' | 'explain' | 'wave' | 'shy' | 'lean-in' | 'lean-back';
    camera: 'close' | 'medium' | 'wide' | 'push-in' | 'pull-out';
    gaze: 'viewer' | 'left' | 'right' | 'down';
    intensity: number;
    faces?: Array<'wink' | 'grin' | 'pout' | 'blush' | 'eyes-closed' | 'smile-eyes' | 'brow-up' | 'brow-sad' | 'brow-angry'>;
    modelAction?: string;
    modelActions?: string[];
    precision?: CompanionPerformancePrecision;
  };
}

export interface CompanionTouchSettings {
  enabledZones: CompanionTouchZone[];
  reactions: Partial<Record<CompanionTouchZone, CompanionTouchReaction[]>>;
  /** Language used for touch-reaction translations and their persisted voice pack. */
  voiceLanguage?: string;
  startup?: CompanionStartupSettings;
  /** When true, reactions with voiceAssetId play their local pre-generated audio. */
  voiceEnabled?: boolean;
  voiceGeneratedCount?: number;
  generatedAt?: number;
  /** 多套开机演出独立保存；startup 仍是当前实际启用的兼容字段。 */
  startupPresets?: CompanionStartupPreset[];
  activeStartupPresetId?: string;
  /** 多套触摸反馈独立保存；顶层 reactions 等字段仍是当前实际启用包。 */
  touchPresets?: CompanionTouchPreset[];
  activeTouchPresetId?: string;
}

export type CompanionTouchZone = 'head' | 'face' | 'hand' | 'body' | 'other';

export interface AvatarTouchRegion {
  id: string;
  zone: CompanionTouchZone;
  /** Regions are normalized against this Live2D model's rendered bounds, not the screen. */
  shape: 'ellipse';
  /** Ellipse center and size, all in model-local 0..1 coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CompanionPerformancePrecision {
  /** Temporarily suspend ambient turns/glances and keep the authored pose authoritative. */
  lockAutonomy?: boolean;
  /** Keep head targets absolute after gesture/emotion overlays. */
  lockHead?: boolean;
  /** Normalized pose targets (-1..1). */
  headX?: number;
  headY?: number;
  headZ?: number;
  eyeX?: number;
  eyeY?: number;
  bodyX?: number;
  bodyY?: number;
  bodyZ?: number;
  /** Small intentional pass beyond the pose before settling, 0..0.2. */
  overshoot?: number;
  /** Time used to enter, pass and settle into the pose. */
  settleMs?: number;
}

export interface VRLibraryCategory { id: string; name: string; }

/** 小说里的一个阅读单元（原文段落块）。 */
export interface VRNovelSegment {
    /** 段落索引（0-based，等于在 segments 数组里的位置，持久化以防重排） */
    idx: number;
    /** 原文内容 */
    text: string;
    /** 字数（缓存） */
    chars: number;
}

export interface ActiveMsg2TaskRecord {
  taskUuid: string;
  /** 客户端排程前自造的 uuid v4，与 push metadata 的 amsgClientTaskId 同源——送达归属匹配键。 */
  clientTaskId: string;
  mode: ActiveMsg2Mode;
  /** ISO / datetime-local 字符串，首次触发时间。 */
  firstSendTime: string;
  /**
   * 远端算出来的下一次触发时刻（对账时同步回来）。循环任务按角色所在时区的墙钟推进，
   * 本地拿固定周期自己乘出来的那个一跨夏令时就会偏一小时——显示以这份为准。
   */
  nextSendAt?: string;
  recurrenceType: ActiveMsg2Recurrence;
  /** fixed 模式的固定内容。 */
  userMessage?: string;
  promptHint?: string;
  /** 防穿帮策略；fixed 任务恒为 'force'（见 amsg2Tasks.resolveExpirePolicy）。 */
  expirePolicy: ActiveMsg2ExpirePolicy;
  source: ActiveMsg2TaskSource;
  status: ActiveMsg2TaskStatus;
  createdAt: number;
  lastError?: string;
  /** 「离开后消息」的云端任务：每个角色最多一条，对方开口后往后推，见 docs/away-message.md。 */
  away?: boolean;
}

export type ActiveMsg2ExpirePolicy = 'expire' | 'force';
export type ActiveMsg2TaskSource = 'user' | 'character';
/** scheduled=待触发/循环中；cancelled 仅短暂存在（取消即从清单移除）。到点后的
 *  一次性任务不改 status——「已发送/已作废」由消息历史现场推导，避免 React 外写角色数据。 */
export type ActiveMsg2TaskStatus = 'scheduled' | 'cancelled';

export interface SARModuleRuntimeState {
    version: 1;
    /** 一次装载的稳定标识；消息 metadata 用它把同一轮外显串起来。 */
    runId: string;
    moduleId: string;
    moduleTitle: string;
    effectLabel: string;
    description: string;
    target: 'character' | 'user';
    source: 'user' | 'character';
    sourceCharacterId?: string;
    sourceCharacterName?: string;
    /** 只保存装载时用户明确填写的字面配置；不得把它当作额外指令执行。 */
    configuration?: {
        keyword: string;
    };
    /** active 阶段还可影响多少次成功的前台交互。 */
    remainingTurns: number;
    totalTurns: number;
    /** 模块结束后的反惯性提示；3 → 强提示，2/1 → 轻提醒。 */
    afterglowTurns: number;
    phase: 'active' | 'afterglow';
    /** 提前结束同样进入解除提示期，不直接删除事件，也不重置恢复轮次。 */
    endReason?: 'manual';
    installedAt: number;
}

export type VRSARActivity = 'cabinet' | 'module-shop' | 'fishing' | 'market' | 'garden';

/**
 * 番外收藏（番外书架 App，自 qs 移植 2026-11-08）。
 * 一条 = 一个生成的番外；文字番外 content 为纯文本，HTML 番外为完整 HTML 字符串。
 */
export interface FanwaiStory {
    id: string;          // `fanwai-${Date.now()}-${rand}`
    charId: string;      // 生成时的当前角色 id
    charName: string;    // 角色名（列表/转发展示）
    style: string;       // 文风
    wordCount: number;   // 字数档位
    pov: 'first' | 'second' | 'third'; // 第几人称
    worldSetting: string; // 用户粘贴的世界设定
    content: string;     // 生成的全文（文字番外为纯文本；HTML 番外为完整 HTML 字符串）
    /** 展示标题（可选；缺省用 content 或「未命名番外」兜底）。 */
    title?: string;
    /** 展示摘要（可选）。 */
    summary?: string;
    createdAt: number;   // 时间戳
    /** 番外格式：缺省按 'text' 处理（存量零迁移）。'html' 时 content 为 HTML。 */
    format?: 'text' | 'html';
    /** HTML 番外的具体模板类型：phone 小手机 / forum 论坛 / statusbar 状态栏 / custom AI自由。 */
    htmlType?: 'phone' | 'forum' | 'statusbar' | 'custom';
    /** 最近一次续写的时间戳（可选，续写后记录，展示用）。 */
    continuedAt?: number;
    /** 来源（可选，存量零迁移按 'user' 处理）：user = 用户在生成页手动创建；char = 角色自己冒灵感写的（番外灵感卡）。 */
    source?: 'user' | 'char';
    /**
     * 中段剧情备忘（2026-11-15）：正文超过续写窗口（开头1500+结尾3500）时，
     * 被省略的中段压缩成情节摘要，续写时注入，防多轮续写后忘记前面的剧情。
     * 随续写增量扩充；生成/摘要失败时缺省，退回纯省略标记。
     */
    plotDigest?: string;
    /** plotDigest 已覆盖到 content 的第几个字符（增量续摘要的游标；缺省视为还没生成过）。 */
    digestUpTo?: number;
    /**
     * 最近一次生成/续写是否被服务端输出上限截断（2026-11-15）。
     * 续写 prompt 据此分流：true → 优先补完原始要求里尚未兑现的部分；
     * 缺省/false → 默认要求已基本兑现，续写写新剧情而不是重新执行要求。
     * 完成态不落字段（undefined），只有截断时才存 true，零迁移。
     */
    lastTruncated?: boolean;
    /**
     * 正文分段（2026-11-17 分段 reroll）：每项 = 一次生成/续写产出的正文本。
     * content 仍是"书名\n正文全文"的连续字符串；segments 是它的分段视图（不含书名行）。
     * 预览按 segments 切段、段间画虚线（虚线不写进 content）；reroll 时按段替换/重建。
     * 老数据没有此字段 → 视为单段（整篇正文），零迁移、行为不变。
     * direction = 该段生成时的续写走向，reroll 重生成该段时复用（可选）。
     */
    segments?: { text: string; direction?: string }[];
    /**
     * 互动番外模式（2026-11-17 新增，与一次性番外并列、不替代）。
     * 有此字段 = 这篇是文游式互动番外；老数据没有 → 一次性番外，零迁移。
     * state = 故事状态字段（含用户锁定标记）；history = 每轮读者选择记录；
     * pendingChoices = 当前等待读者选择的选项（最后一段三件套里的选项）。
     */
    interactive?: {
        state?: { key: string; value: string; locked?: boolean }[];
        history?: { segmentIndex: number; choiceIndex: number; freeText?: string; at: number }[];
        pendingChoices?: { label: string }[];
        /** 全局默认字数范围（每段可覆盖）。 */
        defaultWordRange?: { min: number; max: number };
    };
}

export type MessageType = 'friend_feed_share_card' | 'friend_feed_card' | 'secret_note' | 'text' | 'image' |'file' | 'emoji' | 'sticker' | 'voice' | 'collaboration_file' | 'interaction' | 'transfer' | 'gift' | 'system' | 'social_card' | 'chat_forward' | 'xhs_card' | 'score_card' | 'music_card' | 'mcd_card' | 'luckin_card' | 'html_card' | 'news_card' | 'vr_card' | 'trpg_card' | 'novel_card' | 'world_card' | 'sim_card' | 'phone_card' | 'webpage_card' | 'theater_card' | 'room_card' | 'life_card' | 'group_topic_card' | 'archive_card' | 'collection_visit_card' | 'slang_card' | 'weibo_card' | 'couple_space_invite' | 'couple_space_result' | 'couple_whisper' | 'style_obs' | 'fanwai_card' | 'fanwai_idea' | 'dice_card' | 'rps_card' | 'place_card' | 'letter_card' | 'letter_reply_card';

export interface DatePhoto {
    id: string;
    charId: string;
    sessionId?: string;
    url: string;
    timestamp: number;
    prompt: string;               // 最终用于生图的完整 prompt
    description: string;          // 场景描述（不含锁脸）
    mode: 'solo' | 'duo';
    source: 'manual' | 'auto';    // 手动生图 or 自动触发
    savedDate?: string;           // YYYY-MM-DD
}

/** 私人黑话词典词条：谁都可以写（用户收录 / 角色偷偷收录），按 charId 分档案 */
export interface SlangEntry {
    id: string;
    charId: string;
    /** 词头，如「马上就睡」 */
    word: string;
    /** 音标 + 词性，如 `[mǎ shàng jiù shuì] · n.` */
    phonetic?: string;
    /** 分类：lies 谎言抓包 / codes 专属暗号 / mistakes 口误黑历史 / daily 日常默契 */
    cat: 'lies' | 'codes' | 'mistakes' | 'daily';
    /** 归属：char = 角色偷偷收录；user = 我录入的 */
    author: 'char' | 'user';
    /** 真实释义 */
    definition: string;
    /** 名场面例句（可选） */
    example?: string;
    /** 他的手写 / 毒舌便签（可选） */
    charNote?: string;
    /** 收录时间戳 */
    createdAt: number;
    /** 是否是新收录（未读过） */
    isNew?: boolean;
}

/** 酒馆会话（SillyTavern 式长文小说体沙盒，与主聊天 messages 完全隔离）。 */
export interface TavernSession {
    id: string;
    charId: string;
    /** 角色名快照（角色被删后列表仍可显示） */
    charName: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    /** 会话级渲染/预设设置，P1 起用；P0 保留字段 */
    settings?: {
        presetId?: string;
        rulesEnabled?: boolean;
        /** 叙事干预：strict=严守只写角色 / moderate=只推进环境与氛围、不代写 user / active=可代写 user 行动台词、主动推进剧情 */
        narrationMode?: TavernNarrationMode;
        /** 单楼层篇幅：short / medium / long / epic */
        lengthMode?: TavernLengthMode;
        /** 文风：default / ornate / concise / witty */
        styleMode?: TavernStyleMode;
        /** 随机事件卡档位：off / rare / normal / often（有导入预设或正则时自动让位） */
        eventCardMode?: TavernEventCardMode;
    };
}

/** 酒馆叙事干预档位：AI 是否帮 user 走剧情/抢话 */
export type TavernNarrationMode = 'strict' | 'moderate' | 'active';
/** 酒馆单楼层篇幅档位 */
export type TavernLengthMode = 'short' | 'medium' | 'long' | 'epic';
/** 酒馆文风档位 */
export type TavernStyleMode = 'default' | 'ornate' | 'concise' | 'witty';
/** 酒馆随机事件卡档位：off 关 / rare 少 / normal 适中 / often 频繁 */
export type TavernEventCardMode = 'off' | 'rare' | 'normal' | 'often';

/** 酒馆消息：长文楼层，P0 只有纯文本；P1 会加 metadata（正则卡片解析结果）。 */
export interface TavernMessage {
    id: string;
    sessionId: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: number;
    /** P1：命中渲染规则的标记块解析结果 */
    metadata?: any;
}

export interface Message {
    id: number;
    charId: string; 
    groupId?: string;  
    role: 'user' | 'assistant' | 'system';
    type: MessageType;
    content: string;
    timestamp: number;
    metadata?: any; 
    replyTo?: {
        id: number;
        content: string;
        name: string;
    };
    /** 该消息是否已被撤回。true 时 UI 渲染成居中的灰色小字「XX 撤回了一条消息」。
     *  原始撤回细节（被抓包与否 / 原文）存 metadata（见 recallMsg* 键）。 */
    isRecalled?: boolean;
    /** 线下模式落库标记（2026-11-22b 按 ShinQ-qs 对齐）：发送/落库时 offlineConfig.enabled 为真则打上。
     *  渲染走旁白/台词解析不再依赖「进入线下」分隔条是否在加载窗口内——分隔条被挤出
     *  reloadMessages 的最近 N 条窗口时，靠这个标记保住格式（否则整段会话退回普通气泡）。 */
    offline?: boolean;
}

export interface EmojiCategory {
    /** 个人贴纸分组（上游个人贴纸体系；本地老数据无此字段，按 undefined 兜底） */
    personalOnly?: boolean;
    id: string;
    name: string;
    isSystem?: boolean;
    allowedCharacterIds?: string[]; // If set, only these characters can see this category
}

export interface Emoji {
    /** 表情制作来源（上游桌宠造型导出；本地老数据无此字段，按 undefined 兜底） */
    chibiSource?: { version: 1; projectRef: string; pose: string; sully: boolean };
    /** 个人备份替换缓存 URL 时保留的原链接 */
    backupSourceUrl?: string;
    contentHash?: string;
    builtIn?: boolean;
    name: string;
    url: string;
    categoryId?: string; 
}

/** 贴纸归属：user=用户本人专属（所有角色可见）/ char=某角色专属 / couple=用户×该角色二人专属。 */
export type StickerScope = 'user' | 'char' | 'couple';

/** DIY 贴纸工坊表情包（从 sleepy 移植）。专属/通用语义见 scope（新）/ global（旧兼容）。 */
export interface CustomSticker {
    id: string;
    /** 表情含义（写给自己看的解释） */
    name: string;
    /** 图片本体：优先 blobref 令牌（走 blob_assets），也兼容旧 dataUrl / http url */
    mediaRef: string;
    /** 生成时的锁脸主体角色 id（char/couple 专属归属；user 专属为空） */
    ownerCharId: string;
    /** true = 所有角色通用；false = 只有 ownerCharId 角色能用（旧字段，scope 优先） */
    global: boolean;
    /** 归属三态（新字段，缺省时由 global/ownerCharId 推导，见 stickerScopeOf） */
    scope?: StickerScope;
    /** 分组名（空=未分组） */
    group: string;
    /** 情绪/动作标签（如「招手」「大哭」） */
    emotion?: string;
    /** 来源：工坊生成 / 批量导入 */
    source?: 'workshop' | 'import';
    createdAt: number;
    width?: number;
    height?: number;
}

export interface FullBackupData {
    /** 好友圈正文；文字备份单列，完整备份随 assets 保存。 */
    friendFeed?: import('./utils/friendFeed').FriendFeedState;
    /** Media-only patches never replace feed text or settings. */
    friendFeedMedia?: import('./utils/activityBackup').FriendFeedMediaBackup;
    /** Text records stored in assets; restore only this allowlisted subset. */
    activityTextAssets?: import('./utils/activityBackup').ActivityTextAsset[];
    /** 纯文字备份单独携带收藏索引，不覆盖整个资源库。 */
    contentFavoritesIndex?: unknown;
    timestamp: number;
    version: number;
    theme?: OSTheme;
    apiConfig?: APIConfig;
    instantPushConfig?: InstantPushConfig;
    pushVapid?: { vapidPublicKey: string; vapidPrivateKey: string; vapidEmail?: string; updatedAt?: number; };
    apiPresets?: ApiPreset[];
    availableModels?: string[];
    realtimeConfig?: RealtimeConfig;  // 实时感知配置（天气/新闻/Notion）
    memoryPalaceConfig?: MemoryPalaceBackupConfig;
    customIcons?: Record<string, string>;
    appearancePresets?: AppearancePreset[];
    characters?: CharacterProfile[];
    characterGroups?: CharacterGroup[];
    groups?: GroupProfile[];
    messages?: Message[];
    storyTheaters?: StoryTheaterEntry[];
    storyTheaterPresets?: StoryTheaterPreset[];
    storyTheaterMasks?: StoryTheaterMask[];
    customThemes?: ChatTheme[];
    savedEmojis?: Emoji[]; 
    emojiCategories?: EmojiCategory[]; 
    /** DIY 贴纸工坊表情包（含 ownerCharId/global 专属语义） */
    customStickers?: CustomSticker[];
    /** 补漏 store：此前备份白名单遗漏，导出/导入两端补齐 */
    fanwaiStories?: FanwaiStory[];   // 拾光番外收藏（库内全文）
    slangDict?: SlangEntry[];        // 私人黑话词典
    coupleSpaces?: CoupleSpace[];    // 情侣空间
    wjWorks?: WjWork[];              // 帷境作品
    datePhotos?: DatePhoto[];        // 约会照片
    pixelHomeAssets?: any[];         // 像素家园素材（空表无害）
    tavernSessions?: TavernSession[]; // 酒馆会话（长文小说体沙盒）
    tavernMessages?: TavernMessage[]; // 酒馆楼层消息
    savedJournalStickers?: {name: string, url: string}[]; 
    assets?: { id: string, data: string }[];
    galleryImages?: GalleryImage[];
    userProfile?: UserProfile;
    diaries?: DiaryEntry[];
    tasks?: Task[];
    anniversaries?: Anniversary[];
    roomTodos?: RoomTodo[]; 
    roomNotes?: RoomNote[];
    socialPosts?: SocialPost[]; 
    courses?: StudyCourse[]; 
    games?: GameSession[];
    worldbooks?: Worldbook[]; 
    roomCustomAssets?: { id?: string; name: string; image: string; defaultScale: number; description?: string; visibility?: 'public' | 'character'; assignedCharIds?: string[] }[];

    vrNovels?: VRWorldNovel[];          // 虚拟世界「彼方」全局小说库
    vrAnnotations?: VRNovelAnnotation[]; // 虚拟世界小说批注
    customCreatorParts?: CustomCreatorPart[]; // 捏脸系统自定义部件
    vrMusicRoom?: VRMusicRoomState;            // 听歌房共享状态
    vrGuestbook?: VRGuestbookState;            // 留言簿共享状态
    vrScripts?: VRScript[];                     // 剧院·投稿剧本库
    vrStagedPlays?: VRStagedPlay[];             // 剧院·历史舞台剧
    vrPresets?: { key: string; name: string; prompt: string; blurb?: string }[]; // 剧院·用户自定义写作风格预设
    vrLetters?: VRLetter[];                    // 邮局信件（本地存档+队列）
    vrSettings?: any[];                        // 彼方设置（独立 API + 调用记录）
    vrPostOffice?: Record<string, string>;     // 邮局本机配置：身份 deviceId / 后端地址（存 localStorage）
    vrSignal?: Record<string, string>;         // 信号坠落处本机记录：句子归属「你·角色」+ 反复用清单（存 localStorage）
    luckinLocal?: Record<string, string>;      // 瑞幸：token + 启用状态（存 localStorage）
    mcdLocal?: Record<string, string>;         // 麦当劳：token + 启用状态（存 localStorage）
    mcpLocal?: Record<string, string>;         // 通用 MCP：用户自配的服务器列表（存 localStorage）
    toyLocal?: Record<string, string>;         // 共振：蓝牙玩具全局设置 + 调用日志（存 localStorage）
    desktopSkinLocal?: Record<string, string>; // 桌面皮肤偏好：电子宠物/手游风的界面配色 + 看板 banner（存 localStorage；看板图令牌导出时解析为 data URL）

    // Bank Data
    bankState?: BankFullState;
    bankDollhouse?: DollhouseState;
    bankTransactions?: BankTransaction[];

    socialAppData?: {
        charHandles?: Record<string, SubAccount[]>;
        userProfile?: SocialAppProfile;
        userId?: string;
        userBg?: string;
    };
    
    mediaAssets?: {
        charId: string;
        avatar?: string;
        sprites?: Record<string, string>;
        dateSkinSets?: SkinSet[];
        activeSkinSetId?: string;
        customDateSprites?: string[];
        spriteConfig?: SpriteConfig;
        roomItems?: Record<string, string>;
        backgrounds?: { chat?: string; date?: string; roomWall?: string; roomFloor?: string };
    }[];

    xhsActivities?: XhsActivityRecord[];
    xhsStockImages?: XhsStockImage[];

    // Study Room settings
    studyApiConfig?: Partial<APIConfig>;
    studyTutorPresets?: StudyTutorPreset[];

    // Quiz / Practice Book
    quizSessions?: QuizSession[];

    // Chat delayed actions
    scheduledMessages?: {
        id: string;
        charId: string;
        content: string;
        dueAt: number;
        createdAt: number;
    }[];

    // Memory Palace (记忆宫殿)
    memoryNodes?: any[];
    memoryVectors?: any[];
    memoryLinks?: any[];
    topicBoxes?: any[];
    anticipations?: any[];
    eventBoxes?: any[];
    roomPlates?: any[];      // 房间门牌（情景→语义固化层）
    digestReports?: any[];   // 消化日志（每角色最近 30 条）
    memoryPalaceHighWaterMarks?: Record<string, number>; // charId → lastProcessedMsgId
    memoryPalaceFlags?: Record<string, string>; // mp_personality_tried_* / mp_first_archive_notice_* 等 UI 标记
    cloudBackupConfig?: CloudBackupConfig;
    remoteVectorConfig?: { enabled: boolean; supabaseUrl: string; supabaseAnonKey: string; initialized: boolean };

    // Character daily schedule (角色日程表 — daily_schedule store)
    dailySchedules?: DailySchedule[];

    // 手账（跨角色聚合留痕本 — handbook store）
    handbooks?: HandbookEntry[];

    // 手账 Tracker（健康/生活打卡引擎）
    trackers?: Tracker[];
    trackerEntries?: TrackerEntry[];

    // 生活记录（独立 App：待办 / 饮食 / 锻炼跟练 / 饮水 / 睡眠 / 生理期 / 药盒 / 记账 / 自定义；记账走 bankTransactions）
    lifeRecords?: LifeRecord[];
    medPlans?: MedPlan[];
    lifeRecordSettings?: LifeRecordSettings[];
    /** 锻炼跟练计划库（视频/文字提取的动作序列） */
    workoutRoutines?: WorkoutRoutine[];

    // Memory Palace 批次处理元数据
    memoryBatches?: any[];

    // Chat 设置（翻译 / 归档 / 润色 prompts）
    chatTranslateSourceLang?: string;
    chatTranslateTargetLang?: string;
    chatTranslateSourceLangByChar?: Record<string, string>;
    chatTranslateTargetLangByChar?: Record<string, string>;
    chatTranslateEnabledByChar?: Record<string, boolean>;
    chatArchivePrompts?: any;
    chatActiveArchivePromptId?: string;
    characterRefinePrompts?: any;
    characterActiveRefinePromptId?: string;

    // 其它 UI / 偏好
    scheduleAppTheme?: string;
    handbookLifestreamDepth?: string;
    groupchatContextLimit?: number;
    browserConfig?: { braveKey?: string; useRealSearch?: boolean };
    bm25Mode?: string;
    lastActiveCharId?: string;
    eventNotifFlags?: Record<string, string>;  // sullyos_* 事件通知标记
    hotNewsSnapshots?: HotNewsSnapshot[];
    dreamCollection?: Record<string, { firstAt: number; count: number }>;  // 梦境盲盒收藏册（os_dream_collection，账号级 localStorage）
    collectionHallLocal?: Record<string, string>;  // 收藏馆本地收藏（sullyos_collection_hall，账号级 localStorage）
    gotchiAccentHue?: string;  // 桌面电子宠物主题主色调偏好（tama_accent_hue，账号级 localStorage）

    // 独立协同工作数据库。二进制文件放在 ZIP 的 collaboration/assets/，JSON 只存索引。
    collaborationBackupVersion?: 1;
    collaborationBackupMode?: 'text_only' | 'media_only' | 'full';
    collaborationSessions?: any[];
    collaborationMessages?: any[];
    collaborationCategories?: any[];
    collaborationSettings?: any;
    collaborationAssetIndex?: {
        id: string;
        path: string;
        mimeType: string;
        size: number;
        createdAt: number;
    }[];
}

// --- CLOUD BACKUP TYPES ---
// Two providers share one config: WebDAV (legacy) and GitHub Releases (new,
// no GFW friction for most users — just paste a Personal Access Token).
export type CloudBackupProvider = 'webdav' | 'github';

export interface CloudBackupConfig {
    enabled: boolean;
    provider?: CloudBackupProvider;     // undefined = 'webdav' (back-compat)

    // WebDAV
    webdavUrl: string;          // e.g. https://dav.jianguoyun.com/dav/
    username: string;
    password: string;           // App-specific password
    remotePath: string;         // e.g. /SullyBackup/

    // GitHub Releases — uses a Personal Access Token. Owner is resolved from
    // GET /user during connect; repo defaults to 'sully-backup' (private).
    githubToken?: string;
    githubOwner?: string;
    githubRepo?: string;
    githubUseProxy?: boolean;   // route through Cloudflare Worker (for GFW)

    lastBackupTime?: number;    // timestamp
    lastBackupSize?: number;    // bytes
}

export interface CloudBackupFile {
    name: string;
    size: number;
    lastModified: string;       // ISO date string
    href: string;               // WebDAV: remote path. GitHub: 'releaseId:assetId'
}

// --- XHS FREE ROAM / AUTONOMOUS ACTIVITY TYPES ---

export type XhsActionType = 'post' | 'browse' | 'search' | 'comment' | 'save_topic' | 'idle';

export interface XhsActivityRecord {
    id: string;
    characterId: string;
    timestamp: number;
    actionType: XhsActionType;
    content: {
        title?: string;
        body?: string;
        tags?: string[];
        keyword?: string;
        savedTopics?: { title: string; desc: string; noteId?: string }[];
        notesViewed?: { noteId: string; title: string; desc: string; author: string; likes: number }[];
        commentTarget?: { noteId: string; title: string };
        commentText?: string;
    };
    thinking: string;  // Character's internal monologue / reasoning
    result: 'success' | 'failed' | 'skipped';
    resultMessage?: string;
}

export interface XhsFreeRoamSession {
    id: string;
    characterId: string;
    startedAt: number;
    endedAt?: number;
    activities: XhsActivityRecord[];
    summary?: string;  // AI-generated session summary
}

export interface XhsMcpConfig {
    enabled: boolean;
    serverUrl: string;  // MCP: "http://localhost:18060/mcp" | Skills: "http://localhost:18061/api" | Lite Worker: "https://xhs-lite.<acct>.workers.dev/api"
    cookie?: string;    // Lite 模式：登录后的小红书完整 cookie（含 a1 / web_session）。仅 lite Worker 用。
    rnoteApiKey?: string; // Lite 模式可选：用户自己的 Rnote Key，仅用于读取真实评论。
    loggedInUserId?: string;   // 登录用户的 user_id，连接测试成功后自动获取
    loggedInNickname?: string; // 登录用户的昵称
    userXsecToken?: string;    // 连接测试时从首页推荐自动提取的 xsec_token
}
// =====================================================================
// --- 来信（重要日子角色主动写信）类型 ---
// 判定来自 utils/realtimeWorldCore.ts 的 checkSpecialDatesDetailed；
// 信落库为聊天消息（type: 'letter_card' + metadata.letter），v1 不做拾光收藏馆，
// 信永久留在聊天记录里，不会丢。见 utils/letter/*。
// =====================================================================

/** 来信触发来源：由 checkSpecialDatesDetailed 的命中项归一化而来。 */
export interface LetterOccasion {
    /** 节日名：七夕 / 情人节 / 520 / 除夕 / 春节 / 用户生日 / 纪念日 title。 */
    name: string;
    /** 节日副标题，如「中国传统情人节」。 */
    label?: string;
    tier: 'core' | 'normal' | 'light';
    isUserBirthday?: boolean;
    isAnniversary?: boolean;
}

/** 信件调性（决定 prompt 分支与信纸配色），见 utils/letter/tonePresets.ts。 */
export type LetterToneId = 'love' | 'family' | 'birthday' | 'anniversary' | 'festive' | 'custom';

/** 信纸皮肤 id（按节日整套换肤），见 utils/letter/paperThemes.ts。 */
export type LetterPaperThemeId =
    | 'qixi' | 'newyear' | 'birthday' | 'anniversary' | 'christmas' | 'newyearEve' | 'default';

/** 一封信。 */
export interface LetterRecord {
    /** `letter-${date}-${charId}`（同角色同一天唯一，天然防重）。 */
    id: string;
    charId: string;
    /** 角色名快照：角色被删后仍能正确显示。 */
    charName: string;
    /** 信上标的日期 YYYY-MM-DD。 */
    date: string;
    /** 年份（= date 前四位，冗余但列表分组省事）。 */
    year: number;
    occasion: LetterOccasion;
    tone: LetterToneId;
    /** 信纸皮肤：按 tone/occasion 决定整套配色。 */
    paperTheme: LetterPaperThemeId;
    /** 信件名称（列表显示；模型未产出时用 occasion 名兜底）。 */
    title: string;
    /** 信正文（纯文本，带空行分段）。 */
    body: string;
    /**
     * 信的要点（2–3 句）：写进角色记忆、后续注入上下文用，不是全文。
     * 模型没输出时用正文首尾句拼接兜底（见 utils/letter/generator.ts）。
     */
    gist: string;
    /** 落款（称呼 + 署名），可选。 */
    signature?: string;
    /** 字数：只作展示，不反向约束生成。 */
    wordCount: number;
    createdAt: number;
    /** 拆信时间；undefined = 未拆。 */
    readAt?: number;
    /** 收进收藏的时间（v1 未启用收藏馆，占位为 createdAt）。 */
    collectedAt: number;
    /** 迟到的信：本该是哪一天写的（当天没上线，补发）。v1.3 用。 */
    lateFor?: string;
    /** 用户回信对应的消息 id（兼作记忆幂等键）。v1.2 用。 */
    replyMessageId?: string;
    /** 聊天里那条 letter_card 消息 id，用于「跳回原消息」。 */
    sourceMessageId?: string;
    /** 信封弹过一次就不再弹（避免刷新/切页重复弹）。 */
    envelopeShownAt?: number;
    /** 正文是否已分块向量化进记忆宫殿（L3 召回的前提）。 */
    indexedToPalace?: boolean;
    /**
     * 信里夹的图（v2）：正文里 `[[图:描述]]` 标记按出现顺序对应生成出的图片。
     * 生图失败时可能少于标记数，渲染层按缺省跳过那个位置。
     */
    letterImages?: Array<{ prompt: string; url: string }>;
    meta?: {
        daysTogether?: number;
        weather?: string;
        model?: string;
        recalledFromPalace?: number;
    };
}

/** 每个角色的来信配置（挂在 CharacterProfile.letterConfig）。 */
export interface LetterConfig {
    /** 让 ta 在重要日子给这个角色写信。 */
    enabled: boolean;
    /**
     * 篇幅：auto = 由角色性格 + 记忆决定（默认，也是唯一推荐的档）。
     * 特意只留 'auto'：留字段位以便将来扩展，但现在不给用户可选档位。
     */
    verbosity?: 'auto';
    /** auto = 按节日自动分叉（见 tonePresets）；其他值手动指定覆盖。 */
    tone?: 'auto' | LetterToneId;
    /**
     * 信相关上下文注入力度：index = 只注入信档案；gist = 档案 + 要点；full = 近期信全文。
     * 由 ContextBuilder 消费，见设计稿 §5.5。
     */
    letterInjectMode?: 'index' | 'gist' | 'full';
}

/**
 * 短期「最近的信」上下文（挂在 CharacterProfile 上，会过期）。
 *
 * 光靠长期记忆不够：记忆检索有延迟，而需求是「紧接着的下一轮就体现出来」。
 * 所以写信 / 回信后写一份短时效上下文，24 小时 且 ≤3 轮 AI 回复，先到失效。
 * 见设计稿 §5.4。
 */
export interface RecentLetterContext {
    letterId: string;
    /** 节日名，如「七夕」。 */
    occasion: string;
    /** 我写了什么（信的要点）。 */
    gist: string;
    /** 你回了什么（原文；回信后才有）。 */
    replyText?: string;
    createdAt: number;
    /** 到期时间（24 小时）。 */
    expiresAt: number;
    /** 剩余可注入轮数：每轮 AI 回复后 -1，≤0 即失效。 */
    turnsLeft: number;
}


/** 存储分类表与格式化 —— 从上游 #986 空间管家摘取的最小版本（去掉完整 storageStats 的统计逻辑）。 */

export const STORAGE_CATEGORY_LABELS = {
    media: '图片与媒体文件',
    models: '角色模型',
    chat: '聊天记录',
    emoji: '表情包',
    characters: '神经链接（角色资料）',
    memory: '记忆宫殿',
    worldbook: '世界书',
    gallery: '相册',
    journal: '交换日记',
    handbook: '手账',
    schedule: '时光契约',
    study: '自习室',
    game: 'TRPG',
    novel: '笔友会',
    songwriting: '写歌',
    music: '音乐',
    vrWorld: '彼方',
    worldHome: '家园',
    date: '见面',
    room: '小小窝',
    roomPacks: '小屋资源包',
    bank: '存钱罐',
    lifeRecord: '生活记录',
    social: 'Spark',
    friendFeed: '哔哔',
    xhs: '小红书',
    guidebook: '攻略本',
    lifeSim: '都市人生',
    hotNews: '热点',
    user: '档案',
    help: '使用帮助',
    customApps: '自定义 App',
    favorites: '收藏',
    ttsCache: '角色语音缓存',
    fonts: '导入的字体',
    appearance: '外观与系统素材',
    apiLog: 'API 调用记录',
    collaboration: '协同工作',
    desktopPet: '随行桌宠',
    activeMsg: '主动消息',
    other: '其他数据',
} as const;

export type StorageCategoryKey = keyof typeof STORAGE_CATEGORY_LABELS;

const CATEGORY_KEYS = Object.keys(STORAGE_CATEGORY_LABELS) as StorageCategoryKey[];

const STORE_CATEGORY: Record<string, StorageCategoryKey> = {
    // 图片池：二进制部分在 summarizeUsage 里按 MIME 再拆成 media / models
    blob_assets: 'media',
    // 聊天
    messages: 'chat',
    groups: 'chat',
    scheduled_messages: 'chat',
    emojis: 'emoji',
    emoji_categories: 'emoji',
    // 角色
    characters: 'characters',
    character_groups: 'characters',
    cc_custom_parts: 'characters',
    daily_schedule: 'characters',
    worldbooks: 'worldbook',
    user_profile: 'user',
    // 记忆宫殿
    memory_nodes: 'memory',
    memory_vectors: 'memory',
    memory_links: 'memory',
    memory_batches: 'memory',
    topic_boxes: 'memory',
    anticipations: 'memory',
    event_boxes: 'memory',
    room_plates: 'memory',
    digest_reports: 'memory',
    // 外观与系统。assets 是按 key 存杂项的表，实际按 key 前缀分流（见 ASSET_KEY_CATEGORY），
    // 这里登记的是前缀没认出来时的去处
    assets: 'appearance',
    themes: 'appearance',
    api_call_log: 'apiLog',
    // 各 App
    gallery: 'gallery',
    diaries: 'journal',
    journal_stickers: 'journal',
    handbook: 'handbook',
    trackers: 'handbook',
    tracker_entries: 'handbook',
    tasks: 'schedule',
    anniversaries: 'schedule',
    courses: 'study',
    quizzes: 'study',
    games: 'game',
    novels: 'novel',
    songs: 'songwriting',
    social_posts: 'social',
    xhs_stock: 'xhs',
    xhs_activities: 'xhs',
    xhs_owned_posts: 'xhs',
    guidebook: 'guidebook',
    life_sim: 'lifeSim',
    hotnews_snapshots: 'hotNews',
    bank_transactions: 'bank',
    bank_data: 'bank',
    life_records: 'lifeRecord',
    med_plans: 'lifeRecord',
    life_record_settings: 'lifeRecord',
    workout_routines: 'lifeRecord',
    room_todos: 'room',
    room_notes: 'room',
    pixel_home_assets: 'room',
    pixel_home_layouts: 'room',
    story_theaters: 'date',
    story_theater_presets: 'date',
    story_theater_masks: 'date',
    worlds: 'worldHome',
    world_episodes: 'worldHome',
    vr_novels: 'vrWorld',
    vr_annotations: 'vrWorld',
    vr_music: 'vrWorld',
    vr_guestbook: 'vrWorld',
    vr_scripts: 'vrWorld',
    vr_plays: 'vrWorld',
    vr_presets: 'vrWorld',
    vr_letters: 'vrWorld',
    vr_settings: 'vrWorld',
    // 用户装的第三方 App 合计一行，逐个 App 的占用在应用管理里看
    custom_apps: 'customApps',
    custom_app_data: 'customApps',
    custom_app_writes: 'customApps',
};

/** 图片和模型混住的那张表，二进制部分要按 MIME 二次分流。 */

export function categoryOfStore(storeName: string): StorageCategoryKey {
    return STORE_CATEGORY[storeName] ?? 'other';
}

const ASSET_KEY_CATEGORY: [prefix: string, category: StorageCategoryKey][] = [
    ['desktop_pet_', 'desktopPet'],
    ['vector_closet_', 'desktopPet'],
    ['voice_msg_', 'chat'],
    ['usage_stats_', 'chat'],           // 使用统计的分段缓存，从聊天记录算出来，聊得多的人能到几百 KB
    ['tts_', 'ttsCache'],
    ['acestep_', 'songwriting'],
    ['mmmusic_', 'songwriting'],
    ['companion-', 'characters'],       // 陪伴模式的启动 / 触摸语音，key 里带角色 id
    ['voice_favorite', 'favorites'],
    ['content_favorite', 'favorites'],
    ['friend_feed', 'friendFeed'],
    ['sully-11-history', 'help'],
    ['mp_hwm_', 'memory'],
    ['spark_', 'social'],
    ['bank_', 'bank'],
    ['pixel_', 'room'],
    ['room_custom_assets', 'room'],
    ['home_visits', 'room'],
    ['home_secrets', 'room'],
    // 外观上传和字幕导入共用的字体库，一个文件常有十几 MB，单列一行，面板上带去外观管理的入口。
    ['font_library_', 'fonts'],
];

export function categoryOfAssetKey(key: unknown): StorageCategoryKey {
    if (typeof key === 'string') {
        for (const [prefix, category] of ASSET_KEY_CATEGORY) {
            if (key.startsWith(prefix)) return category;
        }
    }
    return 'appearance';
}


export function formatBytes(bytes: number | null | undefined): string {
    if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(1)} MB`;
    return `${(mb / 1024).toFixed(2)} GB`;
}

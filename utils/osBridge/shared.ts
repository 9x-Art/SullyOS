/**
 * OS-Bridge · 共享常量与过滤工具
 *
 * 从独立桥工具 OS-Bridge v4（CSY ↔ SullyOS 记忆宫殿映射 + 单角色拆分）移植进 SullyOS。
 * 语义与原桥完全一致，改动只限：log 改为回调注入、JS→TS 类型标注。
 */

/** 识别角色归属的外键字段名（CSY/SullyOS 里外键名不统一，四种都要认）。 */
export const CHAR_FK = ['charId', 'characterId', 'character_id', 'char_id'] as const;

/** 含密钥的配置字段（「不携带 API 密钥」时整块跳过）。 */
export const SECRET_KEYS = [
    'apiConfig', 'realtimeConfig', 'ttsConfig', 'sttConfig',
    'imageGenerationConfig', 'imageApiPresets', 'apiPresets', 'extraLocalStorageConfig',
];

/**
 * 全局外观字段：导入会改变整机桌面外观，默认不携带。
 * theme 里还混着 wallpaper / launcherWidgets / customIconFrame 等，整块跳过。
 * 角色自带的聊天页背景挂在角色对象上（roomConfig / dateSkinSets），不在这里。
 */
export const THEME_KEYS = ['theme', 'customIcons', 'appearancePresets', 'customThemes', 'themes', 'roomCustomAssets'];

/**
 * 单条记录型的表：整表只有一条，叠加导入时会直接替换掉目标库里的那一条。
 * 迁角色不需要搬这些，一律不带，SullyOS 导入端就不必为它们做例外处理。
 */
export const SINGLETON_KEYS = [
    'userProfile', 'bankState', 'bankDollhouse', 'bankTransactions',
    'vrMusicRoom', 'vrGuestbook', 'vrPostOffice', 'lifeSimState', 'lifeRecordSettings',
    'worldHomeLocal', 'luckinLocal', 'mcdLocal', 'mcpLocal', 'desktopSkinLocal',
    'amsg2GlobalConfig', 'vrSettings', 'availableModels', 'checkPhoneApi',
];

/** CSY 表名 -> SullyOS 顶层字段（来自 SullyOS 导入端 store->字段 映射表右侧）。 */
export const FIELD_MAP: Record<string, string> = {
    character_groups: 'characterGroups', themes: 'customThemes',
    emojis: 'savedEmojis', emoji_categories: 'emojiCategories',
    gallery: 'galleryImages', room_todos: 'roomTodos', room_notes: 'roomNotes',
    journal_stickers: 'savedJournalStickers', social_posts: 'socialPosts',
    story_theater_presets: 'storyTheaterPresets', story_theater_masks: 'storyTheaterMasks',
    bank_transactions: 'bankTransactions', xhs_activities: 'xhsActivities',
    xhs_stock: 'xhsStockImages', quizzes: 'quizSessions',
    guidebook: 'guidebookSessions', scheduled_messages: 'scheduledMessages',
    handbook: 'handbooks', tracker_entries: 'trackerEntries',
    hotnews_snapshots: 'hotNewsSnapshots', topic_boxes: 'topicBoxes',
    event_boxes: 'eventBoxes', room_plates: 'roomPlates',
    digest_reports: 'digestReports', memory_batches: 'memoryBatches',
    life_records: 'lifeRecords', med_plans: 'medPlans',
    life_record_settings: 'lifeRecordSettings',
};

/** 桥的转换选项（与原桥 UI 一致）。 */
export interface BridgeOptions {
    /** 'all' = 全部角色；否则为目标角色 id */
    charId: string;
    /** 剔除已删除角色的残留记录 */
    dropOrphan: boolean;
    /** 不携带 API 密钥 */
    dropSecret: boolean;
    /** 不携带整体外观（壁纸 / 图标 / 主题） */
    dropTheme: boolean;
}

export type BridgeLog = (m: string) => void;

export function pickCharId(o: unknown): string | null {
    if (!o || typeof o !== 'object') return null;
    for (const k of CHAR_FK) {
        const v = (o as any)[k];
        if (typeof v === 'string' && v) return v;
    }
    return null;
}

export function stripCsy(id: unknown): unknown {
    return typeof id === 'string' && id.startsWith('csy_') ? id.slice(4) : id;
}

/** '标题: 正文' 拆分（标题不超过 30 字符且不含换行才认）；拆不动就首行截 24 字符当标题。 */
export function splitTitleContent(content: unknown): { title: string; content: string } {
    const c = content || '';
    if (typeof c !== 'string') return { title: '', content: String(c ?? '') };
    const i = c.indexOf(': ');
    if (i > 0 && i <= 30 && !c.slice(0, i).includes('\n')) return { title: c.slice(0, i), content: c.slice(i + 2) };
    return { title: c.split('\n')[0].slice(0, 24), content: c };
}

/**
 * 记忆房间推断（规则版兜底）。
 *
 * ⚠️ 规则对齐 SullyOS 官方七房间语义（utils/memoryPalace/extraction.ts 的 LLM 房间分配指令）：
 * - living_room 客厅：纯日常琐事（不涉及重要人际关系、也不涉及深层情感）
 * - bedroom 卧室：我和用户之间的亲密情感、深层羁绊、感动时刻
 * - study 书房：工作、学习、技能、职业相关
 * - user_room 用户房间：关于用户的一切个人信息和人际事件——生日/习惯/喜好/性格，
 *   以及用户的家人/亲戚/朋友/同事相关的一切事件（一次性事件也算）
 * - self_room 自我房间：角色自身的成长、认同变化
 * - attic 阁楼：未解决的矛盾、困惑、受到的伤害
 * - windowsill 窗台：我的期盼、我们的目标、对未来的憧憬
 *
 * 纯关键词必然有误判（一条记忆可能命中多个方向），这只做离线兜底；
 * 更准的走 refineRoomsWithAI（按官方 LLM 规则精分），见 csyToSully.ts。
 */
export function inferRoom(vm: { title?: string; content?: string; emotionalJourney?: string; deprecated?: boolean }): string {
    if (vm.deprecated) return 'attic';
    const text = ((vm.title || '') + ' ' + (vm.content || '') + ' ' + (vm.emotionalJourney || ''));

    // attic：未解决的矛盾、困惑、受到的伤害（官方语义，优先于其它判断）
    if (/吵架|冷战|闹翻|闹掰|误会|委屈|受伤|心结|耿耿于怀|放不下|解不开心结|困惑|迷茫|受挫|难过|伤心|心痛|崩溃/.test(text)) return 'attic';

    // windowsill：期盼、目标、憧憬
    if (/计划|期待|希望|约定|说好|目标|未来|想要|想去|憧憬|打算/.test(text)) return 'windowsill';

    // study：工作、学习、技能、职业
    if (/工作|学习|考试|项目|技能|课程|论文|学校|职业|加班|上班|面试|毕业|复习|作业|实习/.test(text)) return 'study';

    // user_room：关于用户的一切个人信息和人际事件。
    // CSY 记忆以角色口吻记录（"你/用户/TA" 指用户），要求「指代 + 个人信息/人际词」同时命中，
    // 避免"我喜欢下雨天"这类角色自身信息被错塞进用户房间。
    const refersUser = /你|用户|题主|TA|ta|他|她/.test(text);
    const personalOrSocial = /生日|习惯|喜好|口味|性格|家人|亲戚|爸爸|妈妈|老爸|老妈|父亲|母亲|外公|外婆|爷爷|奶奶|哥哥|姐姐|弟弟|妹妹|朋友|同事|同学|领导|邻居|住在|家乡|老家/;
    if (refersUser && personalOrSocial.test(text)) return 'user_room';

    // bedroom：我和用户之间的亲密情感、深层羁绊、感动时刻（强亲密词）
    if (/爱你|想你|想念|依恋|拥抱|抱了|亲吻|亲了|牵手|心动|感动|表白|告白|恋爱|在一起|羁绊|和好|亲密/.test(text)) return 'bedroom';

    // self_room：角色自身的成长、认同变化（第一人称限定）
    if (/(我|自己)(们)?(的)?(成长|改变|变化|认同|价值观|性格|身份)(了|变)?|我变得|我不再|我开始(学会|懂得|明白)/.test(text)) return 'self_room';

    // 兜底：纯日常琐事 → 客厅
    return 'living_room';
}

/** 按角色筛选数组表：无角色归属的行原样保留；孤儿（已删除角色）可选剔除。 */
export function filterByChar<T>(items: T[], charId: string, known: Set<string>, dropOrphan: boolean): T[] {
    if (!Array.isArray(items)) return items;
    return items.filter(r => {
        const id = pickCharId(r);
        if (!id) return true;                    // 无角色归属的行原样保留
        if (charId !== 'all' && id !== charId) return false;
        if (dropOrphan && !known.has(id)) return false;
        return true;
    });
}

/**
 * 递归筛选配置对象：如果顶层 key 全是 char id 形态（char-/preset- 开头），
 * 就当成「以角色为 key 的映射表」按范围筛（如 socialAppData.charHandles）；
 * 否则原 key 保留、值里数组与对象继续下钻。
 */
export function filterCharMap(obj: any, charId: string, known: Set<string>, dropOrphan: boolean): any {
    const keys = Object.keys(obj || {});
    const isCharMap = keys.length > 0 && keys.every(k => /^(char-|preset-)/.test(k));
    if (isCharMap) {
        const res: Record<string, any> = {};
        for (const k of keys) {
            if (charId !== 'all' && k !== charId) continue;
            if (dropOrphan && !known.has(k)) continue;
            res[k] = obj[k];
        }
        return res;
    }
    const res: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj || {})) {
        if (Array.isArray(v)) res[k] = filterByChar(v, charId, known, dropOrphan);
        else if (v && typeof v === 'object') res[k] = filterCharMap(v, charId, known, dropOrphan);
        else res[k] = v;
    }
    return res;
}

/** 扫 JSON 全文里的 assets 相对路径（打包时按引用搬运，不整包复制）。 */
export function collectAssetRefs(jsonText: string): Set<string> {
    const set = new Set<string>();
    const re = /assets\/[A-Za-z0-9_.\-]+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(jsonText)) !== null) set.add(m[0]);
    return set;
}

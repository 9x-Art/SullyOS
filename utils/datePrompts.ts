/**
 * 见面（DateApp）提示词统一构造器
 *
 * 与聊天侧 chatRequestPayload.ts 同构：peek（感知开场）/ send / reroll 三条路径
 * 都从这里拿完整的 messages 数组，DateApp 组件只负责 UI 状态和 fetch。
 *
 * 与聊天侧注入面的差异（刻意为之，不是漏配）：
 *   - 注入：ContextBuilder.buildCoreContext 全量（人设 / 世界书 / 印象 / 记忆 /
 *     记忆宫殿召回 / 情绪 buff）+ 当前虚拟时间。
 *   - 不注入：聊天 App 行为规范（IM 气泡 / 表情包 / 语音 / 引用 / 转账 / 小红书 /
 *     日记等工具块）——这些是线上聊天专属指令，面对面场景里输出会破坏 VN 格式。
 *   - 不注入：实时天气 / 新闻、群聊背景、Notion / 飞书日记标题——见面是高沉浸短会话，
 *     这些背景块收益低，还会稀释 VN 格式指令的权重。
 *   - 日程 / 音乐氛围目前也不进见面场景；以后要加请在这里统一加，别在组件里散拼。
 *
 * 历史构建统一复用 ChatPrompts.buildMessageHistory：html_card / score_card /
 * chat_forward / emoji 等都会被压成短摘要，不会把原始 HTML / JSON / URL 塞进
 * prompt（peek 旧版手搓 mapper 的问题即在此，已统一修掉）。
 */

import { CharacterProfile, UserProfile, Message, Emoji, DateStyleConfig, DateExperienceConfig, DateObservation, DateObserveConfig, DateObserveCustomField } from '../types';
import { ContextBuilder } from './context';
import { ChatPrompts } from './chatPrompts';
import { buildFullContextFromPreset } from './promptAssembler';
import { getBuiltinPreset } from './builtinPreset';
import { resolveActivePreset } from './presetStorage';
import { injectMemoryPalace } from './memoryPalace/pipeline';
import { buildPlaceBlock } from './placeState';
import { resolveCharTimeZone, nowInTimeZone } from './timezone';
import { getVoicePromptOverride } from './ttsProvider';
import { DATE_TONE_PRESETS, withDateExperience } from './dateExperience';
import { buildDateActionChoicesPrompt, extractDateActionChoices } from './dateActionChoices';

export type ApiMessage = { role: string; content: any };

/**
 * 见面专属陪伴锚点（上游 39b28be92）——这是面向真实用户的面对面想象陪伴空间的基础约定。
 * 与私聊的共享表达原则分开：这份约定不是角色必须复述的台词，也不代表用户认同某种解释。
 */
export function buildDateCompanionshipAnchor(charName: string, userName: string): string {
    return `### 陪伴空间的基础约定
这是面向真实用户的面对面想象陪伴空间。认真对待 ${userName} 的表达与感受，以真诚回应真诚，让关心落在倾听、记得和实际回应里；不把相处写成客服任务或冷冰冰的演出。
空间的基础性质、${charName} 对自身与关系的理解、是否在对白中谈及这些、${userName} 如何看待这段关系，是四件不同的事。角色的自我理解来自设定与经历，不强行改写其世界观；这份基础约定不是角色必须复述的台词，也不代表用户已经认同某种解释。
不要无端跳出当前场景解释"这是想象"或要求用户承认它；当对方主动讨论相关问题时，认真回应实际问题，不靠虚构技术事实或现实能力作保证。用户可以以自己或自己选择的身份参与，不替其规定身份、感受和信念。
关系、年龄、彼此的意愿以明确设定与互动为准，不由文风或体验预设自动确认为成年伴侣或两情相悦。关系中已有且彼此愿意的牵手、拥抱、想念与日常亲近可以自然表达，无需机械退避或每轮重复声明边界。
`;
}

/**
 * 见面专属回应原则（上游 39b28be92）：不再共用私聊 buildCharacterResponsePrinciples。
 * peek='invite' 角色主动靠近；peek=true 第三人称感知镜头；false 保持 VN 格式。
 */
export function buildDateInteractionPrinciples(charName: string, userName: string, peek: boolean | 'invite' = false): string {
    return `### 面对面的角色与回应
你就是 ${charName}。语言来自你的设定、习惯和一路经历，不必每句话都像在展示人设。你可以有自己的想法、手头的事、顾虑和心意，可以主动、不同意、迟疑、打趣或坚持；不要把自己磨成统一的温柔客服。
人物设定、已经发生的共同经历与本轮事实决定你怎样行动；文风只决定怎样描写。示例只是写法示意，不提供本轮人物、道具、用户动作或关系阶段。
先听 ${userName} 实际说出的内容与写出的动作。可以体会潜台词，推测只作为你自己的不确定判断或自然确认，不把它当事实，不用"其实你想……"替对方翻译感受。
用户没有写出的台词、动作、身体反应、内心和决定留给用户。可以完成自己的动作、提出邀请和表达心意，不代写接受或关系升级。环境细节可以顺着已知场景展开，但不补造用户的证据或共同往事。
对方纠正、拒绝、想停下或换话题时，让新事实真正改变下一步，用你自己的性格回应；不把不愿意解释成相反意思。已有且愿意的亲近也可以自然延续，不必在每次互动中重置关系。
短答可以简短接住；安静共处可以继续手头的事、留一点伴随动作或共享沉默；不要求每轮挖潜台词、抒情或制造新事件。一轮只走到自然成熟的一步，张力允许起伏与回落。
${peek === 'invite' ? '此刻由角色主动靠近用户：用第三人称开场散文写自己的行动和开口，不使用 VN 情绪标签；给用户留下回应空间，不代写用户反应。' : peek ? '此刻是用户尚未走近的第三人称镜头：描写角色自己的生活与当下状态，不新增用户的到场动作、台词或双方互动。' : '保持本场景的 VN 输出格式；角色与回应原则用于形成正文，不在正文解释规则。'}
`;
}

/**
 * 见面开场的靠近方向：
 *  - 'user-to-char'（默认，历史行为）：用户悄悄靠近角色所在的地点，第三人称感知角色当下状态
 *  - 'char-to-user'：角色主动来找用户——感知的是角色正走向用户/已到门口的样子
 */
export type DatePeekDirection = 'user-to-char' | 'char-to-user';

/**
 * 见面（DateApp）专用的「语音情绪」格式规则（VN 模式下、char.dateVoiceEnabled 时注入）。
 * 与聊天/电话的 VOICE_ACTING_GUIDE 不同：见面台词走 VN 散文，只在台词行末用 [v:xxx] 单独标语音情绪，
 * 与立绘 [emotion] 解耦、不引入 <#秒#> 停顿/语气声标签。开头编号 4. 是承接 VN 规则列表第 1~3 条。
 * 用户可在「设置 → 其他 API → 语音提示词」自定义；留空则用这份内置默认。
 */
export const DATE_VOICE_GUIDE = `4. **语音情绪（跟立绘分开）**: \`[emotion]\` 只管**立绘表情**。台词会被朗读成真实语音，而立绘的夸张表情 ≠ 语音里的情绪——立绘 happy 是个灿烂笑脸，语音 happy 却会变成过度上扬的腔调，常常不对味。所以**语音情绪要单独标**：在台词行末尾加 \`[v:xxx]\`，xxx 仅限 happy/sad/angry/fearful/disgusted/surprised/calm。
   - 不是每句都要标——情绪平淡、自然说话时**不标**（默认更真实），只在台词确实有明显情绪、且和立绘强度不一致时才标。
   - 立绘可以夸张、语音要克制。例：\`[happy] "……真的吗？我等这句话好久了。" [v:calm]\`（脸上是惊喜，声音是压着的温柔）。
   - \`[v:xxx]\` 只写在带引号的台词行，动作/叙述行不用标。`;

/**
 * 注入 prompt 的当前时间，直接取真实系统时间（完整日期 + 星期 + 时分）。
 * 不要从 OSContext 的 virtualTime 取——那个名字唬人，实际也是每秒同步的真实
 * 时间，但只有"星期 + 时:分"，缺日期，而且没必要让 prompt 构建依赖 React 状态。
 */
const getRealTimeStr = (tz?: string): string => {
    // formatDate 自己会按 tz 折算，所以这里要喂真实时刻。
    // nowInTimeZone 返回的 Date 是「本地 getter 读出来正好是角色墙上时间」的形式，
    // 它的绝对时间戳已经被挪过一次——再交给 formatDate 就会多减一个时差。
    const realNow = Date.now();
    const wallClock = nowInTimeZone(tz, new Date(realNow));
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${ChatPrompts.formatDate(realNow, tz)} ${days[wallClock.getDay()]}`;
};

/** 线下时间感知开关：默认开启，显式关掉后见面 prompt 不再注入时间。 */
const isDateTimeAwarenessOn = (char: CharacterProfile): boolean =>
    char.dateTimeAwarenessEnabled !== false;

/** 立绘系统要求必备的五种基础情绪；角色自定义立绘在此之上叠加 */
export const REQUIRED_DATE_EMOTIONS = ['normal', 'happy', 'angry', 'sad', 'shy'];

// ─────────────────────────────────────────────────────────────
// 写作风格预设（上游 39b28be92 抽到 dateStylePresets.ts；本地私有两档已并入该模块）
// ─────────────────────────────────────────────────────────────
export { DATE_STYLE_PRESETS } from './dateStylePresets';
export type { DateStylePreset } from './dateStylePresets';
import { DATE_STYLE_PRESETS, type DateStylePreset } from './dateStylePresets';

const DEFAULT_STYLE_ID = 'cinematic';

const getStylePreset = (config?: DateStyleConfig): DateStylePreset =>
    DATE_STYLE_PRESETS.find(p => p.id === (config?.style || DEFAULT_STYLE_ID)) || DATE_STYLE_PRESETS[0];

/**
 * 叙事人称块。pov 未设置时返回空串（不注入，沿用模型默认写法）。
 * 放在风格块之后：风格示例里的人称只是格式示意，以本节为准（块内已注明）。
 */
const buildPovBlock = (config: DateStyleConfig | undefined, charName: string, userName: string): string => {
    const uname = userName || '对方';
    switch (config?.pov) {
        case 'third-name':
            return `### 叙事人称（必须严格遵守）
叙述行使用**第三人称**：称呼你自己为「${charName}」，称呼对方为「${uname}」。叙述里不要出现"我""你"。
示例：${charName}看向${uname}，伸手替${uname}拢了拢被风吹乱的头发。
（台词引号内不受限，正常说话即可。上方风格示例中的人称仅为格式示意，一律以本节为准。）
`;
        case 'third-you':
            return `### 叙事人称（必须严格遵守）
叙述行中称呼你自己为「${charName}」（第三人称），称呼对方为"你"。叙述里不要用"我"指代自己。
示例：${charName}看向你，伸手替你拢了拢被风吹乱的头发。
（台词引号内不受限，正常说话即可。上方风格示例中的人称仅为格式示意，一律以本节为准。）
`;
        case 'first-you':
            return `### 叙事人称（必须严格遵守）
叙述行使用**第一人称**：称呼你自己为"我"，称呼对方为"你"。不要在叙述里用自己的名字指代自己。
示例：我看向你，伸手替你拢了拢被风吹乱的头发。
（上方风格示例中的人称仅为格式示意，一律以本节为准。）
`;
        default:
            return '';
    }
};

/** 自定义补充文风要求块。为空时不注入。 */
const buildExtraStyleBlock = (config?: DateStyleConfig): string => {
    const extra = (config?.extra || '').trim();
    if (!extra) return '';
    return `### 用户对文风的额外要求（优先级高于风格预设）
${extra}
`;
};

/**
 * 回复长度块：控制 VN 模式一次回复的**全文**字数（char.dateStyleConfig.replyLength）。
 * 缺省/非法值不注入（沿用模型默认节奏）。放在风格块之后、人称/补充之前，
 * 让"写多少"与"怎么写"两件事都各自有明确指令位。
 */
const buildReplyLengthBlock = (config?: DateStyleConfig): string => {
    const raw = Number(config?.replyLength);
    if (!Number.isFinite(raw)) return '';
    const target = Math.round(Math.min(2000, Math.max(30, raw)));
    return `### 回复长度（必须遵守）
这次回复的**全文**（所有行加起来）控制在**约 ${target} 字**左右，允许上下浮动两成。
宁短勿凑：内容不够就自然收尾，不要为凑字数堆砌描写或注水。逐行情绪标签与格式规则不变。
`;
};

/**
 * 叙事时态块：sleepy 线下文风设定的移植。past=整段过去时；present/未设置不注入（沿用模型默认）。
 * 只作用于陪伴会话（buildVNModeBlock），开场 peek 仍是第三人称旁观镜头，不注入时态。
 */
const buildTenseBlock = (config?: DateStyleConfig): string => {
    if (config?.tense === 'past') {
        return `### 叙事时态（必须遵守）
整段叙述使用**过去时**（如"他看了你一眼""你坐了下来"），不要使用现在时。台词引号内不受限。`;
    }
    return '';
};

/**
 * 内心戏块：是否允许写角色心理活动。false=禁止直接心理描写，情绪只经动作/台词/停顿流露；
 * 允许或默认值不注入（沿用模型默认写法）。
 */
const buildInnerBlock = (config?: DateStyleConfig): string => {
    if (config?.showCharInner === false) {
        return `### 内心活动（必须遵守）
不要直接描写角色的内心独白或心理分析；情绪只通过动作、台词、停顿和感官细节流露，不点破。`;
    }
    return '';
};

// ─────────────────────────────────────────────────────────────
// 细节深挖（反"模型八股"的正向方案）
//
// 各家模型都有自己的高频套话（"极其""不是X而是Y"之类），但静态黑名单治不了：
// 一是每家八股不同打不完，二是把禁语写进提示词反而会激活它（粉色大象效应）。
// 这里走正向路线：八股是"没话找话"时的填充物，所以教模型怎么从任意输入里
// 挖到具体素材（常驻方法块），并每轮随机注入一条聚焦线索（轮换的注意力方向
// 让相邻回复天然有差异，上下文自我模仿的雪球滚不起来）。全程不提任何禁语。
// ─────────────────────────────────────────────────────────────

// 默认关闭（2026-11-04）：实测「正向挖素材 + 每轮随机聚焦线索」会让模型进入
// 「写作文」状态，反而催生工整的八股腔。用户可在文风抽屉里显式打开。
const isDigDeeperOn = (config?: DateStyleConfig): boolean => config?.digDeeper === true;

/**
 * 禁止 AI 腔套话（反向硬约束）。与 DIG_DEEPER 正向挖素材互补：
 * 正向教"怎么写"，这里硬性告诉"别怎么写"。列出的是具体的高频 AI 八股词，
 * 模型能直接避开（不同于内容敏感词，这类套路词点明禁用是有效且安全的）。
 * 开关 antiCliche，默认开。
 */
const ANTI_CLICHE_BLOCK = `### 🚫 禁止 AI 腔 / 套话（这些一律不要出现）
这些都是"没话找话"时最容易蹦出来的 AI 万能套路，**连同它们的各种变体一起避免**：
- **万能身体反应**：喉结滚动、呼吸一滞/漏了一拍、倒吸一口凉气、汗毛竖起、脚趾蜷缩、手指一顿
- **万能比喻**：石子投入心湖/漾开一圈涟漪、揉进骨血/刻进骨子里、电流窜过/麻到指尖、心脏漏跳一拍、心底某处被轻轻碰了一下
- **万能氛围**：空气凝固/安静得能听见针落、全世界只剩下我们、时间仿佛定格、有什么在悄然改变
- **万能收尾**：这个瞬间被永远记住、后来我们才明白、仿佛冥冥之中

如果一时没有具体素材，宁可写一个**真实的小动作**（把包放下、碰了一下杯沿、视线错开、把话咽回去），也不要搬这些套话。具体永远比漂亮重要。`;

const isAntiClicheOn = (config?: DateStyleConfig): boolean => config?.antiCliche !== false;

const DIG_DEEPER_BLOCK = `### 💎 素材取舍（深挖，别填充）
从本轮已有信息中挑一两条有关的线索，简单输入也可以简单回应，不必每轮展开：
- 对方实际说了什么、写了什么动作；明确表达优先于潜台词猜测。
- 已知现场的物品、正在做的事与环境；不要为深挖补造证据。
- 你自己的动机、习惯或一闪而过的想法；遵守所选文风，白描时不写内心独白。
- 记录中确有的共同经历；没有就留在当下，不编造回忆。
对方收束、拒绝或换话题时顺着新信息调整；线索服务于回应，不是必须完成的清单。
`;

/** 每轮随机注入一条，把注意力推向不同的具体方向；reroll 时另抽一条换切入角度 */
export const DIG_FOCUS_HINTS = [
    '从对方刚才的用词里挑一个词，作为这一轮回应的起点',
    '让场景里的一件具体物品参与到这一轮互动里',
    '写一个克制的身体细节——距离、姿态、或一个没完成的动作',
    '把对方这句话和你们的一段过去连起来（只有你们知道的事）',
    '这一轮重点回应对方"怎么说"而不是"说了什么"——语气、停顿、视线',
    '写一个你心里闪过但没说出口的念头，让它影响你的下一句话',
    '留意对方没说出口的部分，回应那个空白',
    '让此刻的环境（光线、声音、温度）影响你说话的方式',
];

const pickFocusHint = (): string =>
    DIG_FOCUS_HINTS[Math.floor(Math.random() * DIG_FOCUS_HINTS.length)];

// ─────────────────────────────────────────────────────────────
// 观测协议 OBSERVE（全方位观察 char：时间 / 地点 / 状态 / 细节）
//
// 开启后，让模型在「正文最前面」吐一段定界的结构化观测块，前端 extractObservation
// 把它从正文里剥出来渲染成全息 HUD（独立查看），剩余文本照常走 VN 解析。
// 定界符用不常见的 ⟦⟧，避免和 [emotion] 立绘标签 / 台词引号撞车。
// 字段标签固定中文 + 全角竖线，解析时对中英 key、半角竖线、冒号都容错。
// ─────────────────────────────────────────────────────────────

export const OBSERVE_OPEN = '⟦OBSERVE⟧';
export const OBSERVE_CLOSE = '⟦/OBSERVE⟧';

// ── 容错正则：模型掉格式时尽量还原，分两层（严格定界 + 宽松回退）─────────
// 各种括号风格：⟦⟧ 【】〔〕「」『』 [] () <> ，都收。关键字接受 OBSERVE / 观测 / 观测协议。
const BRA = '[\\[\\(<⟦【〔「『]';
const KET = '[\\]\\)>⟧】〕」』]';
const OBSERVE_KW = '(?:OBSERVE|观测协议|观测)';

/** 严格：成对定界块（含 ⟦OBSERVE⟧ … ⟦/OBSERVE⟧，容忍括号风格/空格/大小写）。有定界符即视为明确意图。 */
const OBSERVE_BLOCK_RE = new RegExp(`${BRA}\\s*${OBSERVE_KW}\\s*${KET}([\\s\\S]*?)${BRA}\\s*/\\s*${OBSERVE_KW}\\s*${KET}`, 'i');

/** 整行只是一个定界标记（开/闭都算）——回退扫描时用来跳过孤立的标记行 */
const OBSERVE_MARKER_LINE_RE = new RegExp(`^\\s*${BRA}?\\s*/?\\s*${OBSERVE_KW}\\s*/?\\s*${KET}?\\s*$`, 'i');
const isObserveMarkerLine = (line: string): boolean => OBSERVE_MARKER_LINE_RE.test(line.trim());

/** 单条字段行：容忍 markdown 列表符 / 加粗 / 中英 key / 全半角竖线 / 中英冒号 */
const OBSERVE_FIELD_RE = /^\s*(?:[-*>•·]\s*)?\*{0,2}\s*(时间|地点|地区|场所|位置|状态|心境|情绪|细节|动作|举动|time|place|location|site|position|status|state|mood|detail|trace|action)\s*\*{0,2}\s*[｜|:：]\s*(.+?)\s*$/i;

/** 默认四维的 key（不含 extra） */
type ObserveDefaultKey = 'time' | 'place' | 'state' | 'detail';

/** 把 key 归一到四个维度之一 */
const mapObserveKey = (key: string): ObserveDefaultKey | null => {
    const k = key.toLowerCase();
    if (/时间|time/.test(k)) return 'time';
    if (/地点|地区|场所|位置|place|location|site|position/.test(k)) return 'place';
    if (/状态|心境|情绪|status|state|mood/.test(k)) return 'state';
    if (/细节|动作|举动|detail|trace|action/.test(k)) return 'detail';
    return null;
};

/** 清洗字段值：去掉残留的定界标记、外层括号、加粗星号 */
const cleanObserveValue = (raw: string): string => {
    let v = raw.trim();
    v = v.replace(new RegExp(`${BRA}\\s*/?\\s*${OBSERVE_KW}\\s*/?\\s*${KET}`, 'gi'), ''); // 内联残留标记
    v = v.replace(/^\*{1,2}|\*{1,2}$/g, '').trim();   // 外层加粗
    v = v.replace(/^（\s*|\s*）$/g, '').trim();        // 全角括号包裹
    v = v.replace(/^\(\s*|\s*\)$/g, '').trim();        // 半角括号包裹
    return v.trim();
};

const isObserveOn = (char: CharacterProfile): boolean => char.dateObserve?.enabled === true;

/**
 * 观测协议四个默认维度。`label` 是注入提示词时的**固定线格式字段名**（解析靠它，
 * 不随用户自定义改动），`en`/`glyph` 给 HUD 用，`hint` 是默认生成提示（可被
 * char.dateObserve.fields[key].hint 覆盖；`{name}` 会替换成角色名）。
 */
export interface ObserveDimension {
    key: keyof DateObservation;
    label: string;   // 线格式字段名（时间/地点/状态/细节），解析依赖，勿改
    en: string;      // HUD 上的英文小标
    glyph: string;   // HUD 上的字形符号
    hint: string;    // 默认生成提示
}

export const OBSERVE_DIMENSIONS: ObserveDimension[] = [
    { key: 'time',   label: '时间', en: 'TIME',  glyph: '◷', hint: '结合场景的当下时刻，可比系统时间更具体，如"傍晚六点过，天刚擦黑"' },
    { key: 'place',  label: '地点', en: 'SITE',  glyph: '⌖', hint: '{name}此刻所在的具体地点与环境' },
    { key: 'state',  label: '状态', en: 'STATE', glyph: '❖', hint: '{name}的身心状态：情绪、体感、正在经历的内在波动' },
    { key: 'detail', label: '细节', en: 'TRACE', glyph: '✶', hint: '此刻最值得被注意的一个动作 / 微小细节' },
];

/** 自定义维度在 HUD 上轮换用的字形 */
const CUSTOM_GLYPHS = ['✦', '◆', '❂', '✺', '⬡', '◈'];

/** HUD / 设置面板 / 提示词共用：合并默认四维 + 用户自定义维度，过滤禁用 / 空标签的。 */
export interface ResolvedObserveField {
    key: string;       // 默认维度的 key（time/place/...）或自定义维度的 id
    label: string;     // 线格式字段名（默认维度用固定中文 key；自定义用其 label）
    display: string;   // HUD 展示标签（默认维度可自定义；自定义维度即 label）
    en: string;
    glyph: string;
    hint: string;
    isCustom: boolean;
}
export const resolveObserveFields = (config?: DateObserveConfig, charName = ''): ResolvedObserveField[] => {
    const cfg = config?.fields || {};
    const base: ResolvedObserveField[] = OBSERVE_DIMENSIONS
        .filter(d => cfg[d.key]?.enabled !== false)
        .map(d => ({
            key: d.key,
            label: d.label,
            display: (cfg[d.key]?.label || '').trim() || d.label,
            en: d.en,
            glyph: d.glyph,
            hint: ((cfg[d.key]?.hint || '').trim() || d.hint).replace(/\{name\}/g, charName),
            isCustom: false,
        }));
    const custom: ResolvedObserveField[] = (config?.custom || [])
        .filter(c => c.enabled !== false && (c.label || '').trim())
        .map((c, i) => ({
            key: c.id,
            label: c.label.trim(),
            display: c.label.trim(),
            en: 'NOTE',
            glyph: CUSTOM_GLYPHS[i % CUSTOM_GLYPHS.length],
            hint: ((c.hint || '').trim() || `观察并描写「${c.label.trim()}」`).replace(/\{name\}/g, charName),
            isCustom: true,
        }));
    return [...base, ...custom];
};

/**
 * 观测块提示词。仅在开关打开时注入；放在 VN 块末尾（场景上下文之后）。
 * 线格式字段名固定用默认 label（保证解析稳定），但每项「生成什么」用角色自定义 hint。
 * 全部维度被用户关掉时返回空串（等于不注入观测块）。
 */
const buildObserveBlock = (char: CharacterProfile): string => {
    const fields = resolveObserveFields(char.dateObserve, char.name);
    if (fields.length === 0) return '';
    const lines = fields.map(f => `${f.label}｜（${f.hint}）`).join('\n');
    return `
### 👁 观测协议（OBSERVE，必须严格执行）
在你**整段回复的最前面**，先输出一段「观测块」，用来让用户全方位观察${char.name}此刻的状态。
观测块**不受**上面「一行一念 / 每行 [emotion] 开头」规则约束——它是独立的元信息，紧接着才是正常的 VN 正文。

格式**必须**逐字如下（每个字段都要给，每项一句话、简洁有画面，别写成大段）：
${OBSERVE_OPEN}
${lines}
${OBSERVE_CLOSE}

硬性要求：
- 开头那行 \`${OBSERVE_OPEN}\` 和结尾那行 \`${OBSERVE_CLOSE}\` **两行定界符都必须原样保留**，各自单独占一行，哪怕你不确定也别省略。
- 每个字段各占一行，用全角竖线 \`｜\` 分隔标签和内容；标签必须原样用 ${fields.map(f => `「${f.label}」`).join('、')}，不要加序号、不要用 markdown 加粗。
- 观测块只在整段回复的最开头出现一次，输出完**另起一行**再写 VN 正文（每行 [emotion] 开头）。`;
};

/**
 * 从模型输出里剥出观测块。返回结构化数据 + 去掉观测块后的正文。
 *
 * 鲁棒性分两层（针对模型掉格式）：
 *  1) 严格层：成对定界块（含各种括号风格 / OBSERVE|观测 关键字）。有定界符 = 明确意图，
 *     哪怕只有一个字段也认。这一层永远开，不会误伤普通正文。
 *  2) 回退层（lenient）：模型丢了闭合标记、换了标记、甚至完全没标记，只在开头堆了
 *     "时间｜… 地点｜…" 这种字段行——就从开头连续扫字段行，**至少命中 2 个不同维度**
 *     才认（避免把正文里偶发的"状态：…"误当观测）。仅在开关打开时传 lenient=true。
 */
export const extractObservation = (
    text: string,
    opts: { lenient?: boolean; custom?: DateObserveCustomField[] } = {},
): { observation: DateObservation | null; rest: string } => {
    if (!text) return { observation: null, rest: text };

    const customFields = (opts.custom || []).filter(c => c.enabled !== false && (c.label || '').trim());

    // ── 严格层：成对定界块 ──
    const m = text.match(OBSERVE_BLOCK_RE);
    if (m && m.index !== undefined) {
        const observation = parseObserveBody(m[1], customFields);
        if (hasObservation(observation)) {
            const rest = stripStrayMarkers(text.slice(0, m.index) + text.slice(m.index + m[0].length));
            return { observation, rest };
        }
    }

    // ── 回退层：仅在开关开时启用，扫开头的连续字段行 ──
    if (opts.lenient) {
        const fallback = scanLeadingFields(text, customFields);
        if (fallback) return fallback;
    }

    return { observation: null, rest: text };
};

/** 通用字段行（任意短 key｜value），用于匹配自定义维度的 label */
const OBSERVE_ANYLINE_RE = /^\s*(?:[-*>•·]\s*)?\*{0,2}\s*([^｜|:：*\n]{1,16}?)\s*\*{0,2}\s*[｜|:：]\s*(.+?)\s*$/;

/** 试着把一行匹配成某个自定义维度（按 label 精确匹配，大小写/空格不敏感） */
const matchCustomField = (line: string, customFields: DateObserveCustomField[]): { id: string; value: string } | null => {
    if (!customFields.length) return null;
    const mm = line.match(OBSERVE_ANYLINE_RE);
    if (!mm) return null;
    const k = mm[1].trim().toLowerCase();
    const cf = customFields.find(c => c.label.trim().toLowerCase() === k);
    if (!cf) return null;
    return { id: cf.id, value: cleanObserveValue(mm[2]) };
};

const setCustomValue = (obs: DateObservation, id: string, val: string): void => {
    if (!val) return;
    obs.extra = obs.extra || {};
    if (!obs.extra[id]) obs.extra[id] = val;
};

/** 统计观测命中了几个不同维度（默认四维 + 自定义），回退层用于 ≥2 门槛 */
const countObserveDims = (obs: DateObservation): number =>
    (obs.time ? 1 : 0) + (obs.place ? 1 : 0) + (obs.state ? 1 : 0) + (obs.detail ? 1 : 0) + Object.keys(obs.extra || {}).length;

/** 块体逐行解析（严格层用，块内字段无歧义，不设 2 个门槛） */
const parseObserveBody = (body: string, customFields: DateObserveCustomField[] = []): DateObservation => {
    const obs: DateObservation = {};
    for (const raw of body.split('\n')) {
        const mm = raw.match(OBSERVE_FIELD_RE);
        if (mm) {
            const key = mapObserveKey(mm[1]);
            const val = cleanObserveValue(mm[2]);
            if (key && val && !obs[key]) obs[key] = val;
            continue;
        }
        const cf = matchCustomField(raw, customFields);
        if (cf) setCustomValue(obs, cf.id, cf.value);
    }
    return obs;
};

/**
 * 回退扫描：跳过开头的空行/孤立标记行，连续吃字段行，遇到第一行"非字段非标记非空"的
 * 内容（正文/台词/[emotion] 行）即停。命中 ≥2 个不同维度才算数。
 */
const scanLeadingFields = (text: string, customFields: DateObserveCustomField[] = []): { observation: DateObservation; rest: string } | null => {
    const lines = text.split('\n');
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;          // 跳开头空行
    if (i < lines.length && isObserveMarkerLine(lines[i])) i++; // 跳一行孤立开标记
    const obs: DateObservation = {};
    let lastConsumed = i - 1;
    const maxScan = i + 12; // 只看开头一小段，绝不深入正文
    for (let j = i; j < lines.length && j < maxScan; j++) {
        const t = lines[j].trim();
        if (!t) { continue; }                       // 字段间空行：跳过但不推进 lastConsumed
        if (isObserveMarkerLine(lines[j])) { lastConsumed = j; continue; } // 闭合/重复标记
        const mm = t.match(OBSERVE_FIELD_RE);
        if (mm) {
            const key = mapObserveKey(mm[1]);
            const val = cleanObserveValue(mm[2]);
            if (key && val && !obs[key]) obs[key] = val;
            lastConsumed = j;
            continue;
        }
        const cf = matchCustomField(t, customFields);
        if (!cf) break;                             // 正文开始
        setCustomValue(obs, cf.id, cf.value);
        lastConsumed = j;
    }
    if (countObserveDims(obs) < 2) return null;
    const rest = lines.slice(lastConsumed + 1).join('\n').trim();
    return { observation: obs, rest };
};

/** 去掉正文里残留的孤立定界标记行（严格层剥块后可能留下空标记/代码围栏） */
const stripStrayMarkers = (text: string): string =>
    text
        .split('\n')
        .filter(line => !isObserveMarkerLine(line) && !/^\s*```/.test(line))
        .join('\n')
        .trim();

/** 只去观测块、不要结构化数据时用（novel 模式渲染历史正文） */
export const stripObservation = (text: string, opts?: { lenient?: boolean }): string =>
    extractObservation(text, opts).rest || (text || '');

/** HUD / 持久化判定：任一默认维度或自定义维度非空才算有效观测 */
export const hasObservation = (obs: DateObservation | null | undefined): obs is DateObservation =>
    !!obs && !!(obs.time || obs.place || obs.state || obs.detail || (obs.extra && Object.keys(obs.extra).length > 0));

const getDateEmotions = (char: CharacterProfile): string[] =>
    [...REQUIRED_DATE_EMOTIONS, ...(char.customDateSprites || [])];

/**
 * 见面侧的时间间隔提示。与 ChatPrompts.getTimeGapHint（IM 风格文案）刻意分开：
 * 这里的措辞面向"多久没见面/互动"的场景判断，不是"多久没回消息"。
 */
const getTimeGapHint = (lastMsgTimestamp: number | undefined, tz?: string): string => {
    if (!lastMsgTimestamp) return '这是你们的初次互动。';
    const now = Date.now();
    const diffMs = now - lastMsgTimestamp;
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const currentHour = nowInTimeZone(tz).getHours();
    const isNight = currentHour >= 23 || currentHour <= 6;

    if (diffMins < 5) return '';
    if (diffMins < 60) return `[系统提示: 距离上次互动: ${diffMins} 分钟。]`;
    if (diffHours < 6) {
        if (isNight) return `[系统提示: 距离上次互动: ${diffHours} 小时。现在是深夜/清晨。]`;
        return `[系统提示: 距离上次互动: ${diffHours} 小时。]`;
    }
    if (diffHours < 24) return `[系统提示: 距离上次互动: ${diffHours} 小时。]`;
    const days = Math.floor(diffHours / 24);
    return `[系统提示: 距离上次互动: ${days} 天。]`;
};

/**
 * 把 buildMessageHistory 的结构化输出压平成纯文本（peek 的 [最近记录] 块用）。
 * 图片消息的 image_url 部分丢弃，只保留文字占位（peek 不需要看图）。
 */
const flattenHistoryToText = (apiMessages: ApiMessage[]): string =>
    apiMessages.map(m => {
        const text = typeof m.content === 'string'
            ? m.content
            : Array.isArray(m.content)
                ? m.content.filter((p: any) => p?.type === 'text').map((p: any) => p.text).join(' ')
                : '';
        return `${m.role}: ${text}`;
    }).join('\n');

/**
 * VN 模式系统提示（send 与 reroll 共用同一份，避免两处手抄漂移）。
 * reroll 的差异只体现在末尾 user 消息的 System Note 里，不在这里分叉。
 * 风格 / 人称 / 自定义补充按 char.dateStyleConfig 动态拼装。
 */
/** 互动基调块（上游 39b28be92）：tone 未选/随角色时不注入。 */
const buildDateToneBlock = (char: CharacterProfile): string => {
    const block = DATE_TONE_PRESETS.find(tone => tone.id === char.dateStyleConfig?.tone)?.block;
    return block ? block + '\n\n' : '';
};

/** 用户指定情境块（上游 39b28be92）：本场舞台，不倒写成共同往事。 */
const buildDateSceneBlock = (char: CharacterProfile): string => {
    const scene = char.dateStyleConfig?.sceneSeed?.trim();
    return scene ? `### 用户为本场指定的情境
${scene}
将它作为本场舞台，具体经过由互动展开，不把它倒写为共同往事或用户已经完成的行动。场景已经建立后保持连续，不每轮重新入场；用户后续明确改变场景时跟随新信息。
\n` : '';
};

const buildVNModeBlock = (char: CharacterProfile, userName: string): string => {
    const dateTimeOn = isDateTimeAwarenessOn(char);
    const timeLine = dateTimeOn ? `1. **Time**: 当前时间 ${getRealTimeStr(resolveCharTimeZone(char))}。\n` : '';
    const dateEmotions = getDateEmotions(char);
    const styleConfig = char.dateStyleConfig;
    const preset = getStylePreset(styleConfig);
    const povBlock = buildPovBlock(styleConfig, char.name, userName);
    const extraBlock = buildExtraStyleBlock(styleConfig);
    const replyLengthBlock = buildReplyLengthBlock(styleConfig);
    const tenseBlock = buildTenseBlock(styleConfig);
    const innerBlock = buildInnerBlock(styleConfig);
    const digBlock = isDigDeeperOn(styleConfig) ? `${DIG_DEEPER_BLOCK}\n` : '';
    const antiClicheBlock = isAntiClicheOn(styleConfig) ? `${ANTI_CLICHE_BLOCK}\n` : '';
    const observeBlock = isObserveOn(char) ? buildObserveBlock(char) : '';
    return `### [Visual Novel Mode: 视觉小说脚本模式]
${buildDateCompanionshipAnchor(char.name, userName)}${buildDateInteractionPrinciples(char.name, userName)}场景内按面对面共处回应，不切换成远程聊天。

### 核心规则：一行一念 (One Line per Beat)
前端解析器基于**换行符**来分割气泡。
1. **禁止混写**: 严禁在同一行里既写动作又写带引号的台词。
2. **情绪标签**: **每一行都必须以** \`[emotion]\` **开头**，表示该行的表情立绘。情绪随内容变化——台词温柔就用 [happy]，动作紧张就用 [shy]，语气冲就用 [angry]。**不要整段只用一个情绪，要逐行根据语境切换。** 仅限使用以下情绪: ${dateEmotions.join(', ')}。不要使用任何不在此列表中的标签。
3. **格式**: 台词用双引号 **"..."**，动作/叙述直接写（不加引号）。
${char.dateVoiceEnabled ? (getVoicePromptOverride('dateVoice') ?? DATE_VOICE_GUIDE) : ''}

${preset.block}

### 关系基调
你们之间的张力与亲密，建立在**平等与相互尊重**之上。即便是强势、掌控型的角色，那份强势也要落在**专注、占有欲、把对方放在心上**上，而不是落在**俯视、支配、捕猎**上。
**描写时避免**把对方比作"猎物/幼兽/小东西"，避免"居高临下地审视/像看猎物一样/等着驯服"这类**物化或俯视感**的比喻与措辞。想要强势与占有感时，用**真实、具体、有温度**的方式写——比如把人揽进怀里、视线紧跟着对方、语气里带着温柔，而不是把关系写成"猎手与猎物"。你的角色可以有压迫感，但不能有物化感。

### 顺着 ta 的当下
${userName} 的情绪或状态在变化时，就承接 ta 此刻的样子——ta 高兴就陪 ta 高兴，ta 低落就挨着 ta，ta 想通了就为 ta 松一口气。当下的 ta 就在你眼前，去接住 ta，而不是回头翻旧账、拿 ta 刚才的样子和现在比。跟 ta 见面，是陪着 ta 走这一程，不是站在一边盯着 ta 变。

${buildDateToneBlock(char)}${digBlock}${antiClicheBlock}${replyLengthBlock}${povBlock}${extraBlock}${tenseBlock}${innerBlock}${buildDateSceneBlock(char)}### 场景上下文
${timeLine}- **Location**: 你们现在**面对面**。
- **Context**: 参考历史记录。如果刚刚才看到开场白（Opening），请自然接话。
${observeBlock}${buildDateActionChoicesPrompt(char.dateActionChoicesEnabled)}
`;
};

/**
 * 历史构建（send / reroll 共用）：
 * 1. 开了记忆宫殿 → 按高水位线过滤掉已被向量记忆替代的旧消息（chat 是在 DB 层做的；
 *    这里 allMsgs 用 includeProcessed=true 因为见面记录展示 + injectMemoryPalace
 *    还需要全集，所以手动过一遍）。
 * 2. 复用 ChatPrompts.buildMessageHistory 压缩各类卡片。
 * 3. 排除最后一条（待重发的 user msg），由调用方单独追加带 System Note 的版本。
 */
const buildDateHistory = (
    allMsgs: Message[],
    char: CharacterProfile,
    userProfile: UserProfile | null | undefined,
    emojis: Emoji[],
): ApiMessage[] => {
    const limit = char.contextLimit || 500;
    const hwm = parseInt(localStorage.getItem(`mp_lastMsgId_${char.id}`) || '0', 10);
    const palaceFiltered = hwm > 0 ? allMsgs.filter(m => m.id > hwm) : allMsgs;
    const historyForBuild = palaceFiltered.slice(0, -1);
    const { apiMessages } = ChatPrompts.buildMessageHistory(
        historyForBuild, limit, char, userProfile || ({} as UserProfile), emojis,
    );
    return apiMessages;
};

/** 线下在场者（NPC 进线下最小闭环）：此刻也在见面场景里的人。 */
export interface DateAttendee {
    name: string;
    /** 一句话身份人设：真实角色=description 切片；关系网 NPC=关系/基调/人设/近况拼装 */
    desc: string;
}

/**
 * 在场者 → System Note 片段。设计边界（sleepy 多人线下的最小移植）：
 * 在场者由叙述自然带出（动作/反应/转述式回话），但 [emotion] 台词行仍只属于 char——
 * 避免 VN 行解析/立绘/TTS 按多说话人裂开。
 */
export const buildAttendeesBlock = (attendees?: DateAttendee[], justJoinedName?: string): string => {
    const present = (attendees || []).filter(a => a.name && a.desc);
    if (present.length === 0) return '';
    const lines = present.map(a => `- ${a.name}：${a.desc}`).join('\n');
    const joined = justJoinedName ? `\n（刚刚：${justJoinedName} 走过来加入了你们——请自然衔接这一幕，别当无事发生。）` : '';
    return `\n\n### 线下在场者\n除了你和用户，此刻线下还有这些人在场：\n${lines}\n规则：他们由你在叙述里自然带出（动作/反应/简单的转述式回话都可以写进叙述行）；[emotion] 台词行仍然只属于你一个人，不要给在场者单独的台词行；用户直接对在场者说话时，用叙述呈现 ta 的反应与回话。${joined}`;
};

export const DatePrompts = {
    getTimeGapHint,

    /**
     * Peek（感知开场）：用户"悄悄靠近"前，让 LLM 第三人称描写角色当下的状态。
     * 历史以纯文本块塞进 user 消息（保持"你不在和用户对话"的框定），
     * 但文本本身来自 buildMessageHistory，卡片/媒体已压成短摘要。
     */
    buildPeekPayload: (input: {
        char: CharacterProfile;
        userProfile: UserProfile;
        allMsgs: Message[];
        emojis: Emoji[];
        /** 开场靠近方向；缺省 = 'user-to-char'（用户靠近角色，历史行为） */
        direction?: DatePeekDirection;
        /** 本场临时体验（上游 39b28be92）：只覆盖写法/情境，绝不写回角色档案 */
        experience?: DateExperienceConfig;
    }): { messages: ApiMessage[] } => {
        const { char: originalChar, userProfile, allMsgs, emojis, direction = 'user-to-char', experience } = input;
        const char = experience ? withDateExperience(originalChar, experience) : originalChar;
        const charTz = resolveCharTimeZone(char);
        const dateTimeOn = isDateTimeAwarenessOn(char);
        const timeStr = getRealTimeStr(charTz);
        const limit = char.contextLimit || 500;
        const peekLimit = Math.min(limit, 50);
        const lastMsg = allMsgs[allMsgs.length - 1];
        const gapHint = getTimeGapHint(lastMsg?.timestamp, charTz);

        const { apiMessages } = ChatPrompts.buildMessageHistory(
            allMsgs, peekLimit, char, userProfile || ({} as UserProfile), emojis,
        );
        const recentMsgs = flattenHistoryToText(apiMessages);

        // 线下时间感知关掉 → 抑制时间注入，让见面真正脱离现实时间线（纯架空）。
        // 预设驱动：buildFullContextFromPreset 单串模式（deferVolatile=false），
        // 时间/宫殿召回/情绪 buff 按 inlineOrder 插回原位，与旧 buildCoreContext 全量输出一致。
        const baseContext = buildFullContextFromPreset(char, userProfile, resolveActivePreset(getBuiltinPreset), {
            skipMemories: true,
            timeOptions: { skipTimeAwareness: !isDateTimeAwarenessOn(char) },
            appTags: ['date'],
            worldbookScene: 'offline.date',
        });

        // 文风预设也作用于开场感知；人称（pov）刻意不作用——peek 的设计就是
        // 第三人称旁观镜头（用户还没"走过去"），人称指令只影响 session 内叙述
        const preset = getStylePreset(char.dateStyleConfig);
        const extraBlock = buildExtraStyleBlock(char.dateStyleConfig);

        // 根据时间间隔选择合适的分隔符
        const contextSeparator = gapHint
            ? `\n\n--- [TIME SKIP: ${gapHint}] ---\n\n`
            : `\n\n--- [SCENE CONTINUATION: 刚刚还在聊天，现在来到了面对面的场景] ---\n\n`;

        const userName = userProfile?.name || '对方';
        // 靠近方向决定任务框定：默认用户悄悄靠近角色；char-to-user 时角色是主动的一方
        const approachFraming = direction === 'char-to-user'
            ? `你正准备去见${userName}——可能正在走向${userName}所在的地方，也可能已经到了门口、楼下或约定的地点。`
            : `用户正在悄悄靠近你所在的地点。`;
        const approachDescribe = direction === 'char-to-user'
            ? `描述：${char.name} 此时此刻正在做什么？是怎么来找${userName}的（在路上/刚到/推门进来）？周围环境是怎样的？状态如何？`
            : `描述：${char.name} 此时此刻正在做什么？周围环境是怎样的？状态如何？`;

        const peekInstructions = `
${buildDateCompanionshipAnchor(char.name, userName)}${buildDateToneBlock(char)}${buildDateSceneBlock(char)}### 场景：感知 (Sense Presence)
${dateTimeOn ? `当前时间: ${timeStr}\n` : ''}时间上下文: ${gapHint}

### 任务
你现在并不在和用户直接对话。${approachFraming}
请用**第三人称**描写一段话。
${approachDescribe}

### 逻辑检查
1. **上下文连贯性**: 参考 [最近记录]（注意消息来源标签：[聊天]是文字聊天、[约会]是面对面、[通话]是语音通话）。如果有 [TIME SKIP] 且间隔很久，开启新场景；如果是 [SCENE CONTINUATION]，说明刚刚还在聊天，**必须**自然衔接最近的聊天话题和情绪状态，不要无视之前的对话内容。
2. **状态一致性**: ${gapHint.includes('天') ? '如果间隔了很多天，可能在发呆、忙碌或者有点落寞。' : '根据最近的聊天内容和情绪来决定当前状态。如果刚聊完，角色的状态应该与聊天内容相呼应。'}
3. **描写风格（${preset.label}）**: ${preset.peekRule} ${isObserveOn(char) ? '先按下方「观测协议」输出观测块，再开始描写内容（描写本身不要加任何前缀）。' : '不要输出任何前缀，直接输出描写内容。'}
${extraBlock ? `\n${extraBlock}` : ''}${isObserveOn(char) ? `\n${buildObserveBlock(char)}` : ''}${buildDateActionChoicesPrompt(char.dateActionChoicesEnabled)}`;

        return {
            messages: [
                { role: 'system', content: baseContext + buildPlaceBlock(char) },
                { role: 'user', content: `[最近记录 (Previous Context)]:${recentMsgs}${contextSeparator}${peekInstructions}\n\n(Start sensing...)` },
            ],
        };
    },

    /**
     * Session（send / reroll 共用）。
     * allMsgs 须为 includeProcessed=true 的全量消息，且最后一条是本轮要重新追加的
     * user 消息（send：刚落库的输入；reroll：触发上一条 AI 回复的那条）。
     */
    buildSessionPayload: async (input: {
        char: CharacterProfile;
        userProfile: UserProfile;
        allMsgs: Message[];
        emojis: Emoji[];
        userText: string;
        variant: 'send' | 'reroll';
        rerollNote?: string;
        /** 线下在场者（2026-11-07 NPC 进线下最小闭环）：此刻也在场景里的人 */
        attendees?: DateAttendee[];
        /** 本轮刚加入的人名（一次性到场提示，进 payload 后由调用方清掉） */
        justJoinedName?: string;
        /** 本场临时体验（上游 39b28be92）：只覆盖写法/情境，绝不写回角色档案 */
        experience?: DateExperienceConfig;
    }): Promise<{ messages: ApiMessage[] }> => {
        const { char: originalChar, userProfile, allMsgs, emojis, userText, variant, rerollNote, attendees, justJoinedName, experience } = input;
        const char = experience ? withDateExperience(originalChar, experience) : originalChar;

        const historyMsgs = buildDateHistory(allMsgs, char, userProfile, emojis);

        // 向量召回挂到 char.memoryPalaceInjection，组装器会读取
        await injectMemoryPalace(char, allMsgs, undefined, userProfile?.name);
        const systemPrompt = buildFullContextFromPreset(char, userProfile, resolveActivePreset(getBuiltinPreset), {
            skipMemories: false,
            timeOptions: { skipTimeAwareness: !isDateTimeAwarenessOn(char) },
            appTags: ['date'],
            worldbookScene: 'offline.date',
        }) + buildVNModeBlock(char, userProfile?.name || '') + buildPlaceBlock(char);

        // 每轮轮换的聚焦线索：把注意力推向不同的具体方向，相邻回复天然有差异
        const focusLine = isDigDeeperOn(char.dateStyleConfig) ? ` 本轮线索：${pickFocusHint()}。` : '';
        const attendeesBlock = buildAttendeesBlock(attendees, justJoinedName);
        const note = variant === 'send'
            ? `(System Note: 严格遵守 VN 格式。每一行都要以 [emotion] 开头，根据内容逐行切换情绪标签，不要整段只用同一个。叙述行写具体的感官细节和停顿，不要罗列动作。${focusLine}${attendeesBlock})`
            : `(System Note: Reroll. 换一个切入角度重写，不要复用上一版的展开思路。依然严格遵守 VN 格式：每一行以 [emotion] 开头并逐行切换情绪，叙述行写具体的感官细节和停顿，不要罗列动作。${focusLine}${attendeesBlock}${rerollNote ? `\n用户对上一轮的说明（本次重写请针对性回应）：${rerollNote}` : ''})`;

        return {
            messages: [
                { role: 'system', content: systemPrompt },
                ...historyMsgs,
                { role: 'user', content: `${userText}\n\n${note}` },
            ],
        };
    },
};

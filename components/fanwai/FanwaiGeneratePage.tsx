/**
 * 番外生成页（私聊「番外」入口 → 全屏独立页面，非悬浮窗）。
 *
 * 流程：配置文风 / 字数 / 视角 / 世界设定 → 用主 API 生成小说式番外 →
 * 书籍排版预览 → 一键收藏到「拾光」App。
 *
 * 视觉：贴合 SullyOS 整体基线（text-sm / rounded-2xl / py-2.5~3），
 * 米白纸感底 + 暖色强调，整体密度更紧凑。
 */
import { useEffect, useRef, useState } from 'react';
import { GearSix, Star, Trash, Plus } from '@phosphor-icons/react';
import { APIConfig, CharacterProfile, FanwaiStory, Message, UserProfile } from '../../types';
import { resolveFanwaiApi } from '../../utils/fanwaiApi';
import FanwaiSettingsModal from './FanwaiSettingsModal';
import { buildMemoryContext } from '../../utils/memoryPalace/buildMemoryContext';
import type { MemoryContextResult, MemorySourcePreview } from '../../utils/memoryPalace/buildMemoryContext';
import {
    FANWAI_STYLE_PRESETS, FANWAI_WORD_COUNTS, FANWAI_POVS, FANWAI_FORM_LS_KEY,
    generateFanwai, createFanwaiStoryId, continueFanwai, generateInteractiveStart, continueInteractiveSegment,
} from '../../utils/fanwaiGenerator';
import { DB } from '../../utils/db';
import TokenImg from '../os/TokenImg';
import { FanwaiHtmlType, FanwaiGenMode, detectBuiltinHtmlType, HTML_TYPE_LABELS, detectExplicitQuantity, extractHtmlSize } from '../../utils/fanwai/formatDetector';
import { FANWAI_BAN_WORDS, collectEnabledStylePrefs } from '../../utils/fanwai/banWords';
import {
    getStorySegments, appendSegment, replaceSegment, joinStoryContent, contextBeforeSegment, splitStoryText,
} from '../../utils/fanwaiSegments';
import type { FanwaiSegment } from '../../utils/fanwaiSegments';
import type { InteractiveChoice, StateField, ParsedInteractiveSegment } from '../../utils/fanwaiInteractive';
import { mergeStateChanges } from '../../utils/fanwaiInteractive';
import {
    loadPromptPool, addToPromptPool, pickFromPromptPool, removeFromPromptPool,
    loadFanwaiDraft, saveFanwaiDraft, clearFanwaiDraft, type FanwaiDraft,
} from '../../utils/fanwai/promptPool';
import { fanwaiTaskStore, useFanwaiTask, type FanwaiTaskEntry } from '../../utils/fanwai/fanwaiTaskStore';

interface FanwaiGeneratePageProps {
    char: CharacterProfile | undefined;
    userProfile: UserProfile;
    apiConfig: APIConfig;
    addToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
    onClose: () => void;
    /** 返回是否真正落库成功：false = 只暂存到内存，别把按钮置成「已收藏」。 */
    onCollect: (story: FanwaiStory) => Promise<boolean>;
}

/** 后台任务回填 payload（生成 / 续写成功时由 runner 产出，consume 时回填本地状态）。 */
interface FanwaiGenPayload {
    content: string;
    segments: FanwaiSegment[];
    format: 'text' | 'html';
    htmlType?: FanwaiHtmlType;
    memorySources: MemorySourcePreview[];
    memoryStatus: MemoryContextResult['status'] | null;
    memoryReason: string;
    memoryContext: string;
    truncated: boolean;
    qualityWarn?: string;
    /** 仅续写：本轮产出的剧情备忘与截断状态 */
    plotDigest?: string;
    digestUpTo?: number;
}

interface SavedForm {
    /** 生成模式：text = 文字番外（默认）；html = HTML番外 */
    genMode?: FanwaiGenMode;
    style?: string;
    styleCustomDesc?: string;
    wordCountPreset?: number;
    wordCountIsCustom?: boolean;
    customWordCount?: number;
    pov?: 'first' | 'second' | 'third';
    worldSetting?: string;
    /** 固定指令：每次生成都进 prompt，不被覆盖/抽走 */
    fixedInstruction?: string;
    /** 随机模式下可变指令的来源：pool = 从随机池抽一条；free = 无中生有 */
    randomPoolMode?: 'pool' | 'free';
}

/** 生成模式两段 pill 选项 */
const GEN_MODE_TABS: { id: FanwaiGenMode; label: string; desc: string }[] = [
    { id: 'text', label: '文字番外', desc: '小说排版' },
    { id: 'html', label: 'HTML番外', desc: '交互界面' },
];

const DEFAULT_WORD_PRESET = 1000;
const MIN_CUSTOM_WORDS = 100;
const MAX_CUSTOM_WORDS = 20000;

/** 输入框通用样式（贴合 SullyOS 基线：白底 + 细描边 + 中性灰焦点）。 */
const INPUT_BASE = 'w-full rounded-xl border border-[#E5E5E5] bg-white px-3 py-2.5 text-sm text-[#1F1F1F] placeholder:text-[#9A9A9A] outline-none focus:border-[#1F1F1F] focus:ring-2 focus:ring-[#1F1F1F]/10 transition-colors';

export default function FanwaiGeneratePage({ char, userProfile, apiConfig, addToast, onClose, onCollect }: FanwaiGeneratePageProps) {
    // 生成模式：文字番外（默认）/ HTML番外。显式控制输出形态，不再靠关键词猜。
    const [genMode, setGenMode] = useState<FanwaiGenMode>('text');
    const [style, setStyle] = useState<string>('healing');
    const [styleCustomDesc, setStyleCustomDesc] = useState<string>('');
    const [wordCountPreset, setWordCountPreset] = useState<number>(DEFAULT_WORD_PRESET);
    const [wordCountIsCustom, setWordCountIsCustom] = useState<boolean>(false);
    const [customWordCount, setCustomWordCount] = useState<number>(1500);
    const [pov, setPov] = useState<'first' | 'second' | 'third'>('third');
    const [worldSetting, setWorldSetting] = useState<string>('');
    /** 固定指令：每次生成（按指令写 / 随机番外）都必进，不被覆盖或抽走 */
    const [fixedInstruction, setFixedInstruction] = useState<string>('');
    /** 随机池：一键收藏的好玩指令 */
    const [promptPool, setPromptPool] = useState<string[]>(() => loadPromptPool());
    /** 随机模式下可变指令来源：pool = 从池子抽一条；free = 无中生有 */
    const [randomPoolMode, setRandomPoolMode] = useState<'pool' | 'free'>('free');
    /** 本次从随机池抽到的指令（展示用，点「换一条」重抽） */
    const [poolPicked, setPoolPicked] = useState<string>('');
    const [showPoolPanel, setShowPoolPanel] = useState(false);
    const [generated, setGenerated] = useState<string>('');
    const [collected, setCollected] = useState(false);
    // 收藏条目的 id：第一次收藏建号，之后（续写后重新收藏）复用同一个 id 做覆盖，
    // 否则每点一次收藏就往书架多塞一本同名的书。
    const [collectedStoryId, setCollectedStoryId] = useState<string | null>(null);
    const [randomMode, setRandomMode] = useState(false); // 随机模式：文风/字数/视角全由 AI 决定
    // HTML 番外状态：命中格式指令时 generated 为完整 HTML，这里记录 format/htmlType 供预览/收藏分流。
    const [generatedFormat, setGeneratedFormat] = useState<'text' | 'html'>('text');
    const [generatedHtmlType, setGeneratedHtmlType] = useState<FanwaiHtmlType | undefined>(undefined);
    // 续写状态
    const [showContinueModal, setShowContinueModal] = useState(false);
    const [continueDirection, setContinueDirection] = useState('');
    // 正文分段视图（段文本 + 走向）：每段之间预览画虚线，可单独 reroll。
    // 与 generated 同步维护：首次生成=单段，每次续写 push 一段，reroll 替换对应段。
    const [segments, setSegments] = useState<FanwaiSegment[]>([]);
    // reroll 弹框：目标段下标 + "哪里不对"反馈 + 模式（只重写这段 / 从这段起全重写）
    const [rerollIndex, setRerollIndex] = useState<number | null>(null);
    const [rerollFeedback, setRerollFeedback] = useState('');
    const [rerollMode, setRerollMode] = useState<'only' | 'through'>('only');
    const [rerolling, setRerolling] = useState(false);
    // 番外高级设置弹窗（专属 API / 前置提示词，2026-12-12）：顶部齿轮打开。
    const [showSettingsModal, setShowSettingsModal] = useState(false);

    // ── 互动模式（新增模式，与现有文字/HTML番外并列，不替代）──
    const [interactiveMode, setInteractiveMode] = useState(false);
    const [interactiveState, setInteractiveState] = useState<StateField[]>([]);
    const [interactiveHistory, setInteractiveHistory] = useState<NonNullable<NonNullable<FanwaiStory['interactive']>['history']>>([]);
    const [pendingChoices, setPendingChoices] = useState<InteractiveChoice[]>([]);
    const [defaultWordRange, setDefaultWordRange] = useState<{ min: number; max: number }>({ min: 300, max: 500 });
    const [interactiveGenerating, setInteractiveGenerating] = useState(false);
    const [showStatePanel, setShowStatePanel] = useState(false);
    // 取材回执：本次生成实际读到的记忆节点 + 召回状态（统一记忆上下文提供）
    const [memorySources, setMemorySources] = useState<MemorySourcePreview[]>([]);
    const [memoryStatus, setMemoryStatus] = useState<MemoryContextResult['status'] | null>(null);
    const [memoryReason, setMemoryReason] = useState<string>('');
    const [memoryContext, setMemoryContext] = useState<string>('');
    // 生成角色快照：生成期间切角色也不会让预览/收藏归属到错误的角色。
    // 用 ref 存（不触发重渲染），发起生成时写入，收藏与预览署名一律读它。
    const genCharRef = useRef<CharacterProfile | undefined>(undefined);
    // 长文多轮续写的剧情备忘（防失忆）：跨续写轮次保活，收藏时随 story 一并落库。
    // 新开一篇生成时清零（见 handleGenerate）。
    const continueDigestRef = useRef<{ digest?: string; digestUpTo?: number }>({});
    // 最近一次生成/续写是否被输出上限截断：跨轮跟踪，随收藏落库（story.lastTruncated）。
    // 续写 prompt 据它分流「补完未竟要求」vs「写新剧情」；后续续写完成（未截断）会翻回 false。
    const lastTruncatedRef = useRef(false);
    /** 本次生成实际拼装进 prompt 的指令（固定 + 可变），收藏时如实落库 */
    const lastEffectiveWorldSettingRef = useRef('');

    // 记住上次选择（localStorage）：formHydrated 防止首帧保存用初始空值覆盖已存表单
    const [formHydrated, setFormHydrated] = useState(false);
    useEffect(() => {
        try {
            const raw = localStorage.getItem(FANWAI_FORM_LS_KEY);
            if (!raw) return;
            const saved = JSON.parse(raw) as SavedForm;
            if (saved.genMode === 'text' || saved.genMode === 'html') setGenMode(saved.genMode);
            if (saved.style && FANWAI_STYLE_PRESETS.some(p => p.id === saved.style)) setStyle(saved.style);
            if (typeof saved.styleCustomDesc === 'string') setStyleCustomDesc(saved.styleCustomDesc);
            if (typeof saved.wordCountPreset === 'number' && (FANWAI_WORD_COUNTS as readonly number[]).includes(saved.wordCountPreset)) {
                setWordCountPreset(saved.wordCountPreset);
            }
            if (typeof saved.wordCountIsCustom === 'boolean') setWordCountIsCustom(saved.wordCountIsCustom);
            if (typeof saved.customWordCount === 'number' && saved.customWordCount >= MIN_CUSTOM_WORDS && saved.customWordCount <= MAX_CUSTOM_WORDS) {
                setCustomWordCount(saved.customWordCount);
            }
            if (saved.pov && FANWAI_POVS.some(p => p.id === saved.pov)) setPov(saved.pov);
            if (typeof saved.worldSetting === 'string') setWorldSetting(saved.worldSetting);
            if (typeof saved.fixedInstruction === 'string') setFixedInstruction(saved.fixedInstruction);
            if (saved.randomPoolMode === 'pool' || saved.randomPoolMode === 'free') setRandomPoolMode(saved.randomPoolMode);
        } catch { /* 忽略损坏的本地记录 */ }
        setFormHydrated(true);
    }, []);

    useEffect(() => {
        if (!formHydrated) return;
        const saved: SavedForm = { genMode, style, styleCustomDesc, wordCountPreset, wordCountIsCustom, customWordCount, pov, worldSetting, fixedInstruction, randomPoolMode };
        try { localStorage.setItem(FANWAI_FORM_LS_KEY, JSON.stringify(saved)); } catch { /* ignore */ }
    }, [genMode, style, styleCustomDesc, wordCountPreset, wordCountIsCustom, customWordCount, pov, worldSetting, fixedInstruction, randomPoolMode, formHydrated]);

    // 自动恢复上次未收藏的生成结果（按角色校验，避免串角色）
    // 若全局 store 里该角色已有后台任务（loading/ready/error），优先交给 consume 回填，不重复恢复草稿
    useEffect(() => {
        if (char && fanwaiTaskStore.getFor(char.id).status !== 'idle') return;
        const draft = loadFanwaiDraft();
        if (!draft || !char || draft.charId !== char.id || draft.collected || !draft.generated) return;
        setGenerated(draft.generated);
        setSegments((draft.segments as FanwaiSegment[]) || []);
        setGeneratedFormat(draft.generatedFormat === 'html' ? 'html' : 'text');
        setGeneratedHtmlType(draft.generatedHtmlType as FanwaiHtmlType | undefined);
        setCollectedStoryId(draft.collectedStoryId);
        setRandomMode(draft.randomMode);
        setMemorySources((draft.memorySources as MemorySourcePreview[]) || []);
        setMemoryStatus(draft.memoryStatus as MemoryContextResult['status'] | null);
        setMemoryReason(draft.memoryReason || '');
        setMemoryContext(draft.memoryContext || '');
        continueDigestRef.current = draft.continueDigest || {};
        lastTruncatedRef.current = draft.lastTruncated || false;
        genCharRef.current = char;
        if (draft.interactiveMode) {
            setInteractiveMode(true);
            setInteractiveState((draft.interactiveState as StateField[]) || []);
            setInteractiveHistory((draft.interactiveHistory as NonNullable<NonNullable<FanwaiStory['interactive']>['history']>) || []);
            setPendingChoices((draft.pendingChoices as InteractiveChoice[]) || []);
            if (draft.defaultWordRange) setDefaultWordRange(draft.defaultWordRange);
        }
        addToast('已恢复上次未收藏的番外', 'info');
        // 仅挂载时恢复一次
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 生成结果自动落盘草稿：生成/续写/reroll 后自动存，收藏后清空，退出再进可恢复
    useEffect(() => {
        if (!char || !generated) return;
        if (collected) { clearFanwaiDraft(); return; }
        const draft: FanwaiDraft = {
            charId: char.id,
            generated,
            segments,
            generatedFormat,
            generatedHtmlType,
            collected,
            collectedStoryId,
            randomMode,
            memorySources,
            memoryStatus,
            memoryReason,
            memoryContext,
            continueDigest: continueDigestRef.current,
            lastTruncated: lastTruncatedRef.current,
            interactiveMode, interactiveState, interactiveHistory, pendingChoices, defaultWordRange,
            savedAt: Date.now(),
        };
        saveFanwaiDraft(draft);
    }, [generated, segments, generatedFormat, generatedHtmlType, collected, collectedStoryId, randomMode,
        memorySources, memoryStatus, memoryReason, memoryContext,
        interactiveMode, interactiveState, interactiveHistory, pendingChoices, defaultWordRange, char?.id]);

    // ── 后台生成/续写状态（全局 store）：切走 App 也继续跑，回来消费结果回填 ──
    const task = useFanwaiTask();
    const myTask = task.status === 'idle' ? null : task.charId === char?.id ? task : null;
    const generating = myTask?.status === 'loading' && myTask.kind === 'generate';
    const continuing = myTask?.status === 'loading' && myTask.kind === 'continue';

    /** 消费后台任务结果：把 runner 产出的 payload 回填到本页全部本地状态，并弹对应提示。 */
    const applyTaskEntry = (entry: FanwaiTaskEntry) => {
        genCharRef.current = char; // 后台回来后收藏归属仍锁在当前角色
        if (entry.status === 'ready') {
            const p = (entry.payload || {}) as Partial<FanwaiGenPayload>;
            if (entry.kind === 'continue') {
                // 续写：payload 带 appendSegment 后的完整正文与分段，卸载后回来也是完整内容
                setGenerated(p.content ?? '');
                setSegments(p.segments ?? []);
                if (p.plotDigest) {
                    continueDigestRef.current = { digest: p.plotDigest, digestUpTo: p.digestUpTo || 0 };
                }
                lastTruncatedRef.current = !!p.truncated;
                setCollected(false);
                addToast(p.truncated ? '续写写到本次上限了，可以再点一次续写' : '续写完成', p.truncated ? 'info' : 'success');
            } else {
                setGenerated(p.content ?? '');
                setSegments(p.segments ?? []);
                setGeneratedFormat(p.format ?? 'text');
                setGeneratedHtmlType(p.htmlType);
                setCollectedStoryId(null);
                setMemorySources(p.memorySources ?? []);
                setMemoryStatus(p.memoryStatus ?? null);
                setMemoryReason(p.memoryReason ?? '');
                setMemoryContext(p.memoryContext ?? '');
                continueDigestRef.current = {};
                lastTruncatedRef.current = !!p.truncated;
                setCollected(false);
                if (p.qualityWarn) addToast(p.qualityWarn, 'error');
                else if (p.truncated) addToast('内容写到本次上限了，点下方「续写」可以接着写', 'info');
                else addToast(p.format === 'html' ? `已按【${HTML_TYPE_LABELS[p.htmlType || 'custom']}】格式生成，请预览确认` : '番外写好了', 'success');
            }
        } else if (entry.status === 'error') {
            const reason = entry.reason;
            const isContinue = entry.kind === 'continue';
            if (reason === 'no_api') {
                addToast(isContinue ? '请先在设置里配置好主 API' : '请先在设置里配置好主 API（番外生成与聊天共用）', isContinue ? 'error' : 'info');
            } else if (!isContinue && reason === 'empty') {
                addToast('这次模型没有返回任何内容，可能是当前模型状态不佳。建议稍后再写，或到设置里换个模型试试。', 'error');
            } else {
                const detail = entry.errorMessage?.slice(0, 160) || '模型无响应，请稍后重试';
                addToast(`${isContinue ? '续写' : '生成'}失败：${detail}`, 'error');
            }
        }
    };

    // 后台生成/续写结果回到页面：深链切回（mount）或本页完成时消费掉，直接显示预览
    useEffect(() => {
        if (!char) return;
        const entry = fanwaiTaskStore.consume(char.id);
        if (entry) applyTaskEntry(entry);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char?.id, myTask?.status, myTask?.startedAt]);

    const wordCount = wordCountIsCustom ? customWordCount : wordCountPreset;

    // 番外专属 API 优先，未配置则回落主 API（2026-12-12）。
    // 专属里可单独设 maxTokens；都没设时由 fanwaiGenerator 按字数档位推算（下限 4096 / 上限 8192）。
    // 流式开关保持默认关闭（与移植前一致），不跟随聊天的 stream 配置。
    const resolvedApi = resolveFanwaiApi(apiConfig);
    // 前置高权重指令：拾光生成页/续写/重写/互动都要吃（原来只有私聊旧番外生效）
    const fanwaiPrefixPrompt = resolvedApi.customPrefixPrompt || '';
    const fanwaiApi: APIConfig = {
        ...apiConfig,
        baseUrl: resolvedApi.baseUrl,
        apiKey: resolvedApi.apiKey,
        model: resolvedApi.model,
        ...(resolvedApi.maxTokens ? { maxTokens: resolvedApi.maxTokens } : { maxTokens: undefined }),
    };

    /** hintOverride：取材回执里「换一批重写」时，带上一次生成的开头当新线索，换一批召回 */
    const handleGenerate = (hintOverride?: string) => {
        if (generating) return;
        if (!char) { addToast('当前没有可用的角色', 'error'); return; }
        if (!fanwaiApi.baseUrl || !fanwaiApi.apiKey || !fanwaiApi.model) {
            addToast('请先在设置里配置好主 API（番外生成与聊天共用）', 'info');
            return;
        }
        // 随机模式：字数/风格/视角全由 AI 决定，跳过固定字数校验
        if (!randomMode && wordCountIsCustom && (customWordCount < MIN_CUSTOM_WORDS || customWordCount > MAX_CUSTOM_WORDS)) {
            addToast(`自定义字数需在 ${MIN_CUSTOM_WORDS} ~ ${MAX_CUSTOM_WORDS} 之间`, 'error');
            return;
        }
        // 拼装本次真正使用的指令：固定指令永远进；可变指令看来源
        //  - 非随机（按指令写）：worldSetting
        //  - 随机 + 从随机池抽：本次从池子抽一条；池子空则提示并回退到「无中生有」
        //  - 随机 + 无中生有：可变指令留空，AI 自由发挥
        let variable = '';
        if (randomMode) {
            if (randomPoolMode === 'pool') {
                const picked = pickFromPromptPool(promptPool);
                if (picked) {
                    variable = picked;
                    setPoolPicked(picked);
                } else {
                    addToast('随机池还没有指令，这次先自由发挥；可先存几条好玩的指令进池子', 'info');
                }
            } else {
                setPoolPicked('');
            }
        } else {
            variable = worldSetting.trim();
        }
        const effectiveWorldSetting = [fixedInstruction.trim(), variable.trim()].filter(Boolean).join('\n');
        lastEffectiveWorldSettingRef.current = effectiveWorldSetting;
        setGenerated('');
        setSegments([]); // 新开一篇：分段视图清零
        setCollected(false);
        setGeneratedFormat('text');
        setGeneratedHtmlType(undefined);
        genCharRef.current = char; // 快照：中途切角色不影响本次生成的归属
        continueDigestRef.current = {}; // 新开一篇：上一篇的剧情备忘作废
        lastTruncatedRef.current = false; // 新开一篇：截断状态同步清零

        // 快照本次所有入参：runner 脱离 React 组件生命周期运行，不能读组件 state
        const genChar = char;
        const genUser = userProfile;
        const genApi = fanwaiApi;
        const genOpts = {
            styleId: randomMode ? 'random' : style,
            styleCustomDesc: styleCustomDesc.trim() || undefined,
            wordCount, wordCountIsCustom, pov,
            worldSetting: effectiveWorldSetting,
            recentMessages: undefined as { role: string; content: string }[] | undefined,
            randomMode, mode: genMode,
            memoryContext: '',
            customPrefixPrompt: fanwaiPrefixPrompt,
        };

        fanwaiTaskStore.start<FanwaiGenPayload>({
            charId: genChar.id,
            charName: genChar.name,
            kind: 'generate',
            source: 'generator',
            runner: async () => {
                // 拉取最近聊天记录作为番外的灵感来源（仅取纯文本消息，卡片类跳过，避免脏数据）
                let recentRaw: Message[] = [];
                try {
                    const msgs = await DB.getRecentMessagesByCharId(genChar.id, 100);
                    recentRaw = msgs.filter(m => m.type === 'text' && (m.role === 'user' || m.role === 'assistant'));
                    genOpts.recentMessages = recentRaw.map(m => ({ role: m.role, content: m.content }));
                } catch (e) {
                    console.error('[Fanwai] Failed to load recent messages:', e);
                }

                // 统一记忆上下文：常驻门牌 + 记忆宫殿召回。失败不阻塞生成，只把原因带回执。
                let memoryContextText = '';
                let memSources: MemorySourcePreview[] = [];
                let memStatus: MemoryContextResult['status'] | null = null;
                let memReason = '';
                try {
                    const mem = await buildMemoryContext({
                        charId: genChar.id,
                        charName: genChar.name,
                        enabled: genChar.memoryPalaceEnabled,
                        charEmbeddingConfig: genChar.embeddingConfig,
                        recentMessages: recentRaw,
                        queryHint: hintOverride || effectiveWorldSetting || undefined,
                        userName: genUser?.name,
                        entryPoint: 'fanwai',
                    });
                    memoryContextText = mem.context;
                    memSources = mem.sources;
                    memStatus = mem.status;
                    memReason = mem.reason || '';
                } catch (e) {
                    console.warn('[Fanwai] buildMemoryContext failed, continue without palace:', e);
                    memStatus = 'error';
                    memReason = e instanceof Error ? e.message : String(e);
                }
                genOpts.memoryContext = memoryContextText;

                const result = await generateFanwai(genChar, genUser, genOpts, genApi);
                if (result.ok && result.content) {
                    return {
                        ok: true,
                        data: {
                            content: result.content,
                            segments: result.format !== 'html' ? getStorySegments({ content: result.content }) : [],
                            format: result.format === 'html' ? 'html' : 'text',
                            htmlType: result.htmlType,
                            memorySources: memSources,
                            memoryStatus: memStatus,
                            memoryReason: memReason,
                            memoryContext: memoryContextText,
                            truncated: !!result.truncated,
                            qualityWarn: result.qualityWarn,
                        },
                    };
                }
                return { ok: false, reason: result.reason, errorMessage: result.errorMessage };
            },
        });
    };

    const handleCollect = async () => {
        const genChar = genCharRef.current || char;
        if (!genChar || !generated || collected) return;
        // 随机模式下文风/字数/视角不由用户设定，收藏统一标记为 'random'，卡片展示"随机风格"
        const story: FanwaiStory = {
            id: collectedStoryId || createFanwaiStoryId(),
            charId: genChar.id,
            charName: genChar.name,
            style: randomMode ? 'random' : style,
            wordCount: randomMode ? 0 : wordCount,
            pov: randomMode ? 'third' : pov,
            worldSetting: lastEffectiveWorldSettingRef.current || worldSetting,
            content: generated,
            createdAt: Date.now(),
            // 分段视图随收藏落库：书架详情页据此画虚线 + 支持按段 reroll（HTML 无分段）。
            ...(generatedFormat === 'text' && segments.length > 0 ? { segments } : {}),
            // HTML 番外记录格式/模板类型；文字番外缺省 text（零迁移）
            ...(generatedFormat === 'html' ? { format: 'html' as const, htmlType: generatedHtmlType || 'custom' } : {}),
            // 长文续写攒下的剧情备忘：随收藏落库，书架里续写时能增量接上
                ...(continueDigestRef.current.digest ? { plotDigest: continueDigestRef.current.digest, digestUpTo: continueDigestRef.current.digestUpTo } : {}),
                // 截断状态落库：书架续写时靠它判断「补完未竟要求」还是「写新剧情」
                lastTruncated: lastTruncatedRef.current ? true : undefined,
            // 互动模式：状态/选择历史/待选选项随收藏落库，书架里能继续玩
            ...(interactiveMode ? {
                interactive: {
                    state: interactiveState,
                    history: interactiveHistory,
                    pendingChoices,
                    defaultWordRange,
                },
            } : {}),
            };
        try {
            const saved = await onCollect(story);
            // 落库失败时 addFanwaiStory 已给过明确 toast；这里只保证按钮不误标「已收藏 ✓」，
            // 让用户可以再点一次重试（首次收藏可能需要就地补建 IndexedDB 表）。
            if (!saved) return;
            setCollectedStoryId(story.id);
            setCollected(true);
            addToast('已收藏到拾光', 'success');
        } catch (e) {
            console.error('[Fanwai] 收藏到拾光失败：', e);
            addToast('收藏失败，请重试', 'error');
        }
    };

    /** 一键把「本次实际用到的可变指令」存进随机池（用户手写的 / 随机抽到的都算） */
    const handleSaveToPool = () => {
        const text = (randomMode && randomPoolMode === 'pool' ? poolPicked : worldSetting).trim();
        if (!text) { addToast('先写一条好玩的指令，再一键存进随机池~', 'info'); return; }
        const res = addToPromptPool(promptPool, text);
        setPromptPool(res.pool);
        addToast(res.added ? '已存进随机池，下次随机就能抽到它' : '这条已经在随机池里啦', res.added ? 'success' : 'info');
    };

    /** 随机池模式：手动「换一条」重抽 */
    const handleRerollPoolPick = () => {
        const picked = pickFromPromptPool(promptPool);
        if (!picked) { addToast('随机池还没有指令，先存几条吧~', 'info'); return; }
        setPoolPicked(picked);
    };

    /** 从随机池删除一条 */
    const handleRemoveFromPool = (item: string) => {
        setPromptPool(removeFromPromptPool(promptPool, item));
        if (poolPicked === item) setPoolPicked('');
    };

    /** 新开一篇：清空草稿与生成结果，但保留固定指令与随机池 */
    const handleNewOne = () => {
        clearFanwaiDraft();
        setGenerated('');
        setSegments([]);
        setCollected(false);
        setCollectedStoryId(null);
        setGeneratedFormat('text');
        setGeneratedHtmlType(undefined);
        setPoolPicked('');
        setMemorySources([]);
        setMemoryStatus(null);
        setMemoryReason('');
        setMemoryContext('');
        setInteractiveState([]);
        setInteractiveHistory([]);
        setPendingChoices([]);
        continueDigestRef.current = {};
        lastTruncatedRef.current = false;
        lastEffectiveWorldSettingRef.current = '';
    };

    // 续写：仅纯文字番外。AI 接续生成并追加进预览正文末尾，随收藏保存完整内容。
    // 交给全局 store 后台跑，切走 App 也继续，写好后由全局提示条提示回来消费回填。
    const handleContinue = () => {
        if (!char || !generated || generatedFormat === 'html') return;
        if (continuing) return;
        if (!fanwaiApi.baseUrl || !fanwaiApi.apiKey || !fanwaiApi.model) {
            addToast('请先在设置里配置好主 API（续写与聊天共用）', 'info');
            return;
        }
        setShowContinueModal(false);
        setContinueDirection('');

        // 快照本次入参（runner 脱离组件生命周期）
        const contChar = char;
        const contApi = fanwaiApi;
        const contBase = generated;
        const contSegments = segments;
        const contDirection = continueDirection || undefined;
        const contMemoryContext = memoryContext || undefined;
        const contPrefix = fanwaiPrefixPrompt;
        const contDigest = continueDigestRef.current;
        const contTruncated = lastTruncatedRef.current;
        const contStoryMeta = { style: randomMode ? 'random' : style, wordCount: randomMode ? 0 : wordCount, pov: randomMode ? 'third' : pov, worldSetting };

        fanwaiTaskStore.start<FanwaiGenPayload>({
            charId: contChar.id,
            charName: contChar.name,
            kind: 'continue',
            source: 'generator',
            runner: async () => {
                // 构造临时 FanwaiStory 供 continueFanwai 读取原文（content/pov/worldSetting）
                const tempStory: FanwaiStory = {
                    id: createFanwaiStoryId(),
                    charId: contChar.id,
                    charName: contChar.name,
                    ...contStoryMeta,
                    content: contBase,
                    createdAt: Date.now(),
                    // 长文多轮续写的防失忆：备忘跨轮带住（ref），每轮续写增量扩充，收藏时一并落库
                    ...(contDigest.digest ? { plotDigest: contDigest.digest, digestUpTo: contDigest.digestUpTo } : {}),
                    // 上一轮的截断状态带给续写 prompt（true=补完未竟要求 / 缺省=写新剧情）
                    lastTruncated: contTruncated ? true : undefined,
                };
                const res = await continueFanwai(contChar, tempStory, contApi, contDirection, contMemoryContext, contPrefix);
                if (res.ok && res.content) {
                    // 追加正文 + 同步分段视图（走向随段存，供日后 reroll 复用）
                    const next = appendSegment({ content: contBase, segments: contSegments }, res.content, contDirection);
                    return {
                        ok: true,
                        data: {
                            content: next.content,
                            segments: next.segments,
                            format: 'text',
                            memorySources,
                            memoryStatus,
                            memoryReason,
                            memoryContext: contMemoryContext || '',
                            truncated: !!res.truncated,
                            plotDigest: res.plotDigest,
                            digestUpTo: res.digestUpTo,
                        },
                    };
                }
                return { ok: false, reason: res.reason, errorMessage: res.errorMessage };
            },
        });
    };

    /**
     * reroll 某一段：把它之前的正文当新前文，带上"哪里不对"反馈重写。
     * - only：只替换这一段，后面各段原样保留。
     * - through：替换这一段后，后面各段用各自原走向逐段重新续写（会多次调用 API）。
     * 成功后清空剧情备忘（描述的是旧剧情），让下一轮续写重建，避免串味。
     */
    const handleReroll = async () => {
        if (rerollIndex === null || !char || !generated || rerolling) return;
        if (!fanwaiApi.baseUrl || !fanwaiApi.apiKey || !fanwaiApi.model) {
            addToast('请先在设置里配置好主 API', 'info');
            return;
        }
        const idx = rerollIndex;
        const feedback = rerollFeedback.trim();
        const mode = rerollMode;
        const segs = getStorySegments({ content: generated, segments });
        if (idx < 0 || idx >= segs.length) return;

        setRerolling(true);
        setRerollIndex(null);
        try {
            const { title } = splitStoryText(generated);
            // 构造"截至目标段之前"的临时正文作为续写前文；清掉旧备忘，避免它描述已废弃的剧情。
            const before = contextBeforeSegment({ content: generated, segments }, idx);
            const buildTempStory = (prefix: string): FanwaiStory => ({
                id: createFanwaiStoryId(),
                charId: char.id,
                charName: char.name,
                style: randomMode ? 'random' : style,
                wordCount: randomMode ? 0 : wordCount,
                pov: randomMode ? 'third' : pov,
                worldSetting,
                content: prefix ? `${title}\n${prefix}` : title,
                createdAt: Date.now(),
            });
            // 反馈拼进走向：有反馈时以反馈为主，否则复用该段原走向。
            const direction = feedback
                ? `请重写这一段。用户对这一段的意见：${feedback}。针对这个意见改写，其余保持一致。`
                : segs[idx].direction;

            const first = await continueFanwai(char, buildTempStory(before), fanwaiApi, direction || undefined, memoryContext || undefined, fanwaiPrefixPrompt || undefined);
            if (!first.ok || !first.content) {
                addToast(first.reason === 'no_api' ? '请先在设置里配置好主 API' : '重写失败，请重试', first.reason === 'no_api' ? 'info' : 'error');
                return;
            }

            // 从 head + 新段开始重建
            let nextSegs: FanwaiSegment[] = [
                ...segs.slice(0, idx),
                { text: first.content, ...(direction ? { direction } : {}) },
            ];
            if (mode === 'through') {
                // 逐段重生成后续段：每段以"目前已重建的正文"为前文，用各自原走向。
                for (let j = idx + 1; j < segs.length; j++) {
                    const prefix = nextSegs.map(s => s.text).join('\n\n');
                    const res = await continueFanwai(char, buildTempStory(prefix), fanwaiApi, segs[j].direction || undefined, memoryContext || undefined, fanwaiPrefixPrompt || undefined);
                    if (!res.ok || !res.content) {
                        addToast('后面的段落重写中断，已保留重写成功的部分', 'info');
                        break;
                    }
                    nextSegs.push({ text: res.content, ...(segs[j].direction ? { direction: segs[j].direction } : {}) });
                }
            } else {
                nextSegs = [...nextSegs, ...segs.slice(idx + 1)];
            }

            setGenerated(joinStoryContent(generated, nextSegs));
            setSegments(nextSegs);
            // 备忘回退：描述的是旧剧情，清空让下一轮续写重建（零副作用）。
            continueDigestRef.current = {};
            lastTruncatedRef.current = false;
            setCollected(false);
            addToast(mode === 'through' ? '从这里起已重写' : '这一段已重写', 'success');
        } finally {
            setRerolling(false);
            setRerollFeedback('');
        }
    };

    // ── 互动模式：开场 + 选择推进 ──
    /** 互动模式取统一记忆上下文（和主生成同源）。 */
    const getInteractiveMemory = async (queryHint: string): Promise<string> => {
        if (!char) return '';
        try {
            const mem = await buildMemoryContext({
                charId: char.id,
                charName: char.name,
                enabled: char.memoryPalaceEnabled,
                charEmbeddingConfig: char.embeddingConfig,
                recentMessages: [],
                queryHint,
                userName: userProfile?.name,
                entryPoint: 'fanwai',
            });
            return mem.context;
        } catch { return ''; }
    };

    /** 互动开场：生成第一段三件套 + 书名。 */
    const handleInteractiveStart = async () => {
        if (interactiveGenerating || !char) return;
        if (!fanwaiApi.baseUrl || !fanwaiApi.apiKey || !fanwaiApi.model) {
            addToast('请先在设置里配置好主 API', 'info'); return;
        }
        setInteractiveGenerating(true);
        setGenerated(''); setSegments([]); setCollected(false);
        setPendingChoices([]); setInteractiveHistory([]);
        setCollectedStoryId(null);
        try {
            // 拉最近聊天做起火点（与主生成同源）
            let recentMsgs: { role: string; content: string }[] | undefined;
            try {
                const msgs = await DB.getRecentMessagesByCharId(char.id, 100);
                recentMsgs = msgs.filter(m => m.type === 'text' && (m.role === 'user' || m.role === 'assistant'))
                    .map(m => ({ role: m.role, content: m.content }));
            } catch { recentMsgs = undefined; }
            const mem = await getInteractiveMemory(worldSetting.trim() || '番外开场');
            setMemoryContext(mem);
            const res = await generateInteractiveStart({
                char, user: userProfile,
                opts: {
                    styleId: randomMode ? 'random' : style,
                    styleCustomDesc: styleCustomDesc.trim() || undefined,
                    wordCount, wordCountIsCustom, pov, worldSetting,
                    recentMessages: recentMsgs, randomMode,
                    memoryContext: mem,
                    wordRange: defaultWordRange,
                    initialState: interactiveState,
                    customPrefixPrompt: fanwaiPrefixPrompt,
                },
                api: fanwaiApi,
            });
            if (!res.ok || !res.parsed) {
                addToast(res.reason === 'no_api' ? '请先配置主 API' : res.reason === 'empty' ? '模型这次没返回内容，可能状态不佳，建议稍后再试或换个模型' : '生成失败，请重试', 'error');
                return;
            }
            const p = res.parsed;
            const titleLine = p.title || '未命名番外';
            const newContent = `${titleLine}\n${p.body}`;
            setGenerated(newContent);
            setSegments([{ text: p.body }]);
            setPendingChoices(p.choices);
            const nextState = mergeStateChanges(interactiveState, p.stateChanges);
            setInteractiveState(nextState);
            setInteractiveHistory([{ segmentIndex: 0, choiceIndex: -1, freeText: '（开场）', at: Date.now() }]);
            addToast('互动番外开始了，选一个方向继续吧', 'success');
        } finally {
            setInteractiveGenerating(false);
        }
    };

    /** 互动推进：用户选了某个选项，或自己写了一段。 */
    const handleInteractiveChoice = async (choiceIndex: number, freeText?: string) => {
        if (interactiveGenerating || !char || !generated) return;
        const decision = freeText?.trim() || pendingChoices[choiceIndex]?.label || '';
        if (!decision) return;
        setInteractiveGenerating(true);
        try {
            const mem = await getInteractiveMemory(decision);
            const storyForCtx: FanwaiStory = {
                id: collectedStoryId || createFanwaiStoryId(),
                charId: char.id, charName: char.name,
                style: randomMode ? 'random' : style, wordCount, pov, worldSetting,
                content: generated, createdAt: Date.now(),
                segments,
                plotDigest: continueDigestRef.current.digest,
                digestUpTo: continueDigestRef.current.digestUpTo,
            };
            const res = await continueInteractiveSegment({
                char, story: storyForCtx, api: fanwaiApi,
                playerDecision: decision,
                state: interactiveState,
                railWorldSetting: worldSetting,
                wordRange: defaultWordRange,
                memoryContext: mem,
                customPrefixPrompt: fanwaiPrefixPrompt,
            });
            if (!res.ok || !res.parsed) {
                addToast(res.reason === 'empty' ? '模型这次没返回内容，可能状态不佳，建议稍后再试或换个模型' : '继续失败，请重试', 'error');
                return;
            }
            const p = res.parsed;
            const nextSegs = appendSegment({ content: generated, segments }, p.body, decision).segments;
            setSegments(nextSegs);
            setGenerated(joinStoryContent(generated, nextSegs));
            setPendingChoices(p.choices);
            setInteractiveState(mergeStateChanges(interactiveState, p.stateChanges));
            setInteractiveHistory(prev => [...prev, {
                segmentIndex: nextSegs.length - 1,
                choiceIndex: freeText ? -1 : choiceIndex,
                ...(freeText ? { freeText } : {}),
                at: Date.now(),
            }]);
            setCollected(false);
        } finally {
            setInteractiveGenerating(false);
        }
    };

    // 生成的正文按段落拆分，首行为书名
    const lines = generated ? generated.split('\n') : [];
    const title = lines.find(l => l.trim())?.trim() || '未命名';
    const body = lines.slice(1).join('\n').trim() || generated;
    // 分段视图：有 segments 用它，否则整篇当单段（老数据兼容）。只在文字番外渲染。
    const viewSegments = generatedFormat === 'text' ? getStorySegments({ content: generated, segments }) : [];
    const currentStyle = FANWAI_STYLE_PRESETS.find(p => p.id === style);
    const currentPov = FANWAI_POVS.find(p => p.id === pov);
    const activePrefs = collectEnabledStylePrefs(userProfile);

    return (
        <div className="fixed inset-0 z-[70] flex flex-col bg-white">
            {/* 顶部导航（让位状态栏 / 刘海）；生成中时隐藏，避免与遮罩内返回键位置重叠导致点错 */}
            {!generating && (
                <header className="flex items-center justify-between px-4 pt-1 pb-2 shrink-0 sticky top-0 z-20 bg-white" style={{ paddingTop: 'calc(var(--chrome-top) + 1.25rem)' }}>
                <button
                    onClick={onClose}
                    className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-[#666666] hover:bg-white/70 transition-colors cursor-pointer"
                    aria-label="返回"
                >
                    <span className="text-sm leading-none">←</span>
                    <span>返回</span>
                </button>
                <div className="flex items-center gap-1.5">
                    <h1 className="text-sm font-bold text-[#1F1F1F] tracking-wide">番外</h1>
                    <span className="text-[10px] text-[#9A9A9A] font-medium">Fanwai</span>
                </div>
                <div className="flex items-center gap-1">
                    {generated && (
                        <button
                            type="button"
                            onClick={handleNewOne}
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[#666666] hover:bg-[#F2F2F2] active:scale-95 transition-colors cursor-pointer"
                            title="清空当前结果，保留固定指令与随机池"
                        >
                            新开一篇
                        </button>
                    )}
                    <button
                    type="button"
                    onClick={() => setShowSettingsModal(true)}
                    className="flex items-center justify-center h-8 w-8 rounded-full text-[#666666] hover:bg-[#F2F2F2] active:scale-95 transition-colors cursor-pointer"
                    aria-label="番外设置（专属 API / 预设 / 提示词）"
                    title="番外设置（专属 API / 预设 / 提示词）"
                >
                    <GearSix size={18} />
                    </button>
                </div>
            </header>
            )}

            {/* 内容区 */}
            <div className="flex-1 overflow-y-auto px-4 pb-32">
                {/* 角色卡：为谁而写 */}
                {char && (
                    <div className="flex items-center gap-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E5E5E5] px-3 py-2.5 mb-4">
                        <TokenImg value={char.avatar} alt="" className="h-9 w-9 rounded-full object-cover ring-1 ring-[#E5E5E5]" />
                        <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-[#1F1F1F]">为 {char.name} 写一篇番外</p>
                            <p className="text-[11px] text-[#666666] truncate">设定将结合 ta 的人设、记忆与你们的关系</p>
                        </div>
                        <span className="text-[#D4D4D4] text-base leading-none">✦</span>
                    </div>
                )}

                {/* 生成模式：文字番外 / HTML番外（显式切换，不再靠关键词猜） */}
                <section className="mb-4">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1F1F1F] mb-2">
                        <span className="inline-block h-3 w-0.5 rounded-full bg-[#D4D4D4]" />
                        生成模式
                    </h2>
                    <div className="flex gap-1.5">
                        {GEN_MODE_TABS.map(t => {
                            const active = genMode === t.id;
                            return (
                                <button
                                    key={t.id}
                                    onClick={() => setGenMode(t.id)}
                                    className={`flex-1 rounded-xl px-2 py-2 transition-all cursor-pointer text-left ${
                                        active
                                            ? 'bg-[#1F1F1F] text-white shadow-sm shadow-[#1F1F1F]/20'
                                            : 'bg-white/80 text-[#666666] hover:bg-white border border-[#E5E5E5]'
                                    }`}
                                >
                                    <span className="block text-xs font-bold leading-tight">{t.label}</span>
                                    <span className={`block text-[10px] font-normal mt-0.5 leading-tight ${active ? 'text-white/85' : 'text-[#9A9A9A]'}`}>
                                        {t.desc}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <p className="mt-1.5 text-[10px] text-[#9A9A9A] leading-relaxed">
                        {genMode === 'text'
                            ? '按小说排版输出纯文字，世界设定里的"手机/论坛/状态栏"等词按剧情内容理解，不会生成 HTML'
                            : '生成可交互的 HTML 界面；世界设定提到小手机/论坛/状态栏时套用对应版式，否则由 AI 按指令自由设计'}
                    </p>
                </section>

                {/* 互动模式（新增，与一次性番外并列；不替代原模式） */}
                <section className={`mb-4 rounded-2xl border p-3 transition-colors ${interactiveMode ? 'border-[#4F7CFF]/50 bg-[#F4F7FF]' : 'border-[#E5E5E5] bg-white'}`}>
                    <button
                        type="button"
                        onClick={() => { setInteractiveMode(v => !v); setGenMode('text'); }}
                        className="flex items-center justify-between w-full cursor-pointer"
                    >
                        <span>
                            <span className="block text-xs font-bold text-[#1F1F1F]">🎮 互动番外 <span className="text-[10px] font-normal text-[#4F7CFF]">新模式</span></span>
                            <span className="block text-[10px] text-[#9A9A9A] mt-0.5 leading-relaxed text-left">边写边选：AI 写一段给几个选项，你选方向它接着写，直到你最初设定的结局</span>
                        </span>
                        <span className={`shrink-0 ml-3 relative w-9 h-5 rounded-full transition-colors ${interactiveMode ? 'bg-[#4F7CFF]' : 'bg-[#D4D4D4]'}`}>
                            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${interactiveMode ? 'left-[18px]' : 'left-0.5'}`} />
                        </span>
                    </button>
                    {interactiveMode && (
                        <div className="mt-3 pt-3 border-t border-[#4F7CFF]/20">
                            <p className="text-[11px] text-[#666666] mb-1.5">每段默认字数范围：</p>
                            <div className="flex items-center gap-2">
                                <input type="number" min={100} max={5000} step={50}
                                    value={defaultWordRange.min}
                                    onChange={e => setDefaultWordRange(r => ({ ...r, min: Math.max(100, Number(e.target.value) || 100) }))}
                                    className="w-20 rounded-lg border border-[#E5E5E5] bg-white px-2 py-1.5 text-xs outline-none focus:border-[#4F7CFF]/60" />
                                <span className="text-xs text-[#9A9A9A]">~</span>
                                <input type="number" min={100} max={5000} step={50}
                                    value={defaultWordRange.max}
                                    onChange={e => setDefaultWordRange(r => ({ ...r, max: Math.max(r.min, Number(e.target.value) || r.min) }))}
                                    className="w-20 rounded-lg border border-[#E5E5E5] bg-white px-2 py-1.5 text-xs outline-none focus:border-[#4F7CFF]/60" />
                                <span className="text-xs text-[#9A9A9A]">字（每段可再改）</span>
                            </div>
                        </div>
                    )}
                </section>

                {/* 文风 */}
                <section className="mb-4">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1F1F1F] mb-2">
                        <span className="inline-block h-3 w-0.5 rounded-full bg-[#D4D4D4]" />
                        文风
                    </h2>
                    <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-thin">
                        {FANWAI_STYLE_PRESETS.map(p => {
                            const active = style === p.id;
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => setStyle(p.id)}
                                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                        active
                                            ? 'bg-[#1F1F1F] text-white shadow-sm shadow-[#1F1F1F]/20'
                                            : 'bg-white/80 text-[#666666] hover:bg-white border border-[#E5E5E5]'
                                    }`}
                                >
                                    {p.name}
                                </button>
                            );
                        })}
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#666666] leading-relaxed">
                        {currentStyle?.hint}
                    </p>
                    {worldSetting.trim() && (
                        <p className="mt-1 text-[10px] text-[#9A9A9A]">
                            已贴指令时以指令为准，AI 用足笔力执行；下方预设仅在留空时生效。
                        </p>
                    )}
                    {style === 'custom' && (
                        <textarea
                            value={styleCustomDesc}
                            onChange={e => setStyleCustomDesc(e.target.value)}
                            placeholder="例：日系轻小说风、对白偏多、句式短促带俏皮、参考《xxx》"
                            rows={2}
                            className={`${INPUT_BASE} mt-2 resize-none leading-relaxed`}
                        />
                    )}
                </section>

                {/* 字数 */}
                <section className="mb-4">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1F1F1F] mb-2">
                        <span className="inline-block h-3 w-0.5 rounded-full bg-[#D4D4D4]" />
                        字数
                    </h2>
                    <div className="flex gap-1.5">
                        {FANWAI_WORD_COUNTS.map(n => {
                            const isCustom = n === 0;
                            const active = isCustom ? wordCountIsCustom : (!wordCountIsCustom && wordCountPreset === n);
                            const label = isCustom ? '自定义' : `${n}字`;
                            return (
                                <button
                                    key={n}
                                    onClick={() => {
                                        if (isCustom) {
                                            setWordCountIsCustom(true);
                                        } else {
                                            setWordCountPreset(n);
                                            setWordCountIsCustom(false);
                                        }
                                    }}
                                    className={`flex-1 rounded-xl py-2 text-xs font-bold transition-all cursor-pointer ${
                                        active
                                            ? 'bg-[#1F1F1F] text-white shadow-sm shadow-[#1F1F1F]/20'
                                            : 'bg-white/80 text-[#666666] hover:bg-white border border-[#E5E5E5]'
                                    }`}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                    {wordCountIsCustom && (
                        <div className="mt-2 flex items-center gap-2">
                            <input
                                type="number"
                                min={MIN_CUSTOM_WORDS}
                                max={MAX_CUSTOM_WORDS}
                                step={100}
                                value={customWordCount}
                                onChange={e => {
                                    const v = parseInt(e.target.value, 10);
                                    if (!Number.isNaN(v)) setCustomWordCount(v);
                                }}
                                className={`${INPUT_BASE} w-28 text-center`}
                            />
                            <span className="text-xs text-[#666666]">字（{MIN_CUSTOM_WORDS} ~ {MAX_CUSTOM_WORDS}）</span>
                        </div>
                    )}
                    {detectExplicitQuantity([fixedInstruction.trim(), worldSetting.trim()].filter(Boolean).join('\n')) && (
                        <p className="mt-1.5 text-[10px] text-[#4F7CFF] font-medium">
                            ✏️ 检测到指令有字数/条数要求（如楼层/对话条数），将**以指令为准**，此档位仅作参考
                        </p>
                    )}
                </section>

                {/* 视角（原"第几人称"） */}
                <section className="mb-4">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1F1F1F] mb-2">
                        <span className="inline-block h-3 w-0.5 rounded-full bg-[#D4D4D4]" />
                        视角
                    </h2>
                    <div className="flex gap-1.5">
                        {FANWAI_POVS.map(p => {
                            const active = pov === p.id;
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => setPov(p.id)}
                                    className={`flex-1 rounded-xl px-2 py-2 transition-all cursor-pointer text-left ${
                                        active
                                            ? 'bg-[#1F1F1F] text-white shadow-sm shadow-[#1F1F1F]/20'
                                            : 'bg-white/80 text-[#666666] hover:bg-white border border-[#E5E5E5]'
                                    }`}
                                >
                                    <span className="block text-xs font-bold leading-tight">{p.name}</span>
                                    <span className={`block text-[10px] font-normal mt-0.5 leading-tight ${active ? 'text-white/85' : 'text-[#9A9A9A]'}`}>
                                        {p.desc}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* 番外指令：固定指令 + 每次更改的指令 + 随机池 */}
                <section className="mb-4">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1F1F1F] mb-2">
                        <span className="inline-block h-3 w-0.5 rounded-full bg-[#D4D4D4]" />
                        番外指令
                    </h2>

                    {/* 固定指令：两种模式都必进，不会被覆盖/抽走 */}
                    <div className="mb-3">
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-bold text-[#4F7CFF]">📌 固定指令</label>
                            <span className="text-[10px] text-[#9A9A9A]">每次都带入，不会被覆盖</span>
                        </div>
                        <textarea
                            value={fixedInstruction}
                            onChange={e => setFixedInstruction(e.target.value)}
                            placeholder="写每次都必须遵守的设定，例如人物关系、称呼、文风基调……"
                            rows={2}
                            className={`${INPUT_BASE} resize-none leading-relaxed`}
                        />
                    </div>

                    {/* 每次更改的指令：按指令写时生效，可一键存进随机池 */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-bold text-[#1F1F1F]">✎ 每次更改的指令</label>
                            <button
                                type="button"
                                onClick={handleSaveToPool}
                                className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-[#9A6A2F] bg-[#FBF3E6] hover:bg-[#F6E7CE] active:scale-95 transition-colors cursor-pointer"
                                title="把本次实际用到的指令存进随机池，下次随机可抽到"
                            >
                                <Star size={11} weight="fill" />存进随机池
                            </button>
                        </div>
                        <textarea
                            value={worldSetting}
                            onChange={e => setWorldSetting(e.target.value)}
                            placeholder="按指令写时贴在这里，AI 忠实执行；留空则自由发挥"
                            rows={4}
                            className={`${INPUT_BASE} resize-none leading-relaxed`}
                        />
                        <p className="mt-1 text-[10px] text-[#9A9A9A]">按指令写时生效；觉得好玩可点右上「存进随机池」</p>
                    </div>

                    {/* 随机池：管理收藏的指令 + 随机模式下选来源 */}
                    <div className="mt-3 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2.5">
                        <button
                            type="button"
                            onClick={() => setShowPoolPanel(v => !v)}
                            className="flex items-center justify-between w-full text-left cursor-pointer"
                        >
                            <span className="text-[11px] font-bold text-[#666666]">
                                🎲 随机池 <span className="font-normal text-[#9A9A9A]">({promptPool.length} 条)</span>
                            </span>
                            <span className="text-[10px] text-[#9A9A9A]">{showPoolPanel ? '收起' : '展开'}</span>
                        </button>
                        {randomMode && (
                            <div className="mt-2 flex gap-1.5">
                                {([
                                    { id: 'pool', label: '从随机池抽一条' },
                                    { id: 'free', label: '无中生有' },
                                ] as const).map(opt => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => setRandomPoolMode(opt.id)}
                                        className={`flex-1 rounded-lg py-1.5 text-[10px] font-bold transition-all cursor-pointer ${
                                            randomPoolMode === opt.id
                                                ? 'bg-[#1F1F1F] text-white'
                                                : 'bg-white text-[#666666] border border-[#E5E5E5]'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        )}
                        {randomMode && randomPoolMode === 'pool' && (
                            <div className="mt-2 flex items-center gap-2 text-[10px] text-[#666666]">
                                <span className="flex-1 truncate">本次抽到：{poolPicked ? `「${poolPicked}」` : '（点生成时抽）'}</span>
                                <button
                                    type="button"
                                    onClick={handleRerollPoolPick}
                                    className="shrink-0 rounded-full px-2 py-0.5 bg-white border border-[#E5E5E5] cursor-pointer hover:bg-[#F2F2F2]"
                                >换一条</button>
                            </div>
                        )}
                        {showPoolPanel && (
                            <div className="mt-2 space-y-1">
                                {promptPool.length === 0 ? (
                                    <p className="text-[10px] text-[#9A9A9A]">还没有存指令。写一条好玩的，点「存进随机池」就能攒起来~</p>
                                ) : promptPool.map(item => (
                                    <div key={item} className="flex items-start gap-1.5 rounded-lg bg-white border border-[#E5E5E5] px-2 py-1.5">
                                        <span className="flex-1 text-[10px] text-[#444444] leading-relaxed break-words">{item}</span>
                                        <button
                                            type="button"
                                            onClick={() => { setWorldSetting(item); addToast('已填入「每次更改的指令」', 'info'); }}
                                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-[#4F7CFF] hover:bg-[#EEF3FF] cursor-pointer"
                                            title="填入每次更改的指令"
                                        >填入</button>
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveFromPool(item)}
                                            className="shrink-0 rounded p-0.5 text-[#9A9A9A] hover:text-red-500 cursor-pointer"
                                            aria-label="删除这条指令"
                                        ><Trash size={11} /></button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* 格式提示只属于 HTML 模式：命中内置版式给出提示；文字模式一律不显示（强制纯文字） */}
                    {genMode === 'html' && (
                        (() => {
                            const combined = [fixedInstruction.trim(), worldSetting.trim()].filter(Boolean).join('\n');
                            const builtin = detectBuiltinHtmlType(combined);
                            return (
                                <p className="mt-1.5 text-[10px] text-[#4F7CFF] font-medium">
                                    {builtin
                                        ? `📱 指令命中【${HTML_TYPE_LABELS[builtin]}】版式，将按该模板生成`
                                        : '✨ 未指定具体版式，将按指令由 AI 自由生成 HTML 界面'}
                                </p>
                            );
                        })()
                    )}
                </section>

                {/* 语言规则（只读展示）：禁词表硬性；「比起这样说」以 char 知道的喜好（建议）注入 */}
                <details className="mb-4 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2.5">
                    <summary className="flex items-center gap-1.5 list-none cursor-pointer text-[11px] font-bold text-[#666666]">
                        <span className="text-[#4F7CFF]">🛡</span>
                        已自动带入：禁词表 {FANWAI_BAN_WORDS.length} 条 · 比起这样说 {activePrefs.length} 条（建议）
                        <span className="ml-auto text-[10px] font-normal text-[#9A9A9A]">展开看</span>
                    </summary>
                    <div className="mt-2 space-y-2 text-[10.5px] leading-relaxed text-[#8A8A8A]">
                        <div>
                            <p className="mb-1 font-bold text-[#666666]">禁词表（陈词滥调，一字都不许出现）</p>
                            <p>{FANWAI_BAN_WORDS.join('、')}</p>
                        </div>
                        {activePrefs.length > 0 && (
                            <div>
                                <p className="mb-1 font-bold text-[#666666]">比起这样说（作为 ta 知道的你的喜好，建议参考）</p>
                                {activePrefs.map(p => (
                                    <p key={p.id}>比起「{p.avoid}」，更喜欢{p.prefer}</p>
                                ))}
                            </div>
                        )}
                        <p className="text-[#9A9A9A]">在「档案 → 表达偏好」里增删，生成与续写都会跟着变。</p>
                    </div>
                </details>
            </div>

            {/* 底部操作（生成前：随机入口小字 + 生成按钮，让位 home 条） */}
            {!generated && (
                <div className="fixed inset-x-0 z-10 px-4 pt-3 bg-gradient-to-t from-white via-white/90 to-transparent" style={{ bottom: 0, paddingBottom: 'max(1.5rem, calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.5rem))' }}>
                    <button
                        onClick={() => setRandomMode(v => !v)}
                        disabled={generating}
                        className="w-full mb-2 text-[11px] text-[#9A9A9A] hover:text-[#1F1F1F] transition-colors cursor-pointer"
                    >
                        {randomMode ? '✦ 自定义番外：按你选的文风 / 字数 / 视角生成' : '✦ 随机生成：字数、风格、视角全由 AI 决定'}
                    </button>
                    <button
                        onClick={() => void (interactiveMode ? handleInteractiveStart() : handleGenerate())}
                        disabled={generating || interactiveGenerating}
                        className="w-full rounded-2xl py-3 text-sm font-bold text-white bg-[#1F1F1F] shadow-md shadow-[#1F1F1F]/20 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                    >
                        {generating || interactiveGenerating ? (
                            <span className="flex items-center justify-center gap-2">
                                <span className="h-3.5 w-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                                正在为 ta 编织故事…
                            </span>
                        ) : (
                            <span className="flex items-center justify-center gap-1.5">
                                {interactiveMode ? '开始互动番外' : randomMode ? '来一篇随机的番外' : '开始写这篇番外'}
                                <span className="text-xs opacity-90">{interactiveMode ? '🎮' : '✎'}</span>
                            </span>
                        )}
                    </button>
                </div>
            )}

            {/* 生成中遮罩 */}
            {generating && (
                <div className="fixed inset-0 z-[80] bg-white/85 backdrop-blur-sm">
                    {/* 左上角「后台生成」：关掉这页但生成继续跑，好了点全局提示回来读（z 高于中央进度区） */}
                    <button
                        onClick={onClose}
                        className="absolute left-4 z-[90] flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-[#666666] hover:bg-white/70 transition-colors cursor-pointer"
                        style={{ top: 'calc(var(--chrome-top) + 1.25rem)' }}
                        aria-label="后台生成"
                    >
                        <span className="text-sm leading-none">←</span>
                        <span>后台生成</span>
                    </button>
                    {/* 中央进度区（inset-0 会盖住先渲染的兄弟，故返回键须 z 更高） */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6">
                        <div className="relative h-14 w-14">
                            <div className="absolute inset-0 rounded-full border-2 border-[#E5E5E5]" />
                            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#1F1F1F] animate-spin" />
                            <span className="absolute inset-0 flex items-center justify-center text-xl text-[#1F1F1F]">✎</span>
                        </div>
                        <p className="text-xs font-semibold text-[#666666]">{continuing ? '正在为 ta 续写故事…' : '正在为 ta 编织故事…'}</p>
                        <p className="text-[10px] text-[#9A9A9A] text-center">可以先去别的页面，写好后点顶部提示回来读</p>
                    </div>
                </div>
            )}

            {/* 生成结果预览（书籍排版） */}
            {generated && (
                <div className="fixed inset-0 z-[75] flex flex-col bg-white overflow-hidden">
                    <header className="flex items-center justify-between px-4 shrink-0 sticky top-0 z-20 bg-[#1F1F1F]" style={{ paddingTop: 'calc(var(--chrome-top) / 2)', minHeight: 'calc(var(--chrome-top) / 2 + 4rem)' }}>
                        <div className="w-14 flex justify-start">
                            <button
                                onClick={() => setGenerated('')}
                                aria-label="返回调整"
                                className="p-2 rounded-full text-white hover:bg-white/10 active:scale-90 transition-transform cursor-pointer"
                            >
                                <span className="text-base leading-none">&lt;</span>
                            </button>
                        </div>
                        <div className="text-base font-bold text-white tracking-wide">番外</div>
                        <div className="w-14 flex justify-end" />
                    </header>
                    <div className="flex-1 overflow-y-auto px-4 pb-28">
                        {generatedFormat === 'html' ? (
                            (() => {
                                const isCustom = generatedHtmlType === 'custom';
                                // custom 且指令给了具体 height 时按指令高度预览；否则 flex 撑满
                                const customSize = isCustom ? extractHtmlSize(worldSetting) : undefined;
                                const customH = customSize?.height;
                                return (
                                    <div className="mx-auto max-w-md" style={customH ? { height: customH, display: 'flex', flexDirection: 'column' } : { height: '100%', display: 'flex', flexDirection: 'column' }}>
                                        {/* HTML 番外：沙盒 iframe 预览。内置模板禁脚本；custom 放开脚本支持交互 */}
                                        <iframe
                                            title={`${generatedHtmlType || 'custom'} 番外预览`}
                                            srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#F5F7FB;font-family:-apple-system,'PingFang SC',sans-serif;}*{box-sizing:border-box}body{min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:0;}</style></head><body>${generated}</body></html>`}
                                            sandbox={isCustom ? 'allow-same-origin allow-scripts' : 'allow-same-origin'}
                                            style={{ width: '100%', flex: 1, border: '1px solid #E5E5E5', borderRadius: 16, background: '#fff', display: 'block' }}
                                        />
                                    </div>
                                );
                            })()
                        ) : (
                            <div className="mx-auto max-w-md rounded-2xl bg-white shadow-[0_6px_32px_rgba(0,0,0,0.06)] border border-[#E5E5E5] p-5">
                                {/* 书名 */}
                                <h2 className="text-center font-serif text-base font-bold text-[#1F1F1F] leading-relaxed">
                                    {title}
                                </h2>
                                <div className="mx-auto mt-2 h-px w-10 bg-gradient-to-r from-transparent via-[#9A9A9A] to-transparent" />
                                <p className="mt-2 text-[10px] text-[#9A9A9A]">
                                    {(genCharRef.current || char)?.name} · {currentStyle?.name} · 约{wordCount}字 · {currentPov?.name}
                                </p>
                                {/* 正文：按生成轮次分段，段间虚线；每段可单独重来 */}
                                <article className="mt-4 whitespace-pre-wrap text-[13px] leading-[1.85] text-[#1F1F1F] font-light">
                                    {viewSegments.length > 0 ? viewSegments.map((seg, i) => (
                                        <div key={i}>
                                            {i > 0 && (
                                                <div className="my-4 flex items-center gap-2" aria-hidden="true">
                                                    <div className="h-px flex-1 border-t border-dashed border-[#C9C9C9]" />
                                                    <span className="text-[10px] text-[#B5B5B5]">续</span>
                                                    <div className="h-px flex-1 border-t border-dashed border-[#C9C9C9]" />
                                                </div>
                                            )}
                                            <div>{seg.text}</div>
                                            {!interactiveMode && (
                                                <button
                                                    onClick={() => { setRerollIndex(i); setRerollFeedback(''); setRerollMode('only'); }}
                                                    disabled={rerolling || continuing}
                                                    className="mt-2 inline-flex items-center gap-1 rounded-full border border-[#E5E5E5] bg-white px-2.5 py-1 text-[10px] text-[#8A8A8A] active:scale-95 disabled:opacity-40 cursor-pointer"
                                                >
                                                    ↻ 重写这段
                                                </button>
                                            )}
                                        </div>
                                    )) : body}
                                </article>

                                {/* 互动模式：状态面板 + 决策卡（取代普通续写入口） */}
                                {interactiveMode && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setShowStatePanel(true)}
                                            className="mt-4 w-full flex items-center justify-between rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-2 text-[11px] text-[#666666] cursor-pointer"
                                        >
                                            <span>📊 故事状态（{interactiveState.length} 项）· 点此编辑 / 添加 / 锁定</span>
                                            <span className="text-[#9A9A9A]">›</span>
                                        </button>
                                        {interactiveState.length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                                {interactiveState.map(f => (
                                                    <span key={f.key} className={`rounded-full px-2 py-0.5 text-[10px] ${f.locked ? 'bg-[#FCEBEB] text-[#A32D2D]' : 'bg-[#F1EFE8] text-[#666666]'}`}>
                                                        {f.key}: {f.value}{f.locked ? ' 🔒' : ''}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        {generated && (
                                            <div className="mt-4 rounded-xl border border-[#4F7CFF]/30 bg-[#F4F7FF] p-3">
                                                <p className="text-[11px] font-bold text-[#4F7CFF] mb-2">
                                                    {interactiveGenerating ? '生成中…' : '接下来，你决定怎么走：'}
                                                </p>
                                                <div className="flex flex-col gap-1.5">
                                                    {pendingChoices.map((c, i) => (
                                                        <button key={i} type="button"
                                                            onClick={() => void handleInteractiveChoice(i)}
                                                            disabled={interactiveGenerating}
                                                            className="rounded-lg border border-[#B5D4F4] bg-white px-3 py-2 text-left text-[12px] text-[#333333] hover:border-[#4F7CFF] active:scale-[0.99] disabled:opacity-50 cursor-pointer transition-all"
                                                        >
                                                            {String.fromCharCode(65 + i)}. {c.label}
                                                        </button>
                                                    ))}
                                                </div>
                                                <InteractiveFreeInput onSend={(txt) => void handleInteractiveChoice(-1, txt)} disabled={interactiveGenerating} />
                                            </div>
                                        )}
                                    </>
                                )}
                                {!interactiveMode && (
                                    <button
                                        onClick={() => setShowContinueModal(true)}
                                        disabled={continuing}
                                        className="mt-5 w-full py-2.5 rounded-xl border border-dashed border-[#4F7CFF]/40 bg-[#F4F7FF] text-[12px] text-[#4F7CFF] font-medium active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {continuing ? '✍️ 续写中…' : '✍️ 续写'}
                                    </button>
                                )}
                            </div>
                        )}

                        {/* 取材回执：本次生成实际读到了哪几条记忆，可换一批重写 */}
                        <div className="mx-auto mt-4 max-w-md rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-3">
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-bold text-[#666666]">本次取材</span>
                                <span className="min-w-0 flex-1 truncate text-[10px] text-[#9A9A9A]">
                                    {memoryStatus === 'ok' ? `记忆宫殿 ${memorySources.length} 条` :
                                        memoryStatus === 'empty' ? '没有召回到相关记忆' :
                                            memoryStatus === 'skipped' ? `未启用：${memoryReason}` :
                                                memoryStatus === 'error' ? `召回失败：${memoryReason}` : '等待生成'}
                                </span>
                                {!interactiveMode && (
                                    <button
                                        onClick={() => void handleGenerate(`换一批取材：${generated.slice(0, 40)}`)}
                                        disabled={generating || continuing}
                                        className="shrink-0 rounded-full border border-[#E5E5E5] bg-white px-2.5 py-1 text-[10px] font-bold text-[#666666] active:scale-95 disabled:opacity-40"
                                    >换一批重写</button>
                                )}
                            </div>
                            {memorySources.length > 0 && (
                                <details className="mt-2">
                                    <summary className="cursor-pointer text-[10px] text-[#9A9A9A]">展开看用了哪几条</summary>
                                    <ul className="mt-2 space-y-1">
                                        {memorySources.map(s => (
                                            <li key={s.id} className="text-[10.5px] leading-relaxed text-[#8A8A8A]">· {s.text}</li>
                                        ))}
                                    </ul>
                                </details>
                            )}
                        </div>
                    </div>
                    {/* 预览区底部：收藏（让位 home 条） */}
                    <div className="fixed inset-x-0 z-10 px-4 pt-3 bg-gradient-to-t from-white via-white/90 to-transparent" style={{ bottom: 0, paddingBottom: 'max(1.5rem, calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.5rem))' }}>
                        <button
                            onClick={handleCollect}
                            disabled={collected}
                            className={`w-full rounded-2xl py-3 text-sm font-bold text-white transition-all active:scale-[0.98] cursor-pointer disabled:cursor-default ${
                                collected
                                    ? 'bg-[#34C77B] shadow-sm'
                                    : 'bg-[#1F1F1F] shadow-md shadow-[#1F1F1F]/20'
                            }`}
                        >
                            {collected ? '已收藏到拾光 ✓' : '收藏到拾光'}
                        </button>
                    </div>
                </div>
            )}

            {/* 续写弹框：续写走向（可选）+ 开始/取消 */}
            {showContinueModal && (
                <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/40 backdrop-blur-sm px-6" onClick={() => setShowContinueModal(false)}>
                    <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E5E5E5] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.25)] animate-slide-up" onClick={e => e.stopPropagation()}>
                        <h3 className="font-bold text-[#1F1F1F] flex items-center gap-2">
                            <span className="text-[#4F7CFF]">✍️</span> 续写番外
                        </h3>
                        <p className="text-xs text-[#9A9A9A] mt-1">AI 会接着正文末尾继续写，保持人物与文风。可填续写走向（可选）：</p>
                        <textarea
                            value={continueDirection}
                            onChange={e => setContinueDirection(e.target.value)}
                            placeholder="例：他们后来一起去旅行…（留空则自然接续前文；可粘贴整段续写要求，不限字数）"
                            className="mt-3 w-full h-40 rounded-xl border border-[#E5E5E5] bg-[#FAFBFF] p-3 text-[13px] text-[#1F1F1F] resize-none outline-none focus:border-[#4F7CFF]/60"
                        />
                        <div className="mt-3 flex gap-2">
                            <button onClick={() => setShowContinueModal(false)} className="flex-1 rounded-xl bg-white border border-[#E5E5E5] py-2.5 text-xs font-bold text-[#666666] active:scale-[0.98] transition-transform cursor-pointer">
                                取消
                            </button>
                            <button onClick={handleContinue} className="flex-1 rounded-xl bg-gradient-to-r from-[#4F7CFF] to-[#6C8CFF] py-2.5 text-xs font-bold text-white shadow-md shadow-[#4F7CFF]/30 active:scale-[0.98] transition-transform cursor-pointer">
                                开始续写
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* reroll 弹框：哪里不对（可选）+ 两种模式切换 */}
            {rerollIndex !== null && (
                <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/40 backdrop-blur-sm px-6" onClick={() => setRerollIndex(null)}>
                    <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E5E5E5] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.25)] animate-slide-up" onClick={e => e.stopPropagation()}>
                        <h3 className="font-bold text-[#1F1F1F] flex items-center gap-2">
                            <span className="text-[#4F7CFF]">↻</span> 重写第 {rerollIndex + 1} 段
                        </h3>
                        <p className="text-xs text-[#9A9A9A] mt-1">这段哪里不满意？写出来 AI 会针对性改（也可以留空）：</p>
                        <textarea
                            value={rerollFeedback}
                            onChange={e => setRerollFeedback(e.target.value)}
                            placeholder="例：这里两人突然和好了，太生硬；多写一点沉默和欲言又止…"
                            className="mt-3 w-full h-28 rounded-xl border border-[#E5E5E5] bg-[#FAFBFF] p-3 text-[13px] text-[#1F1F1F] resize-none outline-none focus:border-[#4F7CFF]/60"
                        />
                        <div className="mt-3">
                            <p className="text-[11px] text-[#8A8A8A] mb-1.5">重写范围：</p>
                            <div className="flex flex-col gap-1.5">
                                <button
                                    onClick={() => setRerollMode('only')}
                                    className={`rounded-xl border px-3 py-2 text-left text-[12px] cursor-pointer transition-colors ${rerollMode === 'only' ? 'border-[#4F7CFF] bg-[#F4F7FF] text-[#4F7CFF]' : 'border-[#E5E5E5] bg-white text-[#666666]'}`}
                                >
                                    只重写这一段 <span className="text-[10px] opacity-70">· 后面的内容保留</span>
                                </button>
                                <button
                                    onClick={() => setRerollMode('through')}
                                    className={`rounded-xl border px-3 py-2 text-left text-[12px] cursor-pointer transition-colors ${rerollMode === 'through' ? 'border-[#4F7CFF] bg-[#F4F7FF] text-[#4F7CFF]' : 'border-[#E5E5E5] bg-white text-[#666666]'}`}
                                >
                                    从这里起全部重写 <span className="text-[10px] opacity-70">· 后面各段也按原走向重生成</span>
                                </button>
                            </div>
                        </div>
                        <div className="mt-4 flex gap-2">
                            <button onClick={() => setRerollIndex(null)} className="flex-1 rounded-xl bg-white border border-[#E5E5E5] py-2.5 text-xs font-bold text-[#666666] active:scale-[0.98] transition-transform cursor-pointer">
                                取消
                            </button>
                            <button onClick={() => void handleReroll()} disabled={rerolling} className="flex-1 rounded-xl bg-gradient-to-r from-[#4F7CFF] to-[#6C8CFF] py-2.5 text-xs font-bold text-white shadow-md shadow-[#4F7CFF]/30 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                                {rerolling ? '重写中…' : '开始重写'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 状态面板弹框：编辑/添加/锁定状态字段 */}
            {showStatePanel && (
                <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/40 backdrop-blur-sm px-6" onClick={() => setShowStatePanel(false)}>
                    <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E5E5E5] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.25)] animate-slide-up max-h-[80vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <h3 className="font-bold text-[#1F1F1F] flex items-center gap-2">
                            <span className="text-[#4F7CFF]">📊</span> 故事状态
                        </h3>
                        <p className="text-xs text-[#9A9A9A] mt-1">改过或锁定的字段，AI 后续只能读、不能改——你说了算。</p>
                        <div className="mt-3 flex flex-col gap-2">
                            {interactiveState.map((f, i) => (
                                <div key={i} className="flex items-center gap-2 rounded-xl border border-[#E5E5E5] p-2">
                                    <input value={f.key} onChange={e => setInteractiveState(prev => prev.map((x, j) => j === i ? { ...x, key: e.target.value } : x))}
                                        placeholder="字段名" className="w-20 shrink-0 rounded-lg border border-[#E5E5E5] px-2 py-1 text-xs outline-none focus:border-[#4F7CFF]/60" />
                                    <input value={f.value} onChange={e => setInteractiveState(prev => prev.map((x, j) => j === i ? { ...x, value: e.target.value, locked: true } : x))}
                                        placeholder="值" className="flex-1 min-w-0 rounded-lg border border-[#E5E5E5] px-2 py-1 text-xs outline-none focus:border-[#4F7CFF]/60" />
                                    <button type="button" onClick={() => setInteractiveState(prev => prev.map((x, j) => j === i ? { ...x, locked: !x.locked } : x))}
                                        title={f.locked ? '已锁定，点此解锁' : '锁定（AI 不可改）'}
                                        className={`shrink-0 rounded-lg px-2 py-1 text-[10px] cursor-pointer ${f.locked ? 'bg-[#FCEBEB] text-[#A32D2D]' : 'bg-[#F1EFE8] text-[#888888]'}`}>
                                        {f.locked ? '🔒' : '🔓'}
                                    </button>
                                    <button type="button" onClick={() => setInteractiveState(prev => prev.filter((_, j) => j !== i))}
                                        className="shrink-0 text-[#B5B5B5] hover:text-[#E24B4A] cursor-pointer text-sm">×</button>
                                </div>
                            ))}
                        </div>
                        <button type="button" onClick={() => setInteractiveState(prev => [...prev, { key: '新字段', value: '', locked: true }])}
                            className="mt-2 w-full rounded-xl border border-dashed border-[#4F7CFF]/40 bg-[#F4F7FF] py-2 text-xs text-[#4F7CFF] cursor-pointer">
                            + 添加字段
                        </button>
                        <button onClick={() => setShowStatePanel(false)}
                            className="mt-4 w-full rounded-xl bg-[#1F1F1F] py-2.5 text-xs font-bold text-white cursor-pointer">
                            完成
                        </button>
                    </div>
                </div>
            )}

            {/* 番外高级设置弹窗（专属 API / 预设 / 前置提示词） */}
            {showSettingsModal && (
                <FanwaiSettingsModal onClose={() => setShowSettingsModal(false)} toast={addToast} />
            )}
        </div>
    );
}

/** 互动模式：自由输入（不选选项，自己写下一步）。 */
function InteractiveFreeInput({ onSend, disabled }: { onSend: (text: string) => void; disabled?: boolean }) {
    const [text, setText] = useState('');
    return (
        <div className="mt-2 flex gap-1.5">
            <input
                value={text}
                onChange={e => setText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && text.trim() && !disabled) { onSend(text); setText(''); } }}
                placeholder="或自己写一句：你想让角色怎么做…"
                disabled={disabled}
                className="flex-1 min-w-0 rounded-lg border border-[#E5E5E5] bg-white px-2.5 py-2 text-[12px] outline-none focus:border-[#4F7CFF]/60 disabled:opacity-50"
            />
            <button type="button" onClick={() => { if (text.trim()) { onSend(text); setText(''); } }} disabled={disabled || !text.trim()}
                className="shrink-0 rounded-lg bg-[#4F7CFF] px-3 text-xs font-bold text-white disabled:opacity-40 cursor-pointer">
                发送
            </button>
        </div>
    );
}
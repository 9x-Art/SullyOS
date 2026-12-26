import React, { useRef, useState, useEffect } from 'react';
import { ShareNetwork, Trash, Plus, Smiley, PaperPlaneTilt, Money, BookOpenText, GearSix, Image, Lock, ArrowsClockwise, ChatCircleDots, CalendarBlank, ForkKnife, Coffee, Code, Brain, PencilSimple, PencilSimpleLine, BellSimpleRinging, Sparkle, CaretDown, FadersHorizontal, LinkSimple, MagicWand, Eye, Briefcase, UsersThree, EnvelopeSimple, FilmScript, Feather, Microphone } from '@phosphor-icons/react';
import { createPortal } from 'react-dom';
import { MOOD_STAMPS, getMoodStamp, setMoodStamp, clearMoodStamp } from '../../utils/moodStamp';
import type { MoodStampDef } from '../../utils/moodStamp';
import { CharacterProfile, ChatTheme, EmojiCategory, Emoji, APIConfig, CustomSticker } from '../../types';
import TokenImg from '../os/TokenImg';
import { PRESET_THEMES } from './ChatConstants';
import { TEXT_FILE_ACCEPT } from '../../utils/file';
import { AcnhActionTile } from '../os/acnhIcons';
import { isIOSStandaloneWebApp } from '../../utils/iosStandalone';
import { isToyCharEnabled } from '../../utils/toySettings';
import { disableCredentialAutofill } from '../../utils/credentialAutofill';
import ChatVoiceInput from './ChatVoiceInput';
const EMOJI_PAGE_SIZE = 40;

interface ChatInputAreaProps {
    input: string;
    setInput: (v: string) => void;
    showGroupSend?: boolean;
    onGroupSend?: (text: string, charIds: string[], autoReply?: boolean) => Promise<void> | void;
    setShowGroupSend?: React.Dispatch<React.SetStateAction<boolean>>;
    isTyping: boolean;
    selectionMode: boolean;
    showPanel: 'none' | 'actions' | 'emojis' | 'chars' | 'voice';
    setShowPanel: (v: 'none' | 'actions' | 'emojis' | 'chars' | 'voice') => void;
    /** 私聊语音条：提供这些 props 才显示麦克风入口（群聊不传自动隐藏） */
    voiceConfig?: APIConfig;
    onToggleVoice?: () => void;
    onSendVoice?: (text: string, recording?: Blob) => Promise<void>;
    onSend: () => void;
    
    onDeleteSelected: () => void;
    onForwardSelected?: () => void;
    onSaveConversationToCollection?: () => void;
    selectedCount: number;
    emojis: Emoji[];
    /** 全量表情库，用于输入联想推荐跨分类匹配。不传则退化为只匹配当前分类。 */
    allEmojis?: Emoji[];
    /** DIY 贴纸（当前角色可见：专属+通用）。提供时在表情面板显示「贴纸」tab。 */
    customStickers?: CustomSticker[];
    /** @ 候选弹层的可 @ 对象（群聊传 群成员+所有角色；不传则关闭该功能） */
    mentionCandidates?: { id: string; name: string; avatar?: string }[];
    /** 以下会话切换/主题 props 仅私聊使用；群聊等复用方不传（'chars' 面板不会被打开） */
    characters?: CharacterProfile[];
    activeCharacterId?: string;
    onCharSelect?: (id: string) => void;
    /** 每个角色的未读消息数，用于在「切换会话」头像上显示红点 */
    unreadMessages?: Record<string, number>;
    customThemes?: ChatTheme[];
    onUpdateTheme?: (id: string) => void;
    onRemoveTheme?: (id: string) => void;
    activeThemeId?: string;
    /** 提供时整体替换内置 actions 双页网格——群聊传自己的功能格。不传 = 原行为 */
    actionsContent?: React.ReactNode;
    onPanelAction: (type: string, payload?: any) => void;
    onImageSelect: (file: File) => void;
    onFileSelect?: (file: File) => void;
    isSummarizing: boolean;
    // Categories Support
    categories?: EmojiCategory[];
    activeCategory?: string;
    // Reroll Support
    onReroll: (rerollNote?: string) => void;
    canReroll: boolean;
    // 角色代发：以 char 本人身份手动发一条 assistant 消息。群聊（GroupChat）不传，按钮自动隐藏
    onGhostSend?: (text: string) => void;
    // Proactive messaging
    isProactiveActive?: boolean;
    // 麦当劳 MCP
    mcdConfigured?: boolean;   // 设置里 token 已填且启用
    mcdActivated?: boolean;    // 当前会话已发"麦请求"
    // 瑞幸 MCP
    luckinConfigured?: boolean;
    luckinActivated?: boolean;
    // HTML 模块模式
    htmlModeEnabled?: boolean;
    // 思考过程展示（会话级）
    showThinkingChain?: boolean;
    // Input style
    inputStyle?: 'default' | 'rounded' | 'flat' | 'wechat' | 'ios' | 'telegram' | 'discord' | 'pixel';
    sendButtonStyle?: 'circle' | 'pill' | 'minimal';
    chromeStyle?: 'soft' | 'flat' | 'floating' | 'pixel';
    /** 动森彩蛋模式：输入栏换成木质草绿圆角。 */
    acnh?: boolean;
    /** 私聊「线下模式」开关（角色 offlineConfig.enabled），用于显示入口激活点与输入框模式切换 */
    offlineEnabled?: boolean;
    /** 线下旁白模式：用户以「旁白」形式发送（描写动作/环境），走独立落库标记 */
    onSendNarration?: (text: string) => void;
}

const ChatInputArea: React.FC<ChatInputAreaProps> = ({
    input, setInput, isTyping, selectionMode,
    showPanel, setShowPanel, onSend, onDeleteSelected, onForwardSelected, onSaveConversationToCollection, selectedCount,
    emojis, allEmojis, customStickers = [], characters = [], activeCharacterId = '', onCharSelect = () => {},
    mentionCandidates,
    unreadMessages = {},
    onGroupSend = async () => {},

    customThemes = [], onUpdateTheme = () => {}, onRemoveTheme = () => {}, activeThemeId = '',
    actionsContent,
    showGroupSend = false,
setShowGroupSend = () => {},
    onPanelAction, onImageSelect,onFileSelect, isSummarizing,
    categories = [], activeCategory = 'default',
    onReroll, canReroll, onGhostSend,
    isProactiveActive,
    mcdConfigured = false,
    mcdActivated = false,
    luckinConfigured = false,
    luckinActivated = false,
    htmlModeEnabled = false,
    showThinkingChain = false,
    inputStyle = 'default',
    sendButtonStyle = 'circle',
    chromeStyle = 'soft',
    acnh = false,
    offlineEnabled = false,
    onSendNarration,
    voiceConfig,
    onToggleVoice,
    onSendVoice,
}) => {
    // 共振：当前角色是否被授权（"+" 面板里决定是否显示手动入口）
    const activeCharForToy = characters.find(c => c.id === activeCharacterId);
    const toyEnabledForChar = isToyCharEnabled(activeCharForToy?.toyConfig);

    const chatImageInputRef = useRef<HTMLInputElement>(null);
    const chatFileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [actionsPage, setActionsPage] = useState<0 | 1 | 2>(0);
    // 气泡样式面板：搜索 + 两步确认删除（防止 hover 小 × 误删）
    const [bubbleSearch, setBubbleSearch] = useState('');
    // 带说明重Roll弹层
    const [rerollModalOpen, setRerollModalOpen] = useState(false);
    // 线下模式：用户输入模式（台词 = 说出口；旁白 = 描写动作/环境）。离线开关开启时生效。
    const [offlineInputMode, setOfflineInputMode] = useState<'dialogue' | 'narration'>('dialogue');
    const [rerollNoteText, setRerollNoteText] = useState('');
    // 角色代发弹层
    const [ghostModalOpen, setGhostModalOpen] = useState(false);
    const [ghostText, setGhostText] = useState('');
    // 情绪印章：点 user 消息的头像弹出印章盒（Portal 到 body，不被输入框裁剪；当天有效）
    const [showStampBox, setShowStampBox] = useState(false);
    const [activeStamp, setActiveStamp] = useState<MoodStampDef | null>(() => getMoodStamp());
    const [stampPulse, setStampPulse] = useState(0);
    useEffect(() => {
        const onToggle = () => {
            setActiveStamp(getMoodStamp());
            setShowStampBox(v => !v);
        };
        window.addEventListener('mood-stamp-toggle', onToggle);
        return () => window.removeEventListener('mood-stamp-toggle', onToggle);
    }, []);
    const pickStamp = (def: MoodStampDef) => {
        if (activeStamp?.id === def.id) {
            clearMoodStamp();
            setActiveStamp(null);
        } else {
            setMoodStamp(def.id);
            setActiveStamp(def);
            setStampPulse(p => p + 1); // 触发"吧唧"盖章动画
        }
    };
    // 会话面板的主要用途仍是切换聊天；气泡选择作为次级工具默认收起。
    const [isBubbleSectionOpen, setIsBubbleSectionOpen] = useState(false);
    const [pendingDeleteThemeId, setPendingDeleteThemeId] = useState<string | null>(null);
    const [emojiSelectionMode, setEmojiSelectionMode] = useState(false);
    const [selectedEmojis, setSelectedEmojis] = useState<Emoji[]>([]);
    /** 表情面板内 tab：内置表情 / DIY 贴纸 */
    const [emojiTab, setEmojiTab] = useState<'emoji' | 'sticker'>('emoji');
    // 分组太多时横向拖不动：提供「展开全部分组」网格总览
    const [showCategoryOverview, setShowCategoryOverview] = useState(false);
    // 手动分页避免旧版/第三方 WebView 不触发 IntersectionObserver，永远卡在「加载中」。
    const [emojiPage, setEmojiPage] = useState(0);
    const emojiPageCount = Math.max(1, Math.ceil(emojis.length / EMOJI_PAGE_SIZE));
    const emojiPageStart = emojiPage * EMOJI_PAGE_SIZE;
    const visibleEmojis = emojis.slice(emojiPageStart, emojiPageStart + EMOJI_PAGE_SIZE);
    useEffect(() => {
        setEmojiPage(0);
    }, [activeCategory]);
    useEffect(() => {
        setEmojiPage(current => Math.min(current, emojiPageCount - 1));
    }, [emojiPageCount]);
    // ── 输入联想表情推荐 ──
    // 打字时按表情 name 匹配，在输入栏上方弹一条横向推荐。点一下直接发送。
    const [suggestDismissed, setSuggestDismissed] = useState(false);

    const emojiSuggestions = React.useMemo(() => {
        const q = input.trim().toLowerCase();
        // 空输入、太长（不像在找表情）、含换行（在写正经内容）→ 都不匹配
        if (!q || q.length > 8 || q.includes('\n')) return [];

        const pool = (allEmojis && allEmojis.length) ? allEmojis : emojis;
        const exact: Emoji[] = [];
        const prefix: Emoji[] = [];
        const contains: Emoji[] = [];

        for (const e of pool) {
            const name = (e.name || '').toLowerCase();
            if (!name) continue;
            if (name === q) exact.push(e);
            else if (name.startsWith(q)) prefix.push(e);
            else if (name.includes(q)) contains.push(e);
        }
        // 精确 > 前缀 > 包含，最多 12 个
        return [...exact, ...prefix, ...contains].slice(0, 12);
    }, [input, allEmojis, emojis]);

    // 输入一变就重新允许弹出（用户手动关掉后，继续打字会重新出现）
    useEffect(() => {
        setSuggestDismissed(false);
    }, [input]);

    const showEmojiSuggest =
        emojiSuggestions.length > 0 &&
        !suggestDismissed &&
        !selectionMode &&
        !emojiSelectionMode &&
        showPanel === 'none';
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startPos = useRef({ x: 0, y: 0 });
    const isLongPressTriggered = useRef(false); // Track if long press action fired
    const actionsSwipeStart = useRef<{ x: number; y: number } | null>(null);
    const actionsSwipeMoved = useRef(false);
    const useIOSStandaloneInputFix = isIOSStandaloneWebApp();

const [groupSendText, setGroupSendText] = useState('');
const [selectedGroupSendCharIds, setSelectedGroupSendCharIds] = useState<Set<string>>(new Set());
const [groupSending, setGroupSending] = useState(false);
// 群发自动回复开关：开启后落库的同时逐个触发每个角色的 AI 回复（一个回完再下一个）。
const [groupAutoReply, setGroupAutoReply] = useState(false);

const toggleGroupSendChar = (charId: string) => {
 setSelectedGroupSendCharIds((prev) => {
 const next = new Set(prev);
 if (next.has(charId)) next.delete(charId);
 else next.add(charId);
 return next;
 });
};

const handleGroupSend = async () => {
 const text = groupSendText.trim();
 const charIds = Array.from(selectedGroupSendCharIds);

 if (!text || charIds.length === 0 || groupSending) return;

 setGroupSending(true);

 try {
 await onGroupSend(text, charIds, groupAutoReply);
 setGroupSendText('');
 setSelectedGroupSendCharIds(new Set());
 setShowGroupSend(false);
 } finally {
 setGroupSending(false);
 }
};


    // 统一发送入口：回车与右下角发送按钮必须走同一条路。
    // 线下「旁白」模式下两条路径都要带 offlineUserNarration 落库标记，
    // 否则回车（安卓键盘的发送键走的也是 Enter）会把旁白当普通台词发，
    // 表现就是「只有第一条旁白生效」（2026-12-01 修复）。
    const submitCurrentInput = () => {
        if (offlineEnabled && offlineInputMode === 'narration') {
            onSendNarration?.(input);
        } else {
            onSend();
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        // @ 候选弹层打开时：Enter 选第一个候选，Esc 关闭，不触发发送
        if (mention) {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (mention.list[0]) pickMention(mention.list[0].name);
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                setMentionCaret(null);
                return;
            }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submitCurrentInput();
        }
    };

    // ─── @ 候选弹层：输入 @ 后弹出可 @ 的人，点选自动补全 ──────
    const [mentionCaret, setMentionCaret] = useState<number | null>(null);
    const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        setInput(e.target.value);
        const caret = e.target.selectionStart ?? e.target.value.length;
        setMentionCaret(caret);
    };
    const mention = (() => {
        if (!mentionCandidates || mentionCandidates.length === 0 || mentionCaret === null) return null;
        if (mentionCaret > input.length) return null;
        const before = input.slice(0, mentionCaret);
        const at = before.lastIndexOf('@');
        if (at === -1) return null;
        const query = before.slice(at + 1);
        if (/\s/.test(query)) return null;   // @ 后出现空白 → 结束本次候选
        const q = query.toLowerCase();
        const list = mentionCandidates.filter(c => c.name && c.name.toLowerCase().includes(q)).slice(0, 8);
        if (list.length === 0) return null;
        return { at, list };
    })();
    const pickMention = (name: string) => {
        if (!mention) return;
        const next = input.slice(0, mention.at) + '@' + name + ' ' + input.slice(mentionCaret ?? input.length);
        setInput(next);
        setMentionCaret(null);
        setTimeout(() => {
            const ta = textareaRef.current;
            if (!ta) return;
            const pos = mention.at + name.length + 2;
            ta.focus();
            try { ta.setSelectionRange(pos, pos); } catch { /* 部分安卓 WebView 不支持 */ }
        }, 0);
    };

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>, type: 'chat' | 'bg') => {
        const file = e.target.files?.[0];
        if (file) {
            onImageSelect(file);
        }
        if (e.target) e.target.value = ''; // Reset
    };

    const handleTextFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file && onFileSelect) {
            onFileSelect(file);
        }
        if (e.target) e.target.value = ''; // Reset
    };

    // --- Unified Touch/Long-Press Logic ---
    
    const clearTimer = () => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };

    const handleTouchStart = (item: any, type: 'emoji' | 'category', e: React.TouchEvent | React.MouseEvent) => {
        // 1. Always reset state first to ensure clean slate for any interaction
        // This fixes the bug where deleting a category leaves the flag true, blocking clicks on system categories
        clearTimer(); 
        isLongPressTriggered.current = false;

        // 2. Skip long-press for the default category (no options needed)
        if (type === 'category' && item.id === 'default') return;
        
        // 3. Store coordinates and start timer for valid long-press candidates
        if ('touches' in e) {
            startPos.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else {
            startPos.current = { x: e.clientX, y: e.clientY };
        }

        longPressTimer.current = setTimeout(() => {
            isLongPressTriggered.current = true;
            // Trigger action
            if (type === 'emoji') {
                // 不在批量选择态时, 长按单个表情弹出操作菜单 (修改名称 / 删除)。
                // 批量删除仍可通过右上角铅笔按钮进入多选态。
                if (!emojiSelectionMode) {
                    onPanelAction('emoji-options', item);
                }
            } else {
                onPanelAction('category-options', item);
            }
        }, 500); // 500ms threshold
    };

    const handleTouchMove = (e: React.TouchEvent | React.MouseEvent) => {
        if (!longPressTimer.current) return;

        let clientX, clientY;
        if ('touches' in e) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }

        const diffX = Math.abs(clientX - startPos.current.x);
        const diffY = Math.abs(clientY - startPos.current.y);

        // Cancel long press if moved more than 10px (scrolling)
        if (diffX > 10 || diffY > 10) {
            clearTimer();
        }
    };

    const handleTouchEnd = () => {
        clearTimer();
    };

    // --- Actions Panel Swipe (left/right page switch) ---
    const handleActionsSwipeStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        actionsSwipeStart.current = { x: t.clientX, y: t.clientY };
        actionsSwipeMoved.current = false;
    };

    const handleActionsSwipeMove = (e: React.TouchEvent) => {
        if (!actionsSwipeStart.current) return;
        const t = e.touches[0];
        const dx = t.clientX - actionsSwipeStart.current.x;
        const dy = t.clientY - actionsSwipeStart.current.y;
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
            actionsSwipeMoved.current = true;
        }
    };

    const handleActionsSwipeEnd = (e: React.TouchEvent) => {
        if (!actionsSwipeStart.current) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - actionsSwipeStart.current.x;
        const dy = t.clientY - actionsSwipeStart.current.y;
        actionsSwipeStart.current = null;
        const SWIPE_THRESHOLD = 40;
        if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0 && actionsPage < 2) {
                setActionsPage((actionsPage + 1) as 0 | 1 | 2);
            } else if (dx > 0 && actionsPage > 0) {
                setActionsPage((actionsPage - 1) as 0 | 1 | 2);
            }
        }
    };

    const handleActionsClickCapture = (e: React.MouseEvent) => {
        if (actionsSwipeMoved.current) {
            e.stopPropagation();
            e.preventDefault();
            actionsSwipeMoved.current = false;
        }
    };


    // Wrapper for Click to prevent conflicts
    const handleItemClick = (e: React.MouseEvent, item: any, type: 'emoji' | 'category') => {
        // If long press action triggered, block the click event (do not send)
        if (isLongPressTriggered.current) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        // If click happens, ensure timer is cleared (prevents "Send then Pop up" ghost issue)
        clearTimer();

        if (type === 'emoji') {
            if (emojiSelectionMode) {
                setSelectedEmojis(prev => {
                    const exists = prev.find(e => e.name === item.name);
                    if (exists) return prev.filter(e => e.name !== item.name);
                    return [...prev, item];
                });
            } else {
                onPanelAction('send-emoji', item);
            }
        } else {
            onPanelAction('select-category', item.id);
        }
    };

    const handleInputFocus = () => {
        if (!useIOSStandaloneInputFix) return;
        setShowPanel('none');
        const textarea = textareaRef.current;
        if (!textarea) return;
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                if (document.activeElement !== textarea) return;
                try {
                    textarea.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                } catch {
                    // Older iOS builds can throw on unsupported scroll options.
                }
            });
        });
    };

    React.useEffect(() => {
        if (showPanel !== 'emojis') {
            setEmojiSelectionMode(false);
            setSelectedEmojis([]);
            setShowCategoryOverview(false);
        }
    }, [showPanel]);

    React.useEffect(() => {
        if (!emojiSelectionMode) {
            setSelectedEmojis([]);
        }
    }, [emojiSelectionMode]);

    React.useEffect(() => {
        if (emojiSelectionMode) {
            const names = new Set(emojis.map(e => e.name));
            setSelectedEmojis(prev => prev.filter(se => names.has(se.name)));
        }
    }, [emojis]);

    const isDiscordStyle = inputStyle === 'discord';
    const isPixelStyle = inputStyle === 'pixel' || chromeStyle === 'pixel';
    const shellClass = acnh
        ? 'bg-[#a8d6bb] border-t-[3px] border-[#86c29a] shadow-[0_-3px_0_rgba(110,160,130,0.18)]'
        : chromeStyle === 'pixel'
        ? 'bg-[#eadfce] border-t-[3px] border-[#8f674a] shadow-[0_-4px_0_rgba(123,90,64,0.15)]'
        : chromeStyle === 'flat'
          ? 'bg-white border-t border-slate-200 shadow-none'
          : chromeStyle === 'floating'
            ? 'bg-white/80 backdrop-blur-2xl border-t border-white/60 shadow-[0_-12px_30px_rgba(148,163,184,0.18)]'
            : 'bg-white/90 backdrop-blur-2xl border-t border-slate-200/50 shadow-[0_-5px_15px_rgba(0,0,0,0.02)]';
    const actionButtonClass = acnh
        ? 'w-11 h-11 shrink-0 rounded-full bg-[#4cb89e] flex items-center justify-center text-white hover:bg-[#43ad93] transition-colors shadow-sm'
        : isPixelStyle
        ? 'w-11 h-11 shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#f8f0e0] flex items-center justify-center text-[#8f674a] hover:bg-[#fff7ed] transition-colors'
        : isDiscordStyle
          ? 'w-11 h-11 shrink-0 rounded-full bg-slate-800 flex items-center justify-center text-slate-200 hover:bg-slate-700 transition-colors'
          : 'w-11 h-11 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 transition-colors';
    const inputWrapClass =
        acnh
            ? 'bg-[#fbf4de] border-2 border-[#e6dab4] rounded-full'
            :
        inputStyle === 'rounded'
            ? 'bg-slate-100 rounded-full'
            : inputStyle === 'flat'
              ? 'bg-transparent border-b border-slate-200 rounded-none'
              : inputStyle === 'wechat'
                ? 'bg-white border border-slate-200 rounded-full'
                : inputStyle === 'ios'
                  ? 'bg-white/80 border border-white/80 shadow-inner rounded-[26px]'
                  : inputStyle === 'telegram'
                    ? 'bg-white border border-sky-100 rounded-2xl'
                    : inputStyle === 'discord'
                      ? 'bg-slate-800 border border-white/10 rounded-2xl text-white'
                      : inputStyle === 'pixel'
                        ? 'bg-[#f8f0e0] border-2 border-[#8f674a] rounded-[4px]'
                        : 'bg-slate-100 rounded-[24px]';
    const sendButtonClass = acnh
        ? 'w-11 h-11 shrink-0 rounded-full bg-[#f3d06a] text-[#6b5a3e] flex items-center justify-center shadow-md'
        :
        sendButtonStyle === 'pill'
            ? isPixelStyle
                ? 'h-11 min-w-[72px] shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#c99872] px-4 text-[11px] font-bold text-[#fff7ed]'
                : 'h-11 min-w-[72px] shrink-0 rounded-full bg-primary px-4 text-[11px] font-bold text-white shadow-lg'
            : sendButtonStyle === 'minimal'
              ? isPixelStyle
                ? 'w-11 h-11 shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#c99872] text-[#fff7ed] flex items-center justify-center'
                : isDiscordStyle
                  ? 'w-11 h-11 shrink-0 rounded-full bg-transparent text-sky-300 flex items-center justify-center'
                  : 'w-11 h-11 shrink-0 rounded-full bg-transparent text-primary flex items-center justify-center'
              : isPixelStyle
                ? 'w-11 h-11 shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#c99872] text-[#fff7ed] flex items-center justify-center'
                : 'w-11 h-11 shrink-0 rounded-full bg-primary text-white flex items-center justify-center transition-all shadow-lg';
    const panelClass = acnh
        ? 'bg-[#f3ecdc] border-t-[3px] border-[#e0d6c0]'
        : isPixelStyle
        ? 'bg-[#f8f0e0] border-t-2 border-[#8f674a]'
        : isDiscordStyle
          ? 'bg-slate-900/95 border-t border-white/10'
          : 'bg-slate-50 border-t border-slate-200/60';
    const panelTopBarClass = acnh
        ? 'h-10 bg-[#efe7d4] border-b-2 border-[#e0d6c0] flex items-center px-2 gap-2 overflow-x-auto no-scrollbar shrink-0'
        : isPixelStyle
        ? 'h-10 bg-[#eadfce] border-b-2 border-[#8f674a] flex items-center px-2 gap-2 overflow-x-auto no-scrollbar shrink-0'
        : isDiscordStyle
          ? 'h-10 bg-slate-950 border-b border-white/10 flex items-center px-2 gap-2 overflow-x-auto no-scrollbar shrink-0'
          : 'h-10 bg-white border-b border-slate-100 flex items-center px-2 gap-2 overflow-x-auto no-scrollbar shrink-0';
    const inactiveCategoryClass = isPixelStyle
        ? 'bg-[#f3e7d6] text-[#8f674a] border border-[#8f674a]/30'
        : isDiscordStyle
          ? 'bg-slate-800 text-slate-300 border border-white/10'
          : 'bg-slate-100 text-slate-500 border border-transparent';
    const activeCategoryClass = isPixelStyle
        ? 'bg-[#c99872] text-[#fff7ed] font-bold border border-[#8f674a]'
        : isDiscordStyle
          ? 'bg-indigo-500 text-white font-bold border border-indigo-400/60 shadow-sm'
          : 'bg-primary text-white font-bold shadow-sm border border-transparent';
    const categoryAddButtonClass = isPixelStyle
        ? 'w-6 h-6 rounded-full border border-[#8f674a] bg-[#f8f0e0] text-[#8f674a] flex items-center justify-center shrink-0 hover:bg-[#fff7ed]'
        : isDiscordStyle
          ? 'w-6 h-6 rounded-full border border-white/10 bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 hover:bg-slate-700'
          : 'w-6 h-6 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 hover:bg-slate-200';
    const emojiImportTileClass = acnh
        ? 'aspect-square bg-white rounded-2xl border-2 border-dashed border-[#cfc3a6] flex items-center justify-center text-2xl text-[#9f8e68]'
        : isPixelStyle
        ? 'aspect-square bg-[#fff7ed] rounded-2xl border-2 border-dashed border-[#8f674a]/40 flex items-center justify-center text-2xl text-[#8f674a]'
        : isDiscordStyle
          ? 'aspect-square bg-slate-800 rounded-2xl border-2 border-dashed border-slate-700 flex items-center justify-center text-2xl text-slate-400'
          : 'aspect-square bg-slate-100 rounded-2xl border-2 border-dashed border-slate-300 flex items-center justify-center text-2xl text-slate-400';
    const emojiTileClass = acnh
        ? 'bg-white rounded-2xl p-2 border-2 border-[#ece0c8] shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center'
        : isPixelStyle
        ? 'bg-[#fff7ed] rounded-2xl p-2 border-2 border-[#8f674a]/20 shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center'
        : isDiscordStyle
          ? 'bg-slate-800 rounded-2xl p-2 border border-white/10 shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center'
          : 'bg-white rounded-2xl p-2 shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center';
    const emojiLabelClass = isPixelStyle
        ? 'text-[#8f674a]'
        : isDiscordStyle
          ? 'text-slate-400'
          : 'text-slate-400';

    const selectedEmojiNames = emojiSelectionMode ? new Set(selectedEmojis.map(se => se.name)) : new Set();

    return (
        <>
        {emojiSelectionMode && (
            <div className={`fixed inset-0 z-[-1] ${isPixelStyle ? 'bg-[#eadfce]/70 backdrop-blur-[2px]' : isDiscordStyle ? 'bg-slate-950/70 backdrop-blur-[2px]' : 'bg-white/60 backdrop-blur-[2px]'}`} />
        )}
        <div className={`sully-chat-inputbar ${shellClass} pb-safe shrink-0 z-40 relative`}>
            
            {selectionMode ? (
                <div className={`p-3 flex gap-2 ${isPixelStyle ? 'bg-[#f3e7d6]' : isDiscordStyle ? 'bg-slate-900/60 backdrop-blur-md' : 'bg-white/50 backdrop-blur-md'}`}>
                    {onForwardSelected && (
                        <button
                            onClick={onForwardSelected}
                            disabled={selectedCount === 0}
                            className={`flex-1 py-3 font-bold rounded-xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2 ${selectedCount === 0 ? 'bg-slate-200 text-slate-400 shadow-none' : 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white shadow-blue-200'}`}
                        >
                            <ShareNetwork className="w-5 h-5" weight="bold" />
                            转发 ({selectedCount})
                        </button>
                    )}
                    {onSaveConversationToCollection && (
                        <button
                            onClick={onSaveConversationToCollection}
                            disabled={selectedCount < 2}
                            className={`flex-1 py-3 font-bold rounded-xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2 ${selectedCount < 2 ? 'bg-slate-200 text-slate-400 shadow-none' : 'bg-gradient-to-r from-rose-400 to-pink-500 text-white shadow-rose-200'}`}
                        >
                            收藏对话 ({selectedCount})
                        </button>
                    )}
                    <button
                        onClick={onDeleteSelected}
                        className={`${onForwardSelected || onSaveConversationToCollection ? 'flex-1' : 'w-full'} py-3 bg-red-500 text-white font-bold rounded-xl shadow-lg active:scale-95 transition-transform flex items-center justify-center gap-2`}
                    >
                        <Trash className="w-5 h-5" weight="bold" />
                        删除 ({selectedCount})
                    </button>
                </div>
            ) : (
                <div className="p-3 px-4 flex gap-3 items-end relative">
                     {showEmojiSuggest && (
                        <div className="absolute left-0 right-0 bottom-full mb-2 px-3 z-20">
                            <div className={`flex items-center gap-2 px-2 py-2 rounded-2xl shadow-lg border min-w-0 max-w-full ${
                                isDiscordStyle
                                    ? 'bg-slate-900/95 border-slate-700'
                                    : isPixelStyle
                                        ? 'bg-[#f6efe4]/95 border-[#d7c3ad]'
                                        : 'bg-white/95 border-slate-200'
                            }`} style={{ backdropFilter: 'blur(8px)' }}>
                                {/* 2026-12-08：子项是带 onClick 的 button，安卓 WebView 会把横拖判成点击吞掉滑动。
                                    与上方分类条同款补 touchAction:pan-x，否则 overflow-x-auto 形同虚设。 */}
                                <div
                                    className="flex gap-2 overflow-x-auto no-scrollbar flex-1 min-w-0"
                                    style={{ touchAction: 'pan-x', overscrollBehaviorX: 'contain' }}
                                >
                                    {emojiSuggestions.map((e) => (
                                        <button
                                            key={e.url}
                                            type="button"
                                            title={e.name}
                                            onClick={() => {
                                                onPanelAction('send-emoji', e);
                                                setInput('');
                                            }}
                                            className={`shrink-0 w-14 h-14 rounded-xl overflow-hidden border active:scale-95 transition-transform ${
                                                isDiscordStyle ? 'border-slate-700 bg-slate-800' : 'border-slate-100 bg-slate-50'
                                            }`}
                                        >
                                            <img src={e.url} alt={e.name} className="w-full h-full object-contain" loading="lazy" />
                                        </button>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    aria-label="关闭推荐"
                                    onClick={() => setSuggestDismissed(true)}
                                    className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${
                                        isDiscordStyle ? 'text-slate-400 hover:text-slate-200' : 'text-slate-400 hover:text-slate-600'
                                    }`}
                                >
                                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                        <path d="M6 6l12 12M18 6L6 18" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    )}
                    <button onClick={() => setShowPanel(showPanel === 'actions' ? 'none' : 'actions')} className={actionButtonClass}>
                        <Plus className="w-6 h-6" weight="bold" />
                    </button>
                    <div className={`flex-1 min-w-0 flex items-center px-1 transition-all ${useIOSStandaloneInputFix || mention ? 'overflow-visible' : 'overflow-hidden'} ${inputWrapClass} ${isPixelStyle ? 'focus-within:bg-[#fff7ed]' : isDiscordStyle ? 'focus-within:bg-slate-800 focus-within:border-white/20' : 'border border-transparent focus-within:bg-white focus-within:border-primary/30'} relative`}>
                        {/* @ 候选弹层：输入 @ 后浮出可 @ 的人 */}
                        {mention && (
                            <div className="absolute bottom-full left-0 right-0 mb-2 z-50 bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden animate-fade-in">
                                {mention.list.map(c => (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onMouseDown={(e) => { e.preventDefault(); pickMention(c.name); }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-violet-50 active:bg-violet-100 transition-colors text-left"
                                    >
                                        {c.avatar
                                            ? <img src={c.avatar} className="w-8 h-8 rounded-full object-cover bg-slate-100 shrink-0" />
                                            : <div className="w-8 h-8 rounded-full bg-violet-100 text-violet-500 flex items-center justify-center text-xs font-bold shrink-0">{c.name.slice(0, 1)}</div>}
                                        <span className="text-[13px] font-semibold text-slate-700 truncate">{c.name}</span>
                                        <span className="ml-auto text-[10px] text-slate-300 shrink-0">@ 提及</span>
                                    </button>
                                ))}
                            </div>
                        )}
                        {/* 情绪印章：已盖章的小角标（贴在输入框左缘，点击撕掉） */}
                        {activeStamp && (
                            <button key={stampPulse} onClick={() => pickStamp(activeStamp)} title={`${activeStamp.label} · 点击撕掉`}
                                className="shrink-0 ml-1 text-lg select-none animate-[stamp-in_.35s_ease-out] active:scale-90 transition-transform"
                                style={{ filter: 'saturate(.9)' }}>
                                {activeStamp.emoji}
                            </button>
                        )}
                        <textarea
                            ref={textareaRef}
                            {...disableCredentialAutofill}
                            rows={1}
                            value={input}
                            onChange={handleInputChange}
                            onKeyDown={handleKeyDown}
                            onFocus={handleInputFocus}
                            inputMode="text"
                            enterKeyHint="send"
                            autoCorrect="on"
                            autoCapitalize="sentences"
                            className={`flex-1 min-w-0 bg-transparent px-4 py-3 ${useIOSStandaloneInputFix ? 'text-[16px]' : 'text-[15px]'} resize-none max-h-24 no-scrollbar ${isDiscordStyle ? 'text-white placeholder:text-slate-500' : isPixelStyle ? 'text-[#6a4c35] placeholder:text-[#9b8677]' : ''}`} 
                            placeholder="Message..." 
                            style={{ height: 'auto' }} 
                        />

                        {/* 私聊语音条入口（照搬上游：输入框内麦克风按钮，群聊不传 onToggleVoice 自动隐藏） */}
                        {onToggleVoice && (
                            <button
                                type="button"
                                aria-label="语音输入"
                                aria-haspopup="dialog"
                                aria-expanded={showPanel === 'voice'}
                                onClick={onToggleVoice}
                                className={`p-2 shrink-0 ${showPanel === 'voice' ? 'text-primary' : isDiscordStyle ? 'text-slate-400 hover:text-sky-300' : isPixelStyle ? 'text-[#8f674a] hover:text-[#a16207]' : 'text-slate-400 hover:text-primary'}`}
                            >
                                <Microphone className="w-6 h-6" weight="regular" />
                            </button>
                        )}
                        <button onClick={() => setShowPanel(showPanel === 'emojis' ? 'none' : 'emojis')} className={`p-2 shrink-0 ${isDiscordStyle ? 'text-slate-400 hover:text-sky-300' : isPixelStyle ? 'text-[#8f674a] hover:text-[#a16207]' : 'text-slate-400 hover:text-primary'}`}>
                            <Smiley className="w-6 h-6" weight="regular" />
                        </button>
                    </div>
                    {offlineEnabled && (
                        <button
                            onClick={() => setOfflineInputMode(m => (m === 'dialogue' ? 'narration' : 'dialogue'))}
                            className={`shrink-0 h-9 px-2.5 rounded-full text-[12px] font-bold border flex items-center gap-1 transition-colors ${
                                offlineInputMode === 'narration'
                                    ? (isDiscordStyle ? 'bg-purple-500/20 text-purple-300 border-purple-400/40' : 'bg-purple-100 text-purple-600 border-purple-200')
                                    : (isDiscordStyle ? 'bg-slate-800 text-slate-300 border-slate-600' : 'bg-slate-100 text-slate-500 border-slate-200')
                            }`}
                            title="线下输入模式：台词（说出口）/ 旁白（描写动作环境）"
                        >
                            {offlineInputMode === 'narration' ? '旁白' : '台词'}
                        </button>
                    )}
                    <button 
                        onClick={submitCurrentInput}
                        disabled={!input.trim()} 
                        className={`${sendButtonClass} ${input.trim() ? '' : 'opacity-45 shadow-none'}`}
                    >
                        {sendButtonStyle === 'pill' ? <span>发送</span> : <PaperPlaneTilt className="w-5 h-5" weight="fill" />}
                    </button>

                    {emojiSelectionMode && (
                        <div className={`absolute inset-0 z-10 ${isPixelStyle ? 'bg-[#eadfce]/70 backdrop-blur-[2px]' : isDiscordStyle ? 'bg-slate-950/70 backdrop-blur-[2px]' : 'bg-white/60 backdrop-blur-[2px]'}`} />
                    )}
                    <style>{`@keyframes stamp-in{0%{transform:scale(2.2) rotate(-14deg);opacity:0}60%{transform:scale(.85) rotate(4deg);opacity:1}100%{transform:scale(1) rotate(0);opacity:1}}`}</style>
                </div>
            )}

{showGroupSend && (
 <div className="px-4 pb-3">
 <div className={`rounded-2xl border p-3 shadow-sm space-y-3 ${
 isDiscordStyle
 ? 'bg-slate-900 border-slate-700'
 : isPixelStyle
 ? 'bg-[#f6efe4] border-[#d7c3ad]'
 : 'bg-white border-slate-200'
 }`}>
 <div className="flex items-center justify-between">
 <div className={`text-[12px] font-bold ${
 isDiscordStyle
 ? 'text-slate-200'
 : isPixelStyle
 ? 'text-[#6a4c35]'
 : 'text-slate-600'
 }`}>
 群发
 </div>
 <button
 type="button"
 aria-label="退出群发"
 onClick={() => setShowGroupSend(false)}
 className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${
 isDiscordStyle ? 'text-slate-400 hover:text-slate-200' : isPixelStyle ? 'text-[#a08c7c] hover:text-[#6a4c35]' : 'text-slate-400 hover:text-slate-600'
 }`}
 >
 <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
 <path d="M6 6l12 12M18 6L6 18" />
 </svg>
 </button>
 </div>
 <div className="space-y-2">
 {characters.map((item) => {
 const checked = selectedGroupSendCharIds.has(item.id);

 return (
 <button
 key={item.id}
 type="button"
 onClick={() => toggleGroupSendChar(item.id)}
 className={`w-full rounded-xl border px-3 py-2 text-left text-[12px] transition ${
 checked
 ? isDiscordStyle
 ? 'border-sky-500 bg-sky-500/10 text-sky-200'
 : isPixelStyle
 ? 'border-[#8b7355] bg-[#efe3d3] text-[#6a4c35]'
 : 'border-sky-300 bg-sky-50 text-sky-700'
 : isDiscordStyle
 ? 'border-slate-700 bg-slate-800/70 text-slate-200'
 : isPixelStyle
 ? 'border-[#d7c3ad] bg-[#fbf5ec] text-[#6a4c35]'
 : 'border-slate-200 bg-slate-50 text-slate-700'
 }`}
 >
 {item.name}
 </button>
 );
 })}
</div>
<div className="space-y-2">
 <div
 className={`text-[11px] font-medium ${
 isDiscordStyle
 ? 'text-slate-300'
 : isPixelStyle
 ? 'text-[#7d624c]'
 : 'text-slate-500'
 }`}
 >
 群发内容
 </div>

 <textarea
 value={groupSendText}
 onChange={(e) => setGroupSendText(e.target.value)}
 placeholder="输入要同时发给多个角色的话"
 rows={4}
 className={`w-full rounded-xl border px-3 py-2 text-[12px] outline-none resize-none ${
 isDiscordStyle
 ? 'bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500'
 : isPixelStyle
 ? 'bg-[#fbf5ec] border-[#d7c3ad] text-[#5f4633] placeholder:text-[#a08c7c]'
 : 'bg-slate-50 border-slate-200 text-slate-700 placeholder:text-slate-400'
}`}
/>
<div className="flex items-center justify-between mt-1.5 px-0.5">
 <span className={`text-[10px] ${isDiscordStyle ? 'text-slate-400' : isPixelStyle ? 'text-[#a08c7c]' : 'text-slate-400'}`}>
 群发后自动回复（逐角色依次回复）
 </span>
 <button
 type="button"
 onClick={() => setGroupAutoReply(v => !v)}
 className={`relative w-7 h-4 rounded-full transition ${groupAutoReply ? 'bg-sky-500' : isDiscordStyle ? 'bg-slate-700' : isPixelStyle ? 'bg-[#d7c3ad]' : 'bg-slate-300'}`}
 >
 <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${groupAutoReply ? 'left-3.5' : 'left-0.5'}`} />
 </button>
</div>
</div>
<button
 type="button"
 onClick={handleGroupSend}
 disabled={
 groupSending ||
 !groupSendText.trim() ||
 selectedGroupSendCharIds.size === 0
 }
 className={`w-full rounded-xl px-3 py-2 text-[12px] font-semibold transition ${
 groupSending ||
 !groupSendText.trim() ||
 selectedGroupSendCharIds.size === 0
 ? isDiscordStyle
 ? 'bg-slate-800 text-slate-500'
 : isPixelStyle
 ? 'bg-[#eadfce] text-[#a08c7c]'
 : 'bg-slate-100 text-slate-400'
 : isDiscordStyle
 ? 'bg-sky-500 text-white'
 : isPixelStyle
 ? 'bg-[#8b7355] text-[#fff7ed]'
 : 'bg-sky-500 text-white'
 }`}
>
 {groupSending
 ? '发送中...'
 : `发送给 ${selectedGroupSendCharIds.size} 个角色`}
</button>
 </div>
 </div>
)}



            {/* Panels — always mounted, height transitions for smooth open/close */}
            {!selectionMode && (
                <div
                    className={`sully-chat-panel ${panelClass} overflow-hidden relative z-0 flex flex-col will-change-[max-height] transition-[max-height] duration-200 ease-out`}
                    style={{ maxHeight: showPanel !== 'none' && showPanel !== 'voice' ? '18rem' : '0px' }}
                >
                    {/* 语音输入弹窗照搬上游：组件自身 portal 到 body，这里只负责挂载时机 */}
                    {showPanel === 'voice' && voiceConfig && onSendVoice && (
                        <ChatVoiceInput key={activeCharacterId} config={voiceConfig} onSend={onSendVoice} onClose={() => setShowPanel('none')} />
                    )}

                    {/* Emojis Panel with Categories */}
                    {showPanel === 'emojis' && (
                        <>
                            {/* 内置表情 / DIY 贴纸 tab */}
                            {customStickers.length > 0 && (
                                <div className="flex gap-1 px-4 pt-2 shrink-0">
                                    <button type="button" onClick={() => setEmojiTab('emoji')}
                                        className={`flex-1 py-1.5 text-xs rounded-lg ${emojiTab === 'emoji' ? 'bg-current/15 font-bold' : 'opacity-60'}`}>
                                        表情
                                    </button>
                                    <button type="button" onClick={() => setEmojiTab('sticker')}
                                        className={`flex-1 py-1.5 text-xs rounded-lg ${emojiTab === 'sticker' ? 'bg-current/15 font-bold' : 'opacity-60'}`}>
                                        贴纸 ({customStickers.length})
                                    </button>
                                </div>
                            )}
                            {/* DIY 贴纸网格（按 group 分组，点击发送） */}
                            {emojiTab === 'sticker' && customStickers.length > 0 && (
                                <div className="flex-1 overflow-y-auto no-scrollbar p-4">
                                    {/* 每个 group 一个小区块 */}
                                    {Array.from(new Set(customStickers.map(s => s.group || '未分组'))).map(g => (
                                        <div key={g} className="mb-4">
                                            <div className="text-xs opacity-60 mb-2">{g}</div>
                                            <div className="grid grid-cols-5 gap-2">
                                                {customStickers.filter(s => (s.group || '未分组') === g).map(s => (
                                                    <button key={s.id} type="button" title={s.name}
                                                        onClick={() => onPanelAction('send-sticker', s)}
                                                        className="flex flex-col items-center gap-1 p-1 rounded-lg active:scale-95">
                                                        <TokenImg value={s.mediaRef} className="max-w-full max-h-14 object-contain" />
                                                        <span className="text-[10px] opacity-70 truncate max-w-full">{s.name}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/* 原有表情区（分类/网格/分页）——贴纸 tab 时整体隐藏（display:contents 不破坏 flex 布局） */}
                            <div style={{ display: emojiTab === 'sticker' ? 'none' : 'contents' }}>
                            {/* Categories Bar */}
                            <div className="relative">
                                {/* touch-action: pan-x —— 显式告诉浏览器"从分组 chip 上起手的触摸就是横向滚动"，
                                    防止 chip 的长按/点击手势让部分浏览器犹豫而吞掉滑动（分组多时滑不到末尾的 +） */}
                                <div className={panelTopBarClass} style={{ touchAction: 'pan-x' }}>
                                    {categories.map(cat => (
                                        <button
                                            key={cat.id}
                                            onClick={(e) => handleItemClick(e, cat, 'category')}
                                            // Long press handlers for Categories
                                            onTouchStart={(e) => handleTouchStart(cat, 'category', e)}
                                            onTouchMove={handleTouchMove}
                                            onTouchEnd={handleTouchEnd}
                                            onMouseDown={(e) => handleTouchStart(cat, 'category', e)}
                                            onMouseMove={handleTouchMove}
                                            onMouseUp={handleTouchEnd}
                                            onMouseLeave={handleTouchEnd}
                                            onContextMenu={(e) => e.preventDefault()}
                                            className={`px-3 py-1 text-xs rounded-full whitespace-nowrap shrink-0 transition-all select-none flex items-center gap-1 ${activeCategory === cat.id ? activeCategoryClass : inactiveCategoryClass}`}
                                        >
                                            {cat.name}
                                            {cat.allowedCharacterIds && cat.allowedCharacterIds.length > 0 && (
                                                <Lock className="w-3 h-3 opacity-60" weight="bold" />
                                            )}
                                        </button>
                                    ))}
                                    <button onClick={() => onPanelAction('add-category')} className={categoryAddButtonClass}>+</button>
                                    {/* 尾部留白必须 ≥ 右侧浮动按钮区宽度（两个 w-6 + gap + px-3 ≈ 78px），
                                        否则滚到最右时 + 按钮被浮动小药丸盖住点不到 */}
                                    <div className="w-24 shrink-0 pointer-events-none" />
                                </div>
                                {emojiSelectionMode ? (
                                    <div 
                                        className={`absolute inset-0 z-10 flex items-center justify-end px-3 ${
                                            isPixelStyle ? 'bg-[#eadfce]/70 backdrop-blur-[2px]' : 
                                            isDiscordStyle ? 'bg-slate-950/70 backdrop-blur-[2px]' : 
                                            'bg-white/60 backdrop-blur-[2px]'
                                        }`}
                                    >
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); setEmojiSelectionMode(false); }} 
                                            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors shadow-sm ${
                                                isPixelStyle ? 'bg-[#c99872] text-[#fff7ed] hover:bg-[#b07d57]' :
                                                isDiscordStyle ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' :
                                                'bg-slate-200/80 text-slate-600 hover:bg-slate-300'
                                            }`}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                        </button>
                                    </div>
                                ) : (
                                    <div className="absolute right-0 top-0 bottom-0 z-10 flex items-center justify-end gap-1.5 px-3 pointer-events-none">
                                        {categories.length > 1 && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setShowCategoryOverview(v => !v); }}
                                                title="展开全部分组"
                                                className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors shadow-sm pointer-events-auto ${
                                                    isPixelStyle ? 'bg-[#c99872] text-[#fff7ed] hover:bg-[#b07d57]' :
                                                    isDiscordStyle ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' :
                                                    'bg-white/90 text-slate-600 hover:bg-slate-100 backdrop-blur-sm border border-slate-200/50'
                                                }`}
                                            >
                                                <CaretDown className={`w-3.5 h-3.5 transition-transform ${showCategoryOverview ? 'rotate-180' : ''}`} weight="bold" />
                                            </button>
                                        )}
                                        <button
                                            onClick={(e) => { e.stopPropagation(); setEmojiSelectionMode(true); }}
                                            aria-label="批量管理表情"
                                            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors shadow-sm pointer-events-auto ${
                                                isPixelStyle ? 'bg-[#c99872] text-[#fff7ed] hover:bg-[#b07d57]' :
                                                isDiscordStyle ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' :
                                                'bg-white/90 text-slate-600 hover:bg-slate-100 backdrop-blur-sm border border-slate-200/50'
                                            }`}
                                        >
                                            <PencilSimple className="w-3.5 h-3.5" weight="bold" />
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* 分组总览：换行网格 + 限高滚动，分组再多也不用横向拖 */}
                            {showCategoryOverview && !emojiSelectionMode && (
                                <div className={`shrink-0 max-h-24 overflow-y-auto overscroll-contain px-3 py-2 flex flex-wrap gap-1.5 border-b ${
                                    isPixelStyle ? 'bg-[#eadfce] border-[#8f674a]/40' :
                                    isDiscordStyle ? 'bg-slate-950 border-white/10' :
                                    'bg-white border-slate-100'
                                }`}>
                                    {categories.map(cat => (
                                        <button
                                            key={cat.id}
                                            onClick={() => { onPanelAction('select-category', cat.id); setShowCategoryOverview(false); }}
                                            className={`px-3 py-1 text-xs rounded-full whitespace-nowrap max-w-full truncate transition-all select-none flex items-center gap-1 ${activeCategory === cat.id ? activeCategoryClass : inactiveCategoryClass}`}
                                        >
                                            {cat.name}
                                            {cat.allowedCharacterIds && cat.allowedCharacterIds.length > 0 && (
                                                <Lock className="w-3 h-3 opacity-60" weight="bold" />
                                            )}
                                        </button>
                                    ))}
                                    {/* 总览里也能新建分组：横向条分组多时 + 可能滑不到/被浮动按钮挡，这里保底 */}
                                    <button
                                        onClick={() => { onPanelAction('add-category'); setShowCategoryOverview(false); }}
                                        className={`px-3 py-1 text-xs rounded-full whitespace-nowrap transition-all select-none ${inactiveCategoryClass}`}
                                    >
                                        + 新建分组
                                    </button>
                                </div>
                            )}

                            <div className="flex-1 overflow-y-auto no-scrollbar p-4">
                                {/* 4 列 → 5 列：面板缩略图整体缩小一档（吸收社区美化的共识密度）。
                                    已用自定义 CSS（.sully-chat-panel button img 定宽 !important）的用户不受影响。 */}
                                <div className="grid grid-cols-5 gap-2">
                                    {emojiSelectionMode ? (
                                        <button 
                                            onClick={() => {
                                                if (selectedEmojis.length > 0) {
                                                    onPanelAction('delete-emoji-req', selectedEmojis);
                                                }
                                            }} 
                                            disabled={selectedEmojis.length === 0}
                                            aria-label="删除选中的表情"
                                            className={`${emojiImportTileClass} !bg-red-50 !border-red-400 !text-red-500 ${selectedEmojis.length === 0 ? 'opacity-40 cursor-not-allowed' : 'active:scale-95'}`}
                                        >
                                            <Trash className="w-8 h-8" weight="fill" />
                                        </button>
                                    ) : (
                                        <button onClick={() => onPanelAction('emoji-import')} className={emojiImportTileClass}>+</button>
                                    )}
                                    {visibleEmojis.map((e) => {
                                        const isSelected = selectedEmojiNames.has(e.name);
                                        return (
                                        <button
                                            // name 是表情库主键；不同表情可共用 URL / 去重后的 Blob 令牌。
                                            // 用图片地址当记录 key 会冲突，切分组/翻页时残留、复制旧格子。
                                            key={e.name}
                                            onClick={(ev) => handleItemClick(ev, e, 'emoji')}
                                            aria-pressed={emojiSelectionMode ? isSelected : undefined}
                                            // Long press handlers for Emojis
                                            onTouchStart={(ev) => handleTouchStart(e, 'emoji', ev)}
                                            onTouchMove={handleTouchMove}
                                            onTouchEnd={handleTouchEnd}
                                            onMouseDown={(ev) => handleTouchStart(e, 'emoji', ev)}
                                            onMouseMove={handleTouchMove}
                                            onMouseUp={handleTouchEnd}
                                            onMouseLeave={handleTouchEnd}
                                            onContextMenu={(ev) => ev.preventDefault()}
                                            className={`${emojiTileClass} ${isSelected ? '!border-blue-500' : ''}`}
                                        >
                                            <div className="aspect-square w-full">
                                                {/* 换图仍重建 img，避免新图解码前残留旧位图；分页和懒加载照旧。 */}
                                                <img key={e.url} src={e.url} loading="lazy" decoding="async" className="sully-emoji-thumb w-full h-full object-contain pointer-events-none" />
                                            </div>
                                            <span className={`text-[9px] truncate w-full text-center mt-0.5 leading-tight pointer-events-none ${emojiLabelClass}`}>{e.name}</span>
                                            {isSelected && <div className="absolute inset-0 bg-blue-500/20 rounded-2xl pointer-events-none border-2 border-blue-500" />}
                                        </button>
                                        );
                                    })}
                                </div>
                                {emojiPageCount > 1 && (
                                    <div className={`py-3 flex items-center justify-center gap-3 text-[10px] ${emojiLabelClass}`}>
                                        <button
                                            type="button"
                                            aria-label="上一页表情"
                                            disabled={emojiPage === 0}
                                            onClick={() => setEmojiPage(page => Math.max(0, page - 1))}
                                            className="w-8 h-7 rounded-full border border-current/20 disabled:opacity-30 active:scale-95"
                                        >
                                            ‹
                                        </button>
                                        <span>
                                            {emojiPage + 1}/{emojiPageCount} 页 · {emojiPageStart + 1}-{Math.min(emojiPageStart + EMOJI_PAGE_SIZE, emojis.length)}/{emojis.length}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="下一页表情"
                                            disabled={emojiPage >= emojiPageCount - 1}
                                            onClick={() => setEmojiPage(page => Math.min(emojiPageCount - 1, page + 1))}
                                            className="w-8 h-7 rounded-full border border-current/20 disabled:opacity-30 active:scale-95"
                                        >
                                            ›
                                        </button>
                                    </div>
                                )}
                            </div>
                            </div>
                        </>
                    )}

                    {/* Actions Panel：外部提供 actionsContent 时整体替换内置双页网格 */}
                    {showPanel === 'actions' && actionsContent && (
                        <div className="overflow-y-auto no-scrollbar">
                            {actionsContent}
                        </div>
                    )}
                    {/* Actions Panel (paginated: page 0 = 内置功能, page 1 = 外部服务, page 2 = 记忆链接) */}
                    {showPanel === 'actions' && !actionsContent && (
                        <div
                            className="overflow-y-auto no-scrollbar"
                            onTouchStart={handleActionsSwipeStart}
                            onTouchMove={handleActionsSwipeMove}
                            onTouchEnd={handleActionsSwipeEnd}
                            onClickCapture={handleActionsClickCapture}
                        >
                          <div className={`p-6 grid grid-cols-4 gap-8 ${actionsPage === 0 ? '' : 'hidden'}`}>
                            {/* 协同工作：独立窗口办正事（制作/改写文件、做美化） */}
                            <button onClick={() => onPanelAction('collaboration')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#7c6ee6]' : isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-500 border-indigo-100'}`}>
                                    <Briefcase className="w-6 h-6" weight="fill" />
                                </div>
                                <span className="text-xs font-bold">协同工作</span>
                            </button>

                            {/* 导出记录：把该角色全部聊天原文导出成 txt */}
                            <button onClick={() => onPanelAction('export-chat')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4]' : isDiscordStyle ? 'bg-slate-800 border-slate-600' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                                    <BookOpenText className="w-6 h-6" weight="bold" />
                                </div>
                                <span className="text-xs font-bold">导出记录</span>
                            </button>

                            {/* 掷骰子：D6 单骰，双方各自独立掷，落一张结果卡 */}
                            <button onClick={() => onPanelAction('dice')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-500 border-indigo-100'}`}>
                                    <span className="text-xl leading-none">🎲</span>
                                </div>
                                <span className="text-xs font-bold">掷骰子</span>
                            </button>

                            {/* 石头剪刀布：用户摇一摇随机出手势，落一张结果卡；角色侧由模型 [[RPS]] 标记出拳（同样本地随机） */}
                            <button onClick={() => onPanelAction('rps')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-emerald-300 border-emerald-400/20' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                                    <span className="text-xl leading-none">✊</span>
                                </div>
                                <span className="text-xs font-bold">猜拳</span>
                            </button>

                            {/* 见面：直接跳到该角色的见面模式（等同于进见面 App 并点击该角色） */}
                            <button onClick={() => onPanelAction('meetup')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-violet-300 border-violet-400/20' : 'bg-violet-50 text-violet-500 border-violet-100'}`}>
                                    <Sparkle className="w-6 h-6" weight="fill" />
                                </div>
                                <span className="text-xs font-bold">见面</span>
                            </button>

   {/* 群发：入口从输入栏收进 + 面板 */}
                            <button
                                onClick={() => { setShowPanel('none'); setShowGroupSend(true); }}
                                className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-sky-300 border-sky-400/20' : 'bg-sky-50 text-sky-500 border-sky-100'}`}>
                                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="9" cy="8" r="3" />
                                        <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
                                        <path d="M16 6.2a3 3 0 0 1 0 5.6" />
                                        <path d="M18.5 14.2c1.6.9 2.5 2.5 2.5 4.8" />
                                    </svg>
                                </div>
                                <span className="text-xs font-bold">群发</span>
                            </button>

                            {/* 情侣空间：邀请卡 / 空间入口 */}
                            <button onClick={() => onPanelAction('couple-space')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-pink-300 border-pink-400/20' : 'bg-pink-50 text-pink-500 border-pink-100'}`}>
                                    <UsersThree className="w-6 h-6" weight="bold" />
                                </div>
                                <span className="text-xs font-bold">情侣空间</span>
                            </button>

                            {/* 悄悄话：塞一张小纸条 */}
                            <button onClick={() => onPanelAction('send-whisper')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-amber-300 border-amber-400/20' : 'bg-amber-50 text-amber-600 border-amber-100'}`}>
                                    <EnvelopeSimple className="w-6 h-6" weight="bold" />
                                </div>
                                <span className="text-xs font-bold">悄悄话</span>
                            </button>

                            <button onClick={() => onPanelAction('transfer')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="transfer" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-orange-300 border-orange-400/20' : 'bg-orange-50 text-orange-400 border-orange-100'}`}>
                                    <Money className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">转账</span>
                            </button>

                            
                            <button onClick={() => onPanelAction('poke')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="poke" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 border-sky-400/20' : 'bg-sky-50 border-sky-100'}`}><img src="https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/1f449.png" alt="poke" className="w-6 h-6" /></div>)}
                                <span className="text-xs font-bold">戳一戳</span>
                            </button>

                            {toyEnabledForChar && (
                            <button onClick={() => onPanelAction('toy')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 border-rose-400/20' : 'bg-rose-50 border-rose-100'}`}><Sparkle className="w-6 h-6 text-rose-400" weight="fill" /></div>
                                <span className="text-xs font-bold">共振</span>
                            </button>
                            )}
                            
                            <button onClick={() => onPanelAction('archive')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="archive" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-400 border-indigo-100'}`}>
                                    <BookOpenText className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">{isSummarizing ? '归档中...' : '记忆归档'}</span>
                            </button>
                            
                            <button onClick={() => onPanelAction('settings')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="settings" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-slate-300 border-white/10' : 'bg-slate-50 text-slate-500 border-slate-100'}`}>
                                    <GearSix className="w-6 h-6" weight="bold" /></div>)}
                                <span className="text-xs font-bold">设置</span>
                            </button>
                            
                             {onFileSelect && (
                            <button onClick={() => chatFileInputRef.current?.click()} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-emerald-300 border-emerald-400/20' : 'bg-emerald-50 text-emerald-500 border-emerald-100'}`}>
                                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                        <path d="M14 3v5h5" />
                                        <path d="M9 13h6" />
                                        <path d="M9 17h4" />
                                    </svg>
                                </div>
                                <span className="text-xs font-bold">文件</span>
                            </button>
                            )}
                            <input type="file" ref={chatFileInputRef} className="hidden" accept={TEXT_FILE_ACCEPT} onChange={handleTextFileChange} />

                            <button onClick={() => chatImageInputRef.current?.click()} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="image" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-pink-300 border-pink-400/20' : 'bg-pink-50 text-pink-400 border-pink-100'}`}>
                                    <Image className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">相册</span>
                            </button>
                            <input type="file" ref={chatImageInputRef} className="hidden" accept="image/*" onChange={(e) => handleImageChange(e, 'chat')} />

                            {/* Regenerate Button */}
                            <button onClick={() => setRerollModalOpen(true)} disabled={!canReroll} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${canReroll ? (isDiscordStyle ? 'text-slate-200' : 'text-slate-600') : 'text-slate-300 opacity-50'}`}>
                                {acnh ? <AcnhActionTile kind="regenerate" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${canReroll ? (isDiscordStyle ? 'bg-slate-800 text-emerald-300 border-emerald-400/20' : 'bg-emerald-50 text-emerald-400 border-emerald-100') : (isDiscordStyle ? 'bg-slate-800 text-slate-600 border-white/10' : 'bg-slate-50 text-slate-300 border-slate-100')}`}>
                                    <ArrowsClockwise className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">重新生成</span>
                            </button>

                            {/* Ghost Send Button（角色代发；群聊未接 onGhostSend 时隐藏） */}
                            {onGhostSend && (
                            <button onClick={() => setGhostModalOpen(true)} className="flex flex-col items-center gap-2 active:scale-95 transition-transform">
                                <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                    <PencilSimpleLine className="w-6 h-6" weight="bold" />
                                </div>
                                <span className="text-xs font-bold">代发</span>
                            </button>
                            )}

                            {/* 情绪入口与日程共用同一个 Modal，但两者开关独立：日程关掉后仍能配置/关掉情绪 */}

                            {/* Schedule Button */}
                            <button onClick={() => onPanelAction('schedule')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="schedule" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-cyan-300 border-cyan-400/20' : 'bg-cyan-50 text-cyan-500 border-cyan-100'}`}>
                                    <CalendarBlank className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">日程/情绪</span>
                            </button>

                          </div>

                          {/* Page 1: 外部服务 */}
                          <div className={`p-6 grid grid-cols-4 gap-8 ${actionsPage === 1 ? '' : 'hidden'}`}>
                            {/* Proactive Message Button（从第一页移到第二页） */}
                            <button onClick={() => onPanelAction('proactive')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform relative ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="proactive" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isProactiveActive ? (isDiscordStyle ? 'bg-violet-500/15 text-violet-300 border-violet-400/30' : 'bg-violet-50 text-violet-500 border-violet-200') : (isDiscordStyle ? 'bg-slate-800 text-slate-400 border-white/10' : 'bg-slate-50 text-slate-400 border-slate-100')}`}>
                                    <ChatCircleDots className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">主动消息</span>
                                {isProactiveActive && <span className={`absolute top-0 right-1 w-2.5 h-2.5 rounded-full border-2 ${isDiscordStyle ? 'bg-violet-400 border-slate-900' : 'bg-violet-500 border-white'}`} />}
                            </button>

                            <button
                              onClick={() => {
                                if (!mcdConfigured) { onPanelAction('mcd-not-configured'); return; }
                                onPanelAction(mcdActivated ? 'mcd-end' : 'mcd-request');
                              }}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'} ${!mcdConfigured ? 'opacity-50' : ''}`}
                            >
                              {acnh ? <div className="relative"><AcnhActionTile kind="mcd" />{mcdActivated && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#fc736d] border-2 border-white" />}</div> : (
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${
                                  mcdActivated
                                    ? (isDiscordStyle ? 'bg-yellow-500/20 text-yellow-300 border-yellow-400/40' : 'bg-yellow-100 text-yellow-700 border-yellow-300')
                                    : (isDiscordStyle ? 'bg-slate-800 text-yellow-300 border-yellow-400/20' : 'bg-yellow-50 text-yellow-600 border-yellow-100')
                              }`}>
                                  <ForkKnife className="w-6 h-6" weight="bold" />
                                  {mcdActivated && <span className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 ${isDiscordStyle ? 'bg-yellow-300 border-slate-900' : 'bg-yellow-500 border-white'}`} />}
                              </div>)}
                              <span className="text-xs font-bold">{mcdActivated ? '结束麦请求' : '麦当劳'}</span>
                            </button>

                            {/* 瑞幸 MCP (与麦当劳同构) */}
                            <button
                              onClick={() => {
                                if (!luckinConfigured) { onPanelAction('luckin-not-configured'); return; }
                                onPanelAction(luckinActivated ? 'luckin-end' : 'luckin-request');
                              }}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'} ${!luckinConfigured ? 'opacity-50' : ''}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${
                                  luckinActivated
                                    ? (isDiscordStyle ? 'bg-[#0B1F3A]/30 text-[#C6A15B] border-[#C6A15B]/40' : 'bg-[#0B1F3A] text-[#C6A15B] border-[#0B1F3A]')
                                    : (isDiscordStyle ? 'bg-slate-800 text-[#C6A15B] border-[#C6A15B]/20' : 'bg-[#0B1F3A]/5 text-[#0B1F3A] border-[#0B1F3A]/15')
                              }`}>
                                  <Coffee className="w-6 h-6" weight="bold" />
                                  {luckinActivated && <span className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 ${isDiscordStyle ? 'bg-[#C6A15B] border-slate-900' : 'bg-[#C6A15B] border-white'}`} />}
                              </div>
                              <span className="text-xs font-bold">{luckinActivated ? '结束瑞一杯' : '瑞一杯'}</span>
                            </button>

                            {/* 魔法棒·发一张 HTML 卡片：用户写提示词让 AI 生成（或直接粘贴）一张卡片发给角色 */}
                            <button
                              onClick={() => onPanelAction('html-cast')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform relative ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              {acnh ? <AcnhActionTile kind="html" /> : (
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-gradient-to-br from-fuchsia-50 to-violet-50 ${
                                  isDiscordStyle ? 'text-fuchsia-300 border-fuchsia-400/20' : 'text-fuchsia-500 border-fuchsia-100'
                              }`}>
                                  <MagicWand className="w-6 h-6" weight="fill" />
                              </div>)}
                              <span className="text-xs font-bold">魔法棒</span>
                            </button>

                            {/* 发照片·双向生图：用户写提示词让 AI 生成一张自己的照片（锁脸+预设）发给角色 */}
                            <button
                              onClick={() => onPanelAction('selfie-cast')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform relative ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              {acnh ? <AcnhActionTile kind="image" /> : (
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-gradient-to-br from-pink-50 to-rose-50 ${
                                  isDiscordStyle ? 'text-pink-300 border-pink-400/20' : 'text-pink-500 border-pink-100'
                              }`}>
                                  <Image className="w-6 h-6" weight="bold" />
                              </div>)}
                              <span className="text-xs font-bold">发照片</span>
                            </button>

                            {/* 查岗·突击照：偷偷看他现在的照片，可能被发现 */}
                            <button
                              onClick={() => onPanelAction('checkin')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform relative ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              {acnh ? <AcnhActionTile kind="image" /> : (
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-gradient-to-br from-sky-50 to-indigo-50 ${
                                  isDiscordStyle ? 'text-sky-300 border-sky-400/20' : 'text-sky-500 border-sky-100'
                              }`}>
                                  <Eye className="w-6 h-6" weight="bold" />
                              </div>)}
                              <span className="text-xs font-bold">查岗</span>
                            </button>

                            {/* 线下模式：tap = 开关（含开场旁白 / 分隔消息）；长按 = 进设置 */}
                            <button
                              onClick={() => onPanelAction('offline-toggle')}
                              onContextMenu={(e) => { e.preventDefault(); onPanelAction('offline-settings'); }}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform relative ${isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${
                                  offlineEnabled
                                    ? (isDiscordStyle ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/40' : 'bg-indigo-500 text-white border-indigo-500')
                                    : (isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-500 border-indigo-100')
                              }`}>
                                  <FilmScript className="w-6 h-6" weight="bold" />
                                  {offlineEnabled && <span className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 ${isDiscordStyle ? 'bg-indigo-400 border-slate-900' : 'bg-indigo-500 border-white'}`} />}
                              </div>
                              <span className="text-xs font-bold">{offlineEnabled ? '线下中' : '线下模式'}</span>
                            </button>

                            {/* 番外：打开全屏番外生成页（副 API 生成小说式番外，收藏到「拾光」） */}
                            <button
                              type="button"
                              onClick={() => onPanelAction('fanwai')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-amber-300 border-amber-400/20' : 'bg-amber-50 text-amber-500 border-amber-100'}`}>
                                  <Feather className="w-6 h-6" weight="bold" />
                              </div>
                              <span className="text-xs font-bold">番外</span>
                            </button>

                            {/* HTML 模块模式：tap = 切换开关 (注入提示词); 长按打开自定义提示词设置 */}
                            <button
                              onClick={() => onPanelAction('html-mode-toggle')}
                              onContextMenu={(e) => { e.preventDefault(); onPanelAction('html-mode-settings'); }}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform relative ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              {acnh ? <div className="relative"><AcnhActionTile kind="html" />{htmlModeEnabled && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#b77dee] border-2 border-white" />}</div> : (
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${
                                  htmlModeEnabled
                                    ? (isDiscordStyle ? 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/40' : 'bg-fuchsia-100 text-fuchsia-600 border-fuchsia-200')
                                    : (isDiscordStyle ? 'bg-slate-800 text-fuchsia-300 border-fuchsia-400/20' : 'bg-fuchsia-50 text-fuchsia-500 border-fuchsia-100')
                              }`}>
                                  <Code className="w-6 h-6" weight="bold" />
                                  {htmlModeEnabled && <span className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 ${isDiscordStyle ? 'bg-fuchsia-400 border-slate-900' : 'bg-fuchsia-500 border-white'}`} />}
                              </div>)}
                              <span className="text-xs font-bold">{htmlModeEnabled ? 'HTML已开' : 'HTML模式'}</span>
                            </button>

                            {/* 「展示思考」按钮：tap → 直接打开思考链设置弹窗（含开关），不再做 inline toggle */}
                            <button
                              onClick={() => onPanelAction('thinking-settings')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              {acnh ? <div className="relative"><AcnhActionTile kind="thinking" />{showThinkingChain && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#889df0] border-2 border-white" />}</div> : (
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${
                                  showThinkingChain
                                    ? (isDiscordStyle ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/40' : 'bg-indigo-100 text-indigo-600 border-indigo-200')
                                    : (isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-500 border-indigo-100')
                              }`}>
                                  <Brain className="w-6 h-6" weight="bold" />
                                  {showThinkingChain && <span className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 ${isDiscordStyle ? 'bg-indigo-400 border-slate-900' : 'bg-indigo-500 border-white'}`} />}
                              </div>)}
                              <span className="text-xs font-bold">{showThinkingChain ? '思考已开' : '展示思考'}</span>
                            </button>

                            {/* 聊天装扮：打开该角色专属的「聊天细节微调」弹窗（跟随全局 / 单独定制，不用写 CSS） */}
                            <button
                              onClick={() => onPanelAction('fine-tune')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#5fae6e]' : isDiscordStyle ? 'bg-slate-800 text-teal-300 border-teal-400/20' : 'bg-teal-50 text-teal-500 border-teal-100'}`}>
                                  <FadersHorizontal className="w-6 h-6" weight="bold" />
                              </div>
                              <span className="text-xs font-bold">聊天装扮</span>
                            </button>

                            {/* 白框：打开该角色专属的「白框自定义 CSS」弹窗 */}
                            <button
                              onClick={() => onPanelAction('chrome-css')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#b77dee]' : isDiscordStyle ? 'bg-slate-800 text-pink-300 border-pink-400/20' : 'bg-pink-50 text-pink-500 border-pink-100'}`}>
                                  <PencilSimple className="w-6 h-6" weight="bold" />
                              </div>
                              <span className="text-xs font-bold">白框</span>
                            </button>

                            {/* 提示音：打开该角色专属的「白框提示音」弹窗（挨着白框，独立于白框可绑定/解绑） */}
                            <button
                              onClick={() => onPanelAction('chrome-sound')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#e0994a]' : isDiscordStyle ? 'bg-slate-800 text-amber-300 border-amber-400/20' : 'bg-amber-50 text-amber-500 border-amber-100'}`}>
                                  <BellSimpleRinging className="w-6 h-6" weight="bold" />
                              </div>
                              <span className="text-xs font-bold">提示音</span>
                            </button>

                            {/* 聊天记录管理：只读分页浏览 + TXT 导入导出 */}
                            <button
                              onClick={() => onPanelAction('record-manager')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#8f674a]' : isDiscordStyle ? 'bg-slate-800 text-teal-300 border-teal-400/20' : 'bg-teal-50 text-teal-600 border-teal-100'}`}>
                                <BookOpenText className="w-6 h-6" weight="bold" />
                              </div>
                              <span className="text-xs font-bold">记录管理</span>
                            </button>
                          </div>

                          {/* Page 2: 本轮记忆修补。单独成页，避免挤压常用功能。 */}
                          <div className={`${actionsPage === 2 ? 'flex' : 'hidden'} min-h-[13rem] px-6 py-5 flex-col items-center justify-center text-center`}>
                            <div className={`mb-3 text-[9px] font-bold uppercase tracking-[.24em] ${isDiscordStyle ? 'text-purple-300/55' : acnh ? 'text-[#8f7658]/65' : 'text-purple-400/55'}`}>
                              memory repair
                            </div>
                            <button
                              onClick={() => onPanelAction('memory-link')}
                              className={`group w-full max-w-[19rem] flex items-center gap-4 rounded-[1.4rem] px-5 py-4 text-left active:scale-[.98] transition-all border ${
                                acnh
                                  ? 'bg-white/70 border-[#e6dab4] text-[#725d42] shadow-sm'
                                  : isDiscordStyle
                                    ? 'bg-slate-800/80 border-purple-400/20 text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,.18)]'
                                    : 'bg-gradient-to-br from-purple-50 to-indigo-50/70 border-purple-100 text-slate-700 shadow-[0_12px_28px_rgba(124,58,237,.10)]'
                              }`}
                            >
                              <span className={`w-14 h-14 shrink-0 rounded-2xl grid place-items-center transition-transform group-active:scale-95 ${
                                acnh
                                  ? 'bg-[#efe5ce] text-[#8f674a]'
                                  : isDiscordStyle
                                    ? 'bg-purple-400/10 text-purple-300'
                                    : 'bg-white/85 text-purple-500 shadow-sm'
                              }`}>
                                <LinkSimple className="w-6 h-6" weight="bold" />
                              </span>
                              <span className="min-w-0">
                                <span className="block text-sm font-bold">记忆链接</span>
                                <span className={`block mt-1 text-[10px] leading-5 ${isDiscordStyle ? 'text-slate-400' : acnh ? 'text-[#8f7658]' : 'text-slate-400'}`}>
                                  查看刚才经过的记忆，原地修补不准确的地方
                                </span>
                              </span>
                            </button>
                          </div>

                          {/* 翻页指示器 */}
                          <div className="flex items-center justify-center gap-3 pb-3 -mt-2">
                            <button
                              type="button"
                              aria-label="第 1 页"
                              onClick={() => setActionsPage(0)}
                              className={`w-2 h-2 rounded-full transition-all ${actionsPage === 0 ? (isDiscordStyle ? 'bg-slate-200 w-5' : 'bg-slate-500 w-5') : (isDiscordStyle ? 'bg-slate-600' : 'bg-slate-300')}`}
                            />
                            <button
                              type="button"
                              aria-label="第 2 页"
                              onClick={() => setActionsPage(1)}
                              className={`w-2 h-2 rounded-full transition-all ${actionsPage === 1 ? (isDiscordStyle ? 'bg-slate-200 w-5' : 'bg-slate-500 w-5') : (isDiscordStyle ? 'bg-slate-600' : 'bg-slate-300')}`}
                            />
                            <button
                              type="button"
                              aria-label="第 3 页"
                              onClick={() => setActionsPage(2)}
                              className={`w-2 h-2 rounded-full transition-all ${actionsPage === 2 ? (isDiscordStyle ? 'bg-slate-200 w-5' : 'bg-purple-500 w-5') : (isDiscordStyle ? 'bg-slate-600' : 'bg-slate-300')}`}
                            />
                          </div>
                        </div>
                     )}
                     {showPanel === 'chars' && (
                        <div className="p-5 space-y-6 overflow-y-auto no-scrollbar">
                            <div>
                                <button
                                    type="button"
                                    onClick={() => setIsBubbleSectionOpen(prev => !prev)}
                                    aria-expanded={isBubbleSectionOpen}
                                    className="w-full flex items-center justify-between gap-3 px-1 py-1 text-left"
                                >
                                    <span>
                                        <span className="block text-xs font-bold text-slate-400 tracking-wider uppercase">气泡样式 · 当前角色</span>
                                        <span className="block mt-1 text-[10px] text-slate-400">{isBubbleSectionOpen ? '选择或管理当前角色的气泡' : '已折叠 · 点此展开'}</span>
                                    </span>
                                    <span className={`text-slate-400 transition-transform ${isBubbleSectionOpen ? 'rotate-180' : ''}`} aria-hidden>⌄</span>
                                </button>
                                {isBubbleSectionOpen && <div className="mt-3">
                                <div className="flex justify-end px-1 mb-2">
                                    <span className="text-[10px] text-slate-400">新气泡去「气泡工坊」App 制作</span>
                                </div>
                                {customThemes.length > 6 && (
                                    <input
                                        value={bubbleSearch}
                                        onChange={e => setBubbleSearch(e.target.value)}
                                        placeholder="搜索我的气泡…"
                                        className="w-full mb-2.5 px-3 py-2 rounded-xl bg-white/70 border border-slate-200 text-xs focus:outline-none focus:border-indigo-300"
                                    />
                                )}
                                <div className="flex flex-wrap gap-2 px-1 max-h-48 overflow-y-auto no-scrollbar pb-1">
                                    {(bubbleSearch.trim() ? [] : Object.values(PRESET_THEMES)).map(t => (
                                        <button key={t.id} onClick={() => onUpdateTheme(t.id)} className={`flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border transition-all ${activeThemeId === t.id ? 'bg-primary text-white border-primary shadow-md' : 'bg-white border-slate-200 text-slate-600'}`}>
                                            <span className="flex -space-x-1">
                                                <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.user?.backgroundColor || '#6366f1' }} />
                                                <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.ai?.backgroundColor || '#ffffff' }} />
                                            </span>
                                            {t.name}
                                            {activeThemeId === t.id && <span aria-hidden>✓</span>}
                                        </button>
                                    ))}
                                    {customThemes
                                        .filter(t => !bubbleSearch.trim() || (t.name || '').toLowerCase().includes(bubbleSearch.trim().toLowerCase()))
                                        .map(t => {
                                            const inUseCount = characters.filter(c => (c as any).bubbleStyle === t.id).length;
                                            const pendingDelete = pendingDeleteThemeId === t.id;
                                            return (
                                                <div key={t.id} className={`flex items-center rounded-2xl border transition-all overflow-hidden ${activeThemeId === t.id ? 'bg-indigo-500 border-indigo-500 text-white shadow-md' : 'bg-indigo-50 border-indigo-100 text-indigo-600'}`}>
                                                    <button onClick={() => onUpdateTheme(t.id)} className="flex items-center gap-1.5 pl-3.5 pr-1.5 py-2 text-xs font-bold active:scale-95 transition-transform">
                                                        <span className="flex -space-x-1">
                                                            <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.user?.backgroundColor || '#6366f1' }} />
                                                            <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.ai?.backgroundColor || '#ffffff' }} />
                                                        </span>
                                                        {t.name}
                                                        {activeThemeId === t.id && <span aria-hidden>✓</span>}
                                                        {inUseCount > 0 && activeThemeId !== t.id && (
                                                            <span className="text-[9px] font-normal opacity-70">{inUseCount}人在用</span>
                                                        )}
                                                    </button>
                                                    {/* 删除两步确认：第一下变红色「确删」，3 秒不点自动还原 */}
                                                    {pendingDelete ? (
                                                        <button
                                                            onClick={(e) => { e.stopPropagation(); setPendingDeleteThemeId(null); onRemoveTheme(t.id); }}
                                                            className="px-2 py-2 text-[10px] font-bold bg-red-500 text-white self-stretch"
                                                        >
                                                            确删
                                                        </button>
                                                    ) : (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPendingDeleteThemeId(t.id);
                                                                setTimeout(() => setPendingDeleteThemeId(cur => (cur === t.id ? null : cur)), 3000);
                                                            }}
                                                            aria-label={`删除气泡 ${t.name}`}
                                                            className={`pr-2.5 pl-1 py-2 text-sm leading-none opacity-45 hover:opacity-100 transition-opacity ${activeThemeId === t.id ? 'text-white' : 'text-indigo-400'}`}
                                                        >
                                                            ×
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    {bubbleSearch.trim() && customThemes.every(t => !(t.name || '').toLowerCase().includes(bubbleSearch.trim().toLowerCase())) && (
                                        <div className="text-[11px] text-slate-400 px-1 py-2">没有叫「{bubbleSearch.trim()}」的气泡～</div>
                                    )}
                                </div>
                                </div>}
                            </div>
                            <div>
                                <h3 className="text-xs font-bold text-slate-400 px-1 tracking-wider uppercase mb-3">切换会话</h3>
                                <div className="space-y-3">
                                    {characters.map(c => {
                                        const unread = c.id !== activeCharacterId ? (unreadMessages[c.id] || 0) : 0;
                                        return (
                                        <div key={c.id} onClick={() => onCharSelect(c.id)} className={`flex items-center gap-4 p-3 rounded-[20px] border cursor-pointer ${c.id === activeCharacterId ? 'bg-white border-primary/30 shadow-md' : 'bg-white/50 border-transparent'}`}>
                                            <div className="relative shrink-0">
                                                <img src={c.avatar} className="w-12 h-12 rounded-2xl object-cover" />
                                                {unread > 0 && (
                                                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_8px_rgba(244,63,94,0.6)] ring-2 ring-white" aria-label={`${unread} 条未读消息`}>{unread > 99 ? '99+' : unread}</span>
                                                )}
                                            </div>
                                            <div className="flex-1"><div className="font-bold text-sm text-slate-700">{c.name}</div><div className="text-xs text-slate-400 truncate">{c.description}</div></div>
                                        </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* 带说明重Roll弹层 */}
            {rerollModalOpen && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setRerollModalOpen(false)}>
                    <div className="w-full max-w-md rounded-t-2xl bg-white p-4 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
                        <div className="mb-1 text-base font-bold">带说明重Roll</div>
                        <div className="mb-3 text-xs text-slate-500">说说上一轮哪里不对、这次想要什么样。留空就直接重Roll。</div>
                        <textarea
                            value={rerollNoteText}
                            onChange={(e) => setRerollNoteText(e.target.value)}
                            rows={4}
                            placeholder="例如：上一轮太短了，而且把我说的地点搞错了"
                            className="w-full resize-none rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-800"
                        />
                        <div className="mt-3 flex gap-2">
                            <button
                                onClick={() => { setRerollModalOpen(false); setRerollNoteText(''); }}
                                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-bold dark:border-slate-700"
                            >取消</button>
                            <button
                                onClick={() => { setRerollModalOpen(false); const n = rerollNoteText.trim(); setRerollNoteText(''); onReroll(n || undefined); }}
                                className="flex-[2] rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white dark:bg-slate-100 dark:text-slate-900"
                            >重Roll</button>
                        </div>
                    </div>
                </div>
            )}

            {/* 角色代发弹层 */}
            {ghostModalOpen && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setGhostModalOpen(false)}>
                    <div className="w-full max-w-md rounded-t-2xl bg-white p-4 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
                        <div className="mb-1 text-base font-bold">以 TA 的身份发送</div>
                        <div className="mb-3 text-xs text-slate-500">这条消息会以角色本人的口吻进入对话，TA 之后会把它当成自己说过的话。</div>
                        <textarea
                            value={ghostText}
                            onChange={(e) => setGhostText(e.target.value)}
                            rows={4}
                            placeholder="写下要替 TA 说的话…"
                            className="w-full resize-none rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-800"
                        />
                        <div className="mt-3 flex gap-2">
                            <button
                                onClick={() => { setGhostModalOpen(false); setGhostText(''); }}
                                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-bold dark:border-slate-700"
                            >取消</button>
                            <button
                                disabled={!ghostText.trim()}
                                onClick={() => { const t = ghostText.trim(); if (!t) return; setGhostModalOpen(false); setGhostText(''); onGhostSend?.(t); }}
                                className="flex-[2] rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
                            >发送</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
        {/* 情绪印章盒：Portal 到 body（固定弹出，不被输入框裁剪）；点 user 头像触发 */}
        {showStampBox && createPortal(
            <div className="fixed inset-0 z-[70]" onClick={() => setShowStampBox(false)}>
                <div
                    onClick={e => e.stopPropagation()}
                    className={`absolute bottom-28 right-5 rounded-2xl shadow-xl border p-3 w-60 animate-[stamp-in_.3s_ease-out] ${isDiscordStyle ? 'bg-slate-800 border-white/10' : 'bg-white border-orange-200'}`}
                >
                    <div className={`text-[10px] font-bold mb-2 px-0.5 ${isDiscordStyle ? 'text-slate-300' : 'text-slate-500'}`}>今天的心情，盖个章吧（当天有效）</div>
                    <div className="grid grid-cols-2 gap-1.5">
                        {MOOD_STAMPS.map(def => {
                            const active = activeStamp?.id === def.id;
                            return (
                                <button key={def.id} onClick={() => pickStamp(def)}
                                    className={`flex flex-col items-center gap-0.5 py-2.5 rounded-xl border transition-all active:scale-95 ${
                                        active ? 'bg-orange-50 border-orange-300 ring-1 ring-orange-300'
                                        : isDiscordStyle ? 'bg-slate-700/40 border-white/5 hover:border-white/20'
                                        : 'bg-white border-slate-100 hover:border-orange-200'}`}>
                                    <span className="text-2xl" style={active ? { animation: 'stamp-in .35s ease-out' } : undefined}>{def.emoji}</span>
                                    <span className={`text-[10px] font-bold ${active ? 'text-orange-500' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>{def.label}</span>
                                    <span className={`text-[9px] ${isDiscordStyle ? 'text-slate-400' : 'text-slate-400'}`}>{def.hint}</span>
                                </button>
                            );
                        })}
                    </div>
                    <div className={`text-[9px] mt-2 px-0.5 ${isDiscordStyle ? 'text-slate-500' : 'text-slate-300'}`}>{activeStamp ? `已盖「${activeStamp.label}」· 再点可撕掉` : '他会自然接住你的状态'}</div>
                </div>
            </div>,
            document.body,
        )}
        </>
    );
};

export default React.memo(ChatInputArea);

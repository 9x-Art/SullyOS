import React, { useState, useEffect, useRef, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../context/OSContext';
import { buildForwardPlan } from '../utils/contactChat';
import { resolveComfort } from '../utils/comfortStyle';
import { captureExplicitFeedback, moodToSituation } from '../utils/comfortFeedback';
import { getLastUserMood } from '../utils/emotionApply';
import { speechToneHint, type SpeechTone } from '../utils/companion/doubaoProtocol';
import {
    createTanxinSession,
    appendTanxinTurn,
    TanxinSession,
    createFanwaiBook,
    addRerollVersion,
    addContinueChapter,
    switchVersion,
    switchChapter,
    getCurrentVersion,
    FanwaiBook,
    addGag,
    randomGag,
    getFanwaiBooks,
    getTanxinSessions,
    deleteFanwaiBook,
    getFanwaiStyleConfig,
    saveFanwaiStyleConfig,
    type FanwaiStyleConfig,
    type FanwaiStyleTone,
    type FanwaiStyleFlavor,
} from '../utils/archives';
import { talkHeart, generateFanwai, rerollFanwai, continueFanwai } from '../utils/fanwaiEngine';
import { getFanwaiApi, normalizeChatBaseUrl, resolveFanwaiApi as resolveFanwaiApiConfig } from '../utils/fanwaiApi';
import { generateFanwai as generateShelfFanwai, createFanwaiStoryId } from '../utils/fanwaiGenerator';
import { runIdeaSelection, fallbackSelection } from '../utils/fanwaiIdea';
import { buildMemoryContext } from '../utils/memoryPalace/buildMemoryContext';
import FanwaiSettingsModal from '../components/fanwai/FanwaiSettingsModal';
import FanwaiGeneratePage from '../components/fanwai/FanwaiGeneratePage';
import { fanwaiTaskStore, useFanwaiTaskDeepLink } from '../utils/fanwai/fanwaiTaskStore';
import GameCardModal from '../components/chat/GameCardModal';
import ChatRecordManager from '../components/chat/ChatRecordManager';
import { saveCollectionCard, getCollectionCards, resolveCardWing } from '../utils/collectionStore';
import { JarDropOverlay, getTagAccent, TAG_TO_ACCENT, type AccentTone } from './JarDropOverlay';
import './collectionHall.css';
import { DB } from '../utils/db';
import { getCoupleSpace, addWhisper, coupleInviteText, whisperText, buildInviteMeta, markInvitePending, respondToCoupleInvite, findLegacyPendingInvite } from '../utils/coupleSpace';
import CoupleSpacePanel from '../components/chat/CoupleSpacePanel';
import { shareOrDownloadBlob } from '../utils/shareExport';
import ChatHistoryCleanupModal from '../components/chat/ChatHistoryCleanupModal';
import type { ChatCleanupPlan } from '../utils/chatHistoryCleanup';
import { CollaborationStore } from '../features/collaboration/store';
import type { CollaborationTransferMessage } from '../features/collaboration/types';
import type { CollaborationInstallableArtifact } from '../features/collaboration/types';
import {
    installableToCharacterPatch,
    installableToChatTheme,
    installableToThemePatch,
    installableToWorldbooks,
    validateInstallableArtifact,
} from '../features/collaboration/makers';
import { upsertMountedWorldbooks } from '../utils/worldbook';
// 表情包多格式导入（图片 / json / txt / docx）
import { importEmojiImages, parseEmojiFile, type ParsedEmoji } from '../utils/emojiImport';

// ── 旧「番外 / 谈心」聊天内嵌面板：已下线（2026-11-09，用户选方案 A）──
// 番外已换成 qs「拾光」：加号面板「番外」→ FanwaiGeneratePage → 收藏进拾光 App。
// 谈心与旧番外共用同一面板，随之下线。旧引擎（archives / fanwaiEngine / fanwaiApi /
// FanwaiSettingsModal）与 localStorage 里的旧番外/谈心数据全部保留，没有删任何数据；
// 把下面的开关改回 true 即可一键恢复旧入口。
const LEGACY_FANWAI_TANXIN_ENABLED = false;

const CollaborationWindow = React.lazy(() => import('../features/collaboration/CollaborationWindow'));
import { Message, MessageType, MemoryFragment, Emoji, EmojiCategory, DailySchedule, ScheduleSlot, AppID, CustomSticker } from '../types';
import { processImage, readTextFile } from '../utils/file';
import { safeResponseJson, extractContent } from '../utils/safeApi';
import { ChatParser } from '../utils/chatParser';
import { getCharWallet, addWalletTransaction, settleWallet } from '../utils/charWallet';
import { buildChatFineTuneCss, mergeChatFineTune } from '../utils/chatFineTuneCss';
import ChatFineTunePanel from '../components/chat/ChatFineTunePanel';
import { generateImageDataUri } from '../utils/imageGenConfig';
import { setCheckinRequestListener } from '../utils/checkin';
import { setSlangWriteListener, setSlangForwardListener, saveSlangEntry } from '../utils/slangStorage';
import { FadersHorizontal } from '@phosphor-icons/react';

import { generateDailyScheduleForChar, isScheduleFeatureOn } from '../utils/scheduleGenerator';
import { maybeAutoSoloDiary } from '../utils/soloDiary';
import { getDailyScheduleForChar } from '../utils/dailySchedule';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { resolveCharTimeZone } from '../utils/timezone';
import { generateSlotTheater } from '../utils/theaterGenerator';
import TheaterPlayer from '../components/schedule/TheaterPlayer';
import { formatMessageWithTime, normalizeMessageContent } from '../utils/messageFormat';
import { trackEvent } from '../utils/analytics';
import { getRoomLabel } from '../utils/memoryPalace/types';
import { retrieveMemories } from '../utils/memoryPalace/pipeline';
// 私聊「线下模式」（在线上玩线下）：配置 / 解析 / prompt / 设置弹窗
import type { OfflineConfig } from '../types';
import { normalizeOfflineConfig, isOfflineEnabled } from '../utils/offlineMode/offlineSettings';
import { buildOfflineDividerContent, buildOfflineOpeningRequest } from '../utils/offlineMode/offlinePrompts';
import { addStylePref, decideCharStyleObs } from '../utils/stylePrefs';
import OfflineSettingsModal from '../components/chat/OfflineSettingsModal';
import { XhsMcpClient, extractNotesFromMcpData, normalizeXhsLiteDetail } from '../utils/xhsMcpClient';
import { extractWebpageContent, detectFirstUrl, detectXhsShortUrl, extractXhsShareTitle, isXhsUrl, extractXhsNoteId, expandShortUrl, type ExtractedWebpage } from '../utils/webpageExtractor';
import { extractAndSaveMemos } from '../utils/memoStorage';
import { isVideoShareUrl, parseVideoShareUrl } from '../utils/videoParser';
import { isWeiboUrl, hasWeiboShareMarker, parseWeiboShareText } from '../utils/weiboShare';
import { pollShareTarget, consumePendingShare, peekPendingShare, clearPendingShare } from '../utils/shareTarget';
import { isDevDebugAvailable } from '../utils/devDebug';
import { resolveLifeRecordCard } from '../utils/lifeRecords';
import { isMcdConfigured } from '../utils/mcdMcpClient';
import { isMcdActivatedInMessages, MCD_ACTIVATE_TRIGGER, MCD_DEACTIVATE_TRIGGER } from '../utils/mcdToolBridge';
import { isLuckinConfigured } from '../utils/luckinMcpClient';
import { isLuckinActivatedInMessages, LUCKIN_ACTIVATE_TRIGGER, LUCKIN_DEACTIVATE_TRIGGER } from '../utils/luckinToolBridge';
import MessageItem, { ThinkingChainBlock } from '../components/chat/MessageItem';
import HtmlCard from '../components/chat/HtmlCard';
import McdMiniApp from '../components/mcd/McdMiniApp';
import LuckinMiniApp from '../components/luckin/LuckinMiniApp';
import LuckinLocationModal from '../components/luckin/LuckinLocationModal';
import HuishenModal from '../components/chat/HuishenModal';
import LuckinHelpModal from '../components/luckin/LuckinHelpModal';
import { PRESET_THEMES, DEFAULT_ARCHIVE_PROMPTS } from '../components/chat/ChatConstants';
import { resolveChatTheme } from '../utils/groupChat/theme';
import ChatHeader from '../components/chat/ChatHeaderShell';
import CharacterEntryTransition from '../components/chat/CharacterEntryTransition';
import ChromeCssEditor from '../components/chat/ChromeCssEditor';
import ChatInputArea from '../components/chat/ChatInputArea';
import MemoryRepairPortal, { type CalibrationTab } from '../components/chat/MemoryRepairPortal';
import { acceptRevision, type TurnPreview, type RevisionMode } from '../utils/chatTurnRevision';
import { previewTurnRevision } from '../utils/chatTurnGeneration';
import { readChatTranslationConfig } from '../utils/chatOutputStylePrompt';
import { acquireChatReply } from '../utils/chatReplyLock';
import ChatModals from '../components/chat/ChatModals';
import Modal from '../components/os/Modal';
import ProactiveSettingsModal from '../components/chat/ProactiveSettingsModal';
import ThinkingChainSettingsModal from '../components/chat/ThinkingChainSettingsModal';
import HtmlCastModal from '../components/chat/HtmlCastModal';
import SelfieCastModal from '../components/chat/SelfieCastModal';
import { useChatAI } from '../hooks/useChatAI';
import { cleanTextForTts, parseVoiceOutput } from '../utils/minimaxTts';
import { collectVoiceBatchSubtitle, isPoisonedVoiceSubtitle } from '../utils/voiceSubtitle';
import { synthesizeSpeechDetailed, characterHasVoice } from '../utils/ttsRouter';
import { resolveMiniMaxApiKey } from '../utils/minimaxApiKey';
import { resolveFishAudioApiKey, stripFishMarkupForDisplay, cleanTextForTtsFish } from '../utils/fishAudioTts';
import { resolveTtsProvider } from '../utils/ttsProvider';
import { isInstantConfigReady, loadInstantConfig } from '../utils/instantPushClient';
import { resolveActiveSound, playWhiteboxSound, unlockWhiteboxAudio, parseWhiteboxSound, upsertWhiteboxSound, stripWhiteboxSoundDirective, WhiteboxSound } from '../utils/whiteboxSound';
import WhiteboxSoundEditor from '../components/chat/WhiteboxSoundEditor';
import { normalizeTranslationLangLabel } from '../utils/translationLang';
import '../utils/huishen';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import {
    CONTEXT_RANGE_POLICY_VERSION,
    computeContextRangeSnapshot,
    countMessagesFrom,
    getMemoryPalaceHighWaterMarkForContext,
    loadCharacterContextRange,
    type ContextRangeMode,
} from '../utils/chatContextRange';
// 来信（重要日子角色主动写信，自 ShinQ-qs 移植）
import { generateLetter, extractImageMarkers } from '../utils/letter/generator';
import { saveLetterReply, letterReplyMeta } from '../utils/letter/reply';
import { indexLetterToPalace } from '../utils/letter/letterMemory';
import {
    localDateKey as letterLocalDateKey, readLastSeenDate, writeLastSeenDate,
    hasLetterWritten, markLetterWritten, resolveLetterTrigger, isLetterEligible, isLetterEnabled,
} from '../utils/letter/letterTrigger';
import LetterEnvelope from '../components/letter/LetterEnvelope';
import { checkSpecialDatesDetailed } from '../utils/letterSpecialDates';
import { LETTER_TONES } from '../utils/letter/tonePresets';
import { hybridSearch } from '../utils/memoryPalace/hybridSearch';
import type { LetterRecord, LetterOccasion, LetterToneId, Anniversary } from '../types';

const COLLECTION_EMOTION_TAG_PRESETS = ['温柔', '想念', '安心', '心动', '委屈', '好笑', '酸涩', '珍贵'];

function normalizeCollectionEmotionTags(value: string): string[] {
    return Array.from(new Set(value.split(/[，,\s]+/).map(tag => tag.trim()).filter(Boolean)));
}

const VOICE_LANG_LABELS: Record<string, string> = { en: 'English', ja: '日本語', ko: '한국어', fr: 'Français', es: 'Español' };
type InstantToolUiStatus = {
    charId: string;
    phase: 'running' | 'continuing' | 'done' | 'failed';
    text: string;
    sessionId?: string;
    updatedAt?: number;
};


const ArchivesView: React.FC<{
 charId: string;
 subTab: 'fanwai' | 'tanxin';
 onSetSubTab: (t: 'fanwai' | 'tanxin') => void;
 refreshKey: number;
 onReadFanwai: (book: FanwaiBook) => void;
 onReadTanxin: (session: TanxinSession) => void;
 onForwardFanwai: (book: FanwaiBook) => void;
 onBack: () => void;
}> = ({
 charId,
 subTab,
 onSetSubTab,
 refreshKey,
 onReadFanwai,
 onReadTanxin,
 onForwardFanwai,
 onBack,
}) => {
 const [fanwaiList, setFanwaiList] = React.useState<FanwaiBook[]>([]);
 const [tanxinList, setTanxinList] = React.useState<TanxinSession[]>([]);

 React.useEffect(() => {
 setFanwaiList(getFanwaiBooks(charId));
 setTanxinList(getTanxinSessions(charId));
 }, [charId, refreshKey]);

 const sortedFanwai = [...fanwaiList].sort((a, b) => {
 if (!!a.favorited !== !!b.favorited) return a.favorited ? -1 : 1;
 return b.updatedAt - a.updatedAt;
 });

 const handleDeleteFanwai = (book: FanwaiBook) => {
 if (!window.confirm(`确定删除番外《${getCurrentVersion(book)?.title || (book as any).title || '无题'}》吗？此操作不可恢复。`)) return;
 deleteFanwaiBook(charId, book.id);
 setFanwaiList(getFanwaiBooks(charId));
 };

 return (
 <div className="space-y-3">
 <button
 onClick={onBack}
 className="flex items-center gap-1 text-xs text-stone-600 hover:text-stone-800 transition"
 >
 ← 返回创作
 </button>

 <div className="flex gap-1">
 <button
 onClick={() => onSetSubTab('fanwai')}
 className={`flex-1 py-2 rounded text-sm font-medium transition border ${
 subTab === 'fanwai'
 ? 'bg-stone-50 text-stone-800 border-stone-300'
 : 'bg-transparent text-stone-500 border-transparent hover:bg-stone-50'
 }`}
 >
 番外 · {sortedFanwai.length}
 </button>
 <button
 onClick={() => onSetSubTab('tanxin')}
 className={`flex-1 py-2 rounded text-sm font-medium transition border ${
 subTab === 'tanxin'
 ? 'bg-stone-50 text-stone-800 border-stone-300'
 : 'bg-transparent text-stone-500 border-transparent hover:bg-stone-50'
 }`}
 >
 谈心 · {tanxinList.length}
 </button>
 </div>

 <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
 {subTab === 'fanwai' ? (
 sortedFanwai.length === 0 ? (
 <div className="py-12 text-center text-xs text-stone-400">
 这里还没有番外
 </div>
 ) : (
 sortedFanwai.map((book) => {
 const cur = getCurrentVersion(book);
 const totalChap = Array.isArray((book as any).chapters)
 ? (book as any).chapters.length
 : 1;

 return (
 <div
 key={book.id}
 className="group relative p-3 rounded border border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/40 transition"
 >
 <div
 className="cursor-pointer"
 onClick={() => onReadFanwai(book)}
 >
 <div className="flex items-start justify-between gap-2">
 <div className="flex-1 min-w-0">
 <div className="flex items-center gap-1.5 mb-1">
 {book.favorited && (
 <span className="text-stone-500 text-sm">★</span>
 )}
 <div
 className="text-sm font-medium text-stone-800 truncate"
 style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}
 >
 {cur?.title || (book as any).title || '（无题）'}
 </div>
 </div>
 <div className="text-[11px] text-stone-500 truncate mb-1">
 梗：{book.gag}
 </div>
 <div className="text-[10px] text-stone-400">
 {new Date(book.updatedAt).toLocaleDateString('zh-CN', {
 month: 'numeric',
 day: 'numeric',
 })}
 {totalChap > 1 && ` · ${totalChap}篇`}
 </div>
 </div>
 </div>
 </div>

 <div className="mt-2 flex items-center gap-1.5">
 <button
 onClick={(e) => {
 e.stopPropagation();
 onForwardFanwai(book);
 }}
 className="text-[11px] px-2 py-1 rounded border border-stone-200 text-stone-700 hover:bg-stone-50 transition"
 >
 转发到聊天
 </button>
 <button
 onClick={(e) => {
 e.stopPropagation();
 handleDeleteFanwai(book);
 }}
 className="text-[11px] px-2 py-1 rounded border border-red-200 text-red-500 hover:bg-red-50 transition"
 title="删除番外"
 >
 删除
 </button>
 </div>
 </div>
 );
 })
 )
 ) : tanxinList.length === 0 ? (
 <div className="py-12 text-center text-xs text-stone-400">
 还没有谈心记录
 </div>
 ) : (
 tanxinList.map((session) => (
 <div
 key={session.id}
 className="group relative p-3 rounded border border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/40 transition cursor-pointer"
 onClick={() => onReadTanxin(session)}
 >
 <div className="flex items-start justify-between gap-2">
 <div className="flex-1 min-w-0">
 <div
 className="text-sm font-medium text-stone-800 truncate mb-1"
 style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}
 >
 {session.title || '（无标题）'}
 </div>
 <div className="text-[11px] text-stone-500 mb-1">
 {session.turns.length} 轮对话
 </div>
 <div className="text-[10px] text-stone-400">
 {new Date(session.updatedAt).toLocaleDateString('zh-CN', {
 month: 'numeric',
 day: 'numeric',
 })}
 </div>
 </div>
 </div>
 </div>
 ))
 )}
 </div>
 </div>
 );
};

const FanwaiReader: React.FC<{
    book: FanwaiBook;
    loading: boolean;
    mode?: 'page' | 'scroll';
    /** 宽屏模式（面板全屏时）：阅读区撑满高度，HTML 卡片自适应宽度 */
    wide?: boolean;
    onClose: () => void;
    onReroll: () => void;
    onContinue: (direction?: string) => void;
    onSwitchVersion: (delta: 1 | -1) => void;
    onSwitchChapter: (delta: 1 | -1) => void;
    onToggleFavorite: () => void;
}> = ({ book, loading, mode = 'scroll', wide = false, onClose, onReroll, onContinue, onSwitchVersion, onSwitchChapter, onToggleFavorite }) => {
    const [showDirection, setShowDirection] = React.useState(false);
    const [directionText, setDirectionText] = React.useState('');

    const cur = getCurrentVersion(book);
    const chapter = book.chapters[book.currentChapter];
    const totalChapters = book.chapters.length;
    const totalVersions = chapter?.versions.length || 1;
    const curVersionIdx = chapter?.currentVersion ?? 0;

    React.useEffect(() => {
        setShowDirection(false);
        setDirectionText('');
    }, [book.currentChapter, curVersionIdx, book.id]);


    const ActionsBar = (
        <div className="space-y-2 pt-2 border-t border-stone-200/60">
            {totalChapters > 1 && (
                <div className="flex items-center justify-center gap-2 text-xs text-stone-600">
                    <button
                        disabled={book.currentChapter === 0 || loading}
                        onClick={() => onSwitchChapter(-1)}
                        className={`px-2 py-1 rounded ${
                            book.currentChapter === 0 || loading
                                ? 'text-stone-300'
                                : 'hover:bg-stone-100'
                        }`}
                    >‹ 上一篇</button>
                    <span>{book.currentChapter + 1} / {totalChapters}</span>
                    <button
                        disabled={book.currentChapter === totalChapters - 1 || loading}
                        onClick={() => onSwitchChapter(1)}
                        className={`px-2 py-1 rounded ${
                            book.currentChapter === totalChapters - 1 || loading
                                ? 'text-stone-300'
                                : 'hover:bg-stone-100'
                        }`}
                    >下一篇 ›</button>
                </div>
            )}

            {!showDirection ? (
                <>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            disabled={loading}
                            onClick={() => onContinue(undefined)}
                            className="px-3 py-2 text-xs rounded border border-stone-200 text-stone-700 bg-white/60 hover:bg-stone-50 transition disabled:opacity-40"
                        >
                            {loading ? '...' : '一键续写'}
                        </button>
                        <button
                            disabled={loading}
                            onClick={() => setShowDirection(true)}
                            className="px-3 py-2 text-xs rounded border border-stone-200 text-stone-700 bg-white/60 hover:bg-stone-50 transition disabled:opacity-40"
                        >
                            指定走向续写
                        </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            onClick={onToggleFavorite}
                            className={`px-3 py-2 text-xs rounded transition border ${
                                book.favorited
                                    ? 'bg-stone-500 text-white border-stone-500 hover:bg-stone-600'
                                    : 'border-stone-300 text-stone-700 bg-white/60 hover:bg-stone-50'
                            }`}
                        >
                            {book.favorited ? '★ 已收藏' : '☆ 收藏'}
                        </button>
                        <button
                            onClick={onClose}
                            className="px-3 py-2 text-xs rounded border border-stone-300 text-stone-700 bg-white/60 hover:bg-stone-50 transition"
                        >
                            新创作
                        </button>
                    </div>
                </>
            ) : (
                <div className="space-y-2">
                    <textarea
                        value={directionText}
                        onChange={(e) => setDirectionText(e.target.value)}
                        className="w-full h-20 p-2 rounded border border-stone-200 text-sm text-stone-800 bg-white/70 resize-none focus:outline-none focus:border-stone-400 placeholder:text-stone-400"
                        placeholder="给这一篇一个方向，比如：他们在雪天重逢、她终于把那封信寄出去了..."
                    />
                    <div className="flex gap-2">
                        <button
                            onClick={() => { setShowDirection(false); setDirectionText(''); }}
                            className="flex-1 py-2 text-xs rounded border border-stone-200 text-stone-600 hover:bg-stone-50"
                        >取消</button>
                        <button
                            disabled={!directionText.trim() || loading}
                            onClick={() => {
                                onContinue(directionText.trim());
                                setShowDirection(false);
                                setDirectionText('');
                            }}
                            className={`flex-1 py-2 text-xs rounded transition ${
                                directionText.trim() && !loading
                                    ? 'bg-stone-500 text-white hover:bg-stone-600'
                                    : 'bg-stone-100 text-stone-400 cursor-not-allowed'
                            }`}
                        >{loading ? '...' : '按这个方向续写'}</button>
                    </div>
                </div>
            )}
        </div>
    );

    const VersionBar = (
        <div className="flex items-center justify-between text-xs">
            <div className="text-stone-600">
                第 {book.currentChapter + 1} 篇 · 版本 {curVersionIdx + 1}/{totalVersions}
                {book.favorited && <span className="ml-1 text-stone-500">★</span>}
            </div>
            <div className="flex items-center gap-1">
                <button
                    disabled={curVersionIdx === 0 || loading}
                    onClick={() => onSwitchVersion(-1)}
                    className={`px-2 py-1 rounded transition ${
                        curVersionIdx === 0 || loading
                            ? 'text-stone-300 cursor-not-allowed'
                            : 'text-stone-700 hover:bg-stone-100'
                    }`}
                >上一版</button>
                <button
                    disabled={loading}
                    onClick={onReroll}
                    className="px-2 py-1 rounded bg-stone-100 text-stone-800 hover:bg-stone-200 transition disabled:opacity-40"
                >{loading ? '...' : '重 Roll'}</button>
                <button
                    disabled={curVersionIdx === totalVersions - 1 || loading}
                    onClick={() => onSwitchVersion(1)}
                    className={`px-2 py-1 rounded transition ${
                        curVersionIdx === totalVersions - 1 || loading
                            ? 'text-stone-300 cursor-not-allowed'
                            : 'text-stone-700 hover:bg-stone-100'
                    }`}
                >下一版</button>
            </div>
        </div>
    );

   

    return (
        <div className="space-y-3">
            {VersionBar}

            <div
                className="relative rounded"
                style={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e7e5e4',
                    boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.03)',
                    height: wide ? '72vh' : '230px',
                    overflow: 'hidden',
                }}
            >

                {cur?.text ? (
                    <div className="relative h-full overflow-y-auto px-4 py-3">
                        <div className="flex flex-col items-center text-center pb-4">
                            <div className="text-stone-600/60 text-lg mb-3">◆</div>
                            <div
                                className="text-xl font-medium text-stone-800 mb-3 tracking-wider"
                                style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}
                            >
                                {cur?.title || '（无题）'}
                            </div>
                            <div className="text-stone-600/60 text-lg mb-4">◆</div>
                            {cur?.epigraph && (
                                <div
                                    className="text-xs text-stone-600 italic px-4 leading-relaxed max-w-[260px]"
                                    style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}
                                >
                                    {cur.epigraph}
                                </div>
                            )}
                            <div className="my-4 w-16 h-px bg-stone-300/40" />
                        </div>

                        <div className="my-4 w-full h-px bg-stone-300/40" />

                        {cur?.format === 'html' && cur.html ? (
                            // HTML 卡片正文：沙盒渲染（禁脚本）。wide 模式（面板全屏）自适应容器宽度，
                            // 否则保持 320px 上限（小面板里太宽会溢出）。
                            <div className="flex justify-center py-2">
                                <div className={`overflow-hidden rounded-2xl ${wide ? 'w-full max-w-none' : 'w-full max-w-[320px]'}`}>
                                    <HtmlCard html={cur.html} width={wide ? 'full' : 280} />
                                </div>
                            </div>
                        ) : (
                            <div
                                className="text-sm text-stone-800 leading-7 whitespace-pre-wrap"
                                style={{
                                    fontFamily: 'Georgia, "Noto Serif SC", serif',
                                    textAlign: 'justify',
                                }}
                            >
                                {cur.text}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="relative h-full flex items-center justify-center text-sm text-stone-400">
                        暂无正文
                    </div>
                )}
            </div>

            {ActionsBar}
        </div>
    );
};


const Chat: React.FC = () => {
    const { characters, activeCharacterId, setActiveCharacterId, addCharacter, updateCharacter, apiConfig, apiPresets, availableModels, addApiPreset, closeApp, openApp, customThemes, addCustomTheme, removeCustomTheme, addWorldbook, updateTheme, saveAppearancePreset, addToast, showError, userProfile, lastMsgTimestamp, groups, characterGroups, clearUnread, unreadMessages, realtimeConfig, memoryPalaceConfig, updateMemoryPalaceConfig, remoteVectorConfig, syncEmotionApiToAllCharacters, theme: osTheme, proactiveComposingChars, openDateWithChar, addFanwaiStory, collectedLetters, addCollectedLetter } = useOS();
    const isProactiveComposing = !!(activeCharacterId && proactiveComposingChars[activeCharacterId]);
    const localDateKey = useLocalDateKey();

    // 记忆宫殿高水位（用于清空聊天时的安全检查）
    const getMemoryPalaceHWM = useCallback(async (charId: string): Promise<number> => {
        try {
            const { getMemoryPalaceHighWaterMark } = await import('../utils/memoryPalace/pipeline');
            return getMemoryPalaceHighWaterMark(charId);
        } catch { return 0; }
    }, []);
    const [messages, setMessages] = useState<Message[]>([]);
    const messagesRef = useRef<Message[]>([]); // 自动回复轮询等场景：读最新 messages 历史
    useEffect(() => { messagesRef.current = messages; }, [messages]);
    // Instant Push 路径："准备中"三个点 = 消息正在拼接+发送; 消失 = SSE POST 已排进
    // 浏览器网络栈. 页面关闭时会主动 abort SSE, 让 worker 尽量走 Web Push fallback。
    const [instantSendingActive, setInstantSendingActive] = useState(false);
    const [huishenOpen, setHuishenOpen] = useState(false);
const handleForwardFanwaiToChat = async (book: FanwaiBook) => {
 if (!char) return;
 const cur = getCurrentVersion(book);
 if (!cur) {
 addToast?.('这篇番外没有可转发内容', 'error');
 return;
 }

 const fullContent = [
 `【番外转发】${cur.title || '（无题）'}`,
 cur.epigraph ? `【题记】${cur.epigraph}` : '',
 `【正文】\n${cur.text || ''}`,
 ].filter(Boolean).join('\n\n');

 await DB.saveMessage({
 charId: char.id,
 role: 'user',
 type: 'archive_card',
 content: fullContent,
 metadata: {
     archiveCard: {
         kind: 'fanwai',
         id: book.id,
         title: cur.title || '（无题）',
         excerpt: '',
         gag: book.gag,
         epigraph: cur.epigraph || '',
         text: cur.text || '',
         html: cur.html,
         format: cur.format,
     },
 },
 } as any);

 await reloadMessages(visibleCountRef.current);
 addToast?.('已转发到聊天', 'success');
 setShowFanwaiEntry(false);
};
    const handleHuishen = () => {
     setModalType('none'); // 关掉"消息操作"面板
     setHuishenOpen(true); // 打开星空界面
    };
    const [instantToolStatus, setInstantToolStatus] = useState<InstantToolUiStatus | null>(null);
    const [totalMsgCount, setTotalMsgCount] = useState(0);
    const [visibleCount, setVisibleCount] = useState(30);
    const [windowedFocusMsgId, setWindowedFocusMsgId] = useState<number | null>(null);
    const [flashMsgId, setFlashMsgId] = useState<number | null>(null);
    // 角色切换/进入时的缓入开关：先 false（透明），下一帧转 true，靠 CSS transition 平滑淡入。
    // 初值 false 让首次打开也是淡入、且不会有"先显示再变透明"的闪烁。
    // 角色切换「登场」过场是否显示。切换/进入角色时由 useLayoutEffect 在绘制前置真，覆盖住加载、避免闪到新聊天。
    const [showEntry, setShowEntry] = useState(false);
    const WINDOW_RADIUS = 25;
    const [input, setInput] = useState('');
    const [showPanel, setShowPanel] = useState<'none' | 'actions' | 'emojis' | 'chars' | 'voice'>('none');
    const [collaborationOpen, setCollaborationOpen] = useState(false);
    const [tanxinInput, setTanxinInput] = useState('');
    const [activeTanxinSession, setActiveTanxinSession] = useState<TanxinSession | null>(null);
    const [fanwaiView, setFanwaiView] = useState<'creation' | 'archives'>('creation');
    const [archivesSubTab, setArchivesSubTab] = useState<'fanwai' | 'tanxin'>('fanwai');
    const [archivesRefreshKey, setArchivesRefreshKey] = useState(0);
    const [tanxinLoading, setTanxinLoading] = useState(false);
    const [fanwaiInput, setFanwaiInput] = useState('');
    const [fanwaiStyleConfig, setFanwaiStyleConfig] = useState<FanwaiStyleConfig>(() => getFanwaiStyleConfig());
    const [fanwaiHtmlMode, setFanwaiHtmlMode] = useState(false);
    const [memoryRepairOpen, setMemoryRepairOpen] = useState(false);
    const [calibrationTab, setCalibrationTab] = useState<CalibrationTab>('memory');
    const [showFanwaiEntry, setShowFanwaiEntry] = useState(false);
    // 番外生成页（qs「拾光」）：加号面板「番外」→ 全屏独立页面，生成后收藏进拾光 App
    const [fanwaiOpen, setFanwaiOpen] = useState(false);
    // 聊天小互动（掷骰子 / 猜拳）：加号面板入口 → 弹窗落用户侧结果卡
    const [gameCardKind, setGameCardKind] = useState<'dice' | 'rps' | null>(null);
    // 聊天记录管理（只读分页 + TXT 导入导出）
    const [recordManagerOpen, setRecordManagerOpen] = useState(false);
    // 番外/谈心面板全屏（HTML 卡片需要更大展示宽度时用）
    const [fanwaiFullscreen, setFanwaiFullscreen] = useState(false);
    const [showFanwaiSettings, setShowFanwaiSettings] = useState(false);
    const [showLetterSettings, setShowLetterSettings] = useState(false);
    const [fanwaiEntryTab, setFanwaiEntryTab] = useState<'fanwai' | 'tanxin'>('fanwai');
    // Emoji State
    const [emojis, setEmojis] = useState<Emoji[]>([]);
    const [categories, setCategories] = useState<EmojiCategory[]>([]);
    // DIY 贴纸（按当前 char 过滤：专属 + 通用）
    const [customStickers, setCustomStickers] = useState<CustomSticker[]>([]);
    const [activeCategory, setActiveCategory] = useState<string>('default');
    const [newCategoryName, setNewCategoryName] = useState('');
    const [newEmojiName, setNewEmojiName] = useState(''); // 表情包重命名输入框

    const scrollRef = useRef<HTMLDivElement>(null);
    const lastMsgIdRef = useRef<number | null>(null);
    const scrollThrottleRef = useRef(0);
    const visibleCountRef = useRef(30);
    const activeCharIdRef = useRef(activeCharacterId);
    // 输入框文字要等重渲染才清空：连点两下发送会在同一任务里读到同一段 input，存两遍。
    // 从清空输入框到写库落定之间同步占位挡住第二下，写完立即放开，不耽误接着发下一条。
    const sendInputLockRef = useRef(false);
    // 流式预览接棒过的正式消息在当前会话内始终跳过入场动画，避免后续 DB 刷新时动画类又被加回来。
    const streamPreviewHandoverIdsRef = useRef<Set<number>>(new Set());
    const registerStreamPreviewHandover = useCallback((charId: string, messageIds: number[]) => {
        if (activeCharIdRef.current !== charId) return;
        messageIds.forEach(id => streamPreviewHandoverIdsRef.current.add(id));
    }, []);
    const charRef = useRef<typeof char>(null as any);
    // 白框提示音：记录当前角色"见过的最大消息 ID" + "上一条气泡到达时刻"，一轮回复只在首条气泡响一次。
    // 用 max-id 基线天然免疫：切角色/进入(先记基线不播)、翻旧历史(末尾 ID 变小不响)、自己发消息(role≠assistant 不响)。
    // lastAt 做回合去重：ta 一轮回复拆成多条气泡逐条下发（间隔 ≤2s），距上一条气泡 >3s 才算新回合、才响。
    const soundSyncRef = useRef<{ charId: string | null; maxId: number | null; lastAt: number | null }>({ charId: null, maxId: null, lastAt: null });
    // 回合去重阈值：气泡间最大间隔 = clamp(字数×50,500,2000)=2s，取 3s 安全合并同一轮，跨轮(LLM 延迟)一般远大于此。
    const SOUND_ROUND_GAP_MS = 3000;

    // Reply Logic
    const [replyTarget, setReplyTarget] = useState<Message | null>(null);

    // 系统分享面板：微博/小红书等「分享 → SullyOS」进来的文本（原生 ShareTargetPlugin 暂存）。
    // 轮询拉到后暂存 localStorage，用户点「发给他」→ 走 handleSendText（自动吃到 weibo_card/xhs_card 解析）。
    const [pendingShareText, setPendingShareText] = useState('');
    const refreshPendingShare = useCallback(() => {
        void pollShareTarget().finally(() => setPendingShareText(peekPendingShare()));
    }, []);
    // 「发给他」：消费分享文本 → 走现有文本发送管线（weibo/xhs 链接会被解析成卡片）
    const handleSendPendingShare = async () => {
        const text = consumePendingShare();
        setPendingShareText('');
        if (text) await handleSendText(text);
    };
    useEffect(() => {
        refreshPendingShare();
        window.addEventListener('pending-share', refreshPendingShare);
        window.addEventListener('focus', refreshPendingShare);
        document.addEventListener('visibilitychange', refreshPendingShare);
        return () => {
            window.removeEventListener('pending-share', refreshPendingShare);
            window.removeEventListener('focus', refreshPendingShare);
            document.removeEventListener('visibilitychange', refreshPendingShare);
        };
    }, [refreshPendingShare]);

    const [modalType, setModalType] = useState<'none' | 'transfer' | 'emoji-import' | 'chat-settings' | 'message-options' | 'collection-tag' | 'edit-message' | 'delete-emoji' | 'delete-category' | 'add-category' | 'history-manager' | 'archive-settings' | 'prompt-editor' | 'category-options' | 'category-visibility' | 'emoji-options' | 'rename-emoji' | 'schedule' | 'chrome-css' | 'chrome-sound' | 'style-pref'>('none');
    // 「聊天装扮」悬浮态：不走全屏 modal——圆气泡挂在聊天上，点开小面板边看真聊天边调。
    const [fineTuneOpen, setFineTuneOpen] = useState(false);          // 圆气泡在场
    const [fineTunePanelOpen, setFineTunePanelOpen] = useState(false); // 小面板展开/收起
    // 切换角色时收掉装扮气泡：定制是 per-character 的，避免误改到下一个角色
    useEffect(() => { setFineTuneOpen(false); setFineTunePanelOpen(false); }, [activeCharacterId]);

    // 酒馆导入卡「待读开场白」：首次进入该角色聊天 → 弹窗完整展示开场原文（不拆、不进气泡）。
    // 看完点「记住了」才清 localStorage；「暂时不看」关闭后下次进入仍会弹。
    const [tavernOpening, setTavernOpening] = useState<null | { name: string; text: string }>(null);
    useEffect(() => {
        if (!activeCharacterId) { return; }
        try {
            const raw = localStorage.getItem(`sully_tavern_opening_${activeCharacterId}`);
            if (!raw) { setTavernOpening(null); return; }
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed.text === 'string' && parsed.text.trim()) {
                setTavernOpening({ name: parsed.name || '', text: parsed.text });
            } else {
                setTavernOpening(null);
            }
        } catch {
            setTavernOpening(null);
        }
    }, [activeCharacterId]);
    const [scheduleData, setScheduleData] = useState<DailySchedule | null>(null);
    // 小剧场（窥视演出）：正在播放的时段索引（null = 未打开），以及生成中标志
    const [theaterSlotIdx, setTheaterSlotIdx] = useState<number | null>(null);
    const [isTheaterGenerating, setIsTheaterGenerating] = useState(false);
    const [isScheduleGenerating, setIsScheduleGenerating] = useState(false);
    const [allHistoryMessages, setAllHistoryMessages] = useState<Message[]>([]);
    const [transferAmt, setTransferAmt] = useState('');
    const [transferNote, setTransferNote] = useState('');
    const [emojiImportText, setEmojiImportText] = useState('');
    const [settingsContextLimit, setSettingsContextLimit] = useState(500);
    const [settingsContextRangeMode, setSettingsContextRangeMode] = useState<ContextRangeMode>('manual');
    const [settingsHideSysLogs, setSettingsHideSysLogs] = useState(false);
    // 动作描述（[[SCENE]]）按角色开关：开 = 每轮回复都带一条（整轮一个）；关 = 不写
    const [settingsSceneAction, setSettingsSceneAction] = useState(true);
    const [settingsRecallMsgChance, setSettingsRecallMsgChance] = useState(0.4);
    const [settingsHtmlModeCustomPrompt, setSettingsHtmlModeCustomPrompt] = useState('');
    const [showHistoryCleanup, setShowHistoryCleanup] = useState(false);
    useEffect(() => setShowHistoryCleanup(false), [activeCharacterId]);
    const [isVectorizing, setIsVectorizing] = useState(false);
    
    // 记忆宫殿「一键存入」：打开设置弹窗时算出待处理条数（排除热区的真实口径），处理中显示逐轮进度
    const [vectorizePendingCount, setVectorizePendingCount] = useState<number | null>(null);
    const [vectorizeProgress, setVectorizeProgress] = useState('');
    const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
    // 表达偏好快捷纠偏（P2）：长按 char 消息 → 原句带入「比起」栏
    const [stylePrefAvoid, setStylePrefAvoid] = useState('');
    const [collectionTagDraft, setCollectionTagDraft] = useState('');
    const [pendingCollectionSave, setPendingCollectionSave] = useState<null | {
        title: string;
        preview: string;
        onConfirm: (tags: string[]) => void;
    }>(null);
    // 收藏成功后播放的情绪糖罐入罐动画：null 表示未播放
    const [jarDrop, setJarDrop] = useState<null | { accent: AccentTone; fillCount: number }>(null);
    const [selectedEmoji, setSelectedEmoji] = useState<Emoji | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<EmojiCategory | null>(null); // For deletion modal
    const [editContent, setEditContent] = useState('');
    const [isSummarizing, setIsSummarizing] = useState(false);
    const [archiveProgress, setArchiveProgress] = useState('');
    const [showProactiveModal, setShowProactiveModal] = useState(false);
    // 情侣空间（P0）：悄悄话草稿弹层 + 空间面板
    const [whisperOpen, setWhisperOpen] = useState(false);
    const [whisperDraft, setWhisperDraft] = useState('');
    const [spaceOpen, setSpaceOpen] = useState(false);
    // 见面开场方向选择：从聊天「见面」进入前，先选「你去找 ta / ta 来找你」。
    // 选择写入 localStorage（key 与 DateApp 的 PEEK_DIRECTION_KEY 一致），DateApp 挂载时读取。
    const [showMeetupPicker, setShowMeetupPicker] = useState(false);
    // 版本确认：点「用这版」后该条回复的版本切换器收起（不再改动）；确认前 ‹ › 一直可切
    const [confirmedVersionAnchors, setConfirmedVersionAnchors] = useState<Set<number>>(new Set());
    const confirmVersion = (id: number) => setConfirmedVersionAnchors(prev => { const next = new Set(prev); next.add(id); return next; });
    const [showThinkingChainModal, setShowThinkingChainModal] = useState(false);
    const [showHtmlCast, setShowHtmlCast] = useState(false);
    // 私聊「线下模式」设置弹窗开关
    const [offlineSettingsOpen, setOfflineSettingsOpen] = useState(false);
    // 开场旁白不能和「写入 offlineConfig」挤在同一个事件循环里（2026-11-22 按 qs 对齐）：
    // updateCharacter 内部是异步落库，直接生成时 char 上的配置还没生效，那一次开场旁白
    // 会渲染成普通气泡。先记下要触发的角色 id，等配置真的生效后再由下方 effect 触发。
    const [pendingOfflineOpening, setPendingOfflineOpening] = useState<string | null>(null);
    const [showSelfieCast, setShowSelfieCast] = useState(false);
    // 他查你：弹框两段式（先选「被查岗/糊弄过去」，再选「生图/发照片」）
    const [checkinRequest, setCheckinRequest] = useState<{ line: string; stage: 'ask' | 'respond' } | null>(null);

    // Archive Prompts State
    const [archivePrompts, setArchivePrompts] = useState<{id: string, name: string, content: string}[]>(DEFAULT_ARCHIVE_PROMPTS);
    const [selectedPromptId, setSelectedPromptId] = useState<string>('preset_rational');
    const [editingPrompt, setEditingPrompt] = useState<{id: string, name: string, content: string} | null>(null);

    // --- Multi-Select State ---
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(new Set());
    // 思维链是 metadata.thinkingChain，没有独立 id，所以用宿主消息 id 作为键，
    // 与 selectedMsgIds 并行存在 —— 只勾思维链时只清 metadata，宿主消息保留。
    const [selectedThinkingMsgIds, setSelectedThinkingMsgIds] = useState<Set<number>>(new Set());

    // --- Translation State (per-character) ---
    const [translationEnabled, setTranslationEnabled] = useState(() => {
        try { return JSON.parse(localStorage.getItem(`chat_translate_enabled_${activeCharacterId}`) || 'false'); } catch { return false; }
    });
    const [translateSourceLang, setTranslateSourceLang] = useState(() => {
        // Fallback to legacy global key so existing users don't lose their setting on upgrade.
        return normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_source_lang_${activeCharacterId}`)
            || localStorage.getItem('chat_translate_source_lang')
            || '日本語') || '日本語';
    });
    const [translateTargetLang, setTranslateTargetLang] = useState(() => {
        return normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_lang_${activeCharacterId}`)
            || localStorage.getItem('chat_translate_lang')
            || '中文') || '中文';
    });
    // Which messages are currently showing "译" version (toggle state only, no API calls)
    const [showingTargetIds, setShowingTargetIds] = useState<Set<number>>(new Set());

    const char = characters.find(c => c.id === activeCharacterId) || characters[0];
    // 全局番外指示条点「点我阅读」：切回对应角色并直接打开番外页（结果由 store 消费预览）
    const fanwaiDeepLink = useFanwaiTaskDeepLink();
    useEffect(() => {
        // 拾光续写的深链由 FanwaiApp 消费，Chat 不抢
        const task = fanwaiTaskStore.get();
        const isShelfTask = task.status !== 'idle' && task.source === 'shelf';
        if (fanwaiDeepLink && char?.id === fanwaiDeepLink && !isShelfTask) {
            setFanwaiOpen(true);
            fanwaiTaskStore.clearDeepLink();
        }
    }, [fanwaiDeepLink, char?.id]);
    // 掷骰子 / 猜拳：用户侧只落自己的一张结果卡，不触发 AI（角色想玩用自己的标记）。
    const postGameCard = useCallback(async (type: 'dice_card' | 'rps_card', content: string, metadata: any) => {
        if (!char) return;
        try {
            await DB.saveMessage({
                charId: char.id,
                role: 'user',
                type,
                content,
                metadata,
            } as any);
            setMessages(await DB.getRecentMessagesByCharId(char.id, 200));
        } catch (e) {
            console.warn('[GameCard] 写聊天失败', e);
            addToast('没能记下这次结果，再试一下~', 'error');
        }
    }, [char, addToast]);

    // 他的日记 · 自动巡逻：角色开了「每天自动写」→ 进入聊天或每 15 分钟检查一次，
    // 到点（本地小时 ≥ 设定）且当天没写过（互斥规则在 maybeAutoSoloDiary 内部）就替他写。
    // 每次会话每个角色只挂一个定时器；生成成功弹一条轻 toast。
    const soloDiaryCharRef = useRef<string | null>(null);
    useEffect(() => {
        if (!char?.id) return;
        const settings = (char as any).soloDiaryState;
        if (!settings?.enabled) return;
        if (soloDiaryCharRef.current === char.id) return;
        soloDiaryCharRef.current = char.id;
        const attempt = () => {
            maybeAutoSoloDiary(char, userProfile, apiConfig, (memoryPalaceConfig as any)?.lightLLM).then(generated => {
                if (generated) addToast(`${char.name} 写了一篇他自己的日记`, 'success');
            }).catch(() => {});
        };
        attempt();
        const timer = window.setInterval(attempt, 15 * 60 * 1000);
        return () => window.clearInterval(timer);
    }, [char?.id, (char as any)?.soloDiaryState?.enabled]);

    const memoryRepairRound = useMemo(() => {
        let assistantIndex = -1;
        for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i].role === 'assistant') {
                assistantIndex = i;
                break;
            }
        }
        if (assistantIndex < 0) {
            return { sinceTs: Date.now(), userMessage: '', assistantReply: '' };
        }
        let userIndex = -1;
        for (let i = assistantIndex - 1; i >= 0; i--) {
            if (messages[i].role === 'user') {
                userIndex = i;
                break;
            }
        }
        const assistantReply = messages
            .slice(userIndex + 1)
            .filter(message => message.role === 'assistant')
            .map(message => message.content)
            .join('\n');
        return {
            // receipt 在用户消息落库之后、助手回复落库之前产生；留 1 秒时钟误差容差。
            sinceTs: userIndex >= 0 ? Math.max(0, messages[userIndex].timestamp - 1000) : messages[assistantIndex].timestamp - 60_000,
            userMessage: userIndex >= 0 ? messages[userIndex].content : '',
            assistantReply,
        };
    }, [messages]);
    const charDateKey = useLocalDateKey(resolveCharTimeZone(char));
    charRef.current = char; // Keep ref in sync for async callbacks
    const historyContextRange = useMemo(() => {
        if (!char) return undefined;
        return computeContextRangeSnapshot(
            allHistoryMessages,
            {
                ...char,
                contextRangeMode: settingsContextRangeMode,
                contextLimit: settingsContextLimit,
            },
            getMemoryPalaceHighWaterMarkForContext(char.id),
        );
    }, [
        allHistoryMessages,
        char,
        settingsContextLimit,
        settingsContextRangeMode,
    ]);
    useEffect(() => {
        if (
            modalType !== 'history-manager'
            || allHistoryMessages.length === 0
            || !char?.contextUserStartMessageId
            || !historyContextRange?.userBreakpointExpired
        ) return;
        // 最大范围已经向前越过用户断点：立即清掉持久化断点，防止以后拉大时旧断点复活。
        updateCharacter(char.id, { contextUserStartMessageId: undefined });
    }, [
        modalType,
        allHistoryMessages.length,
        char?.id,
        char?.contextUserStartMessageId,
        historyContextRange?.userBreakpointExpired,
        updateCharacter,
    ]);
    const currentThemeId = char?.bubbleStyle || 'default';
    // 解析逻辑抽到 utils/groupChat/theme.ts（群聊共用），行为不变
    const activeTheme = useMemo(
        () => resolveChatTheme(currentThemeId, customThemes, PRESET_THEMES),
        [currentThemeId, customThemes],
    );
    const draftKey = `chat_draft_${activeCharacterId}`;

    // Filter categories and emojis by active character's visibility (used for both AI prompt and UI)
    const visibleCategories = useMemo(() => categories.filter(cat => {
        if (!cat.allowedCharacterIds || cat.allowedCharacterIds.length === 0) return true;
        return cat.allowedCharacterIds.includes(activeCharacterId);
    }), [categories, activeCharacterId]);

    const aiVisibleEmojis = useMemo(() => {
        const hiddenIds = new Set(categories.filter(c => !visibleCategories.some(vc => vc.id === c.id)).map(c => c.id));
        if (hiddenIds.size === 0) return emojis;
        return emojis.filter(e => !e.categoryId || !hiddenIds.has(e.categoryId));
    }, [emojis, categories, visibleCategories]);




    // 小程序快照 ref: MiniApp 状态变化时塞进来, useChatAI 在 build system prompt 时读取并注入
    const mcdMiniAppRef = useRef<import('../utils/mcdToolBridge').McdMiniAppSnapshot | undefined>(undefined);
    const luckinMiniAppRef = useRef<import('../utils/luckinToolBridge').LuckinMiniAppSnapshot | undefined>(undefined);
    // 瑞幸聊天点单模式 (点"瑞一杯"激活: 角色直接调真实工具, 注入定位)
    const luckinChatRef = useRef<import('../utils/luckinToolBridge').LuckinChatState | undefined>(undefined);

    // 生成闭包的回落守卫：triggerAI 的异步闭包在用户切到别的角色后才完成时（Chat 内
    // 切角色不卸载组件），迟到的 setMessages 会把旧角色的消息灌进当前会话视图。
    // 按消息 charId 丢弃不属于当前会话的回落——DB 已落库，且 OSContext 会因
    // chat-gen-reply-arrived bump lastMsgTimestamp，切回该角色时自然取回。
    const setMessagesFromGen = useCallback((msgs: Message[]) => {
        if (msgs.some(m => m.charId && m.charId !== activeCharIdRef.current)) return;
        setMessages(msgs);
    }, []);

    // --- Initialize Hook ---
    const { isTyping, streamingBubbles, streamingThinking, recallStatus, searchStatus, diaryStatus, emotionStatus, memoryPalaceStatus, memoryPalaceResult, setMemoryPalaceResult, lastDigestResult, setLastDigestResult, lastTokenUsage, tokenBreakdown, setLastTokenUsage, triggerAI, startProactiveChat, stopProactiveChat, isProactiveActive } = useChatAI({
        char,
        userProfile,
        apiConfig,
        groups,
        emojis: aiVisibleEmojis,
        categories: visibleCategories,
        addToast,
        showError,
        setMessages: setMessagesFromGen,
        onStreamPreviewHandover: registerStreamPreviewHandover,
        realtimeConfig,
        translationConfig: translationEnabled
            ? { enabled: true, sourceLang: translateSourceLang, targetLang: translateTargetLang }
            : undefined,
        memoryPalaceConfig,
        mcdMiniAppRef,
        luckinMiniAppRef,
        luckinChatRef,
        offlineConfig: char.offlineConfig,
        updateCharacter,
    });
const isTypingRef = useRef(false); // 反查跟进触发用：等第一轮生成结束再发第二轮
useEffect(() => { isTypingRef.current = isTyping; }, [isTyping]);

// ===== 来信（重要日子角色主动写信，自 ShinQ-qs 移植）=====
const [letterComposing, setLetterComposing] = useState(false);
const [pendingLetter, setPendingLetter] = useState<LetterRecord | null>(null);
const [letterAnniversaries, setLetterAnniversaries] = useState<Anniversary[]>([]);

const calcDaysTogether = (start?: string): number | undefined => {
    if (!start) return undefined;
    const t = Date.parse(start);
    if (isNaN(t)) return undefined;
    return Math.max(1, Math.floor((Date.now() - t) / 86400000));
};

useEffect(() => {
    if (!char) return;
    let cancelled = false;
    import('../utils/db').then(({ DB }) => DB.getAllAnniversaries())
        .then(list => { if (!cancelled) setLetterAnniversaries(Array.isArray(list) ? list : []); })
        .catch(() => { /* 纪念日加载失败静默降级 */ });
    return () => { cancelled = true; };
}, [char?.id]);

/** 真正写信：生成 → 夹图生图 → 落库 → 幂等记忆 + 短期上下文 → 自动进拾光 → 弹信封。 */
const composeLetter = async (
    occasion: LetterOccasion,
    dateStr: string,
    opts?: { egg?: string; lateFor?: string },
) => {
    if (!char) return;
    // 来信走番外 API（番外专属优先，没填则回落主 API），与设置页实际槽位一致。
    const fanwaiApi = resolveFanwaiApiConfig(apiConfig);
    if (!fanwaiApi.baseUrl || !fanwaiApi.apiKey || !fanwaiApi.model) {
        addToast('请先在设置里配置主 API 或番外 API（来信用它生成）', 'error');
        return;
    }
    setLetterComposing(true);
    try {
        const priorSame = collectedLetters
            .filter(l => l.charId === char.id && l.occasion.name === occasion.name)
            .sort((a, b) => b.createdAt - a.createdAt)[0];
        const previousOpening = priorSame
            ? priorSame.body.replace(/\s+/g, ' ').trim().slice(0, 40)
            : undefined;

        // 记忆宫殿召回：生日/新年这类节点信最缺「久远的共同回忆」，检索具体片段作素材。
        const mpEmb = memoryPalaceConfig?.embedding;
        let palaceMemories: string[] = [];
        if (char.memoryPalaceEnabled && mpEmb?.baseUrl && mpEmb?.apiKey && mpEmb?.model) {
            try {
                const uname = userProfile?.name || 'ta';
                const query = `${occasion.name}${occasion.label ? `（${occasion.label}）` : ''} 和 ${uname} 的共同回忆`;
                const hits = await hybridSearch(query, char.id, mpEmb as any, 6, remoteVectorConfig as any);
                palaceMemories = hits
                    .map(h => {
                        const d = new Date(h.node.createdAt);
                        const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                        const content = h.node.content.replace(/\s+/g, ' ').trim().slice(0, 120);
                        return content ? `[约 ${dateKey}] ${content}` : '';
                    })
                    .filter(Boolean)
                    .slice(0, 6);
            } catch (e) {
                console.error('[Letter] palace recall failed (信继续写):', e);
            }
        }

        const result = await generateLetter(
            char,
            userProfile,
            {
                occasion,
                date: dateStr,
                tone: (char.letterConfig?.tone as 'auto' | LetterToneId) || 'auto',
                egg: opts?.egg,
                lateFor: opts?.lateFor,
                previousOpening,
                palaceMemories,
                daysTogether: undefined,
                recentMessages: messages.slice(-40).map(m => ({ role: m.role, content: m.content })),
            },
            {
                baseUrl: fanwaiApi.baseUrl,
                apiKey: fanwaiApi.apiKey,
                model: fanwaiApi.model,
                stream: (apiConfig as any).stream,
            },
        );
        if (!result.ok || !result.letter) {
            addToast(result.reason === 'empty' ? '这次没写出来，再试一次吧' : '来信生成失败，请检查主 API / 番外 API 与网络', 'error');
            return;
        }

        let letter = result.letter;
        // 信里夹图：正文 `[[图:描述]]` 标记 → 调本地生图能力画出来，夹进信里；失败则省略图、信照常发。
        const imageMarkers = extractImageMarkers(letter.body);
        if (imageMarkers.length > 0) {
            const generated: Array<{ prompt: string; url: string }> = [];
            for (const desc of imageMarkers.slice(0, 1)) {
                try {
                    const img = await generateImageDataUri({ charId: char.id, description: desc, mode: 'solo' });
                    if (img?.dataUri) generated.push({ prompt: desc, url: img.dataUri });
                } catch (e) {
                    console.error('[Letter] inline image gen failed (信继续发):', e);
                }
            }
            if (generated.length > 0) letter = { ...letter, letterImages: generated };
        }

        const newMsgId = await DB.saveMessage({
            charId: char.id,
            role: 'assistant',
            type: 'letter_card',
            content: letter.title,
            metadata: { letter },
        } as any);
        setMessages(prev => [...prev, {
            id: newMsgId,
            charId: char.id,
            role: 'assistant',
            type: 'letter_card',
            content: letter.title,
            timestamp: letter.createdAt,
            metadata: { letter },
        } as Message]);

        // 幂等写一条长期记忆 + 短期「最近的信」上下文（24h / ≤3 轮）。
        const memId = `mem-letter-${letter.id}`;
        const nowMs = Date.now();
        updateCharacter(char.id, {
            memories: [
                ...(char.memories || []).filter(m => m.id !== memId),
                { id: memId, date: letter.date, summary: `在「${letter.occasion.name}」这天，我给 ta 写了一封信。大意是：${letter.gist}`, mood: 'tender' } as any,
            ],
            recentLetterContext: {
                letterId: letter.id,
                occasion: letter.occasion.name,
                gist: letter.gist,
                createdAt: nowMs,
                expiresAt: nowMs + 24 * 60 * 60 * 1000,
                turnsLeft: 3,
            },
        });

        void addCollectedLetter(letter);
        const mpLLM = memoryPalaceConfig?.lightLLM;
        if (char.memoryPalaceEnabled && mpEmb?.baseUrl && mpEmb?.apiKey && mpLLM?.baseUrl) {
            void indexLetterToPalace(letter, char, userProfile?.name || '', mpEmb as any, mpLLM as any)
                .then(ok => { if (ok) void addCollectedLetter({ ...letter, indexedToPalace: true }); });
        }
        setPendingLetter(letter);
    } catch (e: any) {
        console.error('[Letter] compose failed:', e);
        addToast('来信生成失败，请检查主 API / 番外 API 与网络', 'error');
    } finally {
        setLetterComposing(false);
    }
};

/** 用户回信：落库 + 刷新短期上下文（角色下一轮就知道）。 */
const handleLetterReply = async (letter: LetterRecord, text: string) => {
    if (!char) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    try {
        const newMsgId = await saveLetterReply(letter, trimmed, char, updateCharacter);
        setMessages(prev => [...prev, {
            id: newMsgId,
            charId: char.id,
            role: 'user',
            type: 'letter_reply_card',
            content: trimmed,
            timestamp: Date.now(),
            metadata: letterReplyMeta(letter),
        } as Message]);
        addToast('回信已寄出', 'success');
    } catch (e: any) {
        console.error('[Letter] reply failed:', e);
        addToast('回信寄出失败，请重试', 'error');
    }
};

// 来信短期上下文按轮数衰减：每轮 AI 回复收尾时 -1，归零或过期即清空。
const prevLetterTypingRef = useRef(false);
useEffect(() => {
    if (!char) { prevLetterTypingRef.current = isTyping; return; }
    const ctx = char.recentLetterContext;
    if (prevLetterTypingRef.current && !isTyping && ctx) {
        const expired = ctx.expiresAt <= Date.now();
        const nextTurns = (ctx.turnsLeft ?? 0) - 1;
        updateCharacter(char.id, {
            recentLetterContext: (expired || nextTurns <= 0) ? undefined : { ...ctx, turnsLeft: nextTurns },
        });
    }
    prevLetterTypingRef.current = isTyping;
    // eslint-disable-next-line react-hooks/exhaustive-deps
}, [isTyping, char?.id]);

// 来信：进入某个角色私聊时判定一次（当天首次进就写，不是开机批跑）。
const letterTriggerRef = useRef('');
useEffect(() => {
    if (!char) return;
    if (!isLetterEnabled(char)) return;
    const today = letterLocalDateKey();
    const gate = `${char.id}:${today}`;
    if (letterTriggerRef.current === gate) return;
    letterTriggerRef.current = gate;

    if (hasLetterWritten(char.id, today)) return;
    const lastActiveTs = messages[messages.length - 1]?.timestamp;
    if (!isLetterEligible(lastActiveTs)) return;

    const lastSeen = readLastSeenDate();
    writeLastSeenDate(today);
    const charAnnis = letterAnniversaries.filter(a => !(a as any).charId || (a as any).charId === char.id);
    const trigger = resolveLetterTrigger({
        lastSeenDate: lastSeen && lastSeen < today ? lastSeen : null,
        today,
        tz: resolveCharTimeZone(char),
        anniversaries: charAnnis,
        birthday: undefined,
    });
    if (!trigger) return;
    void composeLetter(trigger.occasion, today, { egg: trigger.egg, lateFor: trigger.lateFor })
        .then(() => markLetterWritten(char.id, today));
    // eslint-disable-next-line react-hooks/exhaustive-deps
}, [char?.id, messages.length, letterAnniversaries]);

const handleToggleLetter = () => {
    if (!char) return;
    const prev = char.letterConfig || { enabled: false };
    updateCharacter(char.id, { letterConfig: { ...prev, enabled: !prev.enabled } });
};
const handleSetLetterTone = (tone: 'auto' | LetterToneId) => {
    if (!char) return;
    const prev = char.letterConfig || { enabled: false };
    updateCharacter(char.id, { letterConfig: { ...prev, tone } });
};
/** 手动「让 ta 现在写一封」（测试入口，不写「一天一封」标记）。 */
const handleComposeLetterNow = async () => {
    if (!char) return;
    const charAnnis = letterAnniversaries.filter(a => !(a as any).charId || (a as any).charId === char.id);
    const hits = checkSpecialDatesDetailed(
        resolveCharTimeZone(char),
        Date.now(),
        charAnnis,
        undefined,
    );
    const hit = hits.find(h => h.tier === 'core') || hits[0];
    const occasion: LetterOccasion = hit
        ? { name: hit.name, label: hit.label, tier: hit.tier, isUserBirthday: hit.isUserBirthday, isAnniversary: hit.isAnniversary }
        : { name: '平常日子', tier: 'core' };
    setShowLetterSettings(false);
    await composeLetter(occasion, letterLocalDateKey(), { egg: hit?.egg });
};

const [showGroupSend, setShowGroupSend] = useState(false);
const [groupSendText, setGroupSendText] = useState('');
const [selectedGroupSendCharIds, setSelectedGroupSendCharIds] = useState<Set<string>>(new Set());
const [groupSending, setGroupSending] = useState(false);

const toggleGroupSendChar = (charId: string) => {
 setSelectedGroupSendCharIds(prev => {
 const next = new Set(prev);

 if (next.has(charId)) {
 next.delete(charId);
 return next;
 }

 if (next.size >= 8) {
 addToast?.('第一版最多一次群发 8 个角色', 'info');
 return prev;
 }

 next.add(charId);
 return next;
 });
};
    // --- Voice TTS for chat messages ---
    interface VoiceData { url: string; originalText: string; spokenText?: string; lang?: string; }
    // Persisted shape (IndexedDB assets store). `blob` is the raw audio;
    // `remoteUrl` is the fallback when fetching the MiniMax CDN blob was blocked by CORS.
    interface StoredVoice { blob?: Blob; remoteUrl?: string; originalText: string; spokenText?: string; lang?: string; }
    const voiceAssetKey = (msgId: number) => `voice_msg_${msgId}`;
    const [voiceDataMap, setVoiceDataMap] = useState<Record<number, VoiceData>>({});
    const [voiceLoading, setVoiceLoading] = useState<Set<number>>(new Set());
    const [playingMsgId, setPlayingMsgId] = useState<number | null>(null);
    const [activeFanwaiBook, setActiveFanwaiBook] = useState<FanwaiBook | null>(null);
    const [fanwaiLoading, setFanwaiLoading] = useState(false); 
    const chatAudioRef = useRef<HTMLAudioElement | null>(null);
    const prevIsTypingRef = useRef(false);
    const prevIsTypingCharRef = useRef<string | null>(null);
    // Track blob: URLs we created so we can revoke them on character switch / unmount.
    const voiceBlobUrlsRef = useRef<Set<string>>(new Set());
    // We warn the user at most once (per character) that MiniMax voice isn't configured —
    // a character can produce many <语音> messages and we don't want to spam toasts.
    const minimaxWarnedRef = useRef(false);

    /** Whether this character can synthesize real voice under the active TTS provider (key + a voice profile). */
    const isMinimaxReady = useCallback(() => {
        if (!characterHasVoice(char, apiConfig)) return false;
        if (resolveTtsProvider(apiConfig) === 'fishaudio') return !!resolveFishAudioApiKey(apiConfig);
        return !!resolveMiniMaxApiKey(apiConfig);
    }, [char, apiConfig]);

    const persistVoice = async (msgId: number, url: string, blob: Blob | null, originalText: string, spokenText: string | undefined, lang: string | undefined) => {
        try {
            const stored: StoredVoice = blob
                ? { blob, originalText, spokenText, lang }
                : { remoteUrl: url, originalText, spokenText, lang };
            await DB.saveAssetRaw(voiceAssetKey(msgId), stored);
        } catch (e) {
            console.warn('[Chat] persist voice failed', e);
        }
    };

    /** Drop in-memory + on-disk voice data for the given message ids. */
    const discardVoiceForMessages = (ids: Iterable<number>, deletePersisted = true) => {
        const idList = Array.from(ids);
        if (!idList.length) return;
        setVoiceDataMap(prev => {
            let changed = false;
            const next = { ...prev };
            for (const id of idList) {
                const entry = next[id];
                if (!entry) continue;
                if (entry.url && entry.url.startsWith('blob:')) {
                    try { URL.revokeObjectURL(entry.url); } catch { /* ignore */ }
                    voiceBlobUrlsRef.current.delete(entry.url);
                }
                delete next[id];
                changed = true;
            }
            return changed ? next : prev;
        });
        if (!deletePersisted) return; // 区间清理已在同一事务中删掉磁盘语音。
        // Best-effort: remove persisted entries so they don't reappear on next load.
        for (const id of idList) {
            DB.deleteAsset(voiceAssetKey(id)).catch(() => { /* ignore */ });
        }
    };

    const handlePlayVoice = (msgId: number) => {
        const data = voiceDataMap[msgId];
        if (!data) {
            // No voice data yet — trigger TTS generation (e.g. placeholder voice bar clicked)
            const msg = messages.find(m => m.id === msgId);
            if (msg) handleManualTts(msg, false);
            return;
        }
        if (!chatAudioRef.current) chatAudioRef.current = new Audio();
        const audio = chatAudioRef.current;
        if (playingMsgId === msgId) {
            audio.pause();
            setPlayingMsgId(null);
            return;
        }
        audio.src = data.url;
        audio.onended = () => setPlayingMsgId(null);
        audio.play().catch(() => {});
        setPlayingMsgId(msgId);
    };

    // 稳定的播放回调：用 ref 持有最新闭包，引用永不变 —— 避免每条消息每次渲染都新建箭头函数，
    // 否则 MessageItem 的 React.memo 会被击穿（30 条重组件每次都全量重渲染 = 进入聊天卡顿主因之一）。
    const handlePlayVoiceRef = useRef(handlePlayVoice);
    handlePlayVoiceRef.current = handlePlayVoice;
    const onPlayVoiceStable = useCallback((id: number) => handlePlayVoiceRef.current(id), []);

    // LLM 翻译兜底（语音条中外对照用）。查 res.ok + 失败重试一次 ——
    // 以前不查状态码、失败静默吞掉，翻译一次拿不到就永远空着（「外语语音没翻译」主因）。
    const llmTranslate = async (systemPrompt: string, text: string): Promise<string> => {
        const attempt = async (): Promise<string> => {
            const res = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: text }],
                    temperature: 0.3,
                }),
            });
            if (!res.ok) throw new Error(`translate http ${res.status}`);
            const data = await res.json();
            return data?.choices?.[0]?.message?.content?.trim() || '';
        };
        try { return await attempt(); }
        catch { try { return await attempt(); } catch { return ''; } }
    };

    const handleManualTts = async (msg: Message, autoTriggered = false) => {
        if (voiceLoading.has(msg.id)) return;
        if (voiceDataMap[msg.id]) {
            if (autoTriggered) return;
            // 手动点「转换语音」= 用户要求重新生成（典型场景：编辑了消息内容后）。
            // 丢掉这条旧语音再走正常合成；文本没变时会命中共享 TTS 缓存，不会重复请求 API。
            discardVoiceForMessages([msg.id]);
        }

        // Parse the structured voice output: spoken text (sanitized) + per-message emotion.
        const parsedVoice = parseVoiceOutput(msg.content);
        // 鱼声用原生 inline cue（[happy]/[whispering]…），要拿未剥离的 rawSpeech 送 API；
        // MiniMax 用清洗过的 speech。
        const isFishTts = resolveTtsProvider(apiConfig) === 'fishaudio';
        const voiceTagContent = parsedVoice.hasVoiceTag ? (isFishTts ? parsedVoice.rawSpeech : parsedVoice.speech) : '';
        const voiceEmotion = parsedVoice.emotion;
        // F12 调试：打印 LLM 这条消息的带标签原文，方便核对语音标签写法是否正确。
        console.log('[voice] LLM 原文(带标签):', { provider: isFishTts ? 'fishaudio' : 'minimax', content: msg.content, voiceTagContent, emotion: voiceEmotion });

        // Auto-TTS: only generate voice when AI explicitly used <语音> tag
        if (autoTriggered && !parsedVoice.hasVoiceTag) return;

        // MiniMax not configured for this character: don't attempt synthesis (it would
        // throw and surface an error toast on every message / every tap). Instead remind
        // the user just once — the <语音> bubble still shows its 转文字 button so the
        // text stays readable, matching real voice messages.
        if (!isMinimaxReady()) {
            if (!autoTriggered && !minimaxWarnedRef.current) {
                minimaxWarnedRef.current = true;
                const tip = resolveTtsProvider(apiConfig) === 'fishaudio'
                    ? '该角色未配置鱼声音色或缺少 Fish API Key，无法播放真实语音，可点「转文字」查看内容'
                    : '该角色未配置 MiniMax 语音，无法播放真实语音，可点「转文字」查看内容';
                addToast(tip, 'info');
            }
            return;
        }

        setVoiceLoading(prev => new Set(prev).add(msg.id));
        try {
            let spokenText: string;
            let originalText: string;
            const voiceLang = char.chatVoiceLang || '';

            if (voiceTagContent) {
                // AI already provided the spoken text (possibly translated) in <语音> tag.
                // parseVoiceOutput already sanitized it (whitelisted sound tags only).
                spokenText = voiceTagContent;
                // 翻译第一优先级: 模型显式给的 <字幕> 标签 —— 确定性, 不用猜也不用调 LLM。
                // 其次是标签外的文字 (老格式 / 模型没写字幕时的兜底)。
                // parseVoiceOutput 已做标签自愈 + 提取, 别再自己 replace 一遍。
                originalText = parsedVoice.subtitle
                    || (parsedVoice.display ? cleanTextForTts(parsedVoice.display) : '');
                // 字幕对齐模式下中文字幕通常被 chunk 成同批次的独立气泡, 语音消息标签外没字。
                // 先从兄弟气泡把字幕收回来当翻译 —— 确定性、零成本、跟用户看到的字幕逐字一致。
                // (内部有结构对齐校验: 模型没守字幕格式、标签外是闲聊短句时返回空, 走下面 LLM)
                if (voiceLang && !originalText) {
                    originalText = collectVoiceBatchSubtitle(messages, msg.id);
                }
                // 收不到 (纯语音回合 / 字幕对不齐) 再让 LLM 把外语翻回中文, 带 ok 检查 + 重试。
                if (voiceLang && !originalText && spokenText) {
                    originalText = await llmTranslate('把以下内容翻译成中文。只输出翻译结果，不要任何解释。', spokenText);
                }
            } else {
                // Manual TTS (long-press): no <语音> tag.
                // Bilingual messages already contain both a target-language side (before
                // %%BILINGUAL%%) and a Chinese side (after). When the char's voice language
                // matches the message's target language we reuse those halves directly —
                // translating again would just echo the target language back and produce
                // two identical foreign-language lines in the expanded voice bar.
                const bilingualIdx = msg.content.toLowerCase().indexOf('%%bilingual%%');
                const hasBilingual = bilingualIdx !== -1;
                if (hasBilingual && voiceLang) {
                    const langAText = cleanTextForTts(msg.content.substring(0, bilingualIdx));
                    const langBText = cleanTextForTts(msg.content.substring(bilingualIdx + '%%BILINGUAL%%'.length));
                    if (!langAText || langAText.length < 2) return;
                    spokenText = langAText;
                    originalText = langBText || '';
                } else {
                    // 鱼声：保留 inline cue 送 API，显示侧剥掉；MiniMax：照旧。
                    if (isFishTts) {
                        spokenText = cleanTextForTtsFish(msg.content);
                        if (!spokenText || spokenText.length < 2) return;
                        originalText = stripFishMarkupForDisplay(spokenText) || spokenText;
                    } else {
                        originalText = cleanTextForTts(msg.content);
                        if (!originalText || originalText.length < 2) return;
                        spokenText = originalText;
                    }
                    if (voiceLang) {
                        const langLabel = VOICE_LANG_LABELS[voiceLang] || voiceLang;
                        const translated = await llmTranslate(`Translate the following text to ${langLabel}. Output ONLY the translation, nothing else.`, originalText);
                        if (translated) spokenText = translated;
                    }
                }
            }

            if (!spokenText || spokenText.length < 2) return;

            const { url: blobUrl, blob } = await synthesizeSpeechDetailed(spokenText, char, apiConfig, {
                languageBoost: voiceLang || undefined,
                groupId: apiConfig.minimaxGroupId || undefined,
                emotion: voiceEmotion,
            });
            if (blobUrl.startsWith('blob:')) voiceBlobUrlsRef.current.add(blobUrl);
            // 鱼声的 spokenText 里有 inline cue（[whispering] 等），转文字面板要剥掉再存，别让用户看到标记。
            const displaySpoken = isFishTts ? stripFishMarkupForDisplay(spokenText) : spokenText;
            const storedSpokenText = voiceTagContent ? displaySpoken : (voiceLang ? displaySpoken : undefined);
            const storedLang = voiceLang || undefined;
            setVoiceDataMap(prev => ({ ...prev, [msg.id]: { url: blobUrl, originalText, spokenText: storedSpokenText, lang: storedLang } }));
            // Persist so the voice bar survives leaving and re-entering the chat.
            persistVoice(msg.id, blobUrl, blob, originalText, storedSpokenText, storedLang);
            // Auto-play
            if (!chatAudioRef.current) chatAudioRef.current = new Audio();
            chatAudioRef.current.src = blobUrl;
            chatAudioRef.current.onended = () => setPlayingMsgId(null);
            chatAudioRef.current.play().catch(() => {});
            setPlayingMsgId(msg.id);
        } catch (err: any) {
            addToast(`语音生成失败: ${err?.message || '未知错误'}`, 'error');
        } finally {
            setVoiceLoading(prev => { const next = new Set(prev); next.delete(msg.id); return next; });
        }
    };

    // 长按语音菜单里的「下载」：把已生成的语音音频存到本地。
    // 优先用持久化的 blob；只有远端 URL（CORS 兜底）时先尝试拉回 blob，拉不到就直接开链接让用户自己存。
    const handleDownloadVoice = async (msg: Message) => {
        if (!msg?.id) return;
        try {
            const stored = await DB.getAssetRaw(voiceAssetKey(msg.id)) as StoredVoice | null;
            let blob: Blob | null = stored?.blob instanceof Blob ? stored.blob : null;
            if (!blob && stored?.remoteUrl) {
                try { const r = await fetch(stored.remoteUrl); if (r.ok) blob = await r.blob(); } catch { /* CORS：走下面的兜底 */ }
            }
            const fname = `${(char?.name || '语音').replace(/[\\/:*?"<>|]/g, '_')}_语音_${msg.id}.mp3`;
            const a = document.createElement('a');
            a.download = fname;
            if (blob) {
                const u = URL.createObjectURL(blob);
                a.href = u;
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } }, 1000);
            } else if (stored?.remoteUrl) {
                a.href = stored.remoteUrl; a.target = '_blank'; a.rel = 'noopener';
                document.body.appendChild(a); a.click(); a.remove();
            } else {
                addToast('这条还没有可下载的语音', 'error');
                return;
            }
            addToast('语音已开始下载', 'success');
        } catch {
            addToast('语音下载失败', 'error');
        }
    };

    // --- Auto-TTS: when chatVoiceEnabled, auto-generate voice when AI uses <语音> tag ---
    // Scans ALL recent assistant messages (not just the last one) because chunkText
    // may split a single AI response into multiple messages, and the <语音> tag could
    // end up in any chunk — not necessarily the final one.
    useEffect(() => {
        const wasTyping = prevIsTypingRef.current;
        prevIsTypingRef.current = isTyping;
        // 并行生成（2026-10-19）：isTyping 现在是「当前角色」的口径，切角色会让它
        // 非连续跳变（A 生成中 → 切到 B 变 false）。切角不是下降沿，必须忽略，
        // 否则会把 B 的旧消息误判成「刚说完话」触发自动 TTS。
        if (prevIsTypingCharRef.current !== char.id) {
            prevIsTypingCharRef.current = char.id;
            return;
        }
        // Only trigger when AI just finished typing (wasTyping → !isTyping)
        if (!wasTyping || isTyping) return;
        if (!char.chatVoiceEnabled) return;
        if (!characterHasVoice(char, apiConfig)) return;
        // Scan recent assistant messages for unprocessed <语音> tags
        for (let i = messages.length - 1; i >= 0; i--) {
            const msg = messages[i];
            // Stop scanning once we hit a non-assistant message (end of current AI response batch)
            if (msg.role !== 'assistant') break;
            if (msg.type !== 'text') continue;
            if (voiceDataMap[msg.id] || voiceLoading.has(msg.id)) continue;
            handleManualTts(msg, true);
        }
    }, [isTyping]); // eslint-disable-line react-hooks/exhaustive-deps

    // 尾组判定：最后一条非 interaction 的 assistant 消息才有资格重Roll。
    // interaction 是 [[ACTION:POKE]] 等系统副作用卡，不该被版本化。
    const lastRerollableIndex = [...messages].reverse().findIndex(m =>
        m.role === 'assistant' &&
        m.type !== 'interaction' &&
        m.metadata?.ghostWritten !== true
    );
    const lastRerollableId = lastRerollableIndex >= 0 ? messages[messages.length - 1 - lastRerollableIndex].id : null;
    const canReroll = !isTyping && lastRerollableId !== null;

    // --- Translation: pure frontend toggle (no API calls, bilingual data is already in message content) ---
    const handleTranslateToggle = useCallback((msgId: number) => {
        setShowingTargetIds(prev => {
            const next = new Set(prev);
            if (next.has(msgId)) next.delete(msgId);
            else next.add(msgId);
            return next;
        });
    }, []);

    const loadEmojiData = async () => {
        await DB.initializeEmojiData();
        const [es, cats]: [Emoji[], EmojiCategory[]] = await Promise.all([DB.getEmojis(), DB.getEmojiCategories()]);
        setEmojis(es);
        setCategories(cats);
        if (activeCategory !== 'default' && !cats.some((c: EmojiCategory) => c.id === activeCategory)) {
            setActiveCategory('default');
        }
    };

    // Hydrate voice data from IndexedDB for currently visible messages.
    // Voice URLs are stored as blob: URLs that become invalid whenever the
    // component unmounts — persisting the raw blob and rebuilding the URL on
    // mount is what keeps previously-generated voice bars alive across
    // chat entries.
    useEffect(() => {
        if (!messages.length) return;
        const map = voiceDataMap;
        // 用户语音条（metadata.userVoice）也要 hydration：从 user_voice_<id> 读录音 blob
        const isUserVoice = (m: Message) => m.role === 'user' && m.type === 'text' && (m.metadata?.userVoice === 'recorded' || m.metadata?.userVoice === 'typed');
        const toFetch = messages.filter(m => m.id && m.type === 'text' && (m.role !== 'user' || isUserVoice(m)) && !map[m.id]);
        if (!toFetch.length) return;
        let cancelled = false;
        (async () => {
            const updates: Record<number, VoiceData> = {};
            for (const m of toFetch) {
                try {
                    // 用户语音条：录音存独立 key（user_voice_<id>），不需要 TTS 字幕
                    if (isUserVoice(m)) {
                        const uv = await DB.getUserVoice(m.id!);
                        if (uv?.blob instanceof Blob) {
                            const url = URL.createObjectURL(uv.blob);
                            voiceBlobUrlsRef.current.add(url);
                            updates[m.id!] = { url, originalText: uv.originalText || m.content, spokenText: undefined, lang: undefined };
                        }
                        continue;
                    }
                    const stored = await DB.getAssetRaw(voiceAssetKey(m.id)) as StoredVoice | null;
                    if (!stored) continue;
                    let url: string | null = null;
                    if (stored.blob instanceof Blob) {
                        url = URL.createObjectURL(stored.blob);
                        voiceBlobUrlsRef.current.add(url);
                    } else if (stored.remoteUrl) {
                        url = stored.remoteUrl;
                    }
                    if (!url) continue;
                    let originalText = stored.originalText || '';
                    // 存量毒数据自愈: 07-02~07-04 的版本曾把同回合的闲聊短句当翻译存进来
                    // (收字幕没做对齐校验)。认出来就清掉并回写, 别让错翻译一直挂在面板上。
                    if (stored.lang && originalText && isPoisonedVoiceSubtitle(messages, m.id, originalText)) {
                        originalText = '';
                        DB.saveAssetRaw(voiceAssetKey(m.id), { ...stored, originalText: '' })
                            .catch(() => { /* 回写失败下次进聊天再试 */ });
                    }
                    updates[m.id] = { url, originalText, spokenText: stored.spokenText, lang: stored.lang };
                } catch { /* ignore single-message hydration errors */ }
            }
            if (cancelled || !Object.keys(updates).length) return;
            setVoiceDataMap(prev => ({ ...updates, ...prev }));
        })();
        return () => { cancelled = true; };
    }, [messages]);

    // Revoke blob URLs when switching characters / unmounting to avoid leaks.
    useEffect(() => {
        // Reset the "MiniMax not configured" warning so each character gets one reminder.
        minimaxWarnedRef.current = false;
        const urls = voiceBlobUrlsRef.current;
        return () => {
            urls.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } });
            urls.clear();
        };
    }, [activeCharacterId]);

    // How many messages to load per batch (initial load + each "load more" click)
    const LOAD_BATCH_SIZE = 30;

    // 统一以 activeCharIdRef.current 取「当前会话角色」。ref 在切角色 effect（下方 1320 附近）
    // 里先于任何异步更新，查询与 charIdAtStart 守卫基于同一套时序——消除「闭包 state 读旧角色、
    // ref 已切新角色」的双轨竞态，这正是串台消息灌进当前视图的根源。
    const reloadMessages = useCallback(async (requestedVisibleCount: number) => {
        const charId = activeCharIdRef.current;
        if (!charId) return;

        const charIdAtStart = charId;
        // 只用倒序游标取「最近 N 条」（含少量缓冲，抵消 date/call/系统消息被过滤后条数变少），
        // 不再 getAll 全量反序列化 —— 图片多/消息多的账号原本要把整段历史（含内联图片）一次性读进
        // 内存才显示 30 条，首次打开会卡好几秒。totalCount 走 index.count，不反序列化、极廉价。
        const fetchLimit = requestedVisibleCount >= 100000 ? requestedVisibleCount : requestedVisibleCount + 16;
        const applyResult = (recent: Message[], totalCount: number) => {
            // 用 ref 取当前 char（避免闭包过期）
            const currentChar = charRef.current;
            // 不在视觉层过滤 hideBeforeMessageId —— 用户能往上滚回看，
            // 上下文截断仅作用于发给 LLM 的 prompt（在 chatPrompts.ts 里处理）。
            const chatScopeMsgs = recent
                .filter(m => m.metadata?.source !== 'date' && m.metadata?.source !== 'call' && m.metadata?.source !== 'story_theater_memory')
                // 与下方 baseMessages 的过滤保持一致：offline 分隔条即使开着「隐藏系统日志」也要保留，
                // 否则重新加载后 offlineActiveById 全灭、整段线下会话退回普通气泡（2026-11-22b）。
                .filter(m => !(currentChar?.hideSystemLogs && m.role === 'system' && m.type !== 'score_card' && m.metadata?.offlineDivider !== 'start' && m.metadata?.offlineDivider !== 'end'));
            // totalCount 走 charId 索引全量计数，包含群聊消息（以及上面被过滤的约会/通话
            // 消息）——它们永远不会出现在单聊列表里。直接拿它算「加载历史消息」会出现
            // 有计数、点击却加载不出任何东西的幽灵按钮。倒序游标没取满 fetchLimit 条
            // 即说明该角色的单聊消息已全部在手，此时把总数钳到实际可展示的条数。
            const exhausted = recent.length < fetchLimit;
            setTotalMsgCount(exhausted ? chatScopeMsgs.length : totalCount);
            setMessages(chatScopeMsgs.slice(-requestedVisibleCount));
        };
        try {
            const { messages: recent, totalCount } = await DB.getRecentMessagesWithCount(charId, fetchLimit);
            // Guard against stale async results: if the user switched characters
            // while the DB query was in flight, discard this result.
            if (activeCharIdRef.current !== charIdAtStart) return;
            applyResult(recent, totalCount);
        } catch (e) {
            // DB read failed — retry once after a short delay
            if (activeCharIdRef.current !== charIdAtStart) return;
            await new Promise(r => setTimeout(r, 200));
            if (activeCharIdRef.current !== charIdAtStart) return;
            try {
                const { messages: recent, totalCount } = await DB.getRecentMessagesWithCount(charId, fetchLimit);
                if (activeCharIdRef.current !== charIdAtStart) return;
                applyResult(recent, totalCount);
            } catch { /* give up silently */ }
        }
    }, []);

    useEffect(() => {
        if (activeCharacterId) {
            // Update ref BEFORE any async work so stale reloadMessages calls
            // from a previous character can detect the switch and bail out.
            activeCharIdRef.current = activeCharacterId;

            // Clear messages immediately to prevent showing stale chat from previous character
            setMessages([]);
            setAllHistoryMessages([]);
            setTotalMsgCount(0);
            // Reset voice map — stale blob: URLs from the previous char are revoked
            // by the cleanup effect and must not be reused against new messages.
            setVoiceDataMap({});
            setPlayingMsgId(null);
            if (chatAudioRef.current) { try { chatAudioRef.current.pause(); } catch { /* ignore */ } }

            reloadMessages(LOAD_BATCH_SIZE);
            loadEmojiData();
            // DIY 贴纸：加载当前角色可见的（专属 + 通用）
            void DB.getCustomStickersForChar(activeCharacterId)
                .then(setCustomStickers)
                .catch(() => setCustomStickers([]));
            const savedDraft = localStorage.getItem(draftKey);
            setInput(savedDraft || '');
            if (char) {
                setSettingsContextLimit(char.contextLimit || 500);
                setSettingsContextRangeMode(
                    char.autoArchiveEnabled && char.contextRangeMode === 'adaptive'
                        ? 'adaptive'
                        : 'manual',
                );
                setSettingsHideSysLogs(char.hideSystemLogs || false);
                setSettingsSceneAction((char as any).sceneActionEnabled !== false);
                setSettingsRecallMsgChance(typeof (char as any).recallCaughtChance === 'number' ? (char as any).recallCaughtChance : 0.4);
                setSettingsHtmlModeCustomPrompt((char as any).htmlModeCustomPrompt || '');
                clearUnread(char.id);
            }
            // Per-character translation toggle + language pair
            try {
                setTranslationEnabled(JSON.parse(localStorage.getItem(`chat_translate_enabled_${activeCharacterId}`) || 'false'));
            } catch { setTranslationEnabled(false); }
            setTranslateSourceLang(
                normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_source_lang_${activeCharacterId}`)
                || localStorage.getItem('chat_translate_source_lang')
                || '日本語') || '日本語'
            );
            setTranslateTargetLang(
                normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_lang_${activeCharacterId}`)
                || localStorage.getItem('chat_translate_lang')
                || '中文') || '中文'
            );
            setVisibleCount(30);
            visibleCountRef.current = 30;
            lastMsgIdRef.current = null;
            scrollThrottleRef.current = 0;
            setLastTokenUsage(null);
            setReplyTarget(null);
            setSelectionMode(false);
            setSelectedMsgIds(new Set());
            setShowingTargetIds(new Set());
            setWindowedFocusMsgId(null);
            setFlashMsgId(null);
            try {
                const rawToolStatus = localStorage.getItem(`instant_tool_status_${activeCharacterId}`);
                const parsed = rawToolStatus ? JSON.parse(rawToolStatus) as InstantToolUiStatus : null;
                const fresh = parsed?.updatedAt && Date.now() - parsed.updatedAt < 2 * 60_000;
                setInstantToolStatus(fresh && parsed.phase !== 'done' ? parsed : null);
            } catch {
                setInstantToolStatus(null);
            }
        }
    }, [activeCharacterId, reloadMessages]);

    // ── 线下模式老会话回填（2026-11-22b，全生命周期一次）──
    // 老消息没有 offline 落库标记，分隔条被挤出加载窗口后整段掉格式；升级后第一次进聊天
    // 扫一遍给分隔条区间内的消息补标记。闸门放在完成之后：中途崩溃下次启动重跑（幂等）。
    // 没有任何角色碰过线下设置（无 offlineConfig 字段）则直接跳过，不扫库。
    useEffect(() => {
        const KEY = 'sullyos_offline_backfill_v1';
        if (!localStorage.getItem(KEY)) {
            (async () => {
                try {
                    const chars = await DB.getAllCharacters();
                    const ids = chars.filter(c => !!(c as any).offlineConfig).map(c => c.id);
                    if (ids.length === 0) { localStorage.setItem(KEY, '1'); return; }
                    const n = await DB.backfillOfflineFlags(ids);
                    localStorage.setItem(KEY, '1');
                    if (n > 0) await reloadMessages(visibleCountRef.current);
                } catch { /* 回填失败不设闸门，下次启动重试（幂等） */ }
            })();
        }
    }, [reloadMessages]);

    // 进入/切换角色时触发「登场」过场。useLayoutEffect 在浏览器绘制前置真，
    // 让过场层先盖住，避免一帧闪到新角色的空聊天界面。
    useLayoutEffect(() => {
        if (activeCharacterId) setShowEntry(true);
    }, [activeCharacterId]);

    useEffect(() => {
        let clearTimer: ReturnType<typeof setTimeout> | null = null;
        const handler = (e: Event) => {
            const detail = (e as CustomEvent<InstantToolUiStatus>).detail;
            if (!detail?.charId || detail.charId !== activeCharIdRef.current) return;

            setInstantToolStatus(detail);
            if (clearTimer) {
                clearTimeout(clearTimer);
                clearTimer = null;
            }
            if (detail.phase === 'done' || detail.phase === 'failed') {
                clearTimer = setTimeout(() => {
                    setInstantToolStatus((prev) => (
                        prev?.sessionId && detail.sessionId && prev.sessionId !== detail.sessionId ? prev : null
                    ));
                    clearTimer = null;
                }, detail.phase === 'failed' ? 8000 : 5000);
            }
        };
        const receivedHandler = (e: Event) => {
            const detail = (e as CustomEvent<{ charId?: string }>).detail;
            if (detail?.charId && detail.charId !== activeCharIdRef.current) return;
            try {
                const charId = detail?.charId || activeCharIdRef.current;
                if (charId) localStorage.removeItem(`instant_tool_status_${charId}`);
            } catch { /* ignore */ }
            setInstantToolStatus(null);
        };
        window.addEventListener('instant-tool-status', handler);
        window.addEventListener('active-msg-received', receivedHandler);
        return () => {
            window.removeEventListener('instant-tool-status', handler);
            window.removeEventListener('active-msg-received', receivedHandler);
            if (clearTimer) clearTimeout(clearTimer);
        };
    }, []);

    // Auto-generate daily schedule (fire-and-forget on chat load)
    // 总开关关闭时完全跳过：不查询 DB、不调用副 API、不跑兜底
    useEffect(() => {
        if (!char || !apiConfig.apiKey) return;
        if (!isScheduleFeatureOn(char)) {
            setScheduleData(null);
            return;
        }
        getDailyScheduleForChar(char).then(existing => {
            if (!existing) {
                // Generate in background, don't block chat
                generateDailySchedule(char, false);
            } else {
                setScheduleData(existing);
            }
        }).catch(() => {});
    }, [activeCharacterId, char?.scheduleFeatureEnabled, char?.customTimezoneEnabled, char?.customTimezone, charDateKey]);

    // 每次真正打开聊天设置时从角色持久化值重新初始化；避免用户在记忆宫殿页
    // 切换全自动模式后，隐藏着的 Chat 组件仍带着旧拉杆状态。
    useEffect(() => {
        if (modalType !== 'chat-settings' || !char) return;
        setSettingsContextLimit(char.contextLimit || 500);
        setSettingsContextRangeMode(
            char.autoArchiveEnabled && char.contextRangeMode === 'adaptive'
                ? 'adaptive'
                : 'manual',
        );
        setSettingsHideSysLogs(char.hideSystemLogs || false);
        setSettingsSceneAction((char as any).sceneActionEnabled !== false);
        setSettingsRecallMsgChance(typeof (char as any).recallCaughtChance === 'number' ? (char as any).recallCaughtChance : 0.4);
        setSettingsHtmlModeCustomPrompt((char as any).htmlModeCustomPrompt || '');
    }, [modalType, char?.id]);

    // Load all messages when history-manager modal opens
    useEffect(() => {
        if (modalType === 'history-manager' && activeCharacterId) {
            DB.getMessagesByCharId(activeCharacterId, true).then((allMsgs: Message[]) => {
                // 范围管理必须使用 AI 可能读取的完整私聊序列，不能先按聊天界面显示偏好
                // 隐掉系统/约会/通话消息，否则「最近 N 条」起点会与真实 prompt 发生偏移。
                setAllHistoryMessages(allMsgs);
            });
        }
    }, [modalType, activeCharacterId]);

    useEffect(() => {
        const savedPrompts = localStorage.getItem('chat_archive_prompts');
        if (savedPrompts) {
            try {
                const parsed = JSON.parse(savedPrompts);
                const merged = [...DEFAULT_ARCHIVE_PROMPTS, ...parsed.filter((p: any) => !p.id.startsWith('preset_'))];
                setArchivePrompts(merged);
            } catch(e) {}
        }
        const savedId = localStorage.getItem('chat_active_archive_prompt_id');
        if (savedId && archivePrompts.some(p => p.id === savedId)) setSelectedPromptId(savedId);
    }, []);

    useEffect(() => {
        if (activeCharacterId && lastMsgTimestamp > 0) {
            reloadMessages(visibleCountRef.current);
            clearUnread(activeCharacterId);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clearUnread is stable (useCallback with []), omit to prevent stale-dep lint noise
    }, [lastMsgTimestamp, activeCharacterId, reloadMessages, clearUnread]);

    useEffect(() => {
        visibleCountRef.current = visibleCount;
    }, [visibleCount]);

    // （旧的"首次自动归档 banner"已移除，自动归档改为用户在神经链接里显式 opt-in）

    // buff 同步已上移到 OSContext 的 App 级 'emotion-updated' 监听 (无条件按事件 charId 更新内存,
    // 不再受"当前是否开着该角色聊天页"限制). 之前这里有个 `charId === activeCharacterId` 守卫的
    // handler, 导致 instant 模式下用户不在该角色页时 buff 回不到前端 (只落 DB), 故移除, 同时
    // 避免和 OSContext 双写.

    const handleInputChange = (val: string) => {
        setInput(val);
        if (val.trim()) localStorage.setItem(draftKey, val);
        else localStorage.removeItem(draftKey);
    };

    useLayoutEffect(() => {
        if (!scrollRef.current || selectionMode) return;
        const currentLastId = messages.length > 0 ? messages[messages.length - 1].id : null;
        // Only auto-scroll when a new message is appended (ID changes),
        // not when loading older history or updating existing messages in-place.
        // windowed 模式下用户在翻旧消息，不要被新消息打断滚走。
        if (currentLastId !== lastMsgIdRef.current) {
            if (windowedFocusMsgId === null) {
                scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            }
            lastMsgIdRef.current = currentLastId;
        }
    }, [messages, activeCharacterId, selectionMode, windowedFocusMsgId]);

    useEffect(() => {
        if (isTyping && scrollRef.current && !selectionMode && windowedFocusMsgId === null) {
            const now = Date.now();
            if (now - scrollThrottleRef.current > 150) {
                scrollThrottleRef.current = now;
                scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
            }
        }
    }, [messages, isTyping, streamingBubbles, streamingThinking, recallStatus, searchStatus, diaryStatus, selectionMode, windowedFocusMsgId]);

    // 白框提示音：当 char 新发的消息成为会话最后一条时播放一次（用户自己/历史/翻旧消息都不响）。
    // 声音配置编码在白框 CSS 注释里（角色 chromeCustomCss 覆盖全局 chatChromeCustomCss），随白框分享一起走。
    useEffect(() => {
        const sync = soundSyncRef.current;
        const last = messages.length > 0 ? messages[messages.length - 1] : null;
        const lastId = last ? last.id : null;
        // 切角色 / 首次进入：只记录基线，不播（避免一打开聊天就响）；回合计时清零。
        if (sync.charId !== activeCharacterId) {
            sync.charId = activeCharacterId ?? null;
            sync.maxId = lastId;
            sync.lastAt = null;
            return;
        }
        if (lastId == null) return;
        const isNew = sync.maxId == null || lastId > sync.maxId;
        if (isNew) {
            // 仅"char 发送的、落到底部的最新一条"才触发：assistant 且非见面/通话等旁路消息。
            const src = last?.metadata?.source;
            if (last?.role === 'assistant' && src !== 'date' && src !== 'call') {
                // 回合首条即响：距上一条气泡 >3s 视为新回合，立刻响一次；同一轮后续气泡只刷新计时、不再响。
                const now = Date.now();
                if (sync.lastAt == null || now - sync.lastAt > SOUND_ROUND_GAP_MS) {
                    playWhiteboxSound(resolveActiveSound(char?.chromeCustomCss, char?.chatSound, osTheme.chatChromeCustomCss, osTheme.chatSound));
                }
                sync.lastAt = now;
            }
        }
        // 基线只增不减：翻旧历史让末尾 ID 变小时不下调，返回底部也不会重复触发。
        sync.maxId = sync.maxId == null ? lastId : Math.max(sync.maxId, lastId);
    }, [messages, activeCharacterId, osTheme.chatChromeCustomCss, osTheme.chatSound, char?.chromeCustomCss, char?.chatSound]);

    const formatTime = (ts: number) => {
        return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    };

    // --- Actions ---

    const handleSendText = async (customContent?: string, customType?: MessageType, metadata?: any, recording?: Blob) => {
        if (!char || (!input.trim() && !customContent)) return;
        // input 取自闭包、清空要等重渲染才生效：同一任务里连点两下会读到同一段字存两遍。
        // 只锁"从输入框发"（customContent 是卡片/开场等程序化触发，不走输入框，不加锁）。
        const fromInput = !customContent;
        if (fromInput && sendInputLockRef.current) return;
        // 借用户"发送"这个手势解锁音频上下文，好让稍后 AI 回复时的白框提示音能顺利播放（移动端自动播放策略）。
        unlockWhiteboxAudio();
        const text = customContent || input.trim();
        const type = customType || 'text';

        // 共振：命中当前角色安全词 → 立即全停（不阻断正常发消息，让用户能说"停下"）。
        try {
            const sw = char.toyConfig?.safeWord?.trim();
            if (sw && type === 'text' && text.includes(sw)) {
                void import('../utils/toyBridge').then(m => m.toyEmergencyStop());
            }
        } catch { /* 安全词拦截失败绝不阻塞发消息 */ }

        // 发消息隐含"回到当前聊天"——退出 windowed 旧消息浏览模式
        if (windowedFocusMsgId !== null) {
            setWindowedFocusMsgId(null);
            setFlashMsgId(null);
        }

        // 用户手打"麦请求"三个字 → 等价于点击麦克风按钮 (拉起麦当劳菜单)
        // 不落库, 跟按钮点击行为完全一致, 避免出现"banner 在但菜单没拉起"的诡异状态
        if (!customContent && type === 'text' && text === MCD_ACTIVATE_TRIGGER) {
            setInput(''); localStorage.removeItem(draftKey);
            if (!isMcdConfigured()) {
                addToast('请先到设置 → 麦当劳 启用并填入 MCP Token', 'info');
                return;
            }
            setMcdAppOpen(true);
            setShowPanel('none');
            return;
        }

        // 用户手打"瑞一杯" → 激活角色瑞幸点单模式 (注入提示词+工具+定位, 角色自己点)
        if (!customContent && type === 'text' && text === LUCKIN_ACTIVATE_TRIGGER) {
            setInput(''); localStorage.removeItem(draftKey);
            activateLuckin();
            return;
        }
        if (!customContent && type === 'text' && text === LUCKIN_DEACTIVATE_TRIGGER) {
            setInput(''); localStorage.removeItem(draftKey);
            deactivateLuckin();
            return;
        }

        if (fromInput) { sendInputLockRef.current = true; setInput(''); localStorage.removeItem(draftKey); }
        
        if (type === 'image') {
            const recentChat = messages.slice(-10).map(m => {
                const sender = m.role === 'user' ? userProfile.name : char.name;
                return `${sender}: ${m.content.substring(0, 100)}`;
            });
            await DB.saveGalleryImage({
                id: `img-${Date.now()}-${Math.random()}`,
                charId: char.id,
                url: text,
                timestamp: Date.now(),
                savedDate: localDateKey,
                chatContext: recentChat
            });
            addToast('图片已保存至相册', 'info');
        }

        // 线下模式（2026-11-22b 按 qs 对齐）：开启中的角色，用户消息统一落 offline 标记，
        // 渲染不再依赖「进入线下」分隔条是否还在 reloadMessages 的最近 N 条窗口里。
        // 开场旁白等 customContent 触发消息同样带标记（qs 行为一致）。
        const msgPayload: any = { charId: char.id, role: 'user', type, content: text, metadata, offline: isOfflineEnabled(char.offlineConfig) };
        
        if (replyTarget) {
            msgPayload.replyTo = {
                id: replyTarget.id,
                content: replyTarget.content,
                name: replyTarget.role === 'user' ? '我' : char.name
            };
            setReplyTarget(null);
        }

        let savedUserMsgId: number;
        try {
            savedUserMsgId = await DB.saveMessage(msgPayload);
        } finally {
            // 写库落定（成功或抛错）立即放开锁：失败时上层照常回滚输入，用户能马上重试；
            // 不拖到后面抓链接卡片的网络请求，避免阻塞连发下一条。
            if (fromInput) sendInputLockRef.current = false;
        }
        // 私聊语音条：录音存 assets store（key=user_voice_<msgId>），弱容错不阻断发消息主链路
        if (recording instanceof Blob) {
            try { await DB.saveUserVoice(savedUserMsgId, { blob: recording, originalText: text }); }
            catch (e) { console.warn('[语音条] 录音落库失败:', e); }
        }
        if (updateCharacter) {
 updateCharacter(char.id, { lastRealInteractionAt: Date.now() });
}

        // 安抚反馈：用户主动说「这样挺好 / 别老这样」等 → 记录显式反馈（弱容错，仅记不阻断主链路）
        // （道歉信自动触发已下线：误判率高、太频繁；此处只保留反馈记录，不再发信）
        if (type === 'text' && typeof text === 'string' && text.trim()) {
            try {
                const proxy = resolveComfort(char).comfortStyle.preferred[0];
                const mood = getLastUserMood(char.id);
                const situation = moodToSituation(mood);
                if (proxy) captureExplicitFeedback(char.id, proxy, situation, text);
            } catch { /* 不影响发消息 */ }
        }

        // 用户给角色转账 → 计入角色钱包（入账），让钱包随之变化。
        // 注意：这是「你转给宝宝」的钱，对角色来说是一笔收入。
        if (type === 'transfer' && metadata?.amount) {
            const amt = parseFloat(String(metadata.amount));
            if (Number.isFinite(amt) && amt > 0) {
                try {
                    const existing = getCharWallet(char.id);
                    if (existing) {
                        const settled = settleWallet(existing);
                        addWalletTransaction(settled, {
                            direction: 'in',
                            category: '转账',
                            amount: Math.round(amt),
                            note: 'TA 转给我的',
                        });
                    }
                } catch (e) {
                    console.error('【钱包】用户转账入账失败:', e);
                }
            }
        }

        // 小红书链接 → xhs_card。主路径不依赖任何后端：小红书分享文案自带标题（【标题】）
        // 和笔记 id/token，直接解析就能建卡，让「没部署小红书 MCP」的用户也能让角色看到分享了哪篇笔记。
        // 配了 MCP 的话再抓详情补正文/封面/作者（锦上添花，抓失败也不影响基础卡）。
        if (type === 'text') {
            let xhsCardCreated = false;
            let weiboCardCreated = false;
            let webpageCardCreated = false;
            const xhsFullNoteId = extractXhsNoteId(text);
            // 同时识别桌面/旧版 xhslink.com 与手机版新版 xhslink.cn。
            const xhsShortUrl = detectXhsShortUrl(text);
            console.log('【小红书调试】text =', JSON.stringify(text), '| xhsShortUrl =', xhsShortUrl);
            if (xhsFullNoteId || xhsShortUrl) {
                let noteId = xhsFullNoteId || '';
                let xsecToken = text.match(/xsec_token=([^&\s]+)/)?.[1];
                let shortLinkError = '';
                // 短链（xhslink.com / xhslink.cn）不含 id/token —— 先经 sfworker 展开成真实链接再提取。
                if (!noteId && xhsShortUrl) {
                    try {
                        console.log('【小红书调试】准备展开短链:', xhsShortUrl);
                        const finalUrl = await expandShortUrl(xhsShortUrl);
                        noteId = extractXhsNoteId(finalUrl) || '';
                        xsecToken = xsecToken || finalUrl.match(/xsec_token=([^&\s]+)/)?.[1];
                        if (isDevDebugAvailable()) console.log('[卡片调试] 小红书短链展开 →', finalUrl, '| noteId =', noteId);
                    } catch (e) {
                        console.warn('xhslink 短链展开失败:', e);
                        console.log('【小红书调试】展开失败详情:', e);
                        shortLinkError = e instanceof Error ? e.message : '短链展开失败';
                    }
                }
                // 兼容旧版「【标题 | 小红书】」和新版「标题 ... 短链 打开【小红书】」。
                // 不能直接取第一个【】块：新版唯一的括号内容是应用名，会把卡片标题错误写成“小红书”。
                const titleFromText = extractXhsShareTitle(text);

                // 拿不到 noteId（短链展开失败/被挡）就不建空卡，保留原文给用户，并明确
                // 告诉用户如何排查。此前这里完全静默，表现就是“角色能分享、用户分享不了”。
                if (noteId) {
                    // 基础卡数据来自分享文案，零后端依赖。
                    let note: any = {
                        noteId, title: titleFromText || '', desc: '', author: '',
                        authorId: '', likes: 0, xsecToken,
                    };

                    // 有小红书 MCP/Lite 才抓详情补全（正文/封面/作者/赞数）。
                    const mcpUrl = realtimeConfig?.xhsMcpConfig?.serverUrl;
                    if (mcpUrl && realtimeConfig?.xhsMcpConfig?.enabled) {
                        try {
                            const noteUrl = `https://www.xiaohongshu.com/explore/${noteId}${xsecToken ? `?xsec_token=${xsecToken}&xsec_source=pc_share` : ''}`;
                            // loadAllComments：和角色自己浏览笔记 (XHS_DETAIL) 一致地把评论区也抓回来，
                            // 否则 user 分享的笔记只有标题/正文，角色读不到评论（char 分享给 user 的却能看到）。
                            const result = await XhsMcpClient.getNoteDetail(mcpUrl, noteUrl, xsecToken, { loadAllComments: true });
                            if (isDevDebugAvailable()) console.log('[卡片调试] 小红书抓取 result =', result);
                            if (result.success && result.data) {
                                const fetched = normalizeXhsLiteDetail(result.data);
                                // 抓到的字段补全基础卡；id/标题/token 保底，标题优先文案标题（更完整可读）。
                                note = { ...note, ...fetched, noteId: fetched.noteId || note.noteId, title: titleFromText || fetched.title || note.title, xsecToken: fetched.xsecToken || xsecToken };
                            } else if (!result.success) {
                                // 基础卡仍然可以发送，只提示详情读取失败，避免误以为整次分享失败。
                                addToast(`小红书正文读取失败，已发送基础卡片。请尝试开启/关闭科学上网、切换 Wi‑Fi/流量，或检查 Lite 配置。${result.error ? `（${result.error}）` : ''}`, 'info');
                            }
                        } catch (e) {
                            console.warn('XHS link fetch via MCP failed (已用文案兜底):', e);
                            addToast('小红书正文读取失败，已发送基础卡片。请尝试开启/关闭科学上网、切换 Wi‑Fi/流量，或检查 Lite 配置。', 'info');
                        }
                    }

                    await DB.saveMessage({
                        charId: char.id,
                        role: 'user',
                        type: 'xhs_card',
                        content: note.title || '小红书笔记',
                        metadata: { xhsNote: note }
                    });
                    // F12 调试（仅开发分支）：打印卡片存了啥 + 角色实际会读到的文本。
                    if (isDevDebugAvailable()) {
                        console.log('[卡片调试] 小红书卡片·metadata =', note);
                        console.log('[卡片调试] 小红书卡片·角色将读到 =\n' + normalizeMessageContent(
                            { type: 'xhs_card', role: 'user', content: note.title || '小红书笔记', metadata: { xhsNote: note } } as any,
                            char.name, userProfile.name,
                        ));
                    }
                    xhsCardCreated = true;
                } else {
                    addToast(`小红书链接解析失败，原消息已保留。通常是网络或代理导致短链无法展开：请尝试开启/关闭科学上网、切换 Wi‑Fi/流量，并检查网络代理与小红书 Lite 配置。${shortLinkError ? `（${shortLinkError}）` : ''}`, 'error');
                }
            }

            // 微博分享 → weibo_card（2026-11-22 P0 富解析）。三层递进，永不阻塞：
            // ① 分享文案解析（零网络）：正文/作者直接有；
            // ② t.cn 短链先展开成 weibo.com 真链 → 喂 apizero 富解析：补 配图/视频直链/作者/赞评转/发布时间，
            //    文案没正文时用解析结果补正文；
            // ③ 还没正文再走通用网页抓取（Jina，微博登录墙大概率抓不到，尽力而为）。
            // 任一层失败都降级，最终至少建基础卡（与旧路径一致）。
            const sharedUrl = detectFirstUrl(text);
            if ((sharedUrl && isWeiboUrl(sharedUrl)) || (!sharedUrl && hasWeiboShareMarker(text))) {
                const share = parseWeiboShareText(text);
                if (share.text) share.source = 'share-text';

                // ② t.cn 短链展开：apizero/Jina 都很难直接啃 t.cn，先换成 weibo.com 真链再解析。
                let resolvedUrl = share.url || sharedUrl || '';
                if (resolvedUrl && /\/\/t\.cn\//i.test(resolvedUrl)) {
                    try {
                        const finalUrl = await expandShortUrl(resolvedUrl);
                        if (finalUrl && isWeiboUrl(finalUrl) && !/\/\/t\.cn\//i.test(finalUrl)) {
                            resolvedUrl = finalUrl;
                            share.url = finalUrl; // 卡片跳转直达原微博，省一次短链跳转
                        }
                    } catch (e) {
                        console.warn('[微博] t.cn 短链展开失败，保持原链接:', e);
                    }
                }

                // apizero 富解析（weibo.com/weibo.cn 在视频解析平台白名单里）：
                // 文案有正文时正文仍以文案为准（分享文案一般比解析标题更完整），这里只补媒体与互动数据。
                if (resolvedUrl && isVideoShareUrl(resolvedUrl)) {
                    try {
                        addToast('正在解析微博内容…', 'info');
                        const parsed = await parseVideoShareUrl(resolvedUrl);
                        const v: any = parsed.video || {};
                        if (!share.text && parsed.title) share.text = parsed.title;
                        if (!share.author && v.authorName) share.author = v.authorName;
                        if (Array.isArray(v.images) && v.images.length > 0) share.images = v.images;
                        if (v.videoUrl) share.videoUrl = v.videoUrl;
                        if (parsed.image) share.cover = parsed.image;
                        if (v.likeCount) share.likeCount = v.likeCount;
                        if (v.commentCount) share.commentCount = v.commentCount;
                        if (v.shareCount) share.shareCount = v.shareCount;
                        if (v.playCount) share.playCount = v.playCount;
                        if (v.publishTime) share.publishTime = v.publishTime;
                        if (!share.source && share.text) share.source = 'apizero';
                    } catch (e) {
                        console.warn('[微博] apizero 富解析失败，降级下一层:', e);
                    }
                }

                // ③ 裸链接/短链没文案、apizero 也没补到正文：最后用现有网页抓取链路尽力补一把。
                if (!share.text && resolvedUrl) {
                    try {
                        addToast('正在读取微博内容…', 'info');
                        const webpage = await extractWebpageContent(resolvedUrl);
                        const enriched = [webpage.title, webpage.content]
                            .map(s => (s || '').trim())
                            .filter(Boolean)
                            .join('\n');
                        if (enriched) {
                            share.text = enriched;
                            if (!share.author && webpage.siteName) share.author = webpage.siteName;
                            share.source = 'webpage';
                        }
                    } catch (e) {
                        console.warn('[微博] 网页正文抓取失败，保持基础卡:', e);
                    }
                }
                if (share.text || share.url) {
                    if (!share.text) {
                        addToast('微博正文没读到（这个链接只拿到了壳）。可以点分享→复制链接带文案发我，或直接截图发给他~', 'info');
                    }
                    await DB.saveMessage({
                        charId: char.id,
                        role: 'user',
                        type: 'weibo_card',
                        content: share.text.slice(0, 50) || '微博分享',
                        metadata: { weiboPost: share },
                    });
                    if (isDevDebugAvailable()) {
                        console.log('[卡片调试] 微博卡片·metadata =', share);
                        console.log('[卡片调试] 微博卡片·角色将读到 =\n' + normalizeMessageContent(
                            { type: 'weibo_card', role: 'user', content: share.text.slice(0, 50) || '微博分享', metadata: { weiboPost: share } } as any,
                            char.name, userProfile.name,
                        ));
                    }
                    weiboCardCreated = true;
                }
            }

            // 通用网页分享：检测到普通 http(s) 链接 → 抓取正文存成 webpage_card，
            // 让角色"看见"网页内容。跳过 XHS 链接（上面已有专门的 MCP 卡片路径）
            // 和微博链接（上面已用分享文案建卡，Jina 对微博登录墙基本抓不到东西）。
            // 视频平台链接（抖音/B站/快手…）Jina 基本抓不到东西（SPA+登录墙），
            // 优先走 apizero 视频解析拿标题/作者/封面/热度；失败降级回通用网页抓取。
            if (sharedUrl && !weiboCardCreated && !isXhsUrl(sharedUrl) && !(xhsFullNoteId || xhsShortUrl)) {
                let webpage: ExtractedWebpage | null = null;
                if (isVideoShareUrl(sharedUrl)) {
                    try {
                        addToast('正在解析视频链接…', 'info');
                        webpage = await parseVideoShareUrl(sharedUrl);
                    } catch (e) {
                        console.warn('Video parse failed, fallback to webpage fetch:', e);
                    }
                }
                if (!webpage) {
                    try {
                        addToast('正在读取网页内容…', 'info');
                        webpage = await extractWebpageContent(sharedUrl);
                    } catch (e: any) {
                        console.warn('Webpage fetch failed:', e);
                        addToast(`网页抓取失败：${e?.message || '可能被这个站点拦截了，换个链接或稍后再试。'}`, 'error');
                    }
                }
                if (webpage) {
                    await DB.saveMessage({
                        charId: char.id,
                        role: 'user',
                        type: 'webpage_card',
                        content: webpage.title,
                        metadata: { webpage },
                    });
                    // F12 调试（仅开发分支）：打印卡片存了啥 + 角色实际会读到的文本。
                    if (isDevDebugAvailable()) {
                        console.log('[卡片调试] 网页卡片·metadata =', webpage);
                        console.log('[卡片调试] 网页卡片·角色将读到 =\n' + normalizeMessageContent(
                            { type: 'webpage_card', role: 'user', content: webpage.title, metadata: { webpage } } as any,
                            char.name, userProfile.name,
                        ));
                    }
                    webpageCardCreated = true;
                }
            }

            // 一段话里出现链接 = 整条就是分享（符合用户习惯）→ 建卡成功就删原文，只留卡片。
            if ((xhsCardCreated || weiboCardCreated || webpageCardCreated) && savedUserMsgId) {
                await DB.deleteMessage(savedUserMsgId);
            }
        }

        await reloadMessages(visibleCountRef.current);
        setShowPanel('none');

        // Instant Push 模式：发完文本自动触发 AI（响应在 worker 端跑、后台 push 回写聊天页）。
        // 本地模式仍维持手动触发以保留现有 UX。triggerAI 内部会从 DB 拉完整历史，
        // 闭包里的 messages 还没包含刚写入的 user msg 也没关系。
        // 仅文本消息触发；image / xhs_card 等卡片消息不触发，与本地手动行为对齐。
        // autoTriggerOnSend gate：instant ready 也只在用户显式开启"发送后自动触发"时才自动回复，
        // 否则保留手动 ⚡（避免"启用 instant = 自动回复"的反直觉强绑定）。
        const instantCfg = loadInstantConfig();
        if (type === 'text' && isInstantConfigReady(instantCfg) && instantCfg.autoTriggerOnSend) {
            // 上一轮还在跑时直接跳过：triggerAI 内部会因 isTyping=true 静默 reject，
            // 提前 guard 避免点亮"准备中"指示灯后没人来清，UI 灯被卡住。
            if (isTyping) return;
            // 标记"准备中"三个点：拼接+发送期间显示，SSE POST 入队 (onInstantPosted) 后清除。
            setInstantSendingActive(true);
            triggerAI(messages, undefined, () => setInstantSendingActive(false));
        }
    };

    // 用户点开「收到的转账」卡（角色发来、待处理）选择接收 / 退回：
    // 标记原转账状态 + 补一张回执小卡（role=user，角色侧 prompt 会看到 [[记录:TRANSFER|to=user|...|status=已收下/已退回]]）。
    const handleResolveTransfer = useCallback(async (msg: Message, action: 'accepted' | 'returned') => {
        if (!char) return;
        // 只处理仍待处理的转账，避免重复点击造成多张回执。
        if (msg.metadata?.receipt) return;
        await DB.updateMessageMetadata(msg.id, (prev: any) => ({ ...(prev || {}), status: action, resolvedAt: Date.now() }));
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'transfer',
            content: action === 'accepted' ? '[已收款]' : '[已退回]',
            metadata: { receipt: action, amount: msg.metadata?.amount, ref: msg.id },
        });
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // 用户点「生活记录」代记卡选择确认 / 否决：
    // 否决 → 记录标记 rejected（不再计入注入摘要）+ 回滚银行流水（expense）+
    // 给代记角色挂一条一次性反馈，下一轮 system prompt 会告诉角色它弄错了。
    const handleResolveLifeRecord = useCallback(async (msg: Message, action: 'confirmed' | 'rejected') => {
        if (!char) return;
        // 只处理仍待复核的卡片，避免重复点击。
        if (msg.metadata?.reviewStatus && msg.metadata.reviewStatus !== 'active') return;
        try {
            await resolveLifeRecordCard(msg, action);
            addToast(action === 'confirmed' ? '已确认记录' : '已否决，记录撤销', action === 'confirmed' ? 'success' : 'info');
        } catch (e) {
            console.error('[LifeRecord] resolve failed:', e);
        }
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages, addToast]);

    // 用户点「协同文件」卡 → 打开文件柜里的原始 Blob（消息只存 assetId，按 id 取回）。
    // 第一期不搬协同窗口：可安装美化类暂不支持打开，普通文件走系统分享/下载。
    const handleOpenCollaborationFile = useCallback(async (msg: Message) => {
        const assetId = String(msg.metadata?.collaborationAssetId || '');
        const fileName = String(msg.metadata?.fileName || '协同文件');
        if (!assetId) {
            addToast('这条文件消息缺少原始文件引用', 'error');
            return;
        }
        try {
            const blob = await CollaborationStore.getAsset(assetId);
            if (!blob) {
                addToast('原始文件已不存在，无法打开', 'error');
                return;
            }
            const result = await shareOrDownloadBlob({
                blob,
                fileName,
                shareTitle: `${char?.name || '角色'}发来的文件`,
                preferDownloadOnWeb: true,
            });
            if (result === 'cancelled') return;
            addToast(result === 'shared' ? '已打开系统保存/分享' : '文件已开始下载', 'success');
        } catch (error: any) {
            addToast(error?.message || '文件打开失败', 'error');
        }
    }, [addToast, char?.name]);

    // 协同工作是独立 sidecar：只有用户点「发送给 ChatApp」时才通过这个窄桥写入主消息表。
    // 其它协同会话、提示词、API 与文件都留在独立数据库，不进入主聊天 pipeline。
    const handleCollaborationTransfer = useCallback(async (
        sessionTitle: string,
        transferredMessages: CollaborationTransferMessage[],
    ) => {
        if (!char || transferredMessages.length === 0) return;
        const preview = transferredMessages.slice(0, 4).map(message => {
            const sender = message.role === 'user' ? userProfile.name : char.name;
            return `${sender}: ${message.content.replace(/\s+/g, ' ').slice(0, 36)}`;
        });
        if (transferredMessages.length > 4) preview.push(`… 共 ${transferredMessages.length} 条消息`);
        const forwardData = {
            fromUserName: userProfile.name,
            fromCharName: `${char.name} · 协同工作`,
            count: transferredMessages.length,
            preview,
            messages: transferredMessages,
            collaborationTitle: sessionTitle,
        };
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'chat_forward' as MessageType,
            content: JSON.stringify(forwardData),
            metadata: {
                source: 'collaboration_transfer',
                collaborationTitle: sessionTitle,
            },
        });
        await reloadMessages(visibleCountRef.current);
    }, [char, userProfile, groups, realtimeConfig, reloadMessages]);

    const handleCollaborationNotify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
        addToast(message, type);
    }, [addToast]);

    const handleCollaborationArchiveToMemory = useCallback(async (
        summary: string,
        occurredAt: number,
        sourceId: string,
    ): Promise<string> => {
        if (!char) throw new Error('当前角色不存在');
        const occurred = new Date(occurredAt);
        const date = `${occurred.getFullYear()}-${String(occurred.getMonth() + 1).padStart(2, '0')}-${String(occurred.getDate()).padStart(2, '0')}`;
        const fragmentId = `collab_archive_${sourceId}`;

        if (char.memoryPalaceEnabled) {
            const embedding = memoryPalaceConfig.embedding;
            const lightLLM = memoryPalaceConfig.lightLLM;
            if (!embedding?.baseUrl || !embedding?.apiKey || !embedding?.model || !lightLLM?.baseUrl || !lightLLM?.model) {
                throw new Error('角色已开启记忆宫殿，但宫殿的向量 API 或副 LLM 还没有配置完整');
            }
            const { importExternalMemoryText, mergePalaceFragmentsIntoMemories } = await import('../utils/memoryPalace/pipeline');
            const imported = await importExternalMemoryText(
                summary,
                char.id,
                char.name,
                embedding,
                lightLLM,
                userProfile.name,
            );
            if (imported.error && imported.error !== 'no_memories') {
                throw new Error(`记忆宫殿没有存好：${imported.error}`);
            }
            if (imported.stored === 0 && imported.skipped === 0) {
                throw new Error('记忆宫殿没有提取出可保存的经历');
            }
            const palaceFragment: { id: string; date: string; summary: string; mood: string } = {
                id: fragmentId,
                date,
                summary: `- ${summary}`,
                mood: 'palace',
            };
            await updateCharacter(char.id, current => ({
                memories: (current.memories || []).some(memory => memory.id === fragmentId)
                    ? current.memories
                    : mergePalaceFragmentsIntoMemories(current.memories || [], [palaceFragment]),
            }));
            return `已把这次协作的一条总结同时存入 ${char.name} 的记忆宫殿和神经链接`;
        }

        const archiveFragment: MemoryFragment = {
            id: fragmentId,
            date,
            summary,
            mood: 'collaboration',
        };
        await updateCharacter(char.id, current => ({
            memories: (current.memories || []).some(memory => memory.id === fragmentId)
                ? current.memories
                : [...(current.memories || []), archiveFragment],
        }));
        return `已把这次协作的一条总结存入 ${char.name} 的神经链接`;
    }, [char, memoryPalaceConfig.embedding, memoryPalaceConfig.lightLLM, updateCharacter, userProfile.name]);

    const handleCollaborationInstall = useCallback(async (
        artifact: CollaborationInstallableArtifact,
        targetCharacterId?: string,
    ): Promise<string> => {
        const errors = validateInstallableArtifact(artifact);
        if (errors.length > 0) throw new Error(errors[0]);

        if (artifact.kind === 'bubble-theme') {
            const nextTheme = installableToChatTheme(artifact);
            await addCustomTheme(nextTheme);
            if (targetCharacterId) await updateCharacter(targetCharacterId, { bubbleStyle: nextTheme.id });
            const target = characters.find(item => item.id === targetCharacterId);
            return target ? `气泡主题已保存，并给 ${target.name} 穿上` : '气泡主题已保存到气泡工坊';
        }

        if (artifact.kind === 'whitebox-css') {
            const css = String(artifact.payload.css || '');
            const stored = await DB.getAssetRaw('chrome_css_presets').catch(() => null);
            const presets = Array.isArray(stored) ? stored.filter(item => item && typeof item === 'object') : [];
            const nextPreset = { name: artifact.title.slice(0, 50), code: css, swatch: '#e2e8f0' };
            await DB.saveAssetRaw('chrome_css_presets', [nextPreset, ...presets.filter((item: any) => item.name !== nextPreset.name)].slice(0, 60));
            if (targetCharacterId) await updateCharacter(targetCharacterId, { chromeCustomCss: css });
            const target = characters.find(item => item.id === targetCharacterId);
            return target ? `白框已存入预设，并应用给 ${target.name}` : '白框已保存到预设';
        }

        if (artifact.kind === 'journal-css') {
            await updateTheme({ journalAppearance: { preset: 'original', customCss: String(artifact.payload.css || '') } });
            return '交换日记美化已保存并启用';
        }

        if (artifact.kind === 'schedule-css') {
            await updateTheme({
                scheduleCardAppearance: {
                    ...(osTheme.scheduleCardAppearance || {}),
                    customCss: String(artifact.payload.css || ''),
                },
            });
            return '日程卡美化已保存并启用';
        }

        if (artifact.kind === 'psyche-css') {
            if (!targetCharacterId) throw new Error('请选择使用心象卡美化的角色');
            await updateCharacter(targetCharacterId, { thinkingChainCustomCss: String(artifact.payload.css || '') });
            const target = characters.find(item => item.id === targetCharacterId);
            return `心象卡美化已应用给 ${target?.name || '所选角色'}`;
        }

        if (artifact.kind === 'appearance-preset') {
            const patch = installableToThemePatch(artifact);
            const presetTheme = { ...osTheme, ...patch };
            await saveAppearancePreset(artifact.title.slice(0, 50), presetTheme);
            await updateTheme(patch);
            return '整套界面已存入外观预设并启用';
        }

        if (artifact.kind === 'character-card') {
            const created = await addCharacter();
            await updateCharacter(created.id, installableToCharacterPatch(artifact));
            return `角色「${String(artifact.payload.name || artifact.title)}」已创建`;
        }

        const books = installableToWorldbooks(artifact);
        for (const book of books) await addWorldbook(book);
        if (targetCharacterId) {
            await updateCharacter(targetCharacterId, current => ({
                mountedWorldbooks: upsertMountedWorldbooks(current.mountedWorldbooks || [], books),
            }));
        }
        const target = characters.find(item => item.id === targetCharacterId);
        return target
            ? `世界书「${String(artifact.payload.category || artifact.title)}」的 ${books.length} 条内容已保存并挂载给 ${target.name}`
            : `世界书已保存到世界书库，共 ${books.length} 条`;
    }, [addCharacter, addCustomTheme, addWorldbook, characters, osTheme, saveAppearancePreset, updateCharacter, updateTheme]);

    // 顶栏 ⚡ 手动触发。instant 模式下给"上一条 assistant 之后的所有 user 消息"打上"准备中"
    // 三个点（从写入 DB 到 SSE POST 入队之间），由 onInstantPosted 清除 ——
    // 与 autoTriggerOnSend 自动路径的指示器行为一致。本地模式无此指示器，直接 triggerAI。
    const handleManualTrigger = () => {
        // 同上：上一轮还在跑时 triggerAI 会静默 reject，提前挡掉避免指示灯卡死。
        if (isTyping) return;
        if (!isInstantConfigReady()) { triggerAI(messages); return; }
        // instantSendingActive 驱动 header "发送中…" 徽章 (拼接+发送窗口). 消息上的三个小圆点
        // 另走纯前端判定 (isTyping && 最后一条消息), 见渲染处.
        setInstantSendingActive(true);
        triggerAI(messages, undefined, () => setInstantSendingActive(false));
    };

    const handleReroll = async (rerollNote?: string) => {
        if (isTyping || messages.length === 0 || !char) return;

        const lastMsg = messages[messages.length - 1];
        if (lastMsg.role !== 'assistant') return;

        // 先跳过末尾的 interaction 系统卡（戳一戳/礼物/信件等副作用），它们不是回复主体，不应进版本袋
        const tailInteractionIds: number[] = [];
        let index = messages.length - 1;
        while (index >= 0 && messages[index].role === 'assistant' && messages[index].metadata?.ghostWritten !== true && messages[index].type === 'interaction') {
            tailInteractionIds.push(messages[index].id);
            index--;
        }

        // 收集真正的回复尾组（文字 / 表情包 / 图片等；不含 interaction）
        const groupIds: number[] = [];
        while (index >= 0 && messages[index].role === 'assistant' && messages[index].metadata?.ghostWritten !== true && messages[index].type !== 'interaction') {
            groupIds.push(messages[index].id);
            index--;
        }
        if (groupIds.length === 0) return;
        const oldIdSet = new Set(groupIds);
        const oldGroup = groupIds.map(id => messages.find(m => m.id === id)!).filter(Boolean).reverse(); // 时间正序
        const oldAnchor = oldGroup[oldGroup.length - 1];
        const oldBag = oldAnchor?.metadata?.versions;
        // 失败还原用：旧回复整行快照（含 interaction 卡），同 timestamp 重插、原版本袋重挂
        const oldRows = [
            ...oldGroup,
            ...tailInteractionIds.map(id => messages.find(m => m.id === id)!).filter(Boolean).reverse(),
        ];
        const restoreOldReply = async () => {
            const idMap = new Map<number, number>();
            for (const r of oldRows) {
                const nid = await DB.saveMessage({ charId: r.charId, role: r.role, type: r.type, content: r.content, timestamp: r.timestamp, metadata: r.metadata });
                idMap.set(r.id, nid);
            }
            if (oldBag && oldAnchor) {
                const restoredAnchorId = idMap.get(oldAnchor.id) ?? oldAnchor.id;
                await DB.updateMessageMetadata(restoredAnchorId, (prev: any) => ({ ...(prev || {}), versions: oldBag }));
            }
            setMessages(prev => prev.map(m => idMap.has(m.id) ? { ...m, id: idMap.get(m.id)! } : m));
        };

        // 关键：必须在生成前把旧行从 DB 删掉——否则模型读到「用户消息→旧回复」的上下文，
        // 会把重Roll当成续写只憋出一句话；删干净后模型看到的才是"该回复上一轮不存在"，完整重写。
        await DB.deleteMessages([...groupIds, ...tailInteractionIds]);
        discardVoiceForMessages(groupIds);

        const newHistory = messages.slice(0, index + 1);
        addToast(rerollNote ? '带说明重Roll中...' : '重Roll中...', 'info');
        try {
            await triggerAI(newHistory, undefined, undefined, { skipEmotionInjection: true, rerollNote });
        } catch (e: any) {
            console.error('重Roll 生成异常，还原旧回复', e);
            await restoreOldReply();
            addToast(`重Roll失败: ${e?.message || '未知错误'}，已还原原回复`, 'error');
            return;
        }

        // 生成完成：从 DB 找新落地的回复尾组（跳过旧组 id 与 interaction 行）
        const fresh = await DB.getMessagesByCharId(char.id, true);
        fresh.sort((a: any, b: any) => a.timestamp - b.timestamp);
        const newGroup: any[] = [];
        for (let i = fresh.length - 1; i >= 0; i--) {
            const m: any = fresh[i];
            if (oldIdSet.has(m.id)) break;
            if (m.role !== 'assistant' || m.type === 'interaction') break;
            newGroup.unshift(m);
        }
        if (newGroup.length === 0) {
            // 模型只回了副作用 (POKE 等) 或空空如也 → 重Roll 实质失败。
            // 删掉新生成的副作用卡，再还原旧回复（含原版本袋），彻底回到重Roll前状态。
            const newSideEffectIds: number[] = [];
            for (let i = fresh.length - 1; i >= 0; i--) {
                const m = fresh[i];
                if (oldIdSet.has(m.id) || tailInteractionIds.includes(m.id)) break;
                if (m.role === 'assistant' && m.type === 'interaction') newSideEffectIds.push(m.id);
                else break;
            }
            if (newSideEffectIds.length) await DB.deleteMessages(newSideEffectIds);
            setMessages(prev => prev.filter(m => !newSideEffectIds.includes(m.id)));
            await restoreOldReply();
            addToast('这一轮没生成新回复（只有戳一戳之类副作用），原回复已还原，再试一次', 'error');
            return;
        }

        // 版本袋：首次重Roll补记"第一版"快照，再追加本次新版。
        // 快照存整行 {content, type, metadata}——表情包行是 type:'emoji'，
        // 只存文字的话切版本会把表情包还原成纯文本 URL。
        const snapRow = (m: any) => ({ content: m.content, type: m.type || 'text', metadata: m.metadata || {} });
        const bagVersions: any[] = [...(oldBag?.versions || [])];
        if (!oldBag) {
            bagVersions.push({ rows: oldGroup.map(snapRow), createdAt: oldAnchor.timestamp, origin: 'first' });
        }
        bagVersions.push({ rows: newGroup.map(snapRow), createdAt: Date.now(), origin: 'reroll', note: rerollNote });
        const newBag = { versions: bagVersions, activeVersion: bagVersions.length - 1 };
        const newAnchor = newGroup[newGroup.length - 1];

        await DB.updateMessageMetadata(newAnchor.id, (prev: any) => ({ ...(prev || {}), versions: newBag }));
        setMessages(prev => prev
            .filter(m => !oldIdSet.has(m.id) && !tailInteractionIds.includes(m.id))
            .map(m => m.id === newAnchor.id ? { ...m, metadata: { ...(m.metadata || {}), versions: newBag } } : m));
    };

    // ── 对话校准（移植自上游 #903）：格式修复 / 整轮重写 → 预览对照 → 采用或保留 ──
    const openCalibration = (tab: CalibrationTab = 'memory') => {
        setModalType('none');
        setShowPanel('none');
        setCalibrationTab(tab);
        setMemoryRepairOpen(true);
        trackEvent('打开对话校准');
    };

    const previewCalibration = useCallback(async (mode: RevisionMode, guidance: string, signal: AbortSignal) => {
        if (!char) throw new Error('请先选择角色。');
        return previewTurnRevision({
            char,
            apiConfig,
            userProfile,
            groups,
            emojis,
            categories,
            translationConfig: readChatTranslationConfig(char.id),
            htmlMode: { enabled: !!(char as any).htmlModeEnabled, customPrompt: (char as any).htmlModeCustomPrompt },
            thinkingChain: { enabled: !!(char as any).showThinkingChain, customPrompt: (char as any).thinkingChainCustomPrompt },
        }, mode, guidance, signal);
    }, [char, apiConfig, userProfile, groups, emojis, categories]);

    const applyCalibration = async (preview: TurnPreview) => {
        if (!char || isTypingRef.current) throw new Error('当前对话正在变化，请稍后重试。');
        const release = acquireChatReply(char.id);
        if (!release) throw new Error('角色正在回复，请稍后重试。');
        try {
            const changed = await acceptRevision(preview);
            trackEvent(preview.mode === 'format' ? '采用本轮格式修复' : '重新生成回复');
            discardVoiceForMessages(changed, false);
            await reloadMessages(visibleCountRef.current);
        } finally { release(); }
    };

    // 版本切换：只允许切最新回复（尾部组）。改写当前行 content，模型上下文自动跟随。
    const handleSwitchVersion = async (anchorId: number, delta: 1 | -1) => {
        if (isTyping || !char) return;
        const lastMsg = messages[messages.length - 1];
        if (!lastMsg || lastMsg.id !== anchorId) { addToast('只能切换最新一条回复的版本', 'info'); return; }
        // 虽然尾组排除了 interaction，但 interaction 可能紧跟在回复后面；
        // 校验锚点必须是当前「非 interaction assistant」尾组的最后一行。
        let checkIdx = messages.length - 1;
        while (checkIdx >= 0 && messages[checkIdx].role === 'assistant' && messages[checkIdx].type === 'interaction') checkIdx--;
        if (checkIdx < 0 || messages[checkIdx].id !== anchorId) { addToast('只能切换最新一条回复的版本', 'info'); return; }
        const bag = lastMsg.metadata?.versions;
        if (!bag?.versions?.length) return;
        const cur = bag.activeVersion ?? bag.versions.length - 1;
        const next = cur + delta;
        if (next < 0 || next >= bag.versions.length) return;
        // 目标版快照：新版结构是 rows（整行 content/type/metadata），旧结构 texts 兜底（全按 text 行还原）
        const v = bag.versions[next];
        const rows: any[] = v.rows || (v.texts || []).map((t: string) => ({ content: t, type: 'text', metadata: {} }));
        if (rows.length === 0) return;

        try {
        // 当前尾组：跳过 interaction 系统卡，只把文字/表情包回复纳入版本切换
        let idx = messages.length - 1;
        const gids: number[] = [];
        while (idx >= 0 && messages[idx].role === 'assistant' && messages[idx].metadata?.ghostWritten !== true && messages[idx].type !== 'interaction') {
            gids.push(messages[idx].id); idx--;
        }
        const group = gids.map(id => messages.find(m => m.id === id)!).filter(Boolean).reverse();
        const n = Math.min(group.length, rows.length);
        // 逐行还原 content + type + metadata（表情包行是 type:'emoji'，必须连类型一起还原）
        for (let i = 0; i < n; i++) {
            await DB.updateMessageFields(group[i].id, { content: rows[i].content, type: rows[i].type || 'text', metadata: rows[i].metadata || {} });
        }

        // 目标版比当前组"长"：缺的行按快照补进 DB（类型照抄快照，表情包不会变 URL）
        const newRows: any[] = [];
        if (rows.length > group.length) {
            const baseTs = group[group.length - 1].timestamp;
            for (let i = group.length; i < rows.length; i++) {
                // 线下模式下补行的 text 行也打 offline 标记（2026-11-22b）：快照行还原时顶层 offline
                // 不在快照里，不补的话切换版本后该行退回普通气泡。
                const rowOffline = (rows[i].type || 'text') === 'text' && isOfflineEnabled(char.offlineConfig);
                const nid = await DB.saveMessage({ charId: char.id, role: 'assistant', type: rows[i].type || 'text', content: rows[i].content, timestamp: baseTs + i + 1, metadata: rows[i].metadata || {}, ...(rowOffline ? { offline: true } : {}) });
                newRows.push({ id: nid, charId: char.id, role: 'assistant', type: rows[i].type || 'text', content: rows[i].content, timestamp: baseTs + i + 1, metadata: rows[i].metadata || {}, ...(rowOffline ? { offline: true } : {}) });
            }
        }
        // 目标版比当前组"短"：多余行删掉（可能是表情包行/文本行，无所谓，快照里都有）
        const extraIds = rows.length < group.length ? group.slice(rows.length).map(m => m.id) : [];

        // 版本袋锚点：永远挂到切换后尾组的最后一行。
        // 补行 → 挂新补的末行；裁短 → 原锚点（最后一行）被删，挂保留下来的最后一行；
        // 行数不变 → 还是原锚点。挂错行 = 切换器消失 / Message not found。
        const baseAnchorId = extraIds.length ? group[rows.length - 1].id : anchorId;
        const finalAnchorId = newRows.length ? newRows[newRows.length - 1].id : baseAnchorId;

        if (extraIds.length) await DB.deleteMessages(extraIds);
        await DB.updateMessageMetadata(finalAnchorId, (prev: any) => ({ ...(prev || {}), versions: { ...bag, activeVersion: next } }));
        discardVoiceForMessages(group.map(m => m.id));

        setMessages(prev => {
            const kept = prev.filter(m => !extraIds.includes(m.id));
            const updated = kept.map(m => {
                const gi = group.findIndex(g => g.id === m.id);
                if (gi < 0 || gi >= n) return m;
                return { ...m, content: rows[gi].content, type: rows[gi].type || 'text', metadata: { ...(rows[gi].metadata || {}) } };
            });
            // 清掉非锚点行上可能残留的旧 versions（上次切换前它们当过锚点），再把袋子挂到最终锚点
            const patched = updated.map(m => {
                if (m.id === finalAnchorId) return { ...m, metadata: { ...(m.metadata || {}), versions: { ...bag, activeVersion: next } } };
                if (m.metadata?.versions) {
                    const { versions: _drop, ...rest } = m.metadata;
                    return { ...m, metadata: rest };
                }
                return m;
            });
            if (!newRows.length) return patched;
            const anchorIdx = patched.findIndex(m => m.id === baseAnchorId);
            if (anchorIdx < 0) return [...patched, ...newRows];
            const combined = [...patched.slice(0, anchorIdx + 1), ...newRows, ...patched.slice(anchorIdx + 1)];
            // 补行场景：最终锚点是 newRows 的最后一行。DB 侧已挂袋，但 newRows 是从快照
            // 原样插入的，state 里没有 versions —— 不补这一下，切换器会因"末行无袋"消失。
            return combined.map(m => m.id === finalAnchorId
                ? { ...m, metadata: { ...(m.metadata || {}), versions: { ...bag, activeVersion: next } } }
                : m);
        });
        } catch (e: any) {
            // 兜底：DB 写入失败给明确提示，不再无声地 Uncaught (in promise)
            console.error('版本切换失败', e);
            addToast(`版本切换失败: ${e?.message || '未知错误'}`, 'error');
        }
    };

    // 角色代发：以 char 本人身份落一条 assistant 消息。
    // 不触发AI回复、不更新 lastRealInteractionAt（思念值埋点）——这是"替他说"，不是"我说了话等他回"。
    const handleGhostSend = async (text: string) => {
        if (!char || !text.trim()) return;
        const ghostOffline = isOfflineEnabled(char.offlineConfig);
        const savedId = await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content: text.trim(), metadata: { ghostWritten: true }, ...(ghostOffline ? { offline: true } : {}) });
        setMessages(prev => [...prev, { id: savedId, charId: char.id, role: 'assistant', type: 'text', content: text.trim(), timestamp: Date.now(), metadata: { ghostWritten: true }, ...(ghostOffline ? { offline: true } : {}) }]);
        addToast('已发送', 'success');
    };

    const handleImageSelect = async (file: File) => {
        try {
            const base64 = await processImage(file, { maxWidth: 600, quality: 0.6, forceJpeg: true });
            setShowPanel('none');
            await handleSendText(base64, 'image');
        } catch (err: any) {
            addToast(err.message || '图片处理失败', 'error');
        }
    };

    const handleFileSelect = async (file: File) => {
        try {
            const payload = await readTextFile(file);
            setShowPanel('none');
            await handleSendText(payload.text, 'file', {
                fileName: payload.fileName,
                fileSize: payload.fileSize,
            });
        } catch (err: any) {
            addToast(err.message || '文件读取失败', 'error');
        }
    };

    const exportingChatRef = useRef(false);
    const handleExportChat = async () => {
        if (!char || exportingChatRef.current) return;
        exportingChatRef.current = true;
        const target = char;
        setShowPanel('none');
        try {
            const [{ formatChatTextExport }, { shareOrDownloadFile }] = await Promise.all([
                import('../utils/chatTextExport'), import('../utils/shareExport'),
            ]);
            const content = formatChatTextExport(await DB.getMessagesByCharId(target.id, true));
            if (!content.slice(1).trim()) { addToast('暂无可导出的聊天记录', 'info'); return; }
            await shareOrDownloadFile({ content, fileName: `${target.name.replace(/[\\/:*?"<>|]/g, '_')}_聊天原文.txt`, mimeType: 'text/plain;charset=utf-8', shareTitle: `${target.name}的聊天原文` });
            addToast('聊天原文已导出（含每条消息的原始时间）', 'success');
        } catch { addToast('聊天记录导出失败，请重试', 'error'); }
        finally { exportingChatRef.current = false; }
    };

    // ── 查岗（你偷偷看他现在的照片，带被抓包概率）─────────────────────
    const CHECKIN_COUNTER_KEY = (cid: string) => `checkin_counter_${cid}`;
    const CHECKIN_GUARANTEE_AT = 3; // 连续 N 次查岗必被抓一次
    const handleCheckin = async () => {
        if (!char) return;
        addToast('悄悄查岗中…', 'info');
        try {
            // 1) 生成「他当前视角」的照片（solo：只注入他的锁脸）
            const { dataUri } = await generateImageDataUri({
                charId: char.id,
                description: '他现在的样子：日常随手的自拍视角，就像被抓拍的瞬间，神情自然放松',
                mode: 'solo',
                faces: { char: true, user: false },
            });

            // 2) 掷骰子判定「是否被他发现」（仿消息撤回的抓包概率 + 每角色保底）
            const chance = typeof (char as any).checkinCaughtChance === 'number'
                ? Math.max(0, Math.min(1, (char as any).checkinCaughtChance))
                : 0.4;
            let counter = Number(localStorage.getItem(CHECKIN_COUNTER_KEY(char.id))) || 0;
            counter += 1;
            const caught = counter >= CHECKIN_GUARANTEE_AT || Math.random() < chance;
            if (caught) counter = 0;
            localStorage.setItem(CHECKIN_COUNTER_KEY(char.id), String(counter));

            // 3) 以他发来的照片形式存进聊天 + 存相册
            //    没被抓到 → 照片打 skipForAI 标记：用户能看到，但模型上下文里不存在这条，
            //    角色完全不知道被偷看过；被抓到 → 照片正常进模型，配合第 4 步的提示让他回应。
            const now = Date.now();
            await DB.saveMessage({
                charId: char.id,
                role: 'assistant',
                type: 'image',
                content: dataUri,
                metadata: { source: 'checkin', checkinCaught: caught, ...(caught ? {} : { skipForAI: true }) },
            } as any);
            await DB.saveGalleryImage({
                id: `img_${now}_${Math.random().toString(36).slice(2, 8)}`,
                charId: char.id,
                url: dataUri,
                timestamp: now,
                savedDate: new Date(now).toISOString().slice(0, 10),
            } as any);

            // 4) 被发现 → 注入隐蔽提示触发他回应；没发现 → 只刷新照片，他装作不知道
            if (caught) {
                await DB.saveMessage({
                    charId: char.id,
                    role: 'system',
                    type: 'text',
                    content: `[系统：你察觉到 ${userProfile?.name || '她'} 刚才偷偷查岗——趁你没注意，悄悄看了你现在的样子（你此刻的生活状态被她偷看到了）。她以为你没发现。请自然地接住这个瞬间，别敷衍：按你的性格来——可以调侃她、害羞地揭穿、或者假装没看见但话里带点暗示（比如突然提到你刚才在做的事）。结合你们的关系回应，一两句话也行，但要有戏、有反应，别只说"你在干嘛"这类空话。]`,
                    metadata: { hidden: true },
                } as any);
            }

            // 5) 刷新聊天显示照片；若被抓到则触发他回应
            reloadMessages(visibleCountRef.current);
            if (caught && !isTyping) triggerAI(messages);
            addToast(caught ? '被发现了！他看向屏幕…' : '他没发现，偷偷看完了', caught ? 'info' : 'success');
        } catch (e: any) {
            // 尽量还原失败原因：网络/CORS/未配置/服务端 等都明确区分
            const raw = (e?.message || String(e) || '').toString();
            let reason = raw;
            if (!raw || raw === '[object Object]' || /failed to fetch/i.test(raw) || /networkerror/i.test(raw) || /err_connection_reset/i.test(raw) || /err_internet_disconnected/i.test(raw)) {
                reason = '网络请求失败（可能是 CORS / 跨域 / 代理被拦截 / 服务端拒绝连接）。本地开发可装 CORS 扩展，生产建议走 worker/ 反代。';
            } else if (/未配置|not configured|api.*未/i.test(raw)) {
                reason = '生图 API 未配置或 baseUrl/Key 缺失，请到「生图设置」面板配置。';
            } else if (/401|403|unauthorized|forbidden/i.test(raw)) {
                reason = '生图 API Key 无效或没有权限，请检查配置。';
            } else if (/timeout|abort/i.test(raw)) {
                reason = '生图请求超时，可稍后再试。';
            } else if (/520|521|522|523|524|502|503|504|500/i.test(raw)) {
                reason = `生图服务端异常：${raw}。可稍后再试。`;
            }
            console.error('[查岗] 生成失败:', e);
            addToast(`查岗失败：${reason}`, 'error');
        }
    };

    // 角色翻手机成功且拿到内容（LOOK_MY_PHONE）→ 立即跟进一条回复：
    // 内容已由 OSContext 落成 proactiveHint 消息，模型这条回复就能讲出看到的内容，不用等下一轮
    // ⚠️ 事件只派发一次：若第一轮（含标签的回复）还在流式生成，直接 return 会让跟进回复永久丢失，
    //    角色会"话说到一半就没了"。改为轮询等 isTyping 结束再触发，并用 messagesRef 读最新历史。
    useEffect(() => {
        const onLookContentReady = (e: Event) => {
            const charId = (e as CustomEvent<{ charId?: string }>)?.detail?.charId;
            if (!charId || charId !== char?.id) return;
            let attempts = 0;
            const fire = () => {
                if (isTypingRef.current && attempts < 20) {
                    attempts += 1;
                    setTimeout(fire, 500); // 最多等 10s 第一轮结束
                    return;
                }
                if (!isTypingRef.current) void triggerAI(messagesRef.current);
            };
            fire();
        };
        window.addEventListener('sully_look_content_ready', onLookContentReady);
        return () => window.removeEventListener('sully_look_content_ready', onLookContentReady);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char?.id]);

    // ── 情侣空间：加号面板入口 / 发悄悄话 / 邀请表态（AI 表态 + 手动兜底共用收口） ──
    const handleCoupleSpaceEntry = async () => {
        if (!char) return;
        setShowPanel('none');
        const space = await getCoupleSpace(char.id);
        if (space.established) { setSpaceOpen(true); return; }
        // 已有待回应邀请就别再发一张，避免刷屏（旧数据没登记 pendingInvite，扫表兜底）
        if (space.pendingInvite || await findLegacyPendingInvite(char.id)) {
            addToast('还有一份邀请在等回应，先别急～', 'info');
            return;
        }
        const savedId = await DB.saveMessage({
            charId: char.id, role: 'user', type: 'couple_space_invite',
            content: coupleInviteText(userProfile.name || '我', char.name),
            metadata: buildInviteMeta('user', userProfile.name || '我'),
        } as any);
        await markInvitePending(char.id, savedId, 'user', userProfile.name || '我');
        await reloadMessages(visibleCountRef.current);
        addToast('邀请卡已发送，等 TA 回应～', 'success');
        // 主动触发一轮：让 TA 当场用 COUPLE_ACCEPT / COUPLE_REJECT 表态，而不是等用户再打字
        if (!isTypingRef.current) void triggerAI(messagesRef.current);
    };

    const sendWhisper = async () => {
        if (!char || !whisperDraft.trim()) return;
        const text = whisperDraft.trim();
        const savedId = await DB.saveMessage({
            charId: char.id, role: 'user', type: 'couple_whisper',
            content: whisperText(userProfile.name || '我', text),
            metadata: { whisper: { from: 'user', text, createdAt: Date.now() } },
        } as any);
        await addWhisper(char.id, text, 'user', savedId);
        setWhisperOpen(false); setWhisperDraft('');
        await reloadMessages(visibleCountRef.current);
        addToast('悄悄话已塞给 TA 💗', 'success');
    };

    /** 手动兜底：用户点邀请卡上的「收下 / 婉拒」。与 AI 表态共用 respondToCoupleInvite。 */
    const handleCoupleInviteRespond = async (m: Message, decision: 'accepted' | 'rejected') => {
        if (!char) return;
        const r = await respondToCoupleInvite({
            charId: char.id, charName: char.name, userName: userProfile.name || '我',
            decision, by: 'user', invite: m,
        });
        if (!r.ok) {
            addToast(r.reason === 'established' ? '你们的小空间已经建立过啦' : '这份邀请已经回应过啦', 'info');
            return;
        }
        await reloadMessages(visibleCountRef.current);
        addToast(decision === 'accepted' ? '小空间建立啦 💗' : '这次先等等～', 'success');
    };
    const handleCoupleInviteAccept = (m: Message) => void handleCoupleInviteRespond(m, 'accepted');
    const handleCoupleInviteReject = (m: Message) => void handleCoupleInviteRespond(m, 'rejected');

    // ── 私聊「线下模式」（在线上玩线下）──
    /** 把 partial 合并进角色 offlineConfig 并落库（开关/文风/字号等所有改动都走这里） */
    const applyOfflineConfig = (partial: Partial<OfflineConfig>) => {
        if (!char) return;
        const merged = { ...normalizeOfflineConfig(char.offlineConfig), ...partial };
        updateCharacter(char.id, { offlineConfig: merged } as any);
    };

    /** 进入线下时，塞一条隐藏 user 消息（走进场景）触发角色写开场旁白 */
    const fireOfflineOpeningNarration = async () => {
        if (!char) return;
        await DB.saveMessage({
            charId: char.id, role: 'user', type: 'text',
            content: buildOfflineOpeningRequest(char.name),
            offline: true,
            metadata: { proactiveHint: true },
        } as any);
        await reloadMessages(visibleCountRef.current);
        if (!isTypingRef.current) void triggerAI(messagesRef.current);
    };

    /** 进入/退出线下：插分隔消息（start/end），进入时可选触发开场旁白 */
    const handleOfflineToggle = async () => {
        if (!char) return;
        const cur = normalizeOfflineConfig(char.offlineConfig);
        const nextEnabled = !cur.enabled;
        applyOfflineConfig({ enabled: nextEnabled });
        setShowPanel('none');
        if (nextEnabled) {
            await DB.saveMessage({
                charId: char.id, role: 'system', type: 'text',
                content: buildOfflineDividerContent('start'), metadata: { offlineDivider: 'start' },
            } as any);
            await reloadMessages(visibleCountRef.current);
            addToast('已进入线下模式 🌙', 'success');
            if (cur.openingNarration) {
                // 不在这里直接生成（2026-11-22 按 qs 对齐）：此刻 char 上的 offlineConfig 还没生效
                // （updateCharacter 是异步落库），直接生成的那条回复拿不到 offline 标记，会退回普通气泡。
                setPendingOfflineOpening(char.id);
            }
        } else {
            await DB.saveMessage({
                charId: char.id, role: 'system', type: 'text',
                content: buildOfflineDividerContent('end'), metadata: { offlineDivider: 'end' },
            } as any);
            await reloadMessages(visibleCountRef.current);
            addToast('已退出线下模式', 'info');
        }
    };

    // 等「线下已开启」这件事在 char 上真的生效，再触发开场旁白（2026-11-22 按 qs 对齐）。
    // 用语义等待（配置确实为 true），不用 setTimeout(0) 去赌 React 何时 flush。
    useEffect(() => {
        if (!pendingOfflineOpening) return;
        // 切了角色 / 标志已不属于当前角色：丢弃，避免跨角色误触发
        if (!char || char.id !== pendingOfflineOpening) {
            setPendingOfflineOpening(null);
            return;
        }
        // 配置还没生效：等下一轮 char 更新再看
        if (!isOfflineEnabled(char.offlineConfig)) return;
        // 等待期间用户又把「开场旁白」关掉了：不再触发
        if (!normalizeOfflineConfig(char.offlineConfig).openingNarration) {
            setPendingOfflineOpening(null);
            return;
        }
        setPendingOfflineOpening(null);
        void fireOfflineOpeningNarration();
    }, [pendingOfflineOpening, char, fireOfflineOpeningNarration]);

    const handlePanelAction = (type: string, payload?: any) => {
        switch (type) {
            case 'export-chat': void handleExportChat(); break;
            case 'collaboration': setShowPanel('none'); setCollaborationOpen(true); break;
            case 'memory-link': openCalibration(); break;
            case 'transfer': setModalType('transfer'); break;
            case 'poke': handleSendText('[戳一戳]', 'interaction'); break;
            case 'toy': setShowPanel('none'); openApp(AppID.Resonance); break;
            case 'archive': setModalType('archive-settings'); break;
            case 'settings': setModalType('chat-settings'); break;
            case 'chrome-css': setModalType('chrome-css'); break;
            case 'chrome-sound': setModalType('chrome-sound'); break;
            case 'fine-tune': setShowPanel('none'); setFineTuneOpen(true); setFineTunePanelOpen(true); break;
            case 'emoji-import': setModalType('emoji-import'); break;
            case 'send-emoji': if (payload) handleSendText(payload.url, 'emoji'); break;
            case 'send-sticker':
                if (payload?.mediaRef) {
                    setShowPanel('none');
                    // content 存 blobref 令牌（省空间）；渲染端用 TokenImg 解析。名字/情绪/归属进 metadata
                    // （scope 供 prompt 让角色知道表情是谁的、供 char 主动使用时的权限判断）。
                    handleSendText(payload.mediaRef, 'sticker', {
                        stickerId: payload.id, name: payload.name || '表情', emotion: payload.emotion,
                        scope: payload.scope, ownerCharId: payload.ownerCharId,
                    });
                }
                break;
            case 'delete-emoji-req': setSelectedEmoji(payload); setModalType('delete-emoji'); break;
            case 'emoji-options': setSelectedEmoji(payload); setModalType('emoji-options'); break;
            case 'add-category': setModalType('add-category'); break;
            case 'select-category': setActiveCategory(payload); break;
            case 'category-options': setSelectedCategory(payload); setModalType('category-options'); break;
            case 'delete-category-req': setSelectedCategory(payload); setModalType('delete-category'); break;
            case 'meetup': if (char) { setShowPanel('none'); setShowMeetupPicker(true); } break;
            case 'couple-space': void handleCoupleSpaceEntry(); break;
            case 'send-whisper': if (char) { setShowPanel('none'); setWhisperDraft(''); setWhisperOpen(true); } break;
            case 'dice': setShowPanel('none'); setGameCardKind('dice'); break;
            case 'rps': setShowPanel('none'); setGameCardKind('rps'); break;
            case 'record-manager': setShowPanel('none'); setRecordManagerOpen(true); break;
            case 'proactive': setShowProactiveModal(true); break;
            case 'emotion': setModalType('schedule'); break; // 情绪已并入日程，打开同一 modal
            case 'schedule': setModalType('schedule'); break;
            case 'mcd-not-configured':
                addToast('请先到设置 → 麦当劳 启用并填入 MCP Token', 'info');
                break;
            case 'mcd-request':
                setMcdAppOpen(true);
                break;
            case 'mcd-end':
                handleSendText(MCD_DEACTIVATE_TRIGGER, 'text', { mcdDeactivate: true });
                break;
            case 'luckin-not-configured':
                addToast('请先到设置 → 瑞幸 启用并填入 MCP Token', 'info');
                break;
            case 'luckin-request':
                activateLuckin();
                break;
            case 'luckin-end':
                deactivateLuckin();
                break;
            case 'html-mode-toggle': {
                if (!char) break;
                const next = !((char as any).htmlModeEnabled);
                updateCharacter(char.id, { htmlModeEnabled: next } as any);
                addToast(next ? 'HTML 模式已开启' : 'HTML 模式已关闭', next ? 'success' : 'info');
                break;
            }
            case 'html-mode-settings': {
                // 长按 → 跳进聊天设置 modal 的 HTML 模块板块 (顺便确保开关已打开, 不然滚下去看不见 textarea)
                if (!char) break;
                if (!(char as any).htmlModeEnabled) {
                    updateCharacter(char.id, { htmlModeEnabled: true } as any);
                }
                setModalType('chat-settings');
                break;
            }
            case 'thinking-settings': {
                // 「展示思考」按钮 → 打开思考链设置 modal（开关 / 卡片风格 / 配色 / 追加提示词）
                if (!char) break;
                setShowThinkingChainModal(true);
                break;
            }
            case 'html-cast': {
                // 「魔法棒」按钮 → 打开发 HTML 卡片弹窗
                setShowPanel('none');
                setShowHtmlCast(true);
                break;
            }
            case 'selfie-cast': {
                // 「发照片」按钮 → 打开发照片（双向生图）弹窗
                setShowPanel('none');
                setShowSelfieCast(true);
                break;
            }
            case 'checkin': {
                // 「查岗」按钮 → 偷偷看他现在的照片（带被抓包概率）
                setShowPanel('none');
                handleCheckin();
                break;
            }
            case 'offline-toggle': {
                // 加号面板「线下模式」→ 轻点开关
                if (char) void handleOfflineToggle();
                break;
            }
            case 'offline-settings': {
                // 加号面板「线下模式」→ 长按进设置
                if (char) setOfflineSettingsOpen(true);
                break;
            }
            case 'fanwai': {
                // 加号面板「番外」→ 打开 qs 拾光番外生成页（全屏独立页面）
                setShowPanel('none');
                setFanwaiOpen(true);
                break;
            }
        }
    };

    // 注册「他查你」listener：applyAssistantPostProcessing 解析到 [[CHECK:]] 时会调 notifyCheckinRequest
    useEffect(() => {
        setCheckinRequestListener((p) => {
            if (!char) return;
            // 频率冷却：同一角色一段时间内不要连续查岗（如 60 秒内忽略重复）
            const lastKey = `checkin_last_${char.id}`;
            const now = Date.now();
            const last = Number(localStorage.getItem(lastKey)) || 0;
            if (now - last < 60000) return;
            localStorage.setItem(lastKey, String(now));
            setCheckinRequest({ line: p.line || `${char.name} 想看看你`, stage: 'ask' });
        });
        return () => setCheckinRequestListener(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char]);

    // 注册「他偷偷收录词条」listener：解析到 [[LEXICON:...]] → 落库 + 提示
    useEffect(() => {
        setSlangWriteListener((p) => {
            if (!char) return;
            saveSlangEntry(p.entry).catch(e => console.error('[词典] 落库失败', e));
            addToast(`📖 ${char.name} 偷偷收录了「${p.entry.word}」到黑话词典`, 'success');
        });
        return () => setSlangWriteListener(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char]);

    // 注册「转发词条」listener：词典 App 转发后 → 刷新聊天显示词条卡片（不自动触发 AI 回复）
    useEffect(() => {
        setSlangForwardListener((entry) => {
            reloadMessages(visibleCountRef.current);
        });
        return () => setSlangForwardListener(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 他查你：选择「糊弄过去」→ 发一条托词，先应付过去
    const handleCheckinBrushOff = () => {
        if (!checkinRequest) return;
        setCheckinRequest(null);
        handleSendText('哎呀现在不太方便拍照啦，改天嘛～');
    };

    // 他查你：进入第二阶段（选择生图 / 发照片）
    const handleCheckinAccept = () => {
        setCheckinRequest(prev => (prev ? { ...prev, stage: 'respond' } : prev));
    };

    // 他查你：选择「发照片」→ 走系统相册选图发给他（复用 handleImageSelect）
    const handleCheckinSendPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) await handleImageSelect(file);
        setCheckinRequest(null);
        if (e.target) e.target.value = '';
    };

    // 当前会话麦请求是否激活 (从消息历史推导, 无新存储)
    const mcdActivated = useMemo(() => isMcdActivatedInMessages(messages), [messages]);
    const [mcdAppOpen, setMcdAppOpen] = useState(false);
    // mcdMiniAppRef 声明在文件靠前 (传给 useChatAI), 这里仅占位
    const mcdConfiguredFlag = useMemo(() => isMcdConfigured(), [showPanel, mcdActivated]);

    // 瑞幸聊天点单模式: 激活态用 React state (临时会话态, 不落库)
    const [luckinMode, setLuckinMode] = useState(false);
    const [showLuckinLoc, setShowLuckinLoc] = useState(false); // 瑞一杯定位选择弹窗
    const [showLuckinHelp, setShowLuckinHelp] = useState(false); // 瑞一杯使用说明
    const luckinActivated = luckinMode;
    const [luckinAppOpen, setLuckinAppOpen] = useState(false); // 旧小程序壳, 现已不主动开
    const luckinConfiguredFlag = useMemo(() => isLuckinConfigured(), [showPanel, luckinActivated]);

    const activateLuckin = useCallback(() => {
        if (!isLuckinConfigured()) { addToast('请先到设置 → 瑞幸 启用并填入 MCP Token', 'info'); return; }
        setShowPanel('none');
        setShowLuckinLoc(true); // 先选定位 (GPS 常抓到机房位置, 让用户选城市)
    }, [addToast]);

    // 选完定位 → 正式激活角色瑞幸模式, 把坐标注入给角色
    const onLuckinLocationPick = useCallback((lng: number, lat: number, cityName?: string) => {
        luckinChatRef.current = { active: true, longitude: lng, latitude: lat, cityName };
        setLuckinMode(true);
        setShowLuckinLoc(false);
        addToast(`瑞一杯已开启 ☕ 定位: ${cityName || '已设置'}`, 'info');
        // 首次启动: 自动弹一次使用说明 (之后收在 banner 的 ? 里)
        try {
            if (localStorage.getItem('aetheros.luckin.helpSeen') !== '1') {
                setShowLuckinHelp(true);
                localStorage.setItem('aetheros.luckin.helpSeen', '1');
            }
        } catch { /* ignore */ }
    }, [addToast]);

    const deactivateLuckin = useCallback(() => {
        luckinChatRef.current = { active: false };
        setLuckinMode(false);
    }, []);

    // 用户在菜单卡里点"发送给角色"时, 把购物车作为 user 消息插入
    const handleMcdSendCart = useCallback(async (items: import('../components/chat/McdCard').McdCartItem[]) => {
        if (!char || !items.length) return;
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const content = `想要下单：${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'mcd_card',
            content,
            metadata: { mcdCardKind: 'cart', mcdCartItems: items },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // 用户在菜单卡某条单品上点 💭 → 立即把这条扔给角色让 ta 评价 (候选状态, 不进购物车)
    const handleMcdCandidate = useCallback(async (item: import('../components/chat/McdCard').McdCartItem) => {
        if (!char || !item) return;
        const priceStr = typeof item.price === 'number' ? ` ¥${item.price}` : (typeof item.price === 'string' && item.price ? ` ¥${item.price}` : '');
        const content = `「${item.name}」${priceStr}—— 这个怎么样？`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'mcd_card',
            content,
            metadata: { mcdCardKind: 'candidate', mcdCandidate: item },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // 小程序内输入 → 直接保存 user 消息 + 立即触发 AI (主聊天 handleSendText 不自动触发,
    // 那是设计上的"手动 ⚡ 触发"流程, 但小程序里用户预期发完就有回复, 跳过那个步骤)。
    // 走完整 pipeline: useChatAI 在 build prompt 时会读 mcdMiniAppRef 注入小程序状态。
    const handleMcdMiniAppSend = useCallback(async (text: string) => {
        if (!char || !text.trim() || isTyping) return;
        const trimmed = text.trim();
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'text',
            content: trimmed,
            metadata: { fromMcdMiniApp: true },
        } as any);
        const recent = await DB.getRecentMessagesByCharId(char.id, 200);
        setMessages(recent);
        triggerAI(recent);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char, isTyping, triggerAI]);

    // 小程序状态实时同步到 ref, 让下次 send 走主 pipeline 时能注入到 system prompt
    const handleMcdMiniAppStateChange = useCallback((state: import('../utils/mcdToolBridge').McdMiniAppSnapshot) => {
        mcdMiniAppRef.current = state;
    }, []);

    // 小程序里"敲定"购物车 → 把购物车转成 cart 卡 (复用现有渲染), 之后 Phase 2
    // 会在这里挂 calculate-price + create-order。当前先让 char 看到购物车评论。
    const handleMcdAppConfirm = useCallback(async (
        cart: import('../components/mcd/McdMiniApp').CartLine[],
        ctx: import('../components/mcd/McdMiniApp').OrderContext,
    ) => {
        if (!char || !cart.length) return;
        const items: import('../components/chat/McdCard').McdCartItem[] = cart.map(l => ({
            code: l.code,
            name: l.name,
            price: l.price,
            qty: l.qty,
        }));
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const where = ctx.orderType === 2
            ? `外送至 ${ctx.addressLabel || ctx.addressId}`
            : `到店取餐 (${ctx.storeName || ctx.storeCode})`;
        const content = `${where} · ${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'mcd_card',
            content,
            metadata: {
                mcdCardKind: 'cart',
                mcdCartItems: items,
                mcdOrderContext: ctx,
            },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // ─── 瑞幸 handlers (与麦当劳同构) ───
    const handleLuckinSendCart = useCallback(async (items: import('../components/chat/LuckinCard').LuckinCartItem[]) => {
        if (!char || !items.length) return;
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const content = `想要下单：${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'luckin_card',
            content,
            metadata: { luckinCardKind: 'cart', luckinCartItems: items },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    const handleLuckinCandidate = useCallback(async (item: import('../components/chat/LuckinCard').LuckinCartItem) => {
        if (!char || !item) return;
        const priceStr = (typeof item.price === 'number' || (typeof item.price === 'string' && item.price)) ? ` ¥${item.price}` : '';
        const content = `「${item.name}」${priceStr}—— 这个怎么样？`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'luckin_card',
            content,
            metadata: { luckinCardKind: 'candidate', luckinCandidate: item },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    const handleLuckinMiniAppSend = useCallback(async (text: string) => {
        if (!char || !text.trim() || isTyping) return;
        const trimmed = text.trim();
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'text',
            content: trimmed,
            metadata: { fromLuckinMiniApp: true },
        } as any);
        const recent = await DB.getRecentMessagesByCharId(char.id, 200);
        setMessages(recent);
        triggerAI(recent);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char, isTyping, triggerAI]);

    const handleLuckinMiniAppStateChange = useCallback((state: import('../utils/luckinToolBridge').LuckinMiniAppSnapshot) => {
        luckinMiniAppRef.current = state;
    }, []);

    const handleLuckinAppConfirm = useCallback(async (
        cart: import('../components/luckin/LuckinMiniApp').CartLine[],
        ctx: import('../components/luckin/LuckinMiniApp').OrderContext,
    ) => {
        if (!char || !cart.length) return;
        const items: import('../components/chat/LuckinCard').LuckinCartItem[] = cart.map(l => ({
            code: l.code,
            name: l.name,
            price: l.price,
            qty: l.qty,
            spec: l.spec,
        }));
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const content = `到店自提 (${ctx.storeName || ctx.deptId}) · ${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'luckin_card',
            content,
            metadata: {
                luckinCardKind: 'cart',
                luckinCartItems: items,
                luckinOrderContext: ctx,
            },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // --- Schedule Handlers ---
    const loadSchedule = async () => {
        if (!char) return;
        if (!isScheduleFeatureOn(char)) { setScheduleData(null); return; }
        const s = await getDailyScheduleForChar(char);
        setScheduleData(s);
    };

    // Load schedule when modal opens
    React.useEffect(() => {
        if (modalType === 'schedule') loadSchedule();
    }, [modalType]);

    const handleScheduleEdit = async (index: number, slot: ScheduleSlot) => {
        if (!scheduleData) return;
        const newSlots = [...scheduleData.slots];
        newSlots[index] = slot;
        const updated = { ...scheduleData, slots: newSlots };
        setScheduleData(updated);
        await DB.saveDailySchedule(updated);
    };

    const handleScheduleDelete = async (index: number) => {
        if (!scheduleData) return;
        const newSlots = scheduleData.slots.filter((_, i) => i !== index);
        const updated = { ...scheduleData, slots: newSlots };
        setScheduleData(updated);
        await DB.saveDailySchedule(updated);
    };

    const handleScheduleCoverChange = async (dataUrl: string) => {
        if (!scheduleData) return;
        const updated = { ...scheduleData, coverImage: dataUrl };
        setScheduleData(updated);
        await DB.saveDailySchedule(updated);
    };

    // 小剧场：点某个时段的播放按钮。有缓存直接放；没有则先生成再放（forceRegenerate=重演）。
    const runTheater = async (index: number, forceRegenerate: boolean) => {
        if (!char || !scheduleData) return;
        const slot = scheduleData.slots[index];
        if (!slot) return;
        // 命中缓存且非重演：直接打开，不烧 token
        if (!forceRegenerate && slot.theater && slot.theater.lines.length > 0) {
            setTheaterSlotIdx(index);
            return;
        }
        setTheaterSlotIdx(index);
        setIsTheaterGenerating(true);
        try {
            const updated = await generateSlotTheater(char, userProfile, scheduleData, index, apiConfig, forceRegenerate);
            if (updated) {
                setScheduleData(updated);
            } else {
                addToast('小剧场生成失败，稍后再试', 'error');
                setTheaterSlotIdx(null);
            }
        } catch (e) {
            console.error('[Theater] play failed:', e);
            addToast('小剧场生成失败，稍后再试', 'error');
            setTheaterSlotIdx(null);
        } finally {
            setIsTheaterGenerating(false);
        }
    };

    const handlePlayTheater = (index: number) => { runTheater(index, false); };

    // 把这段小剧场作为卡片发到聊天。两态都「留痕」——角色都知道自己当时干了啥，
    // 区别只在 exposed：是否知道「user 看到了」。
    //   exposed=true  → TA 会发现你在偷看
    //   exposed=false → TA 不知道你看了（但照样记得自己干了啥）
    // 发卡片本身不再自动触发对话——只留痕，下次聊天角色自然带着这份记忆。
    const handleSendTheaterCard = async (index: number, exposed: boolean) => {
        if (!char || !scheduleData) return;
        const slot = scheduleData.slots[index];
        if (!slot?.theater || slot.theater.lines.length === 0) return;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'theater_card',
            content: `${slot.startTime} · ${slot.activity}`,
            metadata: {
                theater: slot.theater,
                slotTime: slot.startTime,
                activity: slot.activity,
                emoji: slot.emoji,
                date: scheduleData.date,
                exposed,
            },
        });
        // 关掉播放器 + 日程 modal，回到聊天看到卡片（但不强行触发回复）
        setTheaterSlotIdx(null);
        setModalType('none');
        await reloadMessages(visibleCountRef.current);
        addToast(exposed ? '已让 TA 发现你在看 👀' : '已悄悄记下 · TA 不知道你看了 🙈', 'info');
    };

    const generateDailySchedule = async (targetChar: typeof char, forceRegenerate: boolean = false) => {
        if (!targetChar || isScheduleGenerating) return;
        setIsScheduleGenerating(true);
        try {
            const result = await generateDailyScheduleForChar(targetChar, userProfile, apiConfig, forceRegenerate);
            if (result) setScheduleData(result);
        } catch (e) {
            console.error('[Schedule] Generation error:', e);
        } finally {
            setIsScheduleGenerating(false);
        }
    };

    const handleScheduleStyleChange = async (style: 'lifestyle' | 'mindful') => {
        if (!char) return;
        // 情绪与日程已解耦：选日程风格不再自动开启情绪/意识流（情绪走独立开关，见情绪面板）。
        updateCharacter(char.id, { scheduleStyle: style });
        // Force regenerate with new style — use updated char object
        const updatedChar = { ...char, scheduleStyle: style };
        if (!isScheduleFeatureOn(updatedChar)) return;
        setIsScheduleGenerating(true);
        try {
            const result = await generateDailyScheduleForChar(updatedChar, userProfile, apiConfig, true);
            if (result) setScheduleData(result);
        } catch (e) {
            console.error('[Schedule] Regeneration after style change failed:', e);
        } finally {
            setIsScheduleGenerating(false);
        }
    };

    // 日程独立开关：只管今日日程与日程上下文，不动任何情绪字段。
    // 关闭：清空前台 scheduleData；打开：若还没生成今日日程，立即生成一次。
    // 情绪走「聊天设置 → 日程/情绪 Modal → 情绪 / 意识流分析」独立开关，两者互不影响。
    const handleToggleScheduleFeature = async () => {
        if (!char) return;
        const nextEnabled = !isScheduleFeatureOn(char);
        const patch: any = { scheduleFeatureEnabled: nextEnabled };
        updateCharacter(char.id, patch);
        if (!nextEnabled) {
            setScheduleData(null);
            addToast('日程已关闭', 'info');
            return;
        }
        addToast('日程已开启', 'success');
        // 打开后立刻尝试生成（若今日未生成且已选风格）
        const updatedChar = { ...char, ...patch };
        if (updatedChar.scheduleStyle) {
            const existing = await getDailyScheduleForChar(updatedChar).catch(() => null);
            if (existing) {
                setScheduleData(existing);
            } else {
                generateDailySchedule(updatedChar, false);
            }
        }
    };

    // --- Modal Handlers ---

    const handleAddCategory = async () => {
        if (!newCategoryName.trim()) {
             addToast('请输入分类名称', 'error');
             return;
        }
        const newCat = { id: `cat-${Date.now()}`, name: newCategoryName.trim() };
        await DB.saveEmojiCategory(newCat);
        await loadEmojiData();
        setActiveCategory(newCat.id);
        setModalType('none');
        setNewCategoryName('');
        addToast('分类创建成功', 'success');
    };

    const handleImportEmoji = async () => {
        if (!emojiImportText.trim()) return;
        const targetCatId = activeCategory === 'default' ? undefined : activeCategory;

        for (const line of emojiImportText.split('\n')) {
            const parts = line.split('--');
            if (parts.length >= 2) {
                const name = parts[0].trim();
                const url = parts.slice(1).join('--').trim();
                if (name && url) {
                    await DB.saveEmoji(name, url, targetCatId);
                }
            }
        }
        await loadEmojiData();
        setModalType('none');
        setEmojiImportText('');
        addToast('表情包导入成功', 'success');
    };

    /** 文件导入：图片转 dataURL，json/txt/docx 按行清单解析；逐文件容错，单个坏了不影响其他 */
    const handleImportEmojiFiles = async (files: File[]) => {
        if (!files.length) return;
        const targetCatId = activeCategory === 'default' ? undefined : activeCategory;
        const images = files.filter(f => f.type.startsWith('image/'));
        const docs = files.filter(f => !f.type.startsWith('image/'));

        const items: ParsedEmoji[] = await importEmojiImages(images);
        for (const file of docs) {
            try { items.push(...await parseEmojiFile(file)); } catch { /* 单个文件坏了跳过 */ }
        }
        if (!items.length) {
            addToast('没读到可用的表情条目，检查下文件格式~', 'info');
            return;
        }

        let saved = 0;
        for (const it of items) {
            if (!it.name || !it.url) continue;
            try { await DB.saveEmoji(it.name, it.url, targetCatId); saved += 1; } catch { /* 重名或写库失败跳过 */ }
        }
        await loadEmojiData();
        setModalType('none');
        addToast(`已导入 ${saved} 个表情包`, 'success');
    };

    const handleDeleteCategory = async () => {
        if (!selectedCategory) return;
        await DB.deleteEmojiCategory(selectedCategory.id);
        await loadEmojiData();
        setActiveCategory('default');
        setModalType('none');
        setSelectedCategory(null);
        addToast('分类及包含表情已删除', 'success');
    };

    const handleSaveCategoryVisibility = async (categoryId: string, allowedCharacterIds: string[] | undefined) => {
        const cat = categories.find(c => c.id === categoryId);
        if (!cat) return;
        await DB.saveEmojiCategory({ ...cat, allowedCharacterIds });
        await loadEmojiData();
        setSelectedCategory(null);
        addToast(allowedCharacterIds ? `已设置 ${allowedCharacterIds.length} 个角色可见` : '已设为所有角色可见', 'success');
    };

    const handleSavePrompt = () => {
        if (!editingPrompt || !editingPrompt.name.trim() || !editingPrompt.content.trim()) {
            addToast('请填写完整', 'error');
            return;
        }
        setArchivePrompts(prev => {
            let next;
            if (prev.some(p => p.id === editingPrompt.id)) {
                next = prev.map(p => p.id === editingPrompt.id ? editingPrompt : p);
            } else {
                next = [...prev, editingPrompt];
            }
            const customOnly = next.filter(p => !p.id.startsWith('preset_'));
            localStorage.setItem('chat_archive_prompts', JSON.stringify(customOnly));
            return next;
        });
        setSelectedPromptId(editingPrompt.id);
        setModalType('archive-settings');
        setEditingPrompt(null);
    };

    const handleDeletePrompt = (id: string) => {
        if (id.startsWith('preset_')) {
            addToast('默认预设不可删除', 'error');
            return;
        }
        setArchivePrompts(prev => {
            const next = prev.filter(p => p.id !== id);
            const customOnly = next.filter(p => !p.id.startsWith('preset_'));
            localStorage.setItem('chat_archive_prompts', JSON.stringify(customOnly));
            return next;
        });
        if (selectedPromptId === id) setSelectedPromptId('preset_rational');
        addToast('预设已删除', 'success');
    };

    const createNewPrompt = () => {
        setEditingPrompt({ id: `custom_${Date.now()}`, name: '新预设', content: DEFAULT_ARCHIVE_PROMPTS[0].content });
        setModalType('prompt-editor');
    };

    const editSelectedPrompt = () => {
        const p = archivePrompts.find(a => a.id === selectedPromptId);
        if (!p) return;
        if (p.id.startsWith('preset_')) {
            setEditingPrompt({ id: `custom_${Date.now()}`, name: `${p.name} (Copy)`, content: p.content });
        } else {
            setEditingPrompt({ ...p });
        }
        setModalType('prompt-editor');
    };

    const handleBgUpload = async (file: File) => {
        try {
            const dataUrl = await processImage(file, { skipCompression: true });
            updateCharacter(char.id, { chatBackground: dataUrl });
            addToast('聊天背景已更新', 'success');
        } catch(err: any) {
            addToast(err.message, 'error');
        }
    };

    const saveSettings = async () => {
        const nextMode: ContextRangeMode = char.autoArchiveEnabled
            ? settingsContextRangeMode
            : 'manual';
        const candidate = {
            ...char,
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextRangeMode: nextMode,
            contextLimit: settingsContextLimit,
        };
        let nextUserStart = char.contextUserStartMessageId;
        try {
            const range = await loadCharacterContextRange(candidate);
            if (range.userBreakpointExpired) nextUserStart = undefined;
        } catch {
            // 保存其它设置不应被一次范围检查失败阻断；AI 请求时还会再次做同样的安全钳制。
        }
        updateCharacter(char.id, {
            contextLimit: settingsContextLimit,
            contextRangeMode: nextMode,
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextUserStartMessageId: nextUserStart,
            hideSystemLogs: settingsHideSysLogs,
            sceneActionEnabled: settingsSceneAction,
            htmlModeCustomPrompt: settingsHtmlModeCustomPrompt,
            recallCaughtChance: settingsRecallMsgChance,
        } as any);
        setModalType('none');
        addToast('设置已保存', 'success');
    };

    const restoreAdaptiveContext = () => {
        if (!char.autoArchiveEnabled) return;
        setSettingsContextRangeMode('adaptive');
        setSettingsContextLimit(500);
        updateCharacter(char.id, {
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextRangeMode: 'adaptive',
            contextLimit: 500,
            contextUserStartMessageId: undefined,
        });
        addToast('已恢复全自动记忆的自适应上下文', 'success');
    };

    const handleHistoryCleanupDone = async (plan: ChatCleanupPlan) => {
        // 本地未移植 amsg2 与历史窗口特性，去掉对应的打脏与窗口重置两步。
        if (activeCharIdRef.current !== plan.charId) return;
        discardVoiceForMessages(plan.ids, false);
        setAllHistoryMessages([]);
        setSelectedMessage(null);
        setSelectedMsgIds(new Set());
        setVisibleCount(LOAD_BATCH_SIZE);
        visibleCountRef.current = LOAD_BATCH_SIZE;
        await reloadMessages(LOAD_BATCH_SIZE);
    };
    // 打开「聊天设置」弹窗且开了记忆宫殿时，算一次待处理条数显示在「一键存入」按钮上。
    // 口径与 pipeline 一致（getMemoryPalaceUnprocessedBufferCount 已排除热区 200 条）。
    useEffect(() => {
        if (modalType !== 'chat-settings' || !char?.memoryPalaceEnabled) {
            setVectorizePendingCount(null);
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const { getMemoryPalaceUnprocessedBufferCount } = await import('../utils/memoryPalace/pipeline');
                const n = await getMemoryPalaceUnprocessedBufferCount(char.id);
                if (!cancelled) setVectorizePendingCount(n);
            } catch {
                // 算不出就不显示条数，不影响按钮可用
            }
        })();
        return () => { cancelled = true; };
    }, [modalType, char?.id, char?.memoryPalaceEnabled]);

    const handleForceVectorize = async () => {
        if (!char || !char.memoryPalaceEnabled || isVectorizing) return;
        const mpEmb = memoryPalaceConfig?.embedding;
        const mpLLM = memoryPalaceConfig?.lightLLM;
        if (!mpEmb?.baseUrl || !mpEmb?.apiKey || !mpLLM?.baseUrl) {
            addToast('请先在记忆宫殿设置中配置 API', 'error');
            return;
        }

        setIsVectorizing(true);
        // 留在「聊天设置」弹窗里，按钮原地转成逐轮进度，跑完才收
        setVectorizeProgress('准备中...');
        addToast('🏰 开始向量化所有聊天记录...', 'info');

        try {
            const { processNewMessages, getMemoryPalaceHighWaterMark, getMemoryPalaceUnprocessedBufferCount, mergePalaceFragmentsIntoMemories } = await import('../utils/memoryPalace/pipeline');
            let totalProcessed = 0;
            let round = 0;
            const MAX_ROUNDS = 50; // 安全上限
            // 每轮合并进来的 palace MemoryFragment；全部处理完后一次性 updateCharacter
            let accumulatedMemories = char.memories ? [...char.memories] : [];
            let latestHideBefore = char.hideBeforeMessageId;

            while (round < MAX_ROUNDS) {
                round++;
                // 角色已切走就中断：Chat 是单实例复用、这些是共享 state，继续跑会把旧角色的进度串到新角色 UI 上。
                // 向量化基于高水位、可续跑，下次进这个角色再点会接着来。
                if (char.id !== activeCharIdRef.current) break;
                const hwm = getMemoryPalaceHighWaterMark(char.id);
                // 用 pipeline 的真实缓冲区口径（排除热区），与 processNewMessages(force) 实际会处理的量一致，
                // 循环才能正确收敛，进度条数也不会骗人。
                const remaining = await getMemoryPalaceUnprocessedBufferCount(char.id);
                if (char.id !== activeCharIdRef.current) break;
                if (remaining < 10) break; // 剩余太少，停止
                setVectorizeProgress(`第 ${round} 轮 · 剩余 ${remaining} 条`);
                setVectorizePendingCount(remaining);

                // processNewMessages 内部直接从 DB 加载并按缓冲区口径取批，忽略首个参数，传 [] 即可
                const pipelineResult = await processNewMessages([], char.id, char.name, mpEmb, mpLLM, userProfile?.name || '', true);
                if (char.id !== activeCharIdRef.current) break;

                // 软跳过：缓冲区还没到阈值 / 热区还没被挤出 / 已有任务在跑 —— 不是 LLM 失败
                if (pipelineResult?.skipReason) {
                    if (pipelineResult.skipReason !== 'lock') {
                        addToast('当前聊天不足以触发总结，请保持这个状态聊天~', 'info');
                    }
                    break;
                }

                totalProcessed += pipelineResult?.processedMessages || 0;

                // 累积自动归档，统一在循环结束后 updateCharacter
                // 避免每轮 setState 触发 char 对象重建进而 dep 失效
                // 仅在 char.autoArchiveEnabled 开启时累积；未开启则 palace 仍向量化，但不推 hideBefore
                if (pipelineResult?.autoArchive && (char as any).autoArchiveEnabled) {
                    accumulatedMemories = mergePalaceFragmentsIntoMemories(
                        accumulatedMemories,
                        pipelineResult.autoArchive.fragments,
                    );
                    latestHideBefore = pipelineResult.autoArchive.hideBeforeMessageId;
                }

                // 检查高水位是否前进了（如果没前进说明 LLM 失败了）
                const newHwm = getMemoryPalaceHighWaterMark(char.id);
                if (newHwm <= hwm) {
                    addToast('⚠️ 处理中断：LLM 提取失败，请检查副 API 配置', 'error');
                    break;
                }
            }

            // 隐藏线追平到向量高水位：覆盖「关闭期推进了 hwm 但 hide 被冻结」的历史空档。
            // 只要全自动记忆开着，即便本轮没有新批次也把 hide 追平到 hwm（之前的消息都已向量化）。
            if ((char as any).autoArchiveEnabled) {
                const hwmFinal = getMemoryPalaceHighWaterMark(char.id);
                if (hwmFinal > (latestHideBefore || 0)) latestHideBefore = hwmFinal;
            }

            // 循环结束后把累积的自动归档一次性写回角色
            if (latestHideBefore !== char.hideBeforeMessageId || accumulatedMemories.length !== (char.memories?.length || 0)) {
                updateCharacter(char.id, {
                    memories: accumulatedMemories,
                    hideBeforeMessageId: latestHideBefore,
                } as any);
            }

            // 仅当仍停在这个角色时刷新按钮 + 弹结果提示，避免串台到刚切过去的新角色
            if (char.id === activeCharIdRef.current) {
                // 跑完刷新按钮上的待处理条数
                try {
                    setVectorizePendingCount(await getMemoryPalaceUnprocessedBufferCount(char.id));
                } catch { /* 忽略：刷新失败不影响结果提示 */ }

                if (totalProcessed > 0) {
                    addToast(`✅ 向量化完成：${round} 轮处理了约 ${totalProcessed} 条消息`, 'success');
                } else {
                    addToast('所有聊天记录都已处理完毕，无需操作', 'info');
                }
            }
        } catch (e: any) {
            addToast(`❌ 向量化失败：${e.message}`, 'error');
        } finally {
            setIsVectorizing(false);
            setVectorizeProgress('');
        }
    };

    const handleSetHistoryStart = (messageId: number | undefined) => {
        if (!messageId) {
            updateCharacter(char.id, {
                contextUserStartMessageId: undefined,
                contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            });
            setModalType('none');
            addToast('已清除用户断点，原文范围重新跟随拉杆上限', 'success');
            return;
        }

        const range = historyContextRange;
        const maxStart = range?.maxRangeStartMessageId;
       const latestId = range?.messages[range.messages.length - 1]?.id
 ?? allHistoryMessages[allHistoryMessages.length - 1]?.id;
        if (maxStart === undefined || latestId === undefined || messageId < maxStart || messageId > latestId) {
            const required = countMessagesFrom(allHistoryMessages, messageId);
            const hint = settingsContextRangeMode === 'adaptive'
                ? `该消息在全自动记忆当前原文范围之外。请先切换为自定义范围，并将拉杆调至至少 ${required} 条。`
                : required > 5000
                    ? '该消息超出上下文拉杆的 5000 条上限，无法设为用户断点。'
                    : `该消息超出当前拉杆范围，请先将上下文调至至少 ${required} 条。`;
            addToast(hint, 'error');
            return;
        }

        updateCharacter(char.id, {
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextRangeMode: char.autoArchiveEnabled ? settingsContextRangeMode : 'manual',
            contextLimit: settingsContextLimit,
            contextUserStartMessageId: messageId,
        });
        setModalType('none');
        addToast('已设置 AI 原文读取断点', 'success');
    };

    // 跳转到旧消息：加载全量到 messages，再用 windowedFocusMsgId 把 displayMessages
    // 收窄到目标周围 51 条。"回到当前聊天"会把 visibleCount 重置回 30。
    const handleJumpToMessageInChat = async (messageId: number) => {
        if (!activeCharacterId) return;
        setModalType('none');
        const LARGE = 999999;
        visibleCountRef.current = LARGE;
        setVisibleCount(LARGE);
        await reloadMessages(LARGE);
        setWindowedFocusMsgId(messageId);
        setFlashMsgId(messageId);
        // 等下一帧让目标节点挂上 DOM 再滚
        requestAnimationFrame(() => {
            const el = document.getElementById(`chat-msg-${messageId}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        window.setTimeout(() => setFlashMsgId(null), 2200);
    };

    const handleBackToCurrent = async () => {
        setWindowedFocusMsgId(null);
        setFlashMsgId(null);
        visibleCountRef.current = 30;
        setVisibleCount(30);
        await reloadMessages(30);
        requestAnimationFrame(() => {
            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
        });
    };

    const handleFullArchive = async () => {
        if (!char) return;

        const allMessages: Message[] = await DB.getMessagesByCharId(char.id, true);
        const msgsByDate: Record<string, Message[]> = {};
        allMessages
            .filter((m: Message) => !char.hideBeforeMessageId || m.id >= char.hideBeforeMessageId)
            .forEach((m: Message) => {
                const d = new Date(m.timestamp);
                const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                if (!msgsByDate[dateStr]) msgsByDate[dateStr] = [];
                msgsByDate[dateStr].push(m);
            });

        const datesToProcess = Object.keys(msgsByDate).sort();
        if (datesToProcess.length === 0) {
            addToast('聊天记录为空，无法归档', 'info');
            return;
        }

        setIsSummarizing(true);
        setShowPanel('none');
        setArchiveProgress(`准备归档 ${datesToProcess.length} 天...`);
        addToast(`开始归档 ${datesToProcess.length} 天聊天记录`, 'info');

        try {
            let processedCount = 0;
            const newMemories: MemoryFragment[] = [];
            const templateObj = archivePrompts.find(p => p.id === selectedPromptId) || DEFAULT_ARCHIVE_PROMPTS[0];
            const template = templateObj.content;

            for (let idx = 0; idx < datesToProcess.length; idx++) {
                const dateStr = datesToProcess[idx];
                setArchiveProgress(`归档中 ${dateStr} (${idx + 1}/${datesToProcess.length})`);
                const dayMsgs = msgsByDate[dateStr];
                const rawLog = dayMsgs
                    .map(m => formatMessageWithTime(m, char.name, userProfile.name, formatTime))
                    .join('\n');

                let prompt = template;
                prompt = prompt.replace(/\$\{dateStr\}/g, dateStr);
                prompt = prompt.replace(/\$\{char\.name\}/g, char.name);
                prompt = prompt.replace(/\$\{userProfile\.name\}/g, userProfile.name);
                prompt = prompt.replace(/\$\{rawLog.*?\}/g, rawLog.substring(0, 200000));

                const response = await fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                    body: JSON.stringify({
                        model: apiConfig.model,
                        messages: [{ role: 'user', content: prompt }],
                        temperature: 0.5,
                        max_tokens: 8000,
                    }),
                });

                if (!response.ok) throw new Error(`API Error on ${dateStr}`);
                const data = await safeResponseJson(response);
                let summary = extractContent(data);
                summary = summary.replace(/^["']|["']$/g, '').trim();

                if (summary) {
                    newMemories.push({ id: `mem-${Date.now()}-${idx}`, date: dateStr, summary, mood: 'archive' });
                    processedCount++;
                }
                await new Promise(r => setTimeout(r, 500));
            }

            const total = datesToProcess.length;

            if (processedCount === 0) {
                addToast(`归档失败：${total} 天均未生成摘要（请检查 API/模型）`, 'error');
                setModalType('none');
            } else {
                const finalMemories = [...(char.memories || []), ...newMemories];

                let newHideBefore = char.hideBeforeMessageId;
                let reservedCount = 0;
                let hiddenCount = 0;
                if (processedCount === total) {
                    const allArchivedMsgs: Message[] = [];
                    for (const d of datesToProcess) allArchivedMsgs.push(...msgsByDate[d]);
                    allArchivedMsgs.sort((a, b) => a.id - b.id);
                    const RESERVE = Math.max(100, Math.ceil(allArchivedMsgs.length * 0.15));
                    if (allArchivedMsgs.length > RESERVE) {
                        const candidate = allArchivedMsgs[allArchivedMsgs.length - RESERVE].id;
                        if (!char.hideBeforeMessageId || candidate > char.hideBeforeMessageId) {
                            newHideBefore = candidate;
                            reservedCount = RESERVE;
                            hiddenCount = allArchivedMsgs.length - RESERVE;
                        }
                    }
                }

                const updates: Partial<typeof char> = { memories: finalMemories };
                if (newHideBefore !== char.hideBeforeMessageId) {
                    (updates as any).hideBeforeMessageId = newHideBefore;
                }
                updateCharacter(char.id, updates as any);

                const hideStr = hiddenCount > 0
                    ? `（已隐藏 ${hiddenCount} 条旧消息，保留最近 ${reservedCount} 条可见）`
                    : '';
                if (processedCount < total) {
                    addToast(`归档完成：${processedCount}/${total} 天成功（部分失败，下次再点会补上）`, 'info');
                } else {
                    addToast(`归档完成：成功归档 ${processedCount} 天${hideStr}`, 'success');
                }
                setModalType('none');
            }
        } catch (e: any) {
            addToast(`归档中断: ${e.message}`, 'error');
        } finally {
            setIsSummarizing(false);
            setArchiveProgress('');
        }
    };

    // --- Message Management ---
    const handleDeleteMessage = async () => {
        if (!selectedMessage) return;
        const deletedId = selectedMessage.id;
        await DB.deleteMessage(deletedId);
        discardVoiceForMessages([deletedId]);
        setMessages(prev => prev.filter(m => m.id !== deletedId));
        setTotalMsgCount(prev => Math.max(0, prev - 1));
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已删除', 'success');
    };

    // 消息撤回：只对「我自己的、text 类型、尚未撤回」的消息可操作。
    // 撤回瞬间做一次「抓包」掷骰子（概率按角色可配 + 每角色保底），结果持久化到 metadata，
    // 后续上下文构建读同一个结果，保证同一消息每次喂给 LLM 的形态一致。
    const RECALLMSG_COUNTER_KEY = (cid: string) => `recallmsg_counter_${cid}`;
    const RECALLMSG_GUARANTEE_AT = 3; // 连续 N 次撤回里必抓一次
    const handleRecallMessage = async () => {
        if (!selectedMessage) return;
        const msg = selectedMessage;
        if (msg.role !== 'user' || msg.type !== 'text' || msg.isRecalled || msg.metadata?.recallMsg) return;

        // 1) 读取该角色的抓包概率（默认 0.4）与保底计数
        const chance = typeof char?.recallCaughtChance === 'number'
            ? Math.max(0, Math.min(1, char.recallCaughtChance))
            : 0.4;
        let counter = Number(localStorage.getItem(RECALLMSG_COUNTER_KEY(msg.charId))) || 0;
        counter += 1;

        // 2) 掷骰子：连到保底次数必抓，否则按概率独立判定；命中即重置计数
        const caught = counter >= RECALLMSG_GUARANTEE_AT || Math.random() < chance;
        if (caught) counter = 0;
        localStorage.setItem(RECALLMSG_COUNTER_KEY(msg.charId), String(counter));

        // 3) 更新持久化 metadata：recallMsg 标记 + 原文（供抓包时注入）+ 抓包结果
        await DB.updateMessageMetadata(msg.id, (prev: any) => ({
            ...(prev || {}),
            recallMsg: true,
            recallMsgRawText: msg.content,
            recallMsgCaught: caught,
        }));

        // 4) 同步本地 state，让 UI 立刻变成灰色小字
        setMessages(prev => prev.map(m => m.id === msg.id ? {
            ...m,
            isRecalled: true,
            metadata: { ...(m.metadata || {}), recallMsg: true, recallMsgRawText: msg.content, recallMsgCaught: caught },
        } : m));
        setModalType('none');
        setSelectedMessage(null);
        addToast(caught ? '已撤回（他好像瞥到了……）' : '已撤回', 'success');
    };

    const confirmEditMessage = async () => {
        if (!selectedMessage) return;
        const contentChanged = editContent !== selectedMessage.content;
        await DB.updateMessage(selectedMessage.id, editContent);
        if (contentChanged) discardVoiceForMessages([selectedMessage.id]);
        setMessages(prev => prev.map(m => m.id === selectedMessage.id ? { ...m, content: editContent } : m));
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已修改', 'success');
    };

    const handleQuickReply = useCallback((message: Message) => {
        setReplyTarget({
            ...message,
            metadata: { ...message.metadata, senderName: message.role === 'user' ? '我' : char.name },
        });
    }, [char.name]);


    const handleReplyMessage = () => {
        if (!selectedMessage) return;
        handleQuickReply(selectedMessage);
        setModalType('none');
    };

    const handleCopyMessage = () => {
        if (!selectedMessage) return;
        navigator.clipboard.writeText(selectedMessage.content);
        setModalType('none');
        setSelectedMessage(null);
        addToast('已复制到剪贴板', 'success');
    };

    const handleSaveSingleMessageToCollection = () => {
        if (!selectedMessage || !char) return;

        const createdAt = Date.now();
        const baseId = `collection-${createdAt}-${selectedMessage.id}`;

        if (selectedMessage.type === 'html_card') {
            const meta: any = selectedMessage.metadata || {};
            const preview = typeof meta.htmlTextPreview === 'string' && meta.htmlTextPreview.trim()
                ? meta.htmlTextPreview.trim()
                : selectedMessage.content.replace(/^\[HTML卡片\]\s*/, '').trim();
            // 优先保存完整 HTML 源码，私页集收藏预览才能真正渲染 HTML（而非显示纯文本）
            const htmlSource = typeof meta.htmlSource === 'string' && meta.htmlSource.trim()
                ? meta.htmlSource.trim()
                : preview || '[HTML 卡片]';
            const saved = saveCollectionCard({
                id: baseId,
                charId: char.id,
                kind: 'html',
                source: 'html',
                title: preview ? (preview.length > 36 ? `${preview.slice(0, 36)}…` : preview) : 'HTML 卡片',
                content: htmlSource,
                snapshot: { id: selectedMessage.id, type: selectedMessage.type, content: preview || '[HTML 卡片]' },
                createdAt,
            });
            setModalType('none');
            setSelectedMessage(null);
            addToast(saved ? '已收藏这个 HTML' : '这个 HTML 已经收藏过了', saved ? 'success' : 'info');
            return;
        }

        if (selectedMessage.type !== 'text') {
            addToast('这类消息暂时不能收藏', 'info');
            return;
        }

        const content = selectedMessage.content.trim();
        if (!content) {
            addToast('这条消息没有可收藏的文字', 'info');
            return;
        }

        setCollectionTagDraft('');
        setPendingCollectionSave({
            title: '收藏这句话',
            preview: content.length > 64 ? `${content.slice(0, 64)}…` : content,
            onConfirm: (tags) => {
                const saved = saveCollectionCard({
                    id: baseId,
                    charId: char.id,
                    kind: 'quote',
                    source: 'chat',
                    title: content.length > 36 ? `${content.slice(0, 36)}…` : content,
                    content,
                    snapshot: { ...selectedMessage },
                    createdAt,
                    tags,
                });
                setPendingCollectionSave(null);
                setCollectionTagDraft('');
                setModalType('none');
                setSelectedMessage(null);
                addToast(saved ? '已收藏这句话' : '这句话已经收藏过了', saved ? 'success' : 'info');
                if (saved) {
                    const emotionTag = tags.find((t) => TAG_TO_ACCENT[t]);
                    const total = emotionTag
                        ? getCollectionCards(char.id).filter((c) => resolveCardWing(c) === 'emotion' && (c.tags || []).includes(emotionTag)).length
                        : 0;
                    // 罐内铺的是「已有」的糖：刚收藏的这条已计入 total，单独作为落入的那颗展示，罐内不含它
                    setJarDrop({ accent: getTagAccent(tags), fillCount: Math.max(0, total - 1) });
                }
            },
        });
        setModalType('collection-tag');
    };

    const handleDeleteEmoji = async () => {
        if (!selectedEmoji) return;
        const emojisToDelete = Array.isArray(selectedEmoji) ? selectedEmoji : [selectedEmoji];
        try {
            await Promise.all(emojisToDelete.map(emoji => DB.deleteEmoji(emoji.name)));
            addToast(Array.isArray(selectedEmoji) ? `已删除 ${selectedEmoji.length} 个表情包` : '表情包已删除', 'success');
        } catch (err) {
            console.error('Failed to delete emojis:', err);
            addToast('删除表情包失败', 'error');
        } finally {
            await loadEmojiData();
            setModalType('none');
            setSelectedEmoji(null);
        }
    };

    const handleRenameEmoji = async () => {
        if (!selectedEmoji || Array.isArray(selectedEmoji)) return;
        const newName = newEmojiName.trim();
        if (!newName) { addToast('表情包名称不能为空', 'error'); return; }
        if (newName === selectedEmoji.name) { setModalType('none'); setSelectedEmoji(null); return; }
        try {
            await DB.renameEmoji(selectedEmoji.name, newName);
            addToast('表情包名称已修改', 'success');
            await loadEmojiData();
            setModalType('none');
            setSelectedEmoji(null);
            setNewEmojiName('');
        } catch (err: any) {
            console.error('Failed to rename emoji:', err);
            addToast(err?.message || '修改名称失败', 'error');
        }
    };

    // --- Batch Selection ---
    const handleEnterSelectionMode = () => {
        if (selectedMessage) {
            setSelectedMsgIds(new Set([selectedMessage.id]));
            setSelectionMode(true);
            setModalType('none');
            setSelectedMessage(null);
        }
    };

    const toggleMessageSelection = useCallback((id: number) => {
        setSelectedMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const toggleThinkingSelection = useCallback((id: number) => {
        setSelectedThinkingMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    // Memoized callbacks for MessageItem to avoid busting React.memo
    const handleMessageLongPress = useCallback((msg: Message) => {
        setSelectedMessage(msg);
        // 表达偏好纠偏素材（P2）：长按瞬间就把原句清洗好带入「比起」栏——
        // 剥模型标签/系统标记/立绘标签，截到偏好字段上限（60，addStylePref 内部同限）。
        // 用户在弹窗里把它改写成句式再入库（防句式不防单句）。
        if (msg.role === 'assistant' && msg.type === 'text') {
            const clean = String(msg.content)
                .replace(/\[\[[^\]]*\]\]/g, '')
                .replace(/<[^>]+>/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            setStylePrefAvoid(clean.slice(0, 60));
        }
        setModalType('message-options');
    }, []);

    // 表达偏好快捷纠偏（P2）：原句清洗后带入「比起」栏（模型标签/系统标记剥掉，截到偏好字段上限）
    const handleSaveStylePref = useCallback(async (avoid: string, prefer: string): Promise<string | null> => {
        const item = await addStylePref(avoid, prefer, 'user');
        return item ? null : '启用中的偏好已满 10 条，去档案 App 停用或删除一条再试~';
    }, []);

    // 表达偏好反馈卡表态（P3）：记住 → 角色级观察转 accepted（注入该角色 prompt）；忽略 → dismissed
    const handleStyleObsDecide = useCallback(async (msg: Message, accepted: boolean) => {
        const obs = msg.metadata?.styleObs;
        if (!obs?.id || !char) return;
        try {
            const record = await DB.getCharacter(char.id);
            if (!record) return;
            record.styleObserved = decideCharStyleObs(record, obs.id, accepted);
            await DB.saveCharacter(record);
            if (msg.id) {
                await DB.updateMessageMetadata(msg.id, (prev: any) => ({
                    ...(prev || {}),
                    styleObs: { ...(prev?.styleObs || obs), status: accepted ? 'accepted' : 'dismissed' },
                }));
            }
            setMessages(prev => prev.map(x => x.id === msg.id
                ? { ...x, metadata: { ...(x.metadata || {}), styleObs: { ...(x.metadata?.styleObs || obs), status: accepted ? 'accepted' : 'dismissed' } } }
                : x));
            addToast(accepted ? `记住了，${char.name} 以后会这样说~` : '已忽略', 'success');
        } catch (e) {
            console.error('【表达偏好】反馈卡表态失败:', e);
            addToast('操作失败，再试一次？', 'error');
        }
    }, [char, addToast]);

    // 番外灵感卡表态（P0）：让 TA 写 → 选题小请求（AI 定标题/大纲/文风/字数/视角）
    //   → 复用拾光番外管线 generateFanwai 生成 → char 以 fanwai_card 交付，点开可收藏进拾光。
    // 先不了 → 灵感卡置 declined。失败 → 置 failed，卡片上可「再试一次」。
    const setFanwaiIdeaStatus = useCallback(async (msg: Message, status: string) => {
        if (msg.id) {
            try {
                await DB.updateMessageMetadata(msg.id, (prev: any) => ({
                    ...(prev || {}),
                    fanwaiIdea: { ...(prev?.fanwaiIdea || {}), status },
                }));
            } catch { /* 元数据更新失败不影响主流程 */ }
        }
        setMessages(prev => prev.map(x => x.id === msg.id
            ? { ...x, metadata: { ...(x.metadata || {}), fanwaiIdea: { ...(x.metadata?.fanwaiIdea || {}), status } } }
            : x));
    }, []);

    const handleFanwaiIdeaDecide = useCallback(async (msg: Message, accepted: boolean) => {
        const idea: any = msg.metadata?.fanwaiIdea || {};
        if (!char) return;
        if (!accepted) {
            await setFanwaiIdeaStatus(msg, 'declined');
            addToast(`下次再有灵感，${char.name} 还会告诉你的`, 'info');
            return;
        }
        const ideaMeta = {
            type: (idea.type === 'fantasy' ? 'fantasy' : 'take') as 'fantasy' | 'take',
            monologue: String(idea.monologue || msg.content || '').trim(),
        };
        if (!ideaMeta.monologue) return;

        // 番外 API 优先级与 resolveFanwaiApi 一致：番外独立 API（若配置）> 聊天主 API。
        // 统一走 resolveFanwaiApi（别名避免与本文件下方局部同名函数冲突），专属的 maxTokens / 前置提示词也一并带出。
        const resolvedFw = resolveFanwaiApiConfig(apiConfig);
        const fanwaiApi = {
            baseUrl: resolvedFw.baseUrl,
            apiKey: resolvedFw.apiKey,
            model: resolvedFw.model,
            maxTokens: resolvedFw.maxTokens,
        };
        if (!fanwaiApi.baseUrl || !fanwaiApi.apiKey || !fanwaiApi.model) {
            addToast('请先在设置里配置好主 API（番外生成与聊天共用）', 'info');
            return;
        }

        await setFanwaiIdeaStatus(msg, 'generating');
        try {
            // 1. 取材：取材型拉统一记忆上下文；脑洞型跳过（凭空想，不翻记忆）
            let recentRaw: Message[] = [];
            try {
                const msgs = await DB.getRecentMessagesByCharId(char.id, 100);
                recentRaw = msgs.filter(m => m.type === 'text' && (m.role === 'user' || m.role === 'assistant'));
            } catch { /* 读取失败不阻塞 */ }
            let memoryContext: string | undefined;
            if (ideaMeta.type === 'take') {
                try {
                    const mem = await buildMemoryContext({
                        charId: char.id,
                        charName: char.name,
                        enabled: char.memoryPalaceEnabled,
                        charEmbeddingConfig: char.embeddingConfig,
                        recentMessages: recentRaw,
                        queryHint: ideaMeta.monologue.slice(0, 50),
                        userName: userProfile?.name,
                        entryPoint: 'fanwai_idea',
                    });
                    memoryContext = mem.context;
                } catch (e) {
                    console.warn('[FanwaiIdea] 取材失败，继续无记忆生成:', e);
                }
            }

            // 2. 选题：小请求让 TA 自己定标题/大纲/文风/字数/视角（失败兜底，不中断）
            const selection = (await runIdeaSelection(char, userProfile, ideaMeta, memoryContext, fanwaiApi))
                || fallbackSelection(ideaMeta);

            // 3. 生成正文（复用拾光番外管线；大纲并入世界设定块喂给生成器）
            const result = await generateShelfFanwai(
                char,
                userProfile,
                {
                    styleId: selection.styleId,
                    wordCount: selection.wordCount,
                    wordCountIsCustom: true,
                    pov: selection.pov,
                    worldSetting: [
                        selection.worldSetting,
                        selection.outline ? `本篇大纲（按它展开，不要照抄大纲原文）：\n${selection.outline}` : '',
                    ].filter(Boolean).join('\n'),
                    recentMessages: recentRaw.map(m => ({ role: m.role, content: m.content })),
                    memoryContext,
                    customPrefixPrompt: resolvedFw.customPrefixPrompt || undefined,
                },
                fanwaiApi,
            );
            if (!result.ok || !result.content) {
                await setFanwaiIdeaStatus(msg, 'failed');
                addToast(result.reason === 'no_api' ? '请先在设置里配置好主 API' : `${char.name} 这次没写成…可以让 TA 再试一次`, 'error');
                return;
            }

            // 4. 交付：char 发 fanwai_card（metadata 形状与拾光转发卡完全一致，点开即可读/收藏）
            const story = {
                id: createFanwaiStoryId(),
                charId: char.id,
                charName: char.name,
                style: selection.styleId,
                wordCount: selection.wordCount,
                pov: selection.pov,
                worldSetting: selection.worldSetting,
                content: result.content,
                title: selection.title,
                summary: selection.summary || ideaMeta.monologue.slice(0, 40),
                createdAt: Date.now(),
                source: 'char',
                ...(result.format === 'html' ? { format: 'html' as const, htmlType: result.htmlType || 'custom' } : {}),
            } as import('../types').FanwaiStory;
            await DB.saveMessage({
                charId: char.id,
                role: 'assistant',
                type: 'fanwai_card',
                content: story.title || '未命名番外',
                metadata: {
                    fanwaiStory: {
                        title: story.title,
                        summary: story.summary,
                        charName: story.charName,
                        style: story.style,
                        wordCount: story.wordCount,
                        pov: story.pov,
                        content: story.content,
                        ...(story.format === 'html' ? { format: 'html' as const, htmlType: story.htmlType } : {}),
                    },
                },
            } as any);
            await setFanwaiIdeaStatus(msg, 'delivered');
            await reloadMessages(visibleCountRef.current);
            addToast(`${char.name} 把番外写好了，去看看吧`, 'success');
        } catch (e) {
            console.error('【番外灵感】生成失败:', e);
            await setFanwaiIdeaStatus(msg, 'failed');
            addToast('生成失败，可以让 TA 再试一次', 'error');
        }
    }, [char, userProfile, apiConfig, addToast, setFanwaiIdeaStatus]);

    const handleBatchDelete = async () => {
        const msgIdsToDelete = new Set<number>(selectedMsgIds);
        const thinkingIdsToClear = new Set<number>();
        selectedThinkingMsgIds.forEach(id => {
            if (!msgIdsToDelete.has(id)) thinkingIdsToClear.add(id);
        });
        if (msgIdsToDelete.size === 0 && thinkingIdsToClear.size === 0) return;

        const sorted = [...messages].sort((a, b) => a.id - b.id);
        const idxById = new Map<number, number>();
        sorted.forEach((m, i) => idxById.set(m.id, i));
        const migrations: { targetId: number; chain: string }[] = [];
        msgIdsToDelete.forEach(id => {
            const msg = messages.find(x => x.id === id);
            const chain = msg?.metadata?.thinkingChain;
            if (!msg || !chain || selectedThinkingMsgIds.has(id)) return;
            const startIdx = idxById.get(id);
            if (startIdx == null) return;
            for (let i = startIdx + 1; i < sorted.length; i++) {
                const next = sorted[i];
                if (next.role !== 'assistant') break;
                if (msgIdsToDelete.has(next.id)) continue;
                migrations.push({ targetId: next.id, chain });
                break;
            }
        });

        for (const mig of migrations) {
            await DB.updateMessageMetadata(mig.targetId, (prev: any) => ({ ...(prev || {}), thinkingChain: mig.chain }));
        }
        for (const id of thinkingIdsToClear) {
            await DB.updateMessageMetadata(id, (prev: any) => {
                if (!prev || !('thinkingChain' in prev)) return prev;
                const { thinkingChain, ...rest } = prev;
                return rest;
            });
        }

        const ids = Array.from(msgIdsToDelete);
        if (ids.length > 0) {
            await DB.deleteMessages(ids);
            discardVoiceForMessages(ids);
        }

        const migMap = new Map(migrations.map(m => [m.targetId, m.chain]));
        setMessages(prev => prev
            .filter(m => !msgIdsToDelete.has(m.id))
            .map(m => {
                if (migMap.has(m.id)) {
                    return { ...m, metadata: { ...(m.metadata || {}), thinkingChain: migMap.get(m.id) } };
                }
                if (thinkingIdsToClear.has(m.id) && m.metadata?.thinkingChain) {
                    const { thinkingChain, ...rest } = m.metadata;
                    return { ...m, metadata: rest };
                }
                return m;
            })
        );
        setTotalMsgCount(prev => Math.max(0, prev - msgIdsToDelete.size));

        const parts: string[] = [];
        if (msgIdsToDelete.size > 0) parts.push(`已删除 ${msgIdsToDelete.size} 条消息`);
        if (thinkingIdsToClear.size > 0) parts.push(`已清除 ${thinkingIdsToClear.size} 条思维链`);
        addToast(parts.join('，'), 'success');

        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        setSelectedThinkingMsgIds(new Set());
    };

    // --- Forward Chat Records ---
    const [showForwardModal, setShowForwardModal] = useState(false);
    const [forwardGroupId, setForwardGroupId] = useState(GROUP_FILTER_ALL); // 转发弹窗的角色分组筛选
    // 转发目标多选（2026-11-04 升级：一次可转发给多个角色）。
    // 仍保持「逐条以用户名义原样发出」口径，不落汇总卡片。
    const [forwardTargetIds, setForwardTargetIds] = useState<Set<string>>(new Set());
    const [forwardAutoReply, setForwardAutoReply] = useState(true);
    const [forwarding, setForwarding] = useState(false);

    const handleForwardSelected = () => {
        if (selectedMsgIds.size === 0) return;
        setForwardTargetIds(new Set());
        setForwardGroupId(GROUP_FILTER_ALL);
        setShowForwardModal(true);
    };

    const handleSaveConversationToCollection = () => {
        if (!char) return;
        const selectedMessages = displayMessages.filter(m => selectedMsgIds.has(m.id));
        if (selectedMessages.length < 2) {
            addToast('至少选择两条连续消息', 'info');
            return;
        }

        const ordered = [...selectedMessages].sort((a, b) => {
            const ai = displayMessages.findIndex(m => m.id === a.id);
            const bi = displayMessages.findIndex(m => m.id === b.id);
            return ai - bi;
        });
        const firstIndex = displayMessages.findIndex(m => m.id === ordered[0].id);
        const isContinuous = ordered.every((m, index) => displayMessages[firstIndex + index]?.id === m.id);
        if (!isContinuous) {
            addToast('请只收藏连续的一段对话', 'info');
            return;
        }

        const contentLines = ordered.map(m => {
            const sender = m.role === 'user' ? userProfile.name : char.name;
            const text = m.type === 'text'
                ? m.content.trim()
                : `[${m.type === 'image' ? '图片' : m.type === 'emoji' ? '表情' : m.type}]`;
            return `${sender}: ${text || '[空内容]'}`;
        });

        const content = contentLines.join('\n');
        const createdAt = Date.now();
        setCollectionTagDraft('');
        setPendingCollectionSave({
            title: '收藏这段对话',
            preview: content.length > 96 ? `${content.slice(0, 96)}…` : content,
            onConfirm: (tags) => {
                const saved = saveCollectionCard({
                    id: `collection-${createdAt}-${ordered[0].id}-${ordered[ordered.length - 1].id}`,
                    charId: char.id,
                    kind: 'dialogue',
                    source: 'chat',
                    title: `${ordered.length} 条连续对话`,
                    content,
                    snapshot: ordered.map(m => ({ ...m })),
                    createdAt,
                    tags,
                });

                setPendingCollectionSave(null);
                setCollectionTagDraft('');
                setModalType('none');
                setSelectionMode(false);
                setSelectedMsgIds(new Set());
                setSelectedThinkingMsgIds(new Set());
                addToast(saved ? '已收藏这段对话' : '这段对话已经收藏过了', saved ? 'success' : 'info');
                if (saved) {
                    const emotionTag = tags.find((t) => TAG_TO_ACCENT[t]);
                    const total = emotionTag
                        ? getCollectionCards(char.id).filter((c) => resolveCardWing(c) === 'emotion' && (c.tags || []).includes(emotionTag)).length
                        : 0;
                    // 罐内铺的是「已有」的糖：刚收藏的这条已计入 total，单独作为落入的那颗展示，罐内不含它
                    setJarDrop({ accent: getTagAccent(tags), fillCount: Math.max(0, total - 1) });
                }
            },
        });
        setModalType('collection-tag');
    };

    const handleForwardToCharacters = async (targetCharIds: string[]) => {
        if (!char || targetCharIds.length === 0 || forwarding) return;
        const selectedMsgs = messages
            .filter(m => selectedMsgIds.has(m.id))
            .sort((a, b) => a.id - b.id);

        if (selectedMsgs.length === 0) return;

        setForwarding(true);
        try {
            // 逐条以用户名义原样转发（2026-10-19 改版：不再落汇总卡片）——
            // 保留原消息 type 与 content，图片/表情/卡片在对方聊天里按原样渲染；
            // metadata 原样携带（卡片渲染依赖它），剔除 proactiveHint 防误过滤，
            // 并打上 forwardedFrom 便于追溯。时间戳按顺序排布保证先后一致。
            // 2026-11-04 升级：支持一次转发给多个角色，每个目标各自一份完整副本。
            const baseTs = Date.now();
            // 多目标排布走统一纯函数（见 utils/contactChat.buildForwardPlan）：
            // 每个目标一份完整副本，目标内顺序递增、跨目标时间戳不撞。
            for (const plan of buildForwardPlan(targetCharIds, selectedMsgs.length, baseTs)) {
                for (let i = 0; i < selectedMsgs.length; i++) {
                    const m = selectedMsgs[i];
                    const { proactiveHint: _drop, ...restMeta } = (m.metadata || {}) as Record<string, unknown>;
                    await DB.saveMessage({
                        charId: plan.charId,
                        role: 'user',
                        type: m.type,
                        content: m.content,
                        timestamp: plan.timestamps[i],
                        metadata: { ...restMeta, forwardedFrom: char.id },
                    } as any);
                }
            }

            // 每个目标角色各发一个串行触发信号（复用群发自动回复的 proactiveRunningRef
            // 全局锁，保证「一个角色回完再回下一个」，不会和其他角色的回复串台）。
            if (forwardAutoReply) {
                for (const targetCharId of targetCharIds) {
                    window.dispatchEvent(new CustomEvent('group-reply-trigger', { detail: { charId: targetCharId } }));
                }
            }

            const names = targetCharIds
                .map(id => characters.find(c => c.id === id)?.name)
                .filter(Boolean)
                .join('、');
            addToast(`已以你的名义转发 ${selectedMsgs.length} 条消息给 ${names}`, 'success');
        } catch (e) {
            console.error('转发失败:', e);
            addToast('转发失败，请重试', 'error');
            return;
        } finally {
            setForwarding(false);
        }

        setShowForwardModal(false);
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        setForwardTargetIds(new Set());
    };

    // hideBeforeMessageId 不在视觉层过滤：用户依旧能往上翻到旧消息，只是 LLM 拉不到。
    // 真正想从聊天记录里抹掉，应该走"删除"。
    // windowed 模式：定位到旧消息时只渲染目标周围 51 条，避免 DOM 卡爆。
    // 过滤链单独抽成 baseMessages（完整列表）：线下状态（offlineActiveById）必须基于
    // 完整列表计算——若只扫可见窗口，「进入线下」分隔条被挤出 slice(-visibleCount) 后，
    // 窗口内所有消息会被误判成非线下，台词/旁白全部掉格式退回普通气泡（2026-11-22 修复）。
    const baseMessages = useMemo(() => messages
        .filter(m => m.metadata?.source !== 'date' && m.metadata?.source !== 'call' && m.metadata?.source !== 'story_theater_memory')
        .filter(m => !m.metadata?.proactiveHint)
        .filter(m => { if (char?.hideSystemLogs && m.role === 'system' && m.type !== 'score_card' && m.metadata?.offlineDivider !== 'start' && m.metadata?.offlineDivider !== 'end') return false; return true; }),
        [messages, char?.id, char?.hideSystemLogs]);
    const displayMessages = useMemo(() => {
        if (windowedFocusMsgId !== null) {
            const idx = baseMessages.findIndex(m => m.id === windowedFocusMsgId);
            if (idx >= 0) {
                const start = Math.max(0, idx - WINDOW_RADIUS);
                const end = Math.min(baseMessages.length, idx + WINDOW_RADIUS + 1);
                return baseMessages.slice(start, end);
            }
        }
        return baseMessages.slice(-visibleCount);
    }, [baseMessages, visibleCount, windowedFocusMsgId]);

    const collapsedCount = Math.max(0, totalMsgCount - displayMessages.length);

    // ── 线下模式：按 start/end 分隔消息计算每条消息是否处于「线下会话」中 ──
    // 分隔消息本身不在会话内（divider 单独渲染）；其余消息在最近的 start 之后、end 之前即为线下。
    // 基于 baseMessages（完整列表）而非可见窗口：分隔条不在窗口内也不能把状态判丢。
    // 2026-11-22b 二次修复：baseMessages 的源头 messages 本身就是「最近 N 条」窗口
    // （reloadMessages 只从 DB 取 requestedVisibleCount+16 条），start 分隔条一旦被挤出窗口
    // （退出聊天重进 / 触发 reload / 会话变长），分隔条判定全灭、整段会话退回普通气泡。
    // 兜底：消息自带 offline 落库标记（按 qs 对齐）时同样视为线下，渲染不再依赖分隔条在不在窗口。
    const offlineActiveById = useMemo(() => {
        const map = new Map<number, boolean>();
        let inOffline = false;
        for (const m of baseMessages) {
            if (m.metadata?.offlineDivider === 'start') { inOffline = true; map.set(m.id, false); continue; }
            if (m.metadata?.offlineDivider === 'end') { inOffline = false; map.set(m.id, false); continue; }
            map.set(m.id, inOffline || !!m.offline);
        }
        return map;
    }, [baseMessages]);
    // 当前是否处于线下会话（用于流式预览气泡 / 输入框模式判断）
    // 同样基于完整列表：visibleCount 窗口截断不能影响输入框的旁白/台词模式判定。
    // 分隔条被挤出加载窗口时，兜底看最后一条 user/assistant 文本消息的 offline 落库标记
    // （会话内消息全带标记，退出线下后的新消息不带 → 语义等价于分隔条判定）。
    const currentOfflineActive = useMemo(() => {
        let inOffline = false;
        for (const m of baseMessages) {
            if (m.metadata?.offlineDivider === 'start') inOffline = true;
            else if (m.metadata?.offlineDivider === 'end') inOffline = false;
        }
        if (inOffline) return true;
        for (let i = baseMessages.length - 1; i >= 0; i--) {
            const m = baseMessages[i];
            if (m.role === 'system' || m.type !== 'text') continue;
            return !!m.offline;
        }
        return false;
    }, [baseMessages]);
    // 离线配置（归一化，传给 MessageItem 用于竖线色 / 旁白色 / 字号）
    const offlineCfg = useMemo(() => normalizeOfflineConfig(char?.offlineConfig), [char?.offlineConfig]);

    // ── 新消息进入动画 ──────────────────────────────────────────────
    // 只让「刚追加的最新消息」（自己发的 / AI 回的）整条淡入一次。
    // 进聊天首帧、切角色、翻历史（老消息 id 更小）都不播，避免满屏一起闪。
    const animSeenMaxIdRef = useRef<number | null>(null);
    const [animatingIds, setAnimatingIds] = useState<Set<number>>(() => new Set());
    // 切角色 / 首次进入：清基线，下一轮 detect 只记录不播
    useEffect(() => {
        animSeenMaxIdRef.current = null;
        streamPreviewHandoverIdsRef.current.clear();
        setAnimatingIds(new Set());
    }, [activeCharacterId]);
    // 检测新增：id 超过基线的才淡入；首帧只记基线不播
    useEffect(() => {
        if (displayMessages.length === 0) return;
        let maxId = -Infinity;
        for (const m of displayMessages) if (typeof m.id === 'number' && m.id > maxId) maxId = m.id;
        if (animSeenMaxIdRef.current === null) { animSeenMaxIdRef.current = maxId; return; }
        const baseline = animSeenMaxIdRef.current;
        const fresh = displayMessages
            .filter(m => typeof m.id === 'number' && m.id > baseline && !streamPreviewHandoverIdsRef.current.has(m.id))
            .map(m => m.id);
        if (fresh.length > 0) {
            setAnimatingIds(prev => { const next = new Set(prev); fresh.forEach(id => next.add(id)); return next; });
            animSeenMaxIdRef.current = maxId;
        }
    }, [displayMessages]);

    // 稳定的思维链配置对象：只在角色/样式变化时重建，避免每次渲染新建对象击穿 MessageItem.memo。
    const thinkingChainOptions = useMemo(() => ({
        styleId: (char as any)?.thinkingChainStyle || 'echo',
        customColors: (char as any)?.thinkingChainCustomColors,
        onOpenSettings: () => setShowThinkingChainModal(true),
    }), [(char as any)?.thinkingChainStyle, (char as any)?.thinkingChainCustomColors]);

    // Reset active category if it becomes invisible for the current character
    useEffect(() => {
        if (activeCategory !== 'default' && visibleCategories.length > 0 && !visibleCategories.some(c => c.id === activeCategory)) {
            setActiveCategory('default');
        }
    }, [visibleCategories, activeCategory]);

    // Build a set of hidden category IDs for quick lookup
    const hiddenCategoryIds = useMemo(() => {
        const visible = new Set(visibleCategories.map(c => c.id));
        return new Set(categories.filter(c => !visible.has(c.id)).map(c => c.id));
    }, [categories, visibleCategories]);

    // Memoize filtered emojis for ChatInputArea
    const filteredEmojis = useMemo(() => emojis.filter(e => {
        // Exclude emojis from hidden categories
        if (e.categoryId && hiddenCategoryIds.has(e.categoryId)) return false;
        if (activeCategory === 'default') return !e.categoryId || e.categoryId === 'default';
        return e.categoryId === activeCategory;
    }), [emojis, activeCategory, hiddenCategoryIds]);
const handleGroupSend = async (text: string, charIds: string[], autoReply?: boolean) => {
 // 按换行拆成多句（每句去首尾空白，丢弃空行）。每句 × 每角色各落一条独立 user 消息，
 // 这样每个角色会收到「一句话一个气泡」的多句连发，而不再是把整段当一条。
 const lines = text.split('\n').map(s => s.trim()).filter(s => s !== '');
 if (lines.length === 0 || charIds.length === 0) return;

 try {
 const timestamp = Date.now();

 for (const line of lines) {
 for (const charId of charIds) {
 await DB.saveMessage({
 charId,
 role: 'user',
 type: 'text',
 content: line,
 timestamp,
 } as any);
 }
 }

 // 开启自动回复时：对每个选中角色发一个串行触发信号。OSContext 侧复用主动消息的
 // 串行队列（proactiveRunningRef 全局锁），保证「一个角色回完再回下一个」，同时每个
 // 回复都绑定各自 charId、落自己的库，不会互相乱窜。
 if (autoReply) {
 for (const charId of charIds) {
 window.dispatchEvent(new CustomEvent('group-reply-trigger', { detail: { charId } }));
 }
 addToast?.(`已群发给 ${charIds.length} 个角色，将依次自动回复`, 'success');
 } else {
 addToast?.(`已群发给 ${charIds.length} 个角色`, 'success');
 }
 } catch (e) {
 console.error('群发失败:', e);
 addToast?.('群发失败，请重试', 'error');
 throw e;
 }
};
    // Memoize ChatInputArea callbacks
    const handleSendCallback = useCallback(() => handleSendText(), [char, input, replyTarget]);
    // 私聊语音条（照搬上游交互）：切换面板 + 发送（带录音），切会话时拒绝旧会话的录音
    const toggleVoicePanel = useCallback(() => setShowPanel(panel => panel === 'voice' ? 'none' : 'voice'), []);
    const sendVoiceRef = useRef<(text: string, blob?: Blob, tones?: SpeechTone[]) => Promise<void>>(async () => {});
    sendVoiceRef.current = async (text, blob, tones) => {
        if (!char || activeCharIdRef.current !== char.id) throw new Error('对话已切换');
        // 豆包情绪识别（仅 doubao provider 有 tones）：把语气估计转成系统转述随消息落库，
        // 本地识别/文字兜底无 tones → 不写该字段，老消息零变化。
        const hint = tones?.length ? speechToneHint(tones) : '';
        await handleSendText(text, 'text', { userVoice: blob ? 'recorded' : 'typed', speechToneHint: hint || undefined }, blob);
        if (activeCharIdRef.current === char.id) setShowPanel('none');
    };
    const voiceCharId = char?.id;
    const sendVoice = useCallback((text: string, blob?: Blob, tones?: SpeechTone[]) => {
        if (activeCharIdRef.current !== voiceCharId) return Promise.reject(new Error('对话已切换'));
        return sendVoiceRef.current(text, blob, tones);
    }, [voiceCharId]);
    const handleCharSelectCallback = useCallback((id: string) => { setActiveCharacterId(id); setShowPanel('none'); }, []);
    // 兜底：正常情况下 OSContext 启动时一定会保底一个角色，char 不该为空。
    // 但若 init 期间某个 store 读取失败（数据其实还在 IndexedDB 里），characters 可能暂时为空，
    // 此时下面 char.chatBackground 会直接抛 "undefined is not an object" 把整个 App 崩到错误页。
    // 这里给个温和空态，避免硬崩，也好让用户能退回桌面/重启恢复。
    if (!char) {
        return (
            <div className="flex flex-col items-center justify-center h-full bg-[#f1f5f9] text-center px-8 gap-3">
                <div className="text-4xl">💤</div>
                <div className="text-slate-600 text-sm font-medium">暂时没有可用的角色</div>
                <div className="text-slate-400 text-xs leading-relaxed">数据可能未加载完成。请退回桌面后重新进入；若仍为空，重启应用即可恢复。</div>
                <button onClick={closeApp} className="mt-2 px-4 py-2 rounded-full bg-slate-800 text-white text-xs">返回桌面</button>
            </div>
        );
    }

    // 动森彩蛋模式（受「聊天联动」开关控制：关掉则聊天保持原样式）
    const acnh = osTheme.skin === 'animalcrossing' && osTheme.acnhChatSync !== false;
    const chatChromeStyle = osTheme.chatChromeStyle || 'soft';
    const chatBackgroundStyle = osTheme.chatBackgroundStyle || 'plain';
    const chatRootClass =
        chatChromeStyle === 'pixel'
            ? 'flex flex-col h-full bg-[#efe1cf] overflow-hidden relative font-sans transition-[background-image,background-color] duration-500'
            : chatChromeStyle === 'flat'
              ? 'flex flex-col h-full bg-white overflow-hidden relative font-sans transition-[background-image,background-color] duration-500'
              : chatChromeStyle === 'floating'
                ? 'flex flex-col h-full bg-[#eef2ff] overflow-hidden relative font-sans transition-[background-image,background-color] duration-500'
                : 'flex flex-col h-full bg-[#f1f5f9] overflow-hidden relative font-sans transition-[background-image,background-color] duration-500';
    const chatRootStyle: React.CSSProperties = char.chatBackground
        ? {
            backgroundImage: `url(${char.chatBackground})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }
        : chatBackgroundStyle === 'grid'
          ? {
              backgroundColor: chatChromeStyle === 'pixel' ? '#efe1cf' : '#f8fafc',
              backgroundImage:
                  'linear-gradient(rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.14) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }
          : chatBackgroundStyle === 'paper'
            ? {
                backgroundColor: chatChromeStyle === 'pixel' ? '#f4e8d9' : '#f9f7f2',
                backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.12) 1px, transparent 0)',
                backgroundSize: '16px 16px',
              }
            : chatBackgroundStyle === 'mesh'
              ? {
                  backgroundColor: '#f8fafc',
                  backgroundImage:
                      'radial-gradient(circle at 15% 20%, rgba(59,130,246,0.18), transparent 28%), radial-gradient(circle at 85% 15%, rgba(244,114,182,0.18), transparent 24%), radial-gradient(circle at 60% 75%, rgba(45,212,191,0.18), transparent 26%)',
                }
              : {
                  backgroundImage: 'none',
                };
    // 动森彩蛋：浅奶油米黄中心（上下绿条由 header/输入栏负责），配色参考 Pocket Camp。
    const acnhRootClass = 'flex flex-col h-full overflow-hidden relative font-sans transition-[background-color] duration-500';
    const acnhRootStyle: React.CSSProperties = {
        backgroundColor: '#F6F0D8',
        backgroundImage: 'none',
    };
    const finalRootClass = acnh ? acnhRootClass : chatRootClass;
    // 动森下强制覆盖角色自定义聊天背景，保证整机一致的彩蛋观感
    // 进入/切换的过场由 CharacterEntryTransition 覆盖层负责，根容器不再自己做淡入。
    const finalRootStyle = acnh ? acnhRootStyle : chatRootStyle;
    // 聊天细节微调（外观 → 聊天细节，全局打底；角色开了「聊天装扮」时逐字段覆盖）：
    // CSS 全默认时为空串不注入；chatModuleAlign 不走 CSS，作为布局属性传给 MessageItem。
    const mergedFineTune = useMemo(() => mergeChatFineTune(osTheme, char?.chatFineTune), [osTheme, char?.chatFineTune]);
    const chatFineTuneCss = useMemo(() => buildChatFineTuneCss(mergedFineTune), [mergedFineTune]);
    const chatAvatarSizeClass = osTheme.chatAvatarSize === 'small' ? 'w-7 h-7' : osTheme.chatAvatarSize === 'large' ? 'w-12 h-12' : 'w-9 h-9';
    const chatAvatarRadiusClass = osTheme.chatAvatarShape === 'square' ? 'rounded-sm' : osTheme.chatAvatarShape === 'rounded' ? 'rounded-xl' : 'rounded-full';
    const chatPendingAvatarClass = `${chatAvatarSizeClass} ${chatAvatarRadiusClass} object-cover`;

    const getFanwaiMemoryContext = async (queryHint: string): Promise<string> => {
        if (!char) return '';
        if (!char.memoryPalaceEnabled) return '';
        if (!memoryPalaceConfig?.embedding?.baseUrl) return '';
        try {
            const [themed, recent] = await Promise.all([
                retrieveMemories(
                    messages,
                    char.id,
                    memoryPalaceConfig.embedding,
                    undefined,
                    'emotional',
                    0.3,
                    queryHint,
                    userProfile?.name,
                    remoteVectorConfig,
                    char.name,
                ),
                retrieveMemories(
                    messages,
                    char.id,
                    memoryPalaceConfig.embedding,
                    undefined,
                    'emotional',
                    0.3,
                    undefined,
                    userProfile?.name,
                    remoteVectorConfig,
                    char.name,
                ),
            ]);

            const parts: string[] = [];
            if (themed?.trim()) parts.push(`【和这次内容主题相关的记忆】\n${themed.trim()}`);
            if (recent?.trim() && recent.trim() !== themed?.trim()) {
                parts.push(`【你们最近实际发生的事】\n${recent.trim()}`);
            }
            return parts.join('\n\n');
        } catch (e) {
            console.warn('[番外/谈心] 记忆检索失败，跳过（不影响生成）:', e);
            return '';
        }

    };

    const splitTanxinText = (text: string): string[] => {
        const cleaned = ChatParser.sanitize(text);
        const chunks = ChatParser.chunkText(cleaned)
            .map(chunk => chunk.trim())
            .filter(chunk => ChatParser.hasDisplayContent(chunk));
        return chunks.length > 0 ? chunks : (text.trim() ? [text.trim()] : []);
    };

    const appendTanxinUserText = (session: TanxinSession, text: string): TanxinSession => {
        return splitTanxinText(text).reduce(
            (nextSession, chunk) => appendTanxinTurn(nextSession, 'user', chunk),
            session,
        );
    };

    const appendTanxinCharReply = (session: TanxinSession, reply: string): TanxinSession => {
        return splitTanxinText(reply).reduce(
            (nextSession, chunk) => appendTanxinTurn(nextSession, 'char', chunk),
            session,
        );
    };

    const getTanxinPendingUserText = (session: TanxinSession): string => {
        const pending: string[] = [];
        for (let i = session.turns.length - 1; i >= 0; i--) {
            const turn = session.turns[i];
            if (turn.role === 'char') break;
            if (turn.role === 'user') pending.unshift(turn.text);
        }
        return pending.join('\n');
    };

    const handleStartTanxin = async () => {
        if (!tanxinInput.trim() || !char) return;
        const chunks = splitTanxinText(tanxinInput);
        if (!chunks.length) return;
        const [firstChunk, ...restChunks] = chunks;
        let session = createTanxinSession(char.id, firstChunk);
        for (const chunk of restChunks) {
            session = appendTanxinTurn(session, 'user', chunk);
        }
        setActiveTanxinSession(session);
        setTanxinInput('');
        addToast?.('已记下，等你点回复', 'success');
    };

    const handleAddTanxinUserMessage = () => {
        if (!tanxinInput.trim() || !activeTanxinSession) return;
        const updated = appendTanxinUserText(activeTanxinSession, tanxinInput);
        setActiveTanxinSession(updated);
        setTanxinInput('');
    };

    const handleTriggerTanxinReply = async () => {
        if (!char || !activeTanxinSession || tanxinLoading) return;
        const queryText = getTanxinPendingUserText(activeTanxinSession);
        if (!queryText.trim()) return;
        setTanxinLoading(true);
        try {
            const memoryContext = await getFanwaiMemoryContext(queryText);
            const reply = await talkHeart(
                char.name,
                char.description || char.systemPrompt || '',
                userProfile?.name || '用户',
                activeTanxinSession.turns,
                apiConfig,
                memoryContext,
            );
            const updated = appendTanxinCharReply(activeTanxinSession, reply);
            setActiveTanxinSession(updated);
        } catch (e) {
            console.error('谈心失败:', e);
            addToast?.('回复失败，请重试', 'error');
        } finally {
            setTanxinLoading(false);
        }
    };

    // 番外 API 优先级：番外高级设置里的独立 API（若配置了）> 全局 apiConfig。
    // 同时把用户自填的「前置高权重提示词」带出来，传给生成函数。
    const resolveFanwaiApi = () => {
        const fanwaiApi = getFanwaiApi();
        return {
            api: fanwaiApi?.baseUrl
                ? { baseUrl: normalizeChatBaseUrl(fanwaiApi.baseUrl), apiKey: fanwaiApi.apiKey, model: fanwaiApi.model }
                : apiConfig,
            customPrefixPrompt: fanwaiApi?.customPrefixPrompt || '',
        };
    };

    const handleGenerateFanwai = async () => {
        if (!fanwaiInput.trim() || !char) return;
        const gag = fanwaiInput.trim();
        setFanwaiLoading(true);
        try {
            const memoryContext = await getFanwaiMemoryContext(gag);
            const { api: fanwaiApiConfig, customPrefixPrompt } = resolveFanwaiApi();
            const { title, epigraph, text, html, format } = await generateFanwai(
                char.name,
                char.description || char.systemPrompt || '',
                userProfile?.name || '用户',
                (userProfile as any)?.persona || (userProfile as any)?.description || '',
                gag,
                fanwaiApiConfig,
                memoryContext,
                fanwaiStyleConfig,
                customPrefixPrompt,
                fanwaiHtmlMode,
            );
            const book = createFanwaiBook(char.id, gag, title, epigraph, text, fanwaiStyleConfig, html, format);
            setActiveFanwaiBook(book);
            setFanwaiInput('');
            addToast?.('番外已生成', 'success');
        } catch (e) {
            console.error('番外生成失败:', e);
            addToast?.('生成失败，请重试', 'error');
        } finally {
            setFanwaiLoading(false);
        }
    };

    const handleRerollFanwai = async () => {
        if (!activeFanwaiBook || !char) return;
        const cur = getCurrentVersion(activeFanwaiBook);
        if (!cur) return;
        setFanwaiLoading(true);
        try {
            const memoryContext = await getFanwaiMemoryContext(activeFanwaiBook.gag);
            const { api: fanwaiApiConfig, customPrefixPrompt } = resolveFanwaiApi();
            const { title, epigraph, text, html, format } = await rerollFanwai(
                char.name,
                char.description || char.systemPrompt || '',
                userProfile?.name || '用户',
                (userProfile as any)?.persona || (userProfile as any)?.description || '',
                activeFanwaiBook.gag,
                cur.text,
                fanwaiApiConfig,
                memoryContext,
                activeFanwaiBook.styleConfig || fanwaiStyleConfig,
                customPrefixPrompt,
                cur.format === 'html',
            );
            const updated = addRerollVersion(activeFanwaiBook, title, epigraph, text, html, format);
            setActiveFanwaiBook(updated);
            addToast?.('新版本已生成', 'success');
        } catch (e) {
            console.error('重 Roll 失败:', e);
            addToast?.('生成失败，请重试', 'error');
        } finally {
            setFanwaiLoading(false);
        }
    };

    const handleContinueFanwai = async (direction?: string) => {
        if (!activeFanwaiBook || !char) return;
        const cur = getCurrentVersion(activeFanwaiBook);
        if (!cur) return;
        setFanwaiLoading(true);
        try {
            const memoryContext = await getFanwaiMemoryContext(direction || activeFanwaiBook.gag);
            const { api: fanwaiApiConfig, customPrefixPrompt } = resolveFanwaiApi();
            const { title, epigraph, text, html, format } = await continueFanwai(
                char.name,
                char.description || char.systemPrompt || '',
                userProfile?.name || '用户',
                (userProfile as any)?.persona || (userProfile as any)?.description || '',
                activeFanwaiBook.gag,
                cur.text,
                direction,
                fanwaiApiConfig,
                memoryContext,
                activeFanwaiBook.styleConfig || fanwaiStyleConfig,
                customPrefixPrompt,
                cur.format === 'html',
            );
            const updated = addContinueChapter(activeFanwaiBook, title, epigraph, text, direction, html, format);
            setActiveFanwaiBook(updated);
            addToast?.('新篇章已生成', 'success');
        } catch (e) {
            console.error('续写失败:', e);
            addToast?.('续写失败，请重试', 'error');
        } finally {
            setFanwaiLoading(false);
        }
    };

    const handleSwitchFanwaiVersion = (delta: 1 | -1) => {
        if (!activeFanwaiBook) return;
        setActiveFanwaiBook(switchVersion(activeFanwaiBook, delta));
    };

    const handleSwitchFanwaiChapter = (delta: 1 | -1) => {
        if (!activeFanwaiBook) return;
        setActiveFanwaiBook(switchChapter(activeFanwaiBook, delta));
    };

    const handleToggleFavorite = () => {
        if (!activeFanwaiBook) return;
        const updated = { ...activeFanwaiBook, favorited: !activeFanwaiBook.favorited };
        setActiveFanwaiBook(updated);
        addToast?.(updated.favorited ? '已收藏' : '取消收藏', 'success');
    };

    const handleOpenArchives = () => {
        setFanwaiView('archives');
        setArchivesSubTab(fanwaiEntryTab);
        setArchivesRefreshKey((k: number) => k + 1);
    };

    const handleBackToCreation = () => {
        setFanwaiView('creation');
    };

    const handleReadFanwaiFromArchives = (book: FanwaiBook) => {
        setActiveFanwaiBook(book);
        setFanwaiEntryTab('fanwai');
        setFanwaiView('creation');
    };

    const handleReadTanxinFromArchives = (session: TanxinSession) => {
        setActiveTanxinSession(session);
        setFanwaiEntryTab('tanxin');
        setFanwaiView('creation');
    };


return (
 <div
 className={`sully-chat-root ${finalRootClass}`}
 style={finalRootStyle}
 >
 {chatFineTuneCss && <style>{chatFineTuneCss}</style>}
 {osTheme.chatChromeCustomCss && <style>{osTheme.chatChromeCustomCss}</style>}
 {char.chromeCustomCss && <style>{char.chromeCustomCss}</style>}

 {showEntry && char && (
 <CharacterEntryTransition
 key={activeCharacterId}
 name={char.name}
 avatar={char.avatar}
 onDone={() => setShowEntry(false)}
 />
 )}

 {activeTheme.customCss && <style>{activeTheme.customCss}</style>}
 {(char as any).thinkingChainCustomCss && <style>{(char as any).thinkingChainCustomCss}</style>}

 {(osTheme.chatChromeCustomCss || char.chromeCustomCss || activeTheme.customCss || (char as any).thinkingChainCustomCss) && (
 <style>{`
 .sully-chat-back{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
 .sully-chat-inputbar{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
 .sully-chat-inputbar textarea,.sully-chat-inputbar button{pointer-events:auto!important;visibility:visible!important;}
 `}</style>
 )}
 {acnh && (
 <style>{`
 .sully-bubble-ai {
 background: #FBF4DE !important;
 color: #6b5a3e !important;
 border: 1.5px solid #efe6c8 !important;
 border-radius: 24px !important;
 box-shadow: 0 4px 10px -5px rgba(120,95,45,0.28) !important;
 }
 .sully-bubble-user {
 background: #F5C896 !important;
 color: #6b4a2f !important;
 border: 1.5px solid #eeb87f !important;
 border-radius: 24px !important;
 box-shadow: 0 4px 10px -5px rgba(150,100,55,0.32) !important;
 }
 .sully-bubble-ai .text-\\[15px\\], .sully-bubble-user .text-\\[15px\\] {
 font-size: 16.5px !important;
 line-height: 1.7 !important;
 }
 `}</style>
 )}

 {memoryPalaceStatus && (
 <div
 className="absolute top-[76px] left-1/2 z-[150] animate-fade-in"
 style={{
 transform: 'translateX(-50%)',
 pointerEvents: 'none',
 willChange: 'transform, opacity',
 }}
 >
 <div
 className="flex items-center gap-2.5 pl-2.5 pr-3.5 py-2 max-w-[18rem]"
 style={{
 background: 'rgba(255,255,255,0.88)',
 borderRadius: 999,
 border: '1px solid rgba(99,102,241,0.18)',
 boxShadow: '0 6px 18px -6px rgba(15,23,42,0.22)',
 }}
 >
 <span
 className="shrink-0 inline-block w-3.5 h-3.5 rounded-full border-2 border-slate-200 animate-spin"
 style={{ borderTopColor: '#6366f1', animationDuration: '0.9s' }}
 />
 <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
 {char?.name || '角色'}正在沉思
 </span>
 <span className="text-[10px] text-slate-400 truncate">{memoryPalaceStatus}</span>
 </div>
 </div>
 )}

 {memoryPalaceResult && (
 <div
 className="absolute inset-0 z-[200] flex items-center justify-center p-4 animate-fade-in"
 style={{
 pointerEvents: 'all',
 background: 'rgba(15,23,42,0.55)',
 }}
 onClick={() => setMemoryPalaceResult(null)}
 >
 <div
 className="w-full max-w-sm max-h-[82vh] overflow-hidden flex flex-col relative"
 style={{
 background: 'linear-gradient(160deg, #ffffff 0%, #f8fafc 100%)',
 borderRadius: 28,
 border: '1px solid rgba(148,163,184,0.18)',
 boxShadow: '0 20px 50px -20px rgba(15,23,42,0.35)',
 }}
 onClick={(e) => e.stopPropagation()}
 >
 <div
 className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none"
 style={{ background: 'linear-gradient(90deg, transparent, #6366f1, #a5b4fc, #6366f1, transparent)' }}
 />
 <div className="px-6 pt-7 pb-4 text-center">
 <div
 className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3"
 style={{
 background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(129,140,248,0.06))',
 border: '1px solid rgba(99,102,241,0.15)',
 }}
 >
 <span style={{ fontSize: 26 }}>🗂️</span>
 </div>
 <div className="text-[10px] tracking-[0.25em] uppercase font-semibold" style={{ color: '#6366f1' }}>Memory Palace</div>
 <p className="text-[17px] font-bold mt-1" style={{ color: '#0f172a' }}>记忆整理完成</p>
 <p className="text-[11px] text-slate-400 mt-1">
 新增 {memoryPalaceResult.stored} 条 · 去重跳过 {memoryPalaceResult.skipped} 条
 {memoryPalaceResult.batches.length > 1 && ` · ${memoryPalaceResult.batches.length} 批`}
 </p>
 {memoryPalaceResult.batches.some(b => !b.ok) && (
 <p className="text-[10px] text-red-500 mt-1">
 {memoryPalaceResult.batches.filter(b => !b.ok).map(b => `batch ${b.index} 失败`).join(', ')}
 </p>
 )}
 </div>
 <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-2 no-scrollbar">
 {memoryPalaceResult.memories.map((m, i) => {
 const roomMeta: Record<string, { label: string; color: string }> = {
 living_room: { label: '客厅', color: '#f59e0b' },
 bedroom: { label: '卧室', color: '#8b5cf6' },
 study: { label: '书房', color: '#0ea5e9' },
 user_room: { label: '用户房间', color: '#ec4899' },
 self_room: { label: '自我房间', color: '#10b981' },
 attic: { label: '阁楼', color: '#6366f1' },
 windowsill: { label: '窗台', color: '#14b8a6' },
 };
 const meta = roomMeta[m.room] || { label: m.room, color: '#64748b' };
 const roomLabel = getRoomLabel(m.room as any, userProfile?.name) || meta.label;
 return (
 <div
 key={i}
 className="p-3 rounded-2xl"
 style={{
 background: 'rgba(255,255,255,0.75)',
 border: `1px solid ${meta.color}22`,
 boxShadow: `0 2px 8px ${meta.color}14, inset 0 1px 0 rgba(255,255,255,0.8)`,
 }}
 >
 <div className="flex items-center gap-2 mb-1.5">
 <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold"
 style={{ background: `${meta.color}18`, color: meta.color }}
 >
 {roomLabel}
 </span>
 <span className="text-[10px] text-slate-400">{m.mood}</span>
 <span className="text-[10px] font-bold ml-auto" style={{ color: '#f59e0b' }}>{'★'.repeat(Math.min(m.importance, 5))}</span>
 </div>
 <p className="text-[12px] text-slate-700 leading-relaxed">{m.content}</p>
 {m.tags.length > 0 && (
 <div className="flex gap-1 mt-2 flex-wrap">
 {m.tags.map((t, j) => (
 <span key={j} className="text-[9px] px-1.5 py-0.5 rounded-full"
 style={{ background: 'rgba(148,163,184,0.15)', color: '#64748b' }}
 >{t}</span>
 ))}
 </div>
 )}
 </div>
 );
 })}
 {memoryPalaceResult.memories.length === 0 && (
 <p className="text-center text-xs text-slate-400 py-4">本次未提取到新记忆</p>
 )}
 </div>
 <div className="px-6 pb-6 pt-2">
 <button
 onClick={() => setMemoryPalaceResult(null)}
 className="w-full py-3 text-white text-[13px] font-bold rounded-2xl active:scale-[0.98] transition-transform"
 style={{
 background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
 boxShadow: '0 6px 18px -6px rgba(79,70,229,0.5)',
 }}
 >
 确认
 </button>
 </div>
 </div>
 </div>
 )}

 <ChatModals
 modalType={modalType} setModalType={setModalType}
 transferAmt={transferAmt} setTransferAmt={setTransferAmt}
 transferNote={transferNote} setTransferNote={setTransferNote}
 emojiImportText={emojiImportText} setEmojiImportText={setEmojiImportText}
 settingsContextLimit={settingsContextLimit} setSettingsContextLimit={setSettingsContextLimit}
 settingsContextRangeMode={settingsContextRangeMode} setSettingsContextRangeMode={setSettingsContextRangeMode}
 settingsHideSysLogs={settingsHideSysLogs} setSettingsHideSysLogs={setSettingsHideSysLogs}
 settingsSceneAction={settingsSceneAction} setSettingsSceneAction={setSettingsSceneAction}
 settingsRecallMsgChance={settingsRecallMsgChance} setSettingsRecallMsgChance={setSettingsRecallMsgChance}
 editContent={editContent} setEditContent={setEditContent}
 archivePrompts={archivePrompts} selectedPromptId={selectedPromptId} setSelectedPromptId={(id: string) => {
 setSelectedPromptId(id);
 try { localStorage.setItem('chat_active_archive_prompt_id', id); } catch {}
 }}
 editingPrompt={editingPrompt} setEditingPrompt={setEditingPrompt} isSummarizing={isSummarizing} archiveProgress={archiveProgress}
 selectedMessage={selectedMessage} selectedEmoji={selectedEmoji} activeCharacter={char} messages={messages}
 allHistoryMessages={allHistoryMessages}
 contextRangeSnapshot={historyContextRange}
 collectionTagPresets={COLLECTION_EMOTION_TAG_PRESETS}
 collectionTagDraft={collectionTagDraft}
 setCollectionTagDraft={setCollectionTagDraft}
 pendingCollectionSave={pendingCollectionSave ? { title: pendingCollectionSave.title, preview: pendingCollectionSave.preview } : null}
 onConfirmCollectionTags={() => {
  if (!pendingCollectionSave) return;
  const tags = normalizeCollectionEmotionTags(collectionTagDraft);
  if (tags.length === 0) {
   addToast('先选一个情绪标签', 'info');
   return;
  }
  pendingCollectionSave.onConfirm(tags);
 }}
 onCancelCollectionTag={() => {
  setPendingCollectionSave(null);
  setCollectionTagDraft('');
  setModalType('none');
 }}

 newCategoryName={newCategoryName} setNewCategoryName={setNewCategoryName} onAddCategory={handleAddCategory}
 newEmojiName={newEmojiName} setNewEmojiName={setNewEmojiName} onRenameEmoji={handleRenameEmoji}
 selectedCategory={selectedCategory}

 onTransfer={() => { if (transferAmt) handleSendText(`[转账]`, 'transfer', { amount: transferAmt, note: transferNote.trim() || undefined, status: 'pending' }); setTransferNote(''); setModalType('none'); }}
 onImportEmoji={handleImportEmoji} onImportEmojiFiles={handleImportEmojiFiles}
 onSaveSettings={saveSettings} onBgUpload={handleBgUpload} onRemoveBg={() => updateCharacter(char.id, { chatBackground: undefined })}
 onOpenHistoryCleanup={() => { setModalType('none'); setShowHistoryCleanup(true); }} onArchive={handleFullArchive}
 onCreatePrompt={createNewPrompt} onEditPrompt={editSelectedPrompt} onSavePrompt={handleSavePrompt} onDeletePrompt={handleDeletePrompt}
 onSetHistoryStart={handleSetHistoryStart} onRestoreAdaptiveContext={restoreAdaptiveContext} onJumpToMessageInChat={handleJumpToMessageInChat} onEnterSelectionMode={handleEnterSelectionMode}
 onHuishen={handleHuishen}
 onReplyMessage={handleReplyMessage} onEditMessageStart={() => { if (selectedMessage) { setEditContent(selectedMessage.content); setModalType('edit-message'); } }}
 stylePrefInitialAvoid={stylePrefAvoid}
 onSaveStylePref={handleSaveStylePref}
  onConfirmEditMessage={confirmEditMessage} onRecallMessage={handleRecallMessage} onDeleteMessage={handleDeleteMessage} onCopyMessage={handleCopyMessage} onSaveSingleMessageToCollection={handleSaveSingleMessageToCollection} onDeleteEmoji={handleDeleteEmoji} onDeleteCategory={handleDeleteCategory}
 allCharacters={characters} onSaveCategoryVisibility={handleSaveCategoryVisibility}
 translationEnabled={translationEnabled}
 onToggleTranslation={() => { const next = !translationEnabled; setTranslationEnabled(next); localStorage.setItem(`chat_translate_enabled_${activeCharacterId}`, JSON.stringify(next)); if (!next) { setShowingTargetIds(new Set()); } }}
 translateSourceLang={translateSourceLang}
 translateTargetLang={translateTargetLang}
 onSetTranslateSourceLang={(lang: string) => { const next = normalizeTranslationLangLabel(lang); if (!next) return; setTranslateSourceLang(next); localStorage.setItem(`chat_translate_source_lang_${activeCharacterId}`, next); setShowingTargetIds(new Set()); }}
 onSetTranslateLang={(lang: string) => { const next = normalizeTranslationLangLabel(lang); if (!next) return; setTranslateTargetLang(next); localStorage.setItem(`chat_translate_lang_${activeCharacterId}`, next); setShowingTargetIds(new Set()); }}
 xhsEnabled={!!char.xhsEnabled}
 onToggleXhs={() => updateCharacter(char.id, { xhsEnabled: !char.xhsEnabled })}
 htmlModeEnabled={!!(char as any).htmlModeEnabled}
 onToggleHtmlMode={() => updateCharacter(char.id, { htmlModeEnabled: !((char as any).htmlModeEnabled) } as any)}
 htmlModeCustomPrompt={settingsHtmlModeCustomPrompt}
 setHtmlModeCustomPrompt={setSettingsHtmlModeCustomPrompt}
 chatVoiceEnabled={!!char.chatVoiceEnabled}
 onToggleChatVoice={() => updateCharacter(char.id, { chatVoiceEnabled: !char.chatVoiceEnabled })}
 chatVoiceLang={char.chatVoiceLang || ''}
 onSetChatVoiceLang={(lang: string) => updateCharacter(char.id, { chatVoiceLang: lang })}
 voiceAvailable={characterHasVoice(char, apiConfig)}
 onGenerateVoice={selectedMessage ? () => handleManualTts(selectedMessage) : undefined}
 voiceDownloadable={!!(selectedMessage?.id && voiceDataMap[selectedMessage.id])}
 onDownloadVoice={selectedMessage ? () => handleDownloadVoice(selectedMessage) : undefined}
 scheduleData={scheduleData}
 isScheduleGenerating={isScheduleGenerating}
 onScheduleEdit={handleScheduleEdit}
 onScheduleDelete={handleScheduleDelete}
 onScheduleReroll={() => generateDailySchedule(char, true)}
 onScheduleCoverChange={handleScheduleCoverChange}
 onScheduleStyleChange={handleScheduleStyleChange}
 onPlayTheater={handlePlayTheater}
 isScheduleFeatureEnabled={isScheduleFeatureOn(char)}
 onToggleScheduleFeature={handleToggleScheduleFeature}
 isMemoryPalaceEnabled={!!char.memoryPalaceEnabled}
 isVectorizing={isVectorizing}
 vectorizePendingCount={vectorizePendingCount}
 vectorizeProgress={vectorizeProgress}
 onForceVectorize={handleForceVectorize}
 apiPresets={apiPresets}
 onAddApiPreset={addApiPreset}
 apiConfig={apiConfig}
 onSaveCharacterApi={(dialogueApi) => {
  updateCharacter(char.id, { dialogueApi } as any);
  addToast(dialogueApi ? `${char.name} 的专属 API 已保存` : `${char.name} 已恢复使用主 API`, 'success');
 }}
 onSaveEmotion={(config) => {
 syncEmotionApiToAllCharacters(config.api);
 updateCharacter(char.id, {
 emotionConfig: {
 enabled: config.enabled,
 ...(config.api && config.api.baseUrl ? { api: config.api } : {}),
 },
 });
 }}
 onClearBuffs={() => {
 updateCharacter(char.id, { activeBuffs: [], buffInjection: '' });
 addToast('情绪状态已清除', 'info');
 }}
 />

 {showHistoryCleanup && <ChatHistoryCleanupModal key={char.id} character={char} onClose={() => setShowHistoryCleanup(false)} onDeleted={handleHistoryCleanupDone} />}

 <HuishenModal
 isOpen={huishenOpen}
 onClose={() => setHuishenOpen(false)}
 charId={char.id}
 charName={char.name}
 charPersona={(char as any).persona || (char as any).systemPrompt || (char as any).description || ''}
 userName={userProfile.name}
 apiConfig={apiConfig}
 quotedText={selectedMessage?.content}
 addToast={addToast}
 />

 {theaterSlotIdx !== null && scheduleData && createPortal(
 <TheaterPlayer
 character={char}
 slot={scheduleData.slots[theaterSlotIdx] || null}
 lines={scheduleData.slots[theaterSlotIdx]?.theater?.lines || null}
 isGenerating={isTheaterGenerating}
 onReplay={() => runTheater(theaterSlotIdx, true)}
 onSendCard={(exposed) => handleSendTheaterCard(theaterSlotIdx, exposed)}
 onClose={() => setTheaterSlotIdx(null)}
 />,
 document.body,
 )}

 {jarDrop && createPortal(
 <JarDropOverlay
 accent={jarDrop.accent}
 fillCount={jarDrop.fillCount}
 onDone={() => setJarDrop(null)}
 />,
 document.body,
 )}

 <ChatHeader
 selectionMode={selectionMode}
 selectedCount={selectedMsgIds.size + Array.from(selectedThinkingMsgIds).filter(id => !selectedMsgIds.has(id)).length}
 onCancelSelection={() => { setSelectionMode(false); setSelectedMsgIds(new Set()); setSelectedThinkingMsgIds(new Set()); }}
 activeCharacter={char}
 isTyping={isTyping}
 isSummarizing={isSummarizing}
 isEmotionEvaluating={emotionStatus === 'evaluating'}
 isInstantSending={instantSendingActive}
 isMemoryPalaceProcessing={!!memoryPalaceStatus}
 memoryPalaceStatusText={memoryPalaceStatus}
 lastTokenUsage={lastTokenUsage}
 tokenBreakdown={tokenBreakdown}
 onClose={closeApp}
 onTriggerAI={handleManualTrigger}
 onShowCharsPanel={() => setShowPanel('chars')}
 onOpenFanwaiEntry={LEGACY_FANWAI_TANXIN_ENABLED ? () => setShowFanwaiEntry(true) : undefined}
 onDeleteBuff={(buffId) => {
 const currentBuffs = char.activeBuffs || [];
 const newBuffs = currentBuffs.filter(b => b.id !== buffId);
 const newInjection = '';
 updateCharacter(char.id, { activeBuffs: newBuffs, buffInjection: newInjection });
 addToast('已删除该情绪状态', 'info');
 }}
 headerStyle={osTheme.chatHeaderStyle}
 avatarShape={osTheme.chatAvatarShape}
 headerAlign={osTheme.chatHeaderAlign}
 headerDensity={osTheme.chatHeaderDensity}
 statusStyle={osTheme.chatStatusStyle}
 chromeStyle={osTheme.chatChromeStyle}
 hideBuffs={osTheme.chatHideHeaderBuffs}
 acnh={acnh}
 extraAction={{ label: '来信', icon: <span aria-hidden>✉️</span>, onClick: () => setShowLetterSettings(true) }}
 />

 {lastDigestResult && (() => {
 const r = lastDigestResult;
 const groups: Array<{
 key: string;
 label: string;
 icon: string;
 accent: string;
 items: Array<{ content: string; sub?: string }>;
 }> = [];
 if (r.resolved.length) groups.push({ key: 'resolved', label: '困惑化解', icon: '🕊️', accent: '#10b981', items: r.resolved.map(e => ({ content: e.content })) });
 if (r.deepened.length) groups.push({ key: 'deepened', label: '创伤加深', icon: '💢', accent: '#f43f5e', items: r.deepened.map(e => ({ content: e.content })) });
 if (r.internalized.length) groups.push({ key: 'internalized', label: '知识内化', icon: '🪞', accent: '#8b5cf6', items: r.internalized.map(e => ({ content: e.content })) });
 if (r.selfInsights.length) groups.push({ key: 'insights', label: '自我领悟', icon: '💡', accent: '#f59e0b', items: r.selfInsights.map(t => ({ content: t })) });
 if (r.selfConfused.length) groups.push({ key: 'confused', label: '新的自我困惑', icon: '🌀', accent: '#6366f1', items: r.selfConfused.map(e => ({ content: e.content })) });
 if (r.synthesizedUser.length) groups.push({ key: 'synth', label: '用户认知整合', icon: '👤', accent: '#0ea5e9', items: r.synthesizedUser.map(e => ({ content: e.content, sub: e.category })) });
 if (r.worries?.length) groups.push({ key: 'worries', label: '回看引发的担忧', icon: '😟', accent: '#f97316', items: r.worries.map(e => ({ content: e.content })) });
 if (r.aspirations?.length) groups.push({ key: 'aspirations', label: '新的期盼', icon: '🌟', accent: '#eab308', items: r.aspirations.map(e => ({ content: e.content })) });
 if (r.distilled?.length) groups.push({ key: 'distilled', label: '沉淀到门牌', icon: '🚪', accent: '#a855f7', items: r.distilled.map(e => ({ content: e.content })) });
 if (r.fulfilled.length) groups.push({ key: 'fulfilled', label: '期盼实现', icon: '✨', accent: '#22c55e', items: r.fulfilled.map(e => ({ content: e.content })) });
 if (r.disappointed.length) groups.push({ key: 'disappointed', label: '期盼落空', icon: '🍂', accent: '#94a3b8', items: r.disappointed.map(e => ({ content: e.content })) });
 if (r.faded.length) groups.push({ key: 'faded', label: '淡忘', icon: '🌫️', accent: '#cbd5e1', items: r.faded.map(e => ({ content: e.content })) });
 if (groups.length === 0) return null;
 return (
 <div
 className="absolute inset-0 z-[200] flex items-center justify-center p-4 animate-fade-in"
 style={{
 background: 'radial-gradient(ellipse at top, rgba(16,185,129,0.18), rgba(0,0,0,0.55))',
 backdropFilter: 'blur(10px)',
 WebkitBackdropFilter: 'blur(10px)',
 }}
 onClick={() => setLastDigestResult(null)}
 >
 <div
 className="w-full max-w-sm max-h-[85vh] overflow-hidden flex flex-col relative"
 style={{
 background: 'linear-gradient(160deg, rgba(255,255,255,0.98) 0%, rgba(240,253,250,0.96) 100%)',
 borderRadius: 28,
 border: '1px solid rgba(255,255,255,0.7)',
 boxShadow: '0 30px 80px -20px rgba(16,185,129,0.35), 0 10px 40px rgba(0,0,0,0.15), inset 0 1px 0 rgba(255,255,255,0.9)',
 }}
 onClick={(e) => e.stopPropagation()}
 >
 <div
 className="absolute top-0 left-0 right-0 h-1 pointer-events-none"
 style={{ background: 'linear-gradient(90deg, transparent, #10b981, #6ee7b7, #10b981, transparent)' }}
 />
 <div className="px-6 pt-7 pb-4 text-center">
 <div
 className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3"
 style={{
 background: 'linear-gradient(135deg, rgba(16,185,129,0.15), rgba(52,211,153,0.08))',
 boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.9), 0 4px 16px rgba(16,185,129,0.2)',
 }}
 >
 <span style={{ fontSize: 28 }}>🧠</span>
 </div>
 <div className="text-[11px] tracking-[0.2em] uppercase font-semibold" style={{ color: '#059669' }}>Cognitive Digest</div>
 <div className="text-[17px] font-bold mt-1" style={{ color: '#0f172a' }}>{char.name} 完成了一次认知消化</div>
 <div className="text-[11px] text-slate-400 mt-1">内心整理 · {groups.reduce((s, g) => s + g.items.length, 0)} 项变化</div>
 </div>

 <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-3 no-scrollbar">
 {groups.map(g => (
 <div
 key={g.key}
 className="rounded-2xl overflow-hidden"
 style={{
 background: 'rgba(255,255,255,0.7)',
 border: `1px solid ${g.accent}22`,
 boxShadow: `0 2px 8px ${g.accent}14, inset 0 1px 0 rgba(255,255,255,0.8)`,
 }}
 >
 <div
 className="px-4 py-2.5 flex items-center gap-2"
 style={{ background: `linear-gradient(90deg, ${g.accent}18, transparent)` }}
 >
 <span style={{ fontSize: 14 }}>{g.icon}</span>
 <span className="text-[12px] font-bold" style={{ color: g.accent }}>{g.label}</span>
 <span
 className="text-[10px] font-bold ml-auto px-1.5 py-0.5 rounded-full"
 style={{ background: `${g.accent}22`, color: g.accent }}
 >{g.items.length}</span>
 </div>
 <div className="px-4 py-2 space-y-1.5">
 {g.items.slice(0, 3).map((it, i) => (
 <div key={i} className="text-[12px] leading-relaxed text-slate-700 flex gap-2">
 <span className="shrink-0 mt-[7px] w-1 h-1 rounded-full" style={{ background: g.accent }} />
 <span className="flex-1">
 {it.sub && (
 <span
 className="text-[10px] font-semibold mr-1.5 px-1.5 py-0.5 rounded"
 style={{ background: `${g.accent}18`, color: g.accent }}
 >{it.sub}</span>
 )}
 <span>{it.content.length > 80 ? it.content.slice(0, 80) + '…' : it.content}</span>
 </span>
 </div>
 ))}
 {g.items.length > 3 && (
 <div className="text-[10px] text-slate-400 pl-3">还有 {g.items.length - 3} 条…</div>
 )}
 </div>
 </div>
 ))}
 </div>

 <div className="px-6 pb-6 pt-2">
 <button
 onClick={() => setLastDigestResult(null)}
 className="w-full py-3 text-white text-[13px] font-bold rounded-2xl active:scale-[0.98] transition-transform"
 style={{
 background: 'linear-gradient(135deg, #10b981, #059669)',
 boxShadow: '0 8px 24px -4px rgba(16,185,129,0.45), inset 0 1px 0 rgba(255,255,255,0.25)',
 }}
 >
 放入心里
 </button>
 </div>
 </div>
 </div>
 );
 })()}

 <div ref={scrollRef} className="flex-1 overflow-y-auto overflow-x-hidden pt-6 pb-6 no-scrollbar" style={{ backgroundImage: activeTheme.type === 'custom' && activeTheme.user.backgroundImage ? 'none' : undefined }}>
 {windowedFocusMsgId !== null && (
 <div className="sticky top-0 z-20 flex justify-center pb-2 pointer-events-none">
 <button onClick={handleBackToCurrent} className="pointer-events-auto px-4 py-2 bg-primary text-white rounded-full text-xs font-bold shadow-lg active:scale-95 transition-transform flex items-center gap-1.5">
 <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 13.5 12 21m0 0-7.5-7.5M12 21V3" /></svg>
 回到当前聊天
 </button>
 </div>
 )}

 {collapsedCount > 0 && windowedFocusMsgId === null && (
 <div className="flex justify-center mb-6">
 <button
 onClick={async () => {
 const nextVisibleCount = visibleCount + LOAD_BATCH_SIZE;
 visibleCountRef.current = nextVisibleCount;
 setVisibleCount(nextVisibleCount);
 await reloadMessages(nextVisibleCount);
 }}
 className="px-4 py-2 bg-white/50 backdrop-blur-sm rounded-full text-xs text-slate-500 shadow-sm border border-white hover:bg-white transition-colors"
 >
 加载历史消息 ({collapsedCount})
 </button>
 </div>
 )}

 {displayMessages.map((m, i) => {
 const prevMessage = i > 0 ? displayMessages[i - 1] : null;
 const nextMessage = i < displayMessages.length - 1 ? displayMessages[i + 1] : null;
 const messageGroupGapMs = 30 * 60 * 1000;
 const breaksWithPrevious =
 !prevMessage ||
 prevMessage.role !== m.role ||
 Math.abs(m.timestamp - prevMessage.timestamp) > messageGroupGapMs;
 const breaksWithNext =
 !nextMessage ||
 nextMessage.role !== m.role ||
 Math.abs(nextMessage.timestamp - m.timestamp) > messageGroupGapMs;
 const suppressEntranceAnimation = streamPreviewHandoverIdsRef.current.has(m.id);

 return (
 <div
 key={m.id || i}
 id={`chat-msg-${m.id}`}
 className={[
 flashMsgId === m.id ? 'ring-2 ring-yellow-300 bg-yellow-50/40 rounded-2xl mx-2' : '',
 animatingIds.has(m.id) && !suppressEntranceAnimation ? 'animate-fade-in' : '',
 'transition-all duration-300',
 ].filter(Boolean).join(' ')}
 onAnimationEnd={(e) => {
 if (e.target !== e.currentTarget) return;
 if (animatingIds.has(m.id)) setAnimatingIds(prev => {
 const next = new Set(prev);
 next.delete(m.id);
 return next;
 });
 }}
 >
 <MessageItem
 msg={m}
 offlineConfig={offlineCfg}
 offlineActive={offlineActiveById.get(m.id) || false}
 isFirstInGroup={breaksWithPrevious}
 isLastInGroup={breaksWithNext}
 activeTheme={activeTheme}
 charAvatar={char.avatar}
 charName={char.name}
 userAvatar={userProfile.perCharAvatars?.[char.id] || userProfile.avatar}
 moduleAlign={mergedFineTune.chatModuleAlign || 'center'}
 onLongPress={handleMessageLongPress}
 onStyleObsDecide={handleStyleObsDecide}
 onLetterReply={handleLetterReply}
 onFanwaiIdeaDecide={handleFanwaiIdeaDecide}
 onReply={handleQuickReply}
 onCoupleInviteAccept={handleCoupleInviteAccept}
 onCoupleInviteReject={handleCoupleInviteReject}
 onCoupleSpaceOpen={() => setSpaceOpen(true)}
 selectionMode={selectionMode}
 isSelected={selectedMsgIds.has(m.id)}
 onToggleSelect={toggleMessageSelection}
 isThinkingSelected={selectedThinkingMsgIds.has(m.id)}
 onToggleThinkingSelect={toggleThinkingSelection}
 translationEnabled={translationEnabled && m.type === 'text' && m.role === 'assistant'}
 isShowingTarget={showingTargetIds.has(m.id)}
 onTranslateToggle={handleTranslateToggle}
 voiceData={voiceDataMap[m.id]}
 voiceLoading={voiceLoading.has(m.id)}
 isVoicePlaying={playingMsgId === m.id}
 onPlayVoice={onPlayVoiceStable}
 avatarShape={osTheme.chatAvatarShape}
 avatarSize={osTheme.chatAvatarSize}
 avatarMode={osTheme.chatAvatarMode}
 bubbleVariant={osTheme.chatBubbleStyle}
 messageSpacing={osTheme.chatMessageSpacing}
 showTimestamp={osTheme.chatShowTimestamp}
 suppressEntranceAnimation={suppressEntranceAnimation}
 isPending={false}
 pendingIndicator={osTheme.chatPendingIndicator !== false}
 onMcdSendCart={handleMcdSendCart}
 onMcdCandidate={handleMcdCandidate}
 onResolveTransfer={handleResolveTransfer}
 onResolveLifeRecord={handleResolveLifeRecord}
 onOpenCollaborationFile={handleOpenCollaborationFile}
 thinkingChainOptions={thinkingChainOptions}
 />
 {m.role === 'assistant' && m.id === lastRerollableId && m.metadata?.versions?.versions?.length > 1 && !confirmedVersionAnchors.has(m.id) && (() => {
     const vbag = m.metadata.versions;
     const vcur = vbag.activeVersion ?? vbag.versions.length - 1;
     return (
         <div className="flex items-center justify-center gap-2.5 py-1.5 text-xs text-slate-500 select-none">
             <button onClick={() => handleSwitchVersion(m.id, -1)} disabled={vcur <= 0}
                 className="w-7 h-7 rounded-full border border-slate-200 bg-white flex items-center justify-center text-sm leading-none text-slate-500 shadow-sm hover:bg-slate-100 hover:text-slate-700 active:scale-90 transition-all disabled:opacity-30 disabled:hover:bg-white">‹</button>
             <span className="font-medium tracking-wide">版本 {vcur + 1}/{vbag.versions.length}{vbag.versions[vcur]?.note ? ` · ${vbag.versions[vcur].note.slice(0, 10)}…` : ''}</span>
             <button onClick={() => handleSwitchVersion(m.id, 1)} disabled={vcur >= vbag.versions.length - 1}
                 className="w-7 h-7 rounded-full border border-slate-200 bg-white flex items-center justify-center text-sm leading-none text-slate-500 shadow-sm hover:bg-slate-100 hover:text-slate-700 active:scale-90 transition-all disabled:opacity-30 disabled:hover:bg-white">›</button>
             <button onClick={() => confirmVersion(m.id)}
                 className="ml-1 px-3 h-7 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-200 font-bold shadow-sm hover:bg-emerald-500 hover:text-white transition-colors">✓ 用这版</button>
         </div>
     );
 })()}
 </div>
 );
 })}

 {instantSendingActive && !selectionMode && (
 <div className="flex justify-end px-3 -mt-1 -mb-4">
 <style>{`@keyframes chatPendingDot{0%,80%,100%{opacity:.35;transform:scale(.8)}40%{opacity:1;transform:scale(1)}}`}</style>
 <span className="inline-flex items-center gap-[3px] mr-12 select-none pointer-events-none" role="status" aria-label="发送准备中">
 <span className="w-1 h-1 rounded-full bg-slate-400" style={{ animation: 'chatPendingDot 1.2s ease-in-out infinite' }} />
 <span className="w-1 h-1 rounded-full bg-slate-400" style={{ animation: 'chatPendingDot 1.2s ease-in-out infinite', animationDelay: '0.2s' }} />
 <span className="w-1 h-1 rounded-full bg-slate-400" style={{ animation: 'chatPendingDot 1.2s ease-in-out infinite', animationDelay: '0.4s' }} />
 </span>
 </div>
 )}

 {instantToolStatus && !selectionMode && (
 <div className="flex items-end gap-3 px-3 mb-4 animate-fade-in">
 <img src={char.avatar} className={chatPendingAvatarClass} />
 <div className={`max-w-[78%] px-4 py-3 rounded-2xl shadow-sm border ${
 instantToolStatus.phase === 'failed'
 ? 'bg-rose-50 border-rose-100 text-rose-700'
 : 'bg-white/95 border-white/70 text-slate-600'
 }`}>
 <div className="flex items-center gap-2 text-xs font-semibold leading-relaxed">
 {instantToolStatus.phase === 'failed' ? (
 <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
 ) : instantToolStatus.phase === 'done' ? (
 <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
 ) : (
 <svg className="animate-spin h-3 w-3 shrink-0 text-indigo-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
 )}
 <span>{instantToolStatus.text}</span>
 </div>
 </div>
 </div>
 )}

 {streamingThinking && !selectionMode && (
 <div className="group flex items-end justify-start relative px-3 mb-1.5 animate-fade-in">
 <div className="relative max-w-[72%] min-w-0 ml-12">
 <ThinkingChainBlock
 chain={streamingThinking}
 styleId={thinkingChainOptions.styleId}
 customColors={thinkingChainOptions.customColors}
 onOpenSettings={thinkingChainOptions.onOpenSettings}
 />
 </div>
 </div>
 )}

 {streamingBubbles.length > 0 && !selectionMode && (
 <>
 {streamingBubbles.map((bubble, i) => (
 <div key={`stream-preview-${i}`} className="transition-all duration-300">
 <MessageItem
 msg={{
 id: -(i + 1),
 charId: char.id,
 role: 'assistant',
 type: 'text',
 content: bubble,
 timestamp: Date.now(),
 }}
 offlineConfig={offlineCfg}
 offlineActive={currentOfflineActive}
 isFirstInGroup={i === 0}
 isLastInGroup={i === streamingBubbles.length - 1}
 activeTheme={activeTheme}
 charAvatar={char.avatar}
 charName={char.name}
 userAvatar={userProfile.perCharAvatars?.[char.id] || userProfile.avatar}
 onLongPress={() => {}}
 onReply={() => {}}
 selectionMode={false}
 isSelected={false}
 onToggleSelect={() => {}}
 avatarShape={osTheme.chatAvatarShape}
 avatarSize={osTheme.chatAvatarSize}
 avatarMode={osTheme.chatAvatarMode}
 bubbleVariant={osTheme.chatBubbleStyle}
 messageSpacing={osTheme.chatMessageSpacing}
 showTimestamp={osTheme.chatShowTimestamp}
 thinkingChainOptions={thinkingChainOptions}
 />
 </div>
 ))}
 </>
 )}

 {(isTyping || recallStatus || searchStatus || diaryStatus || isProactiveComposing) && !selectionMode && (
 <div className="flex items-end gap-3 px-3 mb-6 animate-fade-in">
 <img src={char.avatar} className={chatPendingAvatarClass} />
 <div className="bg-white px-4 py-3 rounded-2xl shadow-sm">
 {isProactiveComposing && !isTyping && !recallStatus && !searchStatus && !diaryStatus ? (
 <div className="flex items-center gap-2 text-xs text-teal-600 font-medium">
 <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
 {char.name} 在给你写消息…
 </div>
 ) : searchStatus ? (
 <div className="flex items-center gap-2 text-xs text-emerald-500 font-medium">
 <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
 🔍 {searchStatus}
 </div>
 ) : recallStatus ? (
 <div className="flex items-center gap-2 text-xs text-indigo-500 font-medium">
 <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
 {recallStatus}
 </div>
 ) : diaryStatus ? (
 <div className="flex items-center gap-2 text-xs text-stone-600 font-medium">
 <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
 📖 {diaryStatus}
 </div>
 ) : (
 <div className="flex gap-1">
 <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce"></div>
 <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce delay-75"></div>
 <div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce delay-150"></div>
 </div>
 )}
 </div>
 </div>
 )}
 </div>

 <div className="relative z-40">
 {mcdActivated && (
 <div className="flex items-center justify-between px-4 py-1.5 bg-yellow-50 border-b border-yellow-200 text-xs">
 <div className="flex items-center gap-1.5 text-yellow-700 font-bold">
 <span className="inline-block w-1.5 h-1.5 rounded-full bg-yellow-500 animate-pulse" />
 🍔 麦请求进行中
 </div>
 <button
 onClick={() => handleSendText(MCD_DEACTIVATE_TRIGGER, 'text', { mcdDeactivate: true })}
 className="px-2.5 py-0.5 bg-yellow-200/80 text-yellow-800 rounded-full text-[11px] font-bold active:scale-95"
 >
 结束
 </button>
 </div>
 )}

 {luckinActivated && (
 <div className="flex items-center justify-between px-4 py-1.5 bg-[#0B1F3A]/5 border-b border-[#0B1F3A]/15 text-xs">
 <div className="flex items-center gap-1.5 text-[#0B1F3A] font-bold">
 <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#C6A15B] animate-pulse" />
 🦌 瑞一杯进行中
 {luckinChatRef.current?.cityName && <span className="font-normal text-[#0B1F3A]/60">· {luckinChatRef.current.cityName}</span>}
 </div>
 <div className="flex items-center gap-1.5">
 <button
 onClick={() => setShowLuckinHelp(true)}
 title="瑞一杯怎么用"
 className="w-5 h-5 flex items-center justify-center bg-[#0B1F3A]/10 text-[#0B1F3A] rounded-full text-[11px] font-bold active:scale-95"
 >
 ?
 </button>
 <button
 onClick={() => setShowLuckinLoc(true)}
 className="px-2.5 py-0.5 bg-[#0B1F3A]/10 text-[#0B1F3A] rounded-full text-[11px] font-bold active:scale-95"
 >
 📍 改定位
 </button>
 <button
 onClick={deactivateLuckin}
 className="px-2.5 py-0.5 bg-[#0B1F3A]/10 text-[#0B1F3A] rounded-full text-[11px] font-bold active:scale-95"
 >
 结束
 </button>
 </div>
 </div>
 )}

 {replyTarget && (
 <div className="flex items-center justify-between px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
 <div className="flex items-center gap-2 truncate">
 <span className="font-bold text-slate-700">正在回复:</span>
 <span className="truncate max-w-[200px]">{replyTarget.content.length > 10 ? replyTarget.content.slice(0, 10) + '...' : replyTarget.content}</span>
 </div>
 <button onClick={() => setReplyTarget(null)} className="p-1 text-slate-400 hover:text-slate-600">×</button>
 </div>
 )}

 {/* 系统分享面板：微博/小红书「分享→SullyOS」进来的文本，确认后走发送管线 */}
 {pendingShareText && (
 <div className="flex items-center justify-between px-4 py-2 bg-orange-50 border-b border-orange-100 text-xs text-orange-600">
 <div className="flex items-center gap-2 truncate">
 <span className="font-bold shrink-0">📩 收到分享:</span>
 <span className="truncate max-w-[220px]">{pendingShareText}</span>
 </div>
 <div className="flex items-center gap-1 shrink-0 ml-2">
 <button onClick={handleSendPendingShare} className="px-2.5 py-1 rounded-lg bg-orange-500 text-white font-bold active:scale-95 transition-transform">发给他</button>
 <button onClick={() => { clearPendingShare(); setPendingShareText(''); }} className="p-1 text-orange-300 hover:text-orange-500 font-bold">×</button>
 </div>
 </div>
 )}

  <ChatInputArea
  input={input} setInput={handleInputChange}
  showGroupSend={showGroupSend}
  onGroupSend={handleGroupSend}
  setShowGroupSend={setShowGroupSend}
  isTyping={isTyping} selectionMode={selectionMode}
  showPanel={showPanel} setShowPanel={setShowPanel}
  onSend={handleSendCallback}
  onDeleteSelected={handleBatchDelete}
  onForwardSelected={handleForwardSelected}
  onSaveConversationToCollection={handleSaveConversationToCollection}
  selectedCount={selectedMsgIds.size + Array.from(selectedThinkingMsgIds).filter(id => !selectedMsgIds.has(id)).length}
  emojis={filteredEmojis}
  allEmojis={emojis}
  customStickers={customStickers}
  characters={characters} activeCharacterId={activeCharacterId}
  onCharSelect={handleCharSelectCallback}
  unreadMessages={unreadMessages}
  customThemes={customThemes} onUpdateTheme={(id) => updateCharacter(char.id, { bubbleStyle: id })}
  onRemoveTheme={removeCustomTheme} activeThemeId={currentThemeId}
  onPanelAction={handlePanelAction}
  onImageSelect={handleImageSelect}
  onFileSelect={handleFileSelect}
 isSummarizing={isSummarizing}
 categories={visibleCategories}
 activeCategory={activeCategory}
 onReroll={handleReroll}
 onGhostSend={handleGhostSend}
 canReroll={canReroll}
 isProactiveActive={isProactiveActive}
 mcdConfigured={mcdConfiguredFlag}
 mcdActivated={mcdActivated}
 luckinConfigured={luckinConfiguredFlag}
 luckinActivated={luckinActivated}
 htmlModeEnabled={!!(char as any).htmlModeEnabled}
 showThinkingChain={!!(char as any).showThinkingChain}
 inputStyle={osTheme.chatInputStyle}
 sendButtonStyle={osTheme.chatSendButtonStyle}
 chromeStyle={osTheme.chatChromeStyle}
 acnh={acnh}
 offlineEnabled={isOfflineEnabled(char?.offlineConfig)}
 voiceConfig={apiConfig}
 onToggleVoice={toggleVoicePanel}
 onSendVoice={sendVoice}
 onSendNarration={(text) => {
     if (!text.trim() || !char) return;
     handleSendText(text, 'text', { offlineUserNarration: true });
     setInput('');
     try { localStorage.removeItem(draftKey); } catch {}
 }}
 />
 </div>

 {/* 情侣空间面板（手账风，P1） */}
 {spaceOpen && char && (
 <CoupleSpacePanel
 char={char}
 userName={userProfile.name || '我'}
 apiConfig={apiConfig}
 onClose={() => setSpaceOpen(false)}
 addToast={addToast}
 />
 )}

 {/* 悄悄话弹层（P0）：塞一张小纸条给 TA */}
 {whisperOpen && char && (
 <Modal isOpen={whisperOpen} onClose={() => setWhisperOpen(false)} title="悄悄话">
 <p className="text-[12px] text-slate-500 mb-3">写一张只有你们俩知道的小纸条。会落一张卡片进聊天，同时贴上空间的悄悄话墙。</p>
 <textarea
 value={whisperDraft}
 onChange={(e) => setWhisperDraft(e.target.value)}
 rows={4}
 placeholder="今天路过花店，想到你…"
 className="w-full px-3 py-2 rounded-xl border border-pink-200 bg-pink-50/40 text-[14px] outline-none focus:border-pink-400 resize-none"
 />
 <div className="mt-3 flex justify-end gap-2">
 <button onClick={() => setWhisperOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-[13px]">先不塞</button>
 <button onClick={() => void sendWhisper()} disabled={!whisperDraft.trim()}
 className="px-4 py-2 rounded-xl bg-pink-500 text-white text-[13px] font-medium disabled:opacity-40 active:scale-95 transition">塞给 TA 💗</button>
 </div>
 </Modal>
 )}

 {char && (
 <ProactiveSettingsModal
 isOpen={showProactiveModal}
 onClose={() => setShowProactiveModal(false)}
 char={char}
 isProactiveActive={isProactiveActive}
 onSave={(config) => {
 updateCharacter(char.id, { proactiveConfig: config });
 if (config.enabled) {
 startProactiveChat(config.intervalMinutes);
 addToast(`已启动主动消息，每 ${config.intervalMinutes >= 60 ? (config.intervalMinutes / 60) + ' 小时' : config.intervalMinutes + ' 分钟'}发送一次`, 'success');
 } else {
 stopProactiveChat();
 addToast('已关闭主动消息', 'info');
 }
 }}
 onStop={() => {
 stopProactiveChat();
 updateCharacter(char.id, { proactiveConfig: { ...char.proactiveConfig!, enabled: false } });
 addToast('已停止主动消息', 'info');
 }}
 />
 )}

            {char && (
                <Modal
                    isOpen={showMeetupPicker}
                    title="这场见面，谁去找谁？"
                    onClose={() => setShowMeetupPicker(false)}
                    footer={<div className="flex gap-2 w-full">
                        <button onClick={() => { setShowMeetupPicker(false); localStorage.setItem('date_peek_direction', 'user-to-char'); openDateWithChar(char.id); }} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95 transition-transform">你去找 ta</button>
                        <button onClick={() => { setShowMeetupPicker(false); localStorage.setItem('date_peek_direction', 'char-to-user'); openDateWithChar(char.id); }} className="flex-1 py-3 bg-primary text-white font-bold rounded-2xl shadow-lg active:scale-95 transition-transform">ta 来找你</button>
                    </div>}
                >
                    <p className="text-sm text-slate-500 text-center py-2 leading-relaxed">选择这次见面的开场方向：<br/><span className="text-xs text-slate-400">「你去找 ta」是你悄悄走近 ta；「ta 来找你」是 ta 主动来找你。</span></p>
                </Modal>
            )}

 {char && (
 <ThinkingChainSettingsModal
 isOpen={showThinkingChainModal}
 onClose={() => setShowThinkingChainModal(false)}
 value={{
 enabled: !!(char as any).showThinkingChain,
 styleId: ((char as any).thinkingChainStyle as any) || 'echo',
 customColors: {
 bg: (char as any).thinkingChainCustomColors?.bg || '#1f2937',
 accent: (char as any).thinkingChainCustomColors?.accent || '#fbbf24',
 text: (char as any).thinkingChainCustomColors?.text || '#f1f5f9',
 },
 customPrompt: (char as any).thinkingChainCustomPrompt || '',
 customCss: (char as any).thinkingChainCustomCss || '',
 }}
 onChange={(next) => {
 const patch: any = {};
 if (next.enabled !== undefined) patch.showThinkingChain = next.enabled;
 if (next.styleId !== undefined) patch.thinkingChainStyle = next.styleId;
 if (next.customColors !== undefined) patch.thinkingChainCustomColors = next.customColors;
 if (next.customPrompt !== undefined) patch.thinkingChainCustomPrompt = next.customPrompt;
 if (next.customCss !== undefined) patch.thinkingChainCustomCss = next.customCss;
 if (Object.keys(patch).length) updateCharacter(char.id, patch as any);
 }}
 />
 )}

 {char && (
 <OfflineSettingsModal
 isOpen={offlineSettingsOpen}
 onClose={() => setOfflineSettingsOpen(false)}
 value={offlineCfg}
 onChange={(next) => {
 // 开关交给统一入口（含分隔消息 + 开场旁白）；其余字段直接落库
 if ('enabled' in next) { void handleOfflineToggle(); return; }
 applyOfflineConfig(next);
 }}
 charName={char.name}
 userName={userProfile.name || '你'}
 />
 )}

 {char && (
 <HtmlCastModal
 isOpen={showHtmlCast}
 onClose={() => setShowHtmlCast(false)}
 char={char}
 apiConfig={apiConfig}
 onSent={() => {
 // 刷新聊天让刚发的卡片显示出来；再触发一次 AI 回复，让角色"看到"卡片后回应。
 reloadMessages(visibleCountRef.current);
 if (!isTyping) triggerAI(messages);
}}
/>
)}

{char && (
<SelfieCastModal
 isOpen={showSelfieCast}
 onClose={() => setShowSelfieCast(false)}
 char={char}
 apiConfig={apiConfig}
 onSent={() => {
// 刷新聊天让刚发的照片显示出来；不自动触发 AI 回复——TA 不一定马上回，留给用户主动 @ 或发送文字时再触发。
 reloadMessages(visibleCountRef.current);
}}
/>
)}

{/* 他查你：先选「被查岗 / 糊弄过去」，再选「生图 / 发照片」 */}
{char && checkinRequest && (
<Modal
 isOpen={!!checkinRequest}
 title={checkinRequest.stage === 'ask' ? '📷 他查岗啦' : '回应他'}
 onClose={() => setCheckinRequest(null)}
>
 <div className="space-y-4">
   <div className="text-center">
     <div className="text-sm text-slate-700 font-medium">{checkinRequest.line}</div>
     <div className="text-[11px] text-slate-400 mt-1">
       {checkinRequest.stage === 'ask'
         ? '要不要让他看到你现在的样子？'
         : '选一种方式回应他的查岗'}
     </div>
   </div>

   {checkinRequest.stage === 'ask' ? (
     <div className="flex flex-col gap-2.5">
       <button
         onClick={handleCheckinAccept}
         className="w-full py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white font-bold active:scale-95 transition-all"
       >
         让他看
       </button>
       <button
         onClick={handleCheckinBrushOff}
         className="w-full py-3 rounded-2xl bg-slate-100 text-slate-500 font-bold active:scale-95 transition-all"
       >
         糊弄过去
       </button>
     </div>
   ) : (
     <div className="flex flex-col gap-2.5">
       <button
         onClick={() => { setCheckinRequest(null); setShowSelfieCast(true); }}
         className="w-full py-3 rounded-2xl bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold active:scale-95 transition-all"
       >
         ✨ 生一张照片给他
       </button>
       <label className="w-full py-3 rounded-2xl bg-sky-50 text-sky-600 font-bold text-center cursor-pointer active:scale-95 transition-all">
         发一张相册里的照片
         <input
           type="file"
           accept="image/*"
           onChange={handleCheckinSendPhoto}
           className="hidden"
         />
       </label>
     </div>
   )}
 </div>
</Modal>
)}

{char && fineTuneOpen && (() => {
 const override = char.chatFineTune;
 const customized = override?.enabled === true;
 const effective = mergeChatFineTune(osTheme, override);
 return (
 <>
 <button
 onClick={() => setFineTunePanelOpen(v => !v)}
 className={`fixed right-3 z-[106] flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-all active:scale-90 ${fineTunePanelOpen ? 'bg-primary text-white ring-4 ring-primary/20' : 'bg-white/95 text-primary ring-1 ring-primary/30 backdrop-blur'}`}
 style={{ top: 'calc(var(--safe-top) + 35vh)' }}
 aria-label={fineTunePanelOpen ? '收起聊天装扮面板' : '展开聊天装扮面板'}
 >
 <FadersHorizontal className="h-6 w-6" weight="bold" />
 </button>

 {fineTunePanelOpen && (
 <div
 className="fixed left-1/2 z-[105] w-[94%] max-w-md -translate-x-1/2 overflow-y-auto rounded-3xl border border-white/60 bg-white/95 p-4 shadow-[0_12px_40px_rgba(15,23,42,0.22)] backdrop-blur-xl [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
 style={{ bottom: 'calc(84px + var(--safe-bottom))', maxHeight: '46vh' }}
 >
 <div className="mb-3 flex items-start justify-between gap-2">
 <div>
 <div className="text-[13px] font-bold text-slate-800">聊天装扮 · {char.name}</div>
 <div className="mt-0.5 text-[10px] text-slate-400">改动立刻生效在上方聊天里；点右侧圆气泡可收起面板看效果。</div>
 </div>
 <button
 onClick={() => { setFineTuneOpen(false); setFineTunePanelOpen(false); }}
 className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition-all active:scale-95"
 >
 完成
 </button>
 </div>

 <div className="mb-3 flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2.5">
 <div className="min-w-0 pr-3">
 <div className="text-[11px] font-bold text-slate-700">{customized ? '为 TA 单独定制中' : '跟随全局设置（默认）'}</div>
 <div className="mt-0.5 text-[10px] text-slate-400">
 {customized
 ? '只有你改过的项目覆盖全局，其余仍跟随「外观 → 聊天界面」。关掉开关回到跟随全局，定制内容保留。'
 : '当前用的是「外观 → 聊天界面」的全局设置。打开开关即可为这个角色单独定制。'}
 </div>
 </div>
 <button
 onClick={() => updateCharacter(char.id, { chatFineTune: { ...override, enabled: !customized } } as any)}
 className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${customized ? 'bg-primary' : 'bg-slate-300'}`}
 aria-pressed={customized}
 >
 <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${customized ? 'left-[22px]' : 'left-0.5'}`} />
 </button>
 </div>

 {customized && (
 <>
 <ChatFineTunePanel
 value={effective}
 onChange={(patch) => updateCharacter(char.id, { chatFineTune: { ...override, enabled: true, ...patch } } as any)}
 />
 <button
 onClick={() => { updateCharacter(char.id, { chatFineTune: undefined } as any); addToast('已清除该角色的聊天装扮，回到跟随全局', 'success'); }}
 className="mt-3 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] font-bold text-slate-500 transition-all hover:bg-slate-100 active:scale-[0.99]"
 >
 清除定制，回到跟随全局
 </button>
 </>
 )}

 <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
 只影响私聊界面，群聊不受影响。手写过「白框」自定义 CSS 的话不用担心：<b>自定义 CSS 优先级更高</b>，永远盖得过这里的设置。
 </p>
 </div>
 )}
 </>
 );
 })()}

 {char && modalType === 'chrome-css' && (
 <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/5" onClick={() => setModalType('none')}>
 <div
 className="w-full max-h-[68vh] overflow-y-auto rounded-t-3xl border-t border-white/60 bg-white/95 p-5 shadow-[0_-12px_40px_rgba(15,23,42,0.18)] backdrop-blur-xl [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
 style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
 onClick={(e) => e.stopPropagation()}
 >
 <div className="mb-2 flex items-start justify-between">
 <div>
 <div className="text-sm font-bold text-slate-800">白框自定义 · {char.name}</div>
 <div className="mt-0.5 text-[10px] text-slate-400">↑ 上方聊天界面即实时预览；仅对该角色生效，叠加在全局设置之上。</div>
 </div>
 <button onClick={() => setModalType('none')} className="px-2 text-xl leading-none text-slate-400 hover:text-slate-600">×</button>
 </div>
 <ChromeCssEditor value={char.chromeCustomCss || ''} onChange={(css) => updateCharacter(char.id, { chromeCustomCss: css } as any)} />
 </div>

 {createPortal(
 <>
 <style>{`#sully-safe-reset{position:fixed!important;top:calc(var(--safe-top) + 6px)!important;left:50%!important;transform:translateX(-50%)!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;display:flex!important;z-index:2147483647!important;}`}</style>
 <button
 id="sully-safe-reset"
 onClick={() => { updateCharacter(char.id, { chromeCustomCss: '' } as any); addToast('已还原该角色白框', 'success'); }}
 style={{
 position: 'fixed',
 top: 'calc(var(--safe-top) + 6px)',
 left: '50%',
 transform: 'translateX(-50%)',
 zIndex: 2147483647,
 display: 'flex',
 alignItems: 'center',
 gap: '4px',
 padding: '5px 12px',
 borderRadius: '999px',
 background: 'rgba(15,23,42,0.62)',
 color: '#fff',
 fontSize: '11px',
 fontWeight: 700,
 border: '1px solid rgba(255,255,255,0.3)',
 cursor: 'pointer',
 boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
 }}
 >
 ⟲ 还原此角色白框
 </button>
 </>,
 document.body,
 )}

 
 </div>
)}

 {char && modalType === 'chrome-sound' && (() => {
 const boundSound = parseWhiteboxSound(char.chromeCustomCss);
 const isBound = !!char.chatSoundBound || !!boundSound;
 const curSound: WhiteboxSound | null = isBound ? boundSound : (char.chatSound || null);

 const changeSound = (s: WhiteboxSound | null) => {
 if (isBound) {
 updateCharacter(char.id, { chromeCustomCss: upsertWhiteboxSound(char.chromeCustomCss || '', s), chatSound: undefined } as any);
 } else {
 updateCharacter(char.id, { chatSound: s || undefined } as any);
 }
 };

 const changeBound = (b: boolean) => {
 if (b) {
 updateCharacter(char.id, { chromeCustomCss: upsertWhiteboxSound(char.chromeCustomCss || '', curSound), chatSound: undefined, chatSoundBound: true } as any);
 } else {
 updateCharacter(char.id, { chromeCustomCss: stripWhiteboxSoundDirective(char.chromeCustomCss || ''), chatSound: curSound || undefined, chatSoundBound: false } as any);
 }
 };

 return (
 <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/5" onClick={() => setModalType('none')}>
 <div
 className="w-full max-h-[68vh] overflow-y-auto rounded-t-3xl border-t border-white/60 bg-white/95 p-5 shadow-[0_-12px_40px_rgba(15,23,42,0.18)] backdrop-blur-xl [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
 style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
 onClick={(e) => e.stopPropagation()}
 >
 <div className="mb-3 flex items-start justify-between">
 <div>
 <div className="text-sm font-bold text-slate-800">提示音 · {char.name}</div>
 <div className="mt-0.5 text-[10px] text-slate-400">ta 新发的消息成为最新一条时响一次。默认独立于白框，可选绑定一起分享。</div>
 </div>
 <button onClick={() => setModalType('none')} className="px-2 text-xl leading-none text-slate-400 hover:text-slate-600">×</button>
 </div>
 <WhiteboxSoundEditor
 sound={curSound}
 bound={isBound}
 onChangeSound={changeSound}
 onChangeBound={changeBound}
 hint={<>🔔 只在 <b>ta 新发的消息成为最新一条</b> 时响一次。这里是<b>该角色专属</b>；不设则用「外观 → 聊天界面」里的全局默认提示音。</>}
 />
 </div>
 </div>
 );
 })()}

 {memoryRepairOpen && char && (
 <MemoryRepairPortal
 initialTab={calibrationTab}
 canRevise={!isTyping}
 onPreview={previewCalibration}
 onAccept={applyCalibration}
 char={char}
 user={userProfile}
 apiConfig={apiConfig}
 embeddingConfig={memoryPalaceConfig.embedding}
 remoteVectorConfig={remoteVectorConfig}
 sinceTs={memoryRepairRound.sinceTs}
 userMessage={memoryRepairRound.userMessage}
 assistantReply={memoryRepairRound.assistantReply}
 onClose={() => {
 setMemoryRepairOpen(false);
 setShowPanel('none');
 }}
 />
 )}

 {collaborationOpen && char && (
     <React.Suspense fallback={<div className="absolute inset-0 z-[120] grid place-items-center bg-slate-50 text-xs text-slate-400">正在打开协同工作…</div>}>
         <CollaborationWindow
             open={collaborationOpen}
             character={char}
             user={userProfile}
             theme={activeTheme}
             backgroundUrl={char.chatBackground}
             chatApi={apiConfig}
             apiPresets={apiPresets}
             availableModels={availableModels}
             characters={characters}
             groups={groups}
             emojis={emojis}
             emojiCategories={categories}
             recentChatMessages={messages}
             realtimeConfig={realtimeConfig}
             chatCollaborationEnabled={!!char.chatCollaborationEnabled}
             onClose={() => setCollaborationOpen(false)}
             onSendToChat={handleCollaborationTransfer}
             onInstallArtifact={handleCollaborationInstall}
             onArchiveToMemory={handleCollaborationArchiveToMemory}
             onToggleChatCollaboration={enabled => updateCharacter(char.id, { chatCollaborationEnabled: enabled })}
             notify={handleCollaborationNotify}
         />
     </React.Suspense>
 )}

 <McdMiniApp
 open={mcdAppOpen}
 onClose={() => setMcdAppOpen(false)}
 char={char}
 userProfile={userProfile}
 messages={messages}
 isTyping={isTyping}
 onSendMessage={handleMcdMiniAppSend}
 onStateChange={handleMcdMiniAppStateChange}
 onConfirmOrder={handleMcdAppConfirm}
 />

 <LuckinMiniApp
 open={luckinAppOpen}
 onClose={() => setLuckinAppOpen(false)}
 char={char}
 userProfile={userProfile}
 messages={messages}
 isTyping={isTyping}
 onSendMessage={handleLuckinMiniAppSend}
 onStateChange={handleLuckinMiniAppStateChange}
 onConfirmOrder={handleLuckinAppConfirm}
 />

 <LuckinLocationModal
 open={showLuckinLoc}
 onClose={() => setShowLuckinLoc(false)}
 onPick={onLuckinLocationPick}
 />

 <LuckinHelpModal
 open={showLuckinHelp}
 onClose={() => setShowLuckinHelp(false)}
 />

 {tavernOpening && (
     <Modal
         isOpen={!!tavernOpening}
         title={`✦ 初登场 · ${tavernOpening.name || 'TA'}`}
         onClose={() => setTavernOpening(null)}
         footer={
             <div className="flex gap-2">
                 <button onClick={() => setTavernOpening(null)} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl">暂时不看</button>
                 <button onClick={() => {
                     if (activeCharacterId) { try { localStorage.removeItem(`sully_tavern_opening_${activeCharacterId}`); } catch {} }
                     setTavernOpening(null);
                 }} className="flex-1 py-3 text-white font-bold rounded-2xl bg-primary shadow-lg shadow-primary/30">看完了，记住这一幕</button>
             </div>
         }
     >
         <div className="space-y-2.5">
             <p className="text-[10px] leading-relaxed text-slate-400 bg-violet-50/70 border border-violet-100 rounded-2xl p-3">
                 这是从酒馆角色卡带进来的初登场原文（对话 / 动作 / 心理 / 环境原样保留，不做拆分改写）。它已经存入 TA 的「神经链接记忆」，聊天时 TA 会记得这一幕；这里只是完整给你看一遍。
             </p>
             <div className="max-h-[44vh] overflow-y-auto no-scrollbar bg-white border border-slate-100 rounded-2xl shadow-inner p-4 font-serif text-[14px] leading-loose text-slate-700 whitespace-pre-wrap">
                 {tavernOpening.text}
             </div>
             <p className="text-[10px] text-slate-400 leading-relaxed">
                 想从这段真正开场：直接把第一句台词发过去，TA 会顺着演下去。
             </p>
         </div>
     </Modal>
 )}

 <Modal isOpen={showForwardModal} title="转发聊天记录" onClose={() => setShowForwardModal(false)}>
 {(() => {
 const forwardCandidates = characters.filter(c => c.id !== activeCharacterId);
 const forwardChars = filterCharactersByGroup(forwardCandidates, characterGroups, forwardGroupId);
 const toggleTarget = (id: string) => setForwardTargetIds(prev => {
 const next = new Set(prev);
 if (next.has(id)) next.delete(id); else next.add(id);
 return next;
 });
 const allVisibleSelected = forwardChars.length > 0 && forwardChars.every(c => forwardTargetIds.has(c.id));
 const toggleAllVisible = () => setForwardTargetIds(prev => {
 const next = new Set(prev);
 if (allVisibleSelected) forwardChars.forEach(c => next.delete(c.id));
 else forwardChars.forEach(c => next.add(c.id));
 return next;
 });
 return (
 <div className="space-y-2">
 <div className="flex items-center justify-between gap-2">
 <p className="text-xs text-slate-400">已选 {selectedMsgIds.size} 条消息 · 将逐条以你的名义发出</p>
 <button onClick={toggleAllVisible} disabled={forwardChars.length === 0}
 className="text-[11px] font-bold text-primary px-2 py-1 rounded-lg bg-primary/5 active:scale-95 disabled:opacity-40">
 {allVisibleSelected ? '清空本组' : '全选本组'}
 </button>
 </div>
 <CharacterGroupFilterBar characters={forwardCandidates} groups={characterGroups} value={forwardGroupId} onChange={setForwardGroupId} className="mb-1 -mx-1 px-1" />
 <div className="space-y-1.5 max-h-56 overflow-y-auto no-scrollbar">
 {forwardChars.map(c => {
 const checked = forwardTargetIds.has(c.id);
 return (
 <button
 key={c.id}
 onClick={() => toggleTarget(c.id)}
 className={`w-full flex items-center gap-3 p-2.5 rounded-2xl active:scale-[0.98] transition-all border text-left ${checked ? 'border-primary bg-primary/5' : 'border-slate-100 bg-slate-50 hover:bg-slate-100'}`}
 >
 <img src={c.avatar} className="w-9 h-9 rounded-xl object-cover shrink-0" />
 <div className="flex-1 min-w-0 text-left">
 <div className="font-bold text-sm text-slate-700 truncate">{c.name}</div>
 <div className="text-[10px] text-slate-400 truncate">{c.description}</div>
 </div>
 <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${checked ? 'bg-primary border-primary' : 'border-slate-300 bg-white'}`}>
 {checked && <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" clipRule="evenodd" /></svg>}
 </span>
 </button>
 );
 })}
 {forwardChars.length === 0 && (
 <div className="text-center text-xs text-slate-400 py-8">{forwardCandidates.length === 0 ? '没有其他角色可以转发' : '该分组下没有角色'}</div>
 )}
 </div>
 <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
 <input type="checkbox" checked={forwardAutoReply} onChange={e => setForwardAutoReply(e.target.checked)} className="accent-primary" />
 <span className="text-[11px] text-slate-500">转发后让 TA 们依次回复</span>
 </label>
 <button
 onClick={() => handleForwardToCharacters(Array.from(forwardTargetIds))}
 disabled={forwardTargetIds.size === 0 || forwarding}
 className="w-full py-2.5 bg-primary text-white text-sm font-bold rounded-xl active:scale-[0.98] transition disabled:opacity-40">
 {forwarding ? '转发中…' : `转发给 ${forwardTargetIds.size} 个角色`}
 </button>
 </div>
 );
 })()}
 </Modal>

  {/* 聊天小互动：掷骰子 / 石头剪刀布（用户侧结果卡） */}
  <GameCardModal
      kind={gameCardKind}
      onClose={() => setGameCardKind(null)}
      onPost={postGameCard}
  />

  {/* 聊天记录管理：只读分页浏览 + TXT 导入导出 */}
  {recordManagerOpen && char && (
      <ChatRecordManager
          owner={{ id: char.id }}
          name={char.name}
          onClose={() => setRecordManagerOpen(false)}
          onImported={async () => {
              try { setMessages(await DB.getRecentMessagesByCharId(char.id, 200)); } catch { /* 刷新失败不影响导入结果 */ }
          }}
      />
  )}

  {/* 番外生成页（qs「拾光」，全屏独立页面）：生成后收藏进拾光 App */}
 {char && fanwaiOpen && (
     <FanwaiGeneratePage
         char={char}
         userProfile={userProfile}
         apiConfig={apiConfig}
         addToast={addToast}
         onClose={() => setFanwaiOpen(false)}
         onCollect={(story) => addFanwaiStory(story)}
     />
 )}

 {showFanwaiEntry && (
    <div
        className="fixed inset-0 z-[9999] flex items-center justify-center px-4"
        style={{ backgroundColor: 'rgba(22, 22, 24, 0.46)' }}
        onClick={() => {
            // 只收起面板，不清 activeFanwaiBook / activeTanxinSession /
            // 生成中状态 —— 后台生成继续跑，回来还能接着看（结果完成时有 toast）。
            setShowFanwaiEntry(false);
        }}
    >
        <div
            className={`relative overflow-hidden border border-stone-200 bg-[#fcfbf8] shadow-2xl ${
                fanwaiFullscreen
                    ? 'w-[100vw] h-[100vh] max-h-none rounded-none border-0'
                    : 'w-[min(92vw,420px)] max-h-[88vh] rounded-lg'
            }`}
            onClick={(e) => e.stopPropagation()}
        >

 <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-stone-200 bg-white/70">
    <div>
        <div className="text-sm font-medium text-stone-800">
            {fanwaiEntryTab === 'fanwai' ? '番外篇命题' : '谈心'}
        </div>
        <div className="text-[10px] tracking-[0.18em] text-stone-400 uppercase">
            {fanwaiEntryTab === 'fanwai' ? 'EXTRA STORY' : 'HEART TO HEART'}
        </div>
    </div>
    <div className="flex items-center gap-1">
        <button
            onClick={() => setFanwaiFullscreen((v) => !v)}
            className="h-7 w-7 rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition"
            title={fanwaiFullscreen ? '退出全屏' : '全屏（HTML 卡片更宽）'}
        >
            {fanwaiFullscreen ? '⧉' : '⛶'}
        </button>
        <button
            onClick={() => setShowFanwaiSettings(true)}
            className="h-7 w-7 rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition"
            title="高级设置（API / 前置提示词）"
        >
            ⚙
        </button>
        <button
            onClick={() => {
                // 只收起面板：后台生成继续，进度（阅读中的番外 / 谈心会话）保留
                setShowFanwaiEntry(false);
            }}
            className="h-7 w-7 rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition"
        >
            ×
        </button>
    </div>
</div>


  {fanwaiView === 'archives' ? (
  <div className={fanwaiFullscreen ? "px-5 pb-5 max-h-[calc(100vh-72px)] overflow-y-auto mx-auto w-full max-w-3xl" : "px-5 pb-5 max-h-[70vh] overflow-y-auto"}>
  <ArchivesView
  charId={char.id}
  subTab={archivesSubTab}
  onSetSubTab={setArchivesSubTab}
  refreshKey={archivesRefreshKey}
  onReadFanwai={handleReadFanwaiFromArchives}
  onReadTanxin={handleReadTanxinFromArchives}
  onForwardFanwai={handleForwardFanwaiToChat}
  onBack={handleBackToCreation}
  />
  </div>
  ) : (
  <div className="px-4 pt-3 pb-3">
  <div className="grid grid-cols-2 gap-1 rounded-md bg-stone-100 p-1">
  <button
  onClick={() => {
  setFanwaiEntryTab('fanwai');
  setActiveTanxinSession(null);
  }}
  className={`rounded px-3 py-2 text-sm transition ${
  fanwaiEntryTab === 'fanwai'
  ? 'bg-white text-stone-800 shadow-sm'
  : 'text-stone-500 hover:text-stone-700'
  }`}
  >
  写番外
  </button>
  <button
  onClick={() => {
  setFanwaiEntryTab('tanxin');
  setActiveFanwaiBook(null);
  }}
  className={`rounded px-3 py-2 text-sm transition ${
  fanwaiEntryTab === 'tanxin'
  ? 'bg-white text-stone-800 shadow-sm'
  : 'text-stone-500 hover:text-stone-700'
  }`}
  >
  谈心
  </button>
  </div>

  <div className={fanwaiFullscreen ? "px-5 pb-5 max-h-[calc(100vh-72px)] overflow-y-auto mx-auto w-full max-w-3xl" : "px-5 pb-5 max-h-[70vh] overflow-y-auto"}>
  {fanwaiEntryTab === 'fanwai' ? (
 <div>
 {activeFanwaiBook ? (
 <FanwaiReader
 book={activeFanwaiBook}
 loading={fanwaiLoading}
 mode="scroll"
 wide={fanwaiFullscreen}
 onClose={() => setActiveFanwaiBook(null)}
 onReroll={handleRerollFanwai}
 onContinue={handleContinueFanwai}
 onSwitchVersion={handleSwitchFanwaiVersion}
 onSwitchChapter={handleSwitchFanwaiChapter}
 onToggleFavorite={handleToggleFavorite}
 />
 ) : (
 <div className="space-y-3">
 <div
 className="relative p-4 rounded"
 style={{
 backgroundColor: '#ffffff',
 border: '1px solid #e7e5e4',
 boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.03)',
 }}
 >
 <textarea
 value={fanwaiInput}
 onChange={(e) => setFanwaiInput(e.target.value)}
 className="w-full h-20 bg-transparent text-stone-800 text-sm resize-none focus:outline-none placeholder:text-stone-400"
 placeholder={`写下一个梗，让 ta 为你写一篇故事...\n\n例如：雨夜误会、他听见你梦话、一封没寄出的信`}
 style={{ fontFamily: 'Georgia, serif' }}
 />
 </div>

<div className="space-y-3 rounded-md border border-stone-200 bg-white/70 p-3">
    <div>
        <div className="text-[11px] text-stone-500 mb-2">主文风</div>
        <div className="flex flex-wrap gap-2">
            {[
                ['restrained', '克制'],
                ['tender', '温柔'],
                ['sharp', '锋利'],
                ['daily', '日常'],
                ['calm', '冷静'],
                ['cinematic', '电影感'],
            ].map(([value, label]) => (
                <button
                    key={value}
                    onClick={() => setFanwaiStyleConfig((s) => ({ ...s, tone: value as any }))}
                    className={`px-2.5 py-1 text-xs rounded border transition ${
                        fanwaiStyleConfig.tone === value
                            ? 'border-stone-700 bg-stone-800 text-white'
                            : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'
                    }`}
                >
                    {label}
                </button>
            ))}
        </div>
    </div>

    <div>
        <div className="text-[11px] text-stone-500 mb-2">附加风味</div>
        <div className="flex flex-wrap gap-2">
            {[
                ['ellipsis', '留白'],
                ['dialogue-heavy', '对话偏多'],
                ['detail-heavy', '细节偏多'],
                ['old-object', '旧物感'],
                ['slow-burn', '慢节奏'],
                ['rainy-night', '雨夜感'],
            ].map(([value, label]) => {
                const checked = fanwaiStyleConfig.flavors.includes(value as any);
                return (
                    <button
                        key={value}
                        onClick={() => {
                            setFanwaiStyleConfig((s) => ({
                                ...s,
                                flavors: checked
                                    ? s.flavors.filter((x) => x !== value)
                                    : [...s.flavors, value as any],
                            }));
                        }}
                        className={`px-2.5 py-1 text-xs rounded border transition ${
                            checked
                                ? 'border-stone-400 bg-stone-50 text-stone-800'
                                : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'
                        }`}
                    >
                        {label}
                    </button>
                );
            })}
        </div>
    </div>

    <div className="border-t border-stone-100 pt-2.5">
     <div className="text-[11px] text-stone-400">
     自定义要求：右上角 ⚙ → 前置高权重提示词。
     </div>
     </div>

    {fanwaiStyleConfig.distilledLabel && (
        <div className="text-[11px] text-stone-500">
            已加载蒸馏文风：<span className="text-stone-700">{fanwaiStyleConfig.distilledLabel}</span>
        </div>
    )}
</div>

 <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
 <input
 type="checkbox"
 checked={fanwaiHtmlMode}
 onChange={(e) => setFanwaiHtmlMode(e.target.checked)}
 className="w-3.5 h-3.5 rounded border-stone-300 text-stone-600 focus:ring-stone-500"
 />
 HTML 番外
 <span className="text-[10px] text-stone-400">用手机聊天/论坛/朋友圈等卡片形式呈现（适合梗贴近"屏幕"时）</span>
 </label>

 <div className="flex gap-2 flex-wrap">
 <button
 onClick={handleOpenArchives}
 className="px-3 py-1.5 text-xs rounded border border-stone-200 text-stone-700 bg-white/50 hover:bg-stone-50 transition"
 >
 打开已有
 </button>

 <button
 onClick={() => setFanwaiInput(randomGag())}
 className="px-3 py-1.5 text-xs rounded border border-stone-200 text-stone-700 bg-white/50 hover:bg-stone-50 transition"
 >
 随机一个梗
 </button>

 <button
 disabled={!fanwaiInput.trim() || fanwaiLoading}
 onClick={handleGenerateFanwai}
 className={`px-3 py-1.5 text-xs rounded border transition ${
 fanwaiInput.trim() && !fanwaiLoading
 ? 'border-stone-200 text-stone-700 bg-white/50 hover:bg-stone-50'
 : 'border-stone-200 text-stone-500 bg-white/50 cursor-not-allowed opacity-80'
 }`}
 >
 {fanwaiLoading ? '执笔中...' : '开始书写'}
 </button>
 </div>
 </div>
 )}
 </div>
 ) : (
 <div
 className="rounded-lg p-4"
 style={{
 backgroundColor: '#fdfbf7',
 border: '1px solid #e7e5e4',
 }}
 >
 {activeTanxinSession ? (
 <div className="space-y-3">
 <div
 className={`${fanwaiFullscreen ? 'max-h-[55vh]' : 'max-h-56'} overflow-y-auto space-y-2 pr-1`}
 style={{ scrollbarWidth: 'thin', scrollbarColor: '#d4c4a8 transparent' }}
 >
 {activeTanxinSession.turns.map((turn, i) => (
 <div
 key={i}
 className={`text-sm p-3 rounded-lg ${
 turn.role === 'user'
 ? 'bg-stone-100/80 text-stone-800 ml-6'
 : 'bg-white text-stone-700 mr-6 shadow-sm border border-stone-100'
 }`}
 style={{ fontFamily: 'Georgia, serif' }}
 >
 {turn.text}
 </div>
 ))}
 {tanxinLoading && (
 <div className="text-sm p-3 rounded-lg bg-white text-stone-400 mr-6 shadow-sm border border-stone-100 animate-pulse">
 ta 在想...
 </div>
 )}
 </div>

 <div className="flex gap-2 pt-2 border-t border-stone-100">
 <input
 value={tanxinInput}
 onChange={(e) => setTanxinInput(e.target.value)}
 onKeyDown={(e) => {
 if (e.key === 'Enter' && !e.shiftKey && tanxinInput.trim() && !tanxinLoading) {
 e.preventDefault();
 handleAddTanxinUserMessage();
 }
 }}
 className="flex-1 px-3 py-2 rounded border border-stone-200 text-sm text-stone-800 bg-white/80 focus:outline-none focus:border-stone-400 placeholder:text-stone-400"
 placeholder="继续说..."
 />
 <button
 disabled={!tanxinInput.trim() || tanxinLoading}
 onClick={handleAddTanxinUserMessage}
 className={`px-4 py-2 text-sm rounded transition ${
 tanxinInput.trim() && !tanxinLoading
 ? 'bg-stone-500 text-white hover:bg-stone-600'
 : 'bg-stone-100 text-stone-400 cursor-not-allowed'
 }`}
 >
 说
 </button>
 <button
 disabled={tanxinLoading || !getTanxinPendingUserText(activeTanxinSession).trim()}
 onClick={handleTriggerTanxinReply}
 className={`px-4 py-2 text-sm rounded transition ${
 !tanxinLoading && getTanxinPendingUserText(activeTanxinSession).trim()
 ? 'bg-amber-600 text-white hover:bg-amber-700'
 : 'bg-stone-100 text-stone-400 cursor-not-allowed'
 }`}
 >
 {tanxinLoading ? '...' : '让TA回复'}
 </button>
 </div>

 <button
 onClick={() => {
 setActiveTanxinSession(null);
 setTanxinInput('');
 }}
 className="w-full py-1.5 text-[10px] text-stone-500/70 hover:text-stone-700 transition"
 >
 先到这里
 </button>
 </div>
 ) : (
 <div className="space-y-3">
 <textarea
 value={tanxinInput}
 onChange={(e) => setTanxinInput(e.target.value)}
 className="w-full h-28 p-3 rounded border border-stone-200 text-sm text-stone-800 bg-white/60 resize-none focus:outline-none focus:border-stone-400 placeholder:text-stone-400"
 placeholder={`有什么想认真说的话，写在这里...\n\n这里只有你们两个人。`}
 style={{ fontFamily: 'Georgia, serif' }}
 />
 <div className="flex gap-2">
 <button
 onClick={handleOpenArchives}
 className="flex-1 px-3 py-2 text-sm rounded border border-stone-200 text-stone-700 bg-white/50 hover:bg-stone-50 transition"
 >
 打开之前的
 </button>
 <button
 disabled={!tanxinInput.trim() || tanxinLoading}
 onClick={handleStartTanxin}
 className={`flex-1 px-3 py-2 text-sm rounded transition ${
 tanxinInput.trim() && !tanxinLoading
 ? 'bg-stone-500 text-white hover:bg-stone-600'
 : 'bg-stone-100 text-stone-400 cursor-not-allowed'
 }`}
 >
 {tanxinLoading ? '...' : '先记下'}
 </button>
 </div>
 </div>
 )}
 </div>
 )}
</div>
 </div>
 )}

 <div
 className="absolute bottom-0 left-0 right-0 h-2"
 style={{
 background: 'linear-gradient(to top, #e7e5e4, transparent)',
 borderTop: '1px solid #d4c4a8',
 }}
 />
 {showFanwaiSettings && (
 <FanwaiSettingsModal
 onClose={() => setShowFanwaiSettings(false)}
 toast={addToast}
 />
 )}
 {/* 来信：信封居中弹出 → 点开拆信 → 读信 / 回信（组件内部 portal 到 body） */}
 {pendingLetter && (
 <LetterEnvelope
 letter={pendingLetter}
 onClose={() => setPendingLetter(null)}
 onReply={(text) => handleLetterReply(pendingLetter, text)}
 />
 )}
 {/* 来信设置：重要日子来信开关 / 调性 / 立即写一封 */}
 {showLetterSettings && char && (
 <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/50 p-4" onClick={() => setShowLetterSettings(false)}>
 <div className="w-full max-w-sm rounded-2xl bg-[#faf6f1] p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
 <div className="flex items-center justify-between mb-3">
 <div className="text-base font-bold text-stone-800">✉️ 重要日子来信</div>
 <button type="button" onClick={() => setShowLetterSettings(false)} className="text-stone-400 hover:text-stone-700 text-lg leading-none">×</button>
 </div>
 <div className="flex justify-between items-center cursor-pointer py-2" onClick={handleToggleLetter}>
 <div className="min-w-0 pr-3">
 <div className="text-xs font-bold text-stone-600">开启来信</div>
 <p className="text-[10px] text-stone-400 mt-1 leading-relaxed">平安夜、圣诞、七夕、你的生日……到了这些日子，ta 会给你写一封信，信封会落在聊天里。</p>
 </div>
 <div className={`w-10 h-6 rounded-full p-1 transition-colors flex items-center shrink-0 ${char.letterConfig?.enabled ? 'bg-amber-500' : 'bg-stone-200'}`}>
 <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${char.letterConfig?.enabled ? 'translate-x-4' : ''}`}></div>
 </div>
 </div>
 {char.letterConfig?.enabled && (
 <>
 <div className="pt-3 border-t border-stone-200">
 <div className="text-xs font-bold text-stone-600">调性</div>
 <p className="text-[10px] text-stone-400 mt-1">决定这封信的语气，也决定信纸配色。</p>
 <div className="flex flex-wrap gap-1.5 mt-2">
 <button type="button" onClick={() => handleSetLetterTone('auto')}
 className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${(!char.letterConfig?.tone || char.letterConfig?.tone === 'auto') ? 'bg-stone-700 text-white' : 'bg-stone-100 text-stone-500'}`}>跟随节日</button>
 {LETTER_TONES.map(t => (
 <button type="button" key={t.id} title={t.hint} onClick={() => handleSetLetterTone(t.id)}
 className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${char.letterConfig?.tone === t.id ? 'bg-stone-700 text-white' : 'bg-stone-100 text-stone-500'}`}>{t.name}</button>
 ))}
 </div>
 </div>
 <div className="pt-3">
 <button type="button" onClick={handleComposeLetterNow} disabled={letterComposing}
 className="w-full py-3 bg-amber-50 text-amber-700 font-bold rounded-2xl border border-amber-200 active:scale-95 transition-transform disabled:opacity-60">
 {letterComposing ? '✍️ ta 正在写…' : '✉️ 让 ta 现在写一封'}
 </button>
 <p className="text-[10px] text-stone-400 mt-2 text-center">来信使用主 API 或番外 API 生成；信里可夹一张生图。</p>
 </div>
 </>
 )}
 </div>
 </div>
 )}
</div>
</div>
)}
</div>
);
};

export default Chat;
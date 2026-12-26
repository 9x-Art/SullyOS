
import { DB } from './db';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CharacterProfile, CharPlaylistSong } from '../types';
import { sanitizeForBubble } from './sanitize';
import { extractTransferCommands } from './transferFormat';
import { executeLifeDirectives } from './lifeRecords';
import { parsePublicityDirectives, applyPublicityDirectives } from './publicity';
import { parseStageDirectives, applyStageDirectives } from './relationArchive';
import { wallClockToTimestamp } from './timezone';
import { executeCollectionDirectives } from './collectionDirectives';
import { parseDiceTag, parseRpsTag, RPS_LABEL } from './gameCards';
import { switchPlace } from './placeState';
import { saveLetter } from './letterbox';
import { parseFanwaiIdeaTag, isFanwaiIdeaCoolingDown, markFanwaiIdeaFired, type FanwaiIdeaMeta } from './fanwaiIdea';
import { buildCharStyleObsList } from './stylePrefs';
import { getCoupleSpace, addWhisper, coupleInviteText, whisperText, buildInviteMeta, markInvitePending, respondToCoupleInvite, COUPLE_REINVITE_COOLDOWN_MS } from './coupleSpace';
import { CollaborationStore } from '../features/collaboration/store';
import {
    collaborationFileMessageMetadata,
    extractCollaborationFileDirectives,
    resolveCollaborationFileByTitle,
} from '../features/collaboration/chatLibrary';

export interface MusicActionSnapshot {
    songId: number;
    name: string;
    artists: string;
    album: string;
    albumPic: string;
    duration: number;
    fee: number;
}

/**
 * 把 user 的歌加到 char 的歌单时，char 可以指定目标：
 * - 不传 target → 默认放进第一个歌单（兼容老 [[MUSIC_ACTION:add]]）
 * - target.kind === 'existing' → 按标题模糊匹配现有歌单；匹配不到回落到第一个
 * - target.kind === 'new' → 现场新建一个歌单，把这首作为第一首
 *
 * 不论哪种，存入 char 歌单时都会打上 source: 'user' 标签，让 char 之后"听"
 * 这首歌时知道是从 user 那里收来的（prompt 注入会用到）。
 */
export type AddSongTarget =
    | { kind: 'existing'; title: string }
    | { kind: 'new'; title: string; description?: string };

export interface MusicActionHooks {
    /** 返回 user 此刻正在听的歌快照（chatParser 自己不去碰 MusicContext） */
    getListeningSnapshot: () => MusicActionSnapshot | null;
    /** 将 charId 加入"一起听"名单（chatParser 不维护状态，只通知） */
    joinListeningTogether: (charId: string) => void;
    /**
     * 把 song 加到 char 的歌单。
     * 返回 { playlistTitle, created } —— created=true 表示这次是新建了歌单。
     */
    addSongToCharPlaylist: (
        charId: string,
        song: CharPlaylistSong,
        target?: AddSongTarget,
    ) => Promise<{ playlistTitle: string; created: boolean } | null>;
}

// 转账的提取（规范标签 + 模型掉格式的系统日志形态）统一在 utils/transferFormat.ts:
// extractTransferCommands —— 与 worker classifier 共用一份源码。master 上曾有一版
// 独立实现 extractAssistantTransfers, 合并时其能力（全角括号【】/ 主语「我」/ credits
// 后缀）已并入 transferFormat, 测试见 utils/chatParser.transfer.test.ts。

export const ChatParser = {
    // Return cleaned content and perform side effects
    parseAndExecuteActions: async (
        aiContent: string,
        charId: string,
        charName: string,
        addToast: (msg: string, type: 'info'|'success'|'error') => void,
        musicHooks?: MusicActionHooks,
        /** 角色自定义时区；定时消息里的时间是角色照着自己的钟写的，要按这个还原成真实时刻。 */
        charTz?: string,
    ) => {
        let content = aiContent;

        // COLLAB_FILE — 普通聊天协同模式：角色可以把文件柜里已有的文件作为
        // 真实文件卡交给用户。聊天消息只存 metadata + assetId，原始 Blob 留在
        // CollaborationStore（sidecar 库），打开时按 assetId 取回。
        const fileDirectives = extractCollaborationFileDirectives(content);
        if (fileDirectives.requestedTitles.length > 0) {
            content = fileDirectives.visibleText;
            try {
                const chars = await DB.getAllCharacters();
                const collaborationEnabled = !!chars.find(char => char.id === charId)?.chatCollaborationEnabled;
                if (!collaborationEnabled) {
                    console.warn('[CollaborationFileCabinet] 忽略未开启协同能力时的文件标记:', { charId });
                } else {
                    const files = await CollaborationStore.listLibraryFiles(charId);
                    for (const requestedTitle of fileDirectives.requestedTitles) {
                        const file = resolveCollaborationFileByTitle(files, requestedTitle);
                        if (!file) {
                            addToast(`文件柜里找不到《${requestedTitle}》，已跳过发送`, 'error');
                            continue;
                        }
                        await DB.saveMessage({
                            charId,
                            role: 'assistant',
                            type: 'collaboration_file',
                            content: `[协同文件：${file.name}]`,
                            metadata: collaborationFileMessageMetadata(file),
                        } as any);
                    }
                }
            } catch (error) {
                console.warn('[CollaborationFileCabinet] 发送文件失败:', error);
                addToast('协同文件柜暂时读取失败', 'error');
            }
        }

        // POKE
        if (content.includes('[[ACTION:POKE]]')) {
            await DB.saveMessage({ charId, role: 'assistant', type: 'interaction', content: '[戳一戳]' });
            content = content.replace('[[ACTION:POKE]]', '').trim();
        }

        // DICE / RPS — 角色自己掷骰 / 出拳（[[DICE]]、[[DICE:4]]、[[RPS]]）。
        // 双方各自独立、不比胜负：每个标记落一张 assistant 结果卡，剥掉标记不进气泡。
        // RPS 手势一律本地随机；模型写死 [[RPS:石头]] 也只剥标记，结果以随机为准。
        // 与 [[ACTION:POKE]] 同族：本地 fetch 主聊天与 push（directive 重放）都会走到这里。
        const diceParsed = parseDiceTag(content);
        content = diceParsed.cleaned;
        for (const value of diceParsed.rolls) {
            await DB.saveMessage({
                charId,
                role: 'assistant',
                type: 'dice_card',
                content: `🎲 掷出了 ${value} 点`,
                metadata: { diceCard: { value, sides: 6 } },
            } as any);
        }
        const rpsParsed = parseRpsTag(content);
        content = rpsParsed.cleaned;
        for (const choice of rpsParsed.choices) {
            await DB.saveMessage({
                charId,
                role: 'assistant',
                type: 'rps_card',
                content: `✊ 出了${RPS_LABEL[choice]}`,
                metadata: { rpsCard: { choice } },
            } as any);
        }

        // PLACE — 角色自己报备换地方（[[PLACE:地点名]]）。
        // 清单里有就切过去；没有就自动新建一条（用户选的「双轨」策略）。
        // 手点 tab 的优先级更高：用户随时能覆盖角色报备。
        // 一条消息里最多处理 1 个（切换位置本身是强状态变化，多了容易乱）。
        const placeMatch = content.match(/\[\[PLACE:\s*([^\]]*?)\s*\]\]/i);
        if (placeMatch) {
            content = content.replace(/\[\[PLACE:\s*[^\]]*?\s*\]\]/gi, '').trim();
            const name = (placeMatch[1] || '').trim();
            if (name) {
                try {
                    const charRecord = await DB.getCharacter(charId);
                    if (charRecord) {
                        const switched = switchPlace(charRecord, name);
                        if (switched) {
                            await DB.saveCharacter({
                                ...charRecord,
                                places: switched.places,
                                currentPlaceId: switched.currentPlaceId,
                                lastPlaceId: switched.lastPlaceId,
                                placeChangedAt: switched.placeChangedAt,
                            });
                            await DB.saveMessage({
                                charId,
                                role: 'assistant',
                                type: 'place_card',
                                content: `📍 去了「${switched.place.name}」`,
                                metadata: {
                                    placeCard: {
                                        name: switched.place.name,
                                        from: switched.from?.name,
                                        created: switched.created,
                                    },
                                },
                            } as any);
                            // OSContext 只在启动读 DB，内存里 char 还是旧地点 → 下一轮 prompt 会拿到旧值。
                            // 发事件让全局状态从 DB 重读该角色的地点字段（同 emotion-updated 的套路）。
                            try {
                                window.dispatchEvent(new CustomEvent('place-updated', { detail: { charId } }));
                            } catch { /* 非浏览器环境静默 */ }
                            console.log(`【地点】${charName} 报备去了「${switched.place.name}」${switched.from ? `（从「${switched.from.name}」）` : ''}`);
                        }
                    }
                } catch (e) {
                    console.error('【地点】报备落库失败:', e);
                }
            }
        }

        // WRITE_LETTER — 角色在消息里自主选择写信给用户（[[WRITE_LETTER: 信的完整内容]]）。
        // 这是通用消息内动作：本地 fetch 主聊天 + push 路径（directive 重放）都会走到这里。
        // 检测到就把信存进信箱，落一条系统提示告知用户，并剥掉标签（不进普通气泡）。
        const writeLetterMatch = content.match(/\[\[WRITE_LETTER:\s*([\s\S]*?)\]\]/);
        if (writeLetterMatch) {
            const letterBody = writeLetterMatch[1].trim();
            if (letterBody) {
                try {
                    saveLetter(charId, letterBody, '主动想写给你', 'positive', 'proactive');
                    console.log(`【信箱】${charName} 主动给用户写了一封信`);
                    await DB.saveMessage({
                        charId,
                        role: 'assistant',
                        type: 'interaction',
                        content: `✉️ ${charName} 给你写了一封信，收在信箱里啦`,
                    });
                    window.dispatchEvent(new CustomEvent('proactive-letter-sent', {
                        detail: { charId, charName, body: '给你写了一封信，收在信箱里啦' }
                    }));
                } catch (e) {
                    console.error('【信箱】写信落库失败:', e);
                }
            }
            content = content.replace(/\[\[WRITE_LETTER:\s*[\s\S]*?\]\]/g, '').trim();
        }

        // FANWAI_IDEA — char 主动冒出「想写番外」的灵感（[[FANWAI_IDEA:type|独白]]）。
        // type: take=取材型（从共同记忆取材）/ fantasy=脑洞型（架空世界自由虚构）。
        // 只落一张灵感卡等用户表态（让 TA 写 / 先不了），生成由 Chat.tsx 的表态回调驱动。
        // 与 WRITE_LETTER 同族：本地 fetch 与 push（directive 重放）路径都会走到这里。
        // 频率控制：per-char 冷却期内的灵感静默剥掉（prompt 的「克制」是软约束，这里加硬闸）。
        const fanwaiIdea = parseFanwaiIdeaTag(content);
        if (fanwaiIdea) {
            content = fanwaiIdea.cleaned;
            if (isFanwaiIdeaCoolingDown(charId)) {
                console.log(`【番外灵感】${charName} 处于灵感冷却期，这次灵感被静默收下`);
            } else {
                try {
                    await DB.saveMessage({
                        charId,
                        role: 'assistant',
                        type: 'fanwai_idea',
                        content: fanwaiIdea.monologue,
                        metadata: {
                            fanwaiIdea: {
                                type: fanwaiIdea.type,
                                monologue: fanwaiIdea.monologue,
                                status: 'pending',
                            } satisfies FanwaiIdeaMeta,
                        },
                    });
                    markFanwaiIdeaFired(charId);
                    console.log(`【番外灵感】${charName} 有了${fanwaiIdea.type === 'fantasy' ? '脑洞' : '取材'}型写作灵感`);
                } catch (e) {
                    console.error('【番外灵感】灵感卡落库失败:', e);
                }
            }
        }

        // STYLE_OBS — char 主动观察记录表达偏好（[[STYLE_OBS: 比起的句式|更喜欢的表达]]，P3 2026-11-08）。
        // char 觉察到「TA 听到某种说法会更开心」时顺手记一条：进角色级待确认清单（不进全局），
        // 落一张反馈卡等用户「记住 / 忽略」，记住后才注入该角色的 prompt。标签剥掉不进气泡。
        const styleObsMatches = [...content.matchAll(/\[\[STYLE_OBS:\s*([\s\S]*?)\|([\s\S]*?)\]\]/g)];
        if (styleObsMatches.length > 0) {
            content = content.replace(/\[\[STYLE_OBS:\s*[\s\S]*?\|[\s\S]*?\]\]/g, '').trim();
            try {
                const charRecord = await DB.getCharacter(charId);
                if (charRecord) {
                    let latestObs: { id: string; avoid: string; prefer: string } | null = null;
                    for (const m of styleObsMatches) {
                        const nextList = buildCharStyleObsList(charRecord, m[1], m[2]);
                        charRecord.styleObserved = nextList;
                        latestObs = { id: nextList[0]?.id || '', avoid: m[1].trim(), prefer: m[2].trim() };
                    }
                    await DB.saveCharacter(charRecord);
                    if (latestObs && latestObs.id) {
                        await DB.saveMessage({
                            charId,
                            role: 'assistant',
                            type: 'style_obs',
                            content: `${charName} 观察到：比起「${latestObs.avoid}」，你听到「${latestObs.prefer}」好像会更开心`,
                            metadata: { styleObs: { id: latestObs.id, avoid: latestObs.avoid, prefer: latestObs.prefer, status: 'pending' } },
                        });
                    }
                }
            } catch (e) {
                console.error('【表达偏好】char 观察记录入库失败:', e);
            }
        }

        // COUPLE_ACCEPT / COUPLE_REJECT — 角色直接回应一份待处理邀请。
        // 旧行为：没有表态动作，角色收到用户的邀请后只能按 COUPLE_INVITE 再发一张卡回来，
        // 变成「对方再发一张卡给我让我选」。这里把表态收口成结构化动作 + 结果卡。
        const coupleDecision: 'accepted' | 'rejected' | null = /\[\[ACTION:COUPLE_ACCEPT\]\]/.test(content)
            ? 'accepted'
            : /\[\[ACTION:COUPLE_REJECT\]\]/.test(content) ? 'rejected' : null;
        if (coupleDecision) {
            content = content
                .replace(/\[\[ACTION:COUPLE_ACCEPT\]\]/g, '')
                .replace(/\[\[ACTION:COUPLE_REJECT\]\]/g, '')
                .trim();
            try {
                const uName = (await DB.getUserProfile().catch(() => null))?.name || '你';
                const r = await respondToCoupleInvite({
                    charId, charName, userName: uName,
                    decision: coupleDecision, by: 'char',
                });
                if (r.ok) {
                    addToast(coupleDecision === 'accepted' ? `${charName} 收下了邀请` : `${charName} 婉拒了这次邀请`, 'info');
                } else {
                    console.warn('【情侣空间】没有找到待回应的邀请，表态被忽略', r.reason);
                }
            } catch (e) {
                console.error('【情侣空间】TA 表态失败:', e);
            }
        }

        // COUPLE_INVITE — 角色主动发情侣空间邀请卡（[[ACTION:COUPLE_INVITE]]）。
        // 空间已建立 / 已有一份待回应邀请 / 刚被婉拒的冷却期内，一律静默剥掉，不再发卡。
        if (content.includes('[[ACTION:COUPLE_INVITE]]')) {
            content = content.replace(/\[\[ACTION:COUPLE_INVITE\]\]/g, '').trim();
            try {
                const space = await getCoupleSpace(charId);
                const cooledDown = !!space.lastDeclinedAt && Date.now() - space.lastDeclinedAt < COUPLE_REINVITE_COOLDOWN_MS;
                if (!space.established && !space.pendingInvite && !cooledDown) {
                    const savedId = await DB.saveMessage({
                        charId,
                        role: 'assistant',
                        type: 'couple_space_invite',
                        content: coupleInviteText(charName, '你'),
                        metadata: buildInviteMeta('char', charName),
                    } as any);
                    await markInvitePending(charId, savedId, 'char', charName);
                    addToast(`${charName} 想和你建立情侣空间，去看看吧`, 'info');
                }
            } catch (e) {
                console.error('【情侣空间】TA 发邀请失败:', e);
            }
        }

        // WHISPER — 角色塞悄悄话（[[ACTION:WHISPER: 想说的话]]）。
        // 落一张 from='char' 的 couple_whisper 卡 + 写进空间悄悄话墙（同源）。
        const whisperMatch = content.match(/\[\[ACTION:WHISPER:\s*([\s\S]*?)\]\]/);
        if (whisperMatch) {
            const whisperBody = whisperMatch[1].trim();
            content = content.replace(/\[\[ACTION:WHISPER:\s*[\s\S]*?\]\]/g, '').trim();
            if (whisperBody) {
                try {
                    const savedId = await DB.saveMessage({
                        charId,
                        role: 'assistant',
                        type: 'couple_whisper',
                        content: whisperText(charName, whisperBody),
                        metadata: { whisper: { from: 'char', text: whisperBody, createdAt: Date.now() } },
                    } as any);
                    await addWhisper(charId, whisperBody, 'char', savedId);
                    addToast(`${charName} 塞给你一张小纸条`, 'info');
                } catch (e) {
                    console.error('【悄悄话】TA 塞纸条失败:', e);
                }
            }
        }

        // TRANSFER_ACCEPT / TRANSFER_RETURN — char 收下 / 退回 user 最近一笔待处理的转账。
        // 找最近一条 user 发出、还没被收/退、且不是回执卡本身的转账，标记状态并补一张回执小卡。
        //
        // 找不到待处理转账时**不落回执**：老实现会照样落一张，渲染成「xx已收款」
        // (MessageItem.tsx TransferCard)，等于角色能凭空声明自己收了一笔用户从没发过的钱。
        // 老注释写的「至少 user 能看到反馈」意图是防静默失败，但代价是假账——角色那句话
        // 照常显示，用户看到的最多是句废话，比看到一笔不存在的收款好。
        const resolveUserTransfer = async (action: 'accepted' | 'returned') => {
            let amount: string | number | undefined;
            let refId: number | undefined;
            try {
                const all = await DB.getMessagesByCharId(charId, true);
                const pending = [...all].reverse().find(
                    x => x.type === 'transfer' && x.role === 'user' && !x.metadata?.receipt
                        && (!x.metadata?.status || x.metadata.status === 'pending'),
                );
                if (pending) {
                    amount = pending.metadata?.amount;
                    refId = pending.id;
                    await DB.updateMessageMetadata(pending.id, (prev) => ({ ...(prev || {}), status: action, resolvedAt: Date.now() }));
                }
            } catch (e) {
                console.warn('[Transfer] 查待处理转账失败，跳过回执:', e);
                return;
            }
            if (refId === undefined) {
                console.warn(`[Transfer] 角色想${action === 'accepted' ? '收下' : '退回'}转账，但没有待处理的用户转账，已忽略`);
                return;
            }
            await DB.saveMessage({
                charId, role: 'assistant', type: 'transfer',
                content: action === 'accepted' ? '[已收款]' : '[已退回]',
                metadata: { receipt: action, amount, ref: refId },
            });
        };

        // TRANSFER — 规范标签 + 模仿历史日志的口语形态一起解析，见 utils/transferFormat.ts。
        // 按出现顺序执行，保住角色「先转账再说谢谢」这类语序意图。
        const { text: transferCleanedText, events: transferEvents, consumed: transferConsumed } = extractTransferCommands(content);
        if (transferConsumed > 0) content = transferCleanedText;
        for (const ev of transferEvents) {
            if (ev.kind === 'send') {
                // role 固定 'assistant' —— 方向不由文本决定，文本里的方向信息只在
                // transferFormat 里做过校验（伪造的已被丢弃）。
                await DB.saveMessage({ charId, role: 'assistant', type: 'transfer', content: '[转账]', metadata: { amount: ev.amount, status: 'pending' } });
            } else {
                await resolveUserTransfer(ev.kind === 'accept' ? 'accepted' : 'returned');
            }
        }

        // MUSIC_ACTION — char 对 user 正在听的歌表态（只处理第一次出现，每条消息最多一次插卡）
        // 支持的格式（后两种是为了让 char 自己挑歌单 / 新建歌单）：
        //   [[MUSIC_ACTION:join]]
        //   [[MUSIC_ACTION:add]]                              → 默认放第一个歌单
        //   [[MUSIC_ACTION:add|歌单标题]]                      → 放进现有歌单（标题匹配）
        //   [[MUSIC_ACTION:add_new|新歌单标题|可选描述]]        → 新建歌单
        //   [[MUSIC_ACTION:join_and_add(|...)]]              → 同 add 一套
        //   [[MUSIC_ACTION:join_and_add_new|新歌单标题|描述]]  → 同 add_new
        // 用 | 分隔参数，避免和 : 冲突（标题里很容易出现 :)
        const MUSIC_TAG_RE = /\[\[MUSIC_ACTION:(join|add|add_new|join_and_add|join_and_add_new)(?:\|([^\]]*))?\]\]/;
        const MUSIC_TAG_GLOBAL_RE = /\[\[MUSIC_ACTION:(?:join|add|add_new|join_and_add|join_and_add_new)(?:\|[^\]]*)?\]\]/g;
        const musicMatch = content.match(MUSIC_TAG_RE);
        if (musicMatch && musicHooks) {
            const verb = musicMatch[1] as 'join' | 'add' | 'add_new' | 'join_and_add' | 'join_and_add_new';
            const argsRaw = (musicMatch[2] || '').trim();
            const args = argsRaw ? argsRaw.split('|').map(s => s.trim()).filter(Boolean) : [];
            // 卡片元数据里只用 join / add / join_and_add 三种意图，把 _new 折叠回 add 系
            const intent: 'join' | 'add' | 'join_and_add' =
                verb === 'join' ? 'join'
                : (verb === 'add' || verb === 'add_new') ? 'add'
                : 'join_and_add';
            const wantsJoin = verb === 'join' || verb === 'join_and_add' || verb === 'join_and_add_new';
            const wantsAdd = verb !== 'join';

            let target: AddSongTarget | undefined;
            if (wantsAdd) {
                if (verb === 'add_new' || verb === 'join_and_add_new') {
                    // 至少要有标题；没标题就退化成默认 add
                    if (args[0]) target = { kind: 'new', title: args[0], description: args[1] };
                } else if (args[0]) {
                    target = { kind: 'existing', title: args[0] };
                }
            }

            const snap = musicHooks.getListeningSnapshot();
            if (snap) {
                let addedToPlaylistTitle: string | undefined;
                let playlistCreated = false;
                if (wantsJoin) {
                    musicHooks.joinListeningTogether(charId);
                }
                if (wantsAdd) {
                    try {
                        const playlistSong: CharPlaylistSong = {
                            id: snap.songId,
                            name: snap.name,
                            artists: snap.artists,
                            album: snap.album,
                            albumPic: snap.albumPic,
                            duration: snap.duration,
                            fee: snap.fee,
                            source: 'user',
                            addedAt: Date.now(),
                        };
                        const added = await musicHooks.addSongToCharPlaylist(charId, playlistSong, target);
                        if (added) {
                            addedToPlaylistTitle = added.playlistTitle;
                            playlistCreated = added.created;
                        }
                    } catch { /* 忽略 */ }
                }
                await DB.saveMessage({
                    charId,
                    role: 'assistant',
                    type: 'music_card',
                    content: '[音乐卡片]',
                    metadata: {
                        intent,
                        song: snap,
                        addedToPlaylistTitle,
                        playlistCreated,
                    },
                });
                const playlistSuffix = addedToPlaylistTitle
                    ? (playlistCreated ? `（新建《${addedToPlaylistTitle}》）` : `《${addedToPlaylistTitle}》`)
                    : '';
                addToast(
                    intent === 'join' ? `${charName} 和你一起听` :
                    intent === 'add' ? `${charName} 把这首加到了${playlistSuffix || '自己歌单'}` :
                    `${charName} 和你一起听，也加到了${playlistSuffix || '歌单'}`,
                    'info'
                );
            }
            content = content.replace(musicMatch[0], '').trim();
            // 同类 tag 全清，防止 LLM 一条消息里插多次
            content = content.replace(MUSIC_TAG_GLOBAL_RE, '').trim();
        } else if (musicMatch) {
            // 没有 hooks（无音乐上下文）— 静默丢弃
            content = content.replace(MUSIC_TAG_GLOBAL_RE, '').trim();
        }

        // NEWS_CARD — char 主动把某条热点当作新闻卡片分享（来源 + 标题）
        //   [[NEWS_CARD: 来源|标题]]    （来源可省略 → [[NEWS_CARD: 标题]]）
        const NEWS_CARD_RE = /\[\[NEWS_CARD:\s*([^\]]*?)\s*\]\]/;
        const NEWS_CARD_GLOBAL_RE = /\[\[NEWS_CARD:[^\]]*\]\]/g;
        const newsCardMatch = content.match(NEWS_CARD_RE);
        if (newsCardMatch) {
            const raw = (newsCardMatch[1] || '').trim();
            if (raw) {
                const segs = raw.split('|').map(s => s.trim());
                let source = '';
                let title = raw;
                if (segs.length >= 2) {
                    source = segs[0];
                    title = segs.slice(1).join('|').trim();
                }
                // char 不知道链接，尝试从最近一次热点快照里按标题补 url / 来源 / 简介
                let url: string | undefined;
                let desc: string | undefined;
                try {
                    const snap = await DB.getLatestHotNewsSnapshot();
                    const hit = snap?.items?.find(it => it.title === title)
                        || snap?.items?.find(it => !!title && (it.title.includes(title) || title.includes(it.title)));
                    if (hit) {
                        url = hit.url;
                        desc = hit.desc;
                        if (!source && hit.source) source = hit.source;
                    }
                } catch { /* 补不到就算了 */ }
                if (title) {
                    await DB.saveMessage({
                        charId,
                        role: 'assistant',
                        type: 'news_card',
                        content: `[你分享了一个热点：「${title}」${source ? `（来源：${source}）` : ''}${desc ? `——${desc}` : ''}]`,
                        metadata: { source, title, url, desc },
                    });
                    addToast(`${charName} 分享了一条热点`, 'info');
                }
            }
            content = content.replace(NEWS_CARD_GLOBAL_RE, '').trim();
        }

        // ADD_EVENT
        const eventMatch = content.match(/\[\[ACTION:ADD_EVENT\s*\|\s*(.*?)\s*\|\s*(.*?)\]\]/);
        if (eventMatch) {
            const title = eventMatch[1].trim();
            const date = eventMatch[2].trim();
            if (title && date) {
                const anni: any = { id: `anni-${Date.now()}`, title: title, date: date, charId };
                await DB.saveAnniversary(anni);
                addToast(`${charName} 添加了新日程: ${title}`, 'success');
                await DB.saveMessage({ charId, role: 'system', type: 'text', content: `[系统: ${charName} 新增了日程 "${title}" (${date})]` });
            }
            content = content.replace(eventMatch[0], '').trim();
        }

        // SCHEDULE
        const scheduleRegex = /\[schedule_message \| (.*?) \| fixed \| (.*?)\]/g;
        let match;
        while ((match = scheduleRegex.exec(content)) !== null) {
            const timeStr = match[1].trim();
            const msgContent = match[2].trim();
            // 角色照着自己那边的钟写时间，按设备时区解释会整体偏一个时差：
            // 纽约角色在自己上午说「今晚 21:00 找你」，设备在中国就会算成已经过期。
            const dueTime = wallClockToTimestamp(timeStr, charTz);
            if (!isNaN(dueTime) && dueTime > Date.now()) {
                await DB.saveScheduledMessage({ id: `sched-${Date.now()}-${Math.random()}`, charId, content: msgContent, dueAt: dueTime, createdAt: Date.now() });
                try {
                    const hasPerm = await LocalNotifications.checkPermissions();
                    if (hasPerm.display === 'granted') {
                        await LocalNotifications.schedule({ notifications: [{ title: charName, body: msgContent, id: Math.floor(Math.random() * 100000), schedule: { at: new Date(dueTime) }, smallIcon: 'ic_stat_icon_config_sample' }] });
                    }
                } catch (e) { console.log("Notification schedule skipped (web mode)"); }
                addToast(`${charName} 似乎打算一会儿找你...`, 'info');
            }
        }
        content = content.replace(scheduleRegex, '').trim();

        // LIFE — 生活记录代记（生理期/药盒/记账/锻炼）。开关校验、去重、写库、落 life_card
        // 都在 lifeRecords.ts 里；这里只负责取角色档案。取不到就只剥 tag（静默丢弃）。
        if (content.includes('[[LIFE:')) {
            try {
                const chars = await DB.getAllCharacters();
                const charProfile = chars.find(c => c.id === charId);
                content = charProfile
                    ? await executeLifeDirectives(content, charProfile, addToast)
                    : content.replace(/\[\[LIFE:[^\]]*\]\]/g, '').trim();
            } catch (e) {
                console.error('[LifeRecord] parse failed:', e);
                content = content.replace(/\[\[LIFE:[^\]]*\]\]/g, '').trim();
            }
        }

        // PUBLICITY — 对外关系状态（借鉴 LiToT）：<publicity>谁：现状</publicity>。
        // 只写「刚刚真的变了」的事；同一 who 覆盖、空值删除。失败只剥 tag。
        if (content.includes('<publicity')) {
            try {
                const parsed = parsePublicityDirectives(content);
                content = parsed.text;
                await applyPublicityDirectives(charId, parsed);
            } catch (e) {
                console.error('[Publicity] parse failed:', e);
                content = content.replace(/<publicity(?:\s[^>]*)?>[\s\S]{0,600}?<\/publicity>/gi, '').trim();
            }
        }

        // STAGE — 关系档案（借鉴 LiToT）：<stage>{...}</stage> 更新阶段/温度/14天走势/核心。
        // 只写「关系本身变了」才更新；失败只剥 tag。
        if (content.includes('<stage')) {
            try {
                const parsed = parseStageDirectives(content);
                content = parsed.text;
                await applyStageDirectives(charId, parsed);
            } catch (e) {
                console.error('[RelationArchive] parse failed:', e);
                content = content.replace(/<stage(?:\s[^>]*)?>[\s\S]{0,1200}?<\/stage>/gi, '').trim();
            }
        }

        // COLLECT / ANNOTATE — char 主动收藏 / 主动批注。写进 collectionStore 的同一套卡
        // (ownerType: 'char')，收藏馆现有列表和批注 UI 不改就能读到。
        // 失败只剥 tag，不打断正文 —— 跟 LIFE 一个策略。
        if (content.includes('[[COLLECT:') || content.includes('[[ANNOTATE:')) {
            try {
                const collectionResult = await executeCollectionDirectives(content, charId, charName, addToast);
                content = collectionResult.text;
            } catch (e) {
                // 静默失败过一次了：标签被剥干净、卡一张没写，用户只能看到「什么都没发生」。
                // 这里把错误直接弹到屏幕上，省掉翻 console 这一步。
                console.error('[Collection] directive parse failed:', e);
                addToast(`收藏失败：${e instanceof Error ? e.message : String(e)}`, 'error');
                content = content
                    .replace(/\[\[COLLECT:[^\]]*\]\]/g, '')
                    .replace(/\[\[ANNOTATE:[^\]]*\]\]/g, '')
                    .trim();
            }
        }

        // RECALL tag removal (handling done in main loop logic, but cleaning here just in case)
        content = content.replace(/\[\[RECALL:.*?\]\]/g, '').trim();

        return content;
    },

    /**
     * Comprehensive sanitizer for AI output before saving to DB.
     * Removes AI-specific artifacts that should never appear in chat bubbles.
     * Safe to call multiple times (idempotent). Preserves %%BILINGUAL%% markers.
     * Pass { keepCitations: true } to preserve [QUOTE:..]/[引用:..]/[回复 ".."] tags
     * (used when downstream chunking needs to detect per-bubble citation targets).
     */
    sanitize: (text: string, options?: { keepCitations?: boolean }): string => sanitizeForBubble(text, options),

    /**
     * Check if text has meaningful display content after stripping all markers/junk.
     * Used to decide whether a chunk is worth saving as a message.
     */
    hasDisplayContent: (text: string): boolean => {
        const stripped = text
            .replace(/%%BILINGUAL%%/gi, '')
            .replace(/%%TRANS%%[\s\S]*/gi, '')
            // 容错版 (对齐 MessageItem stripJunk): 截断/全角/简繁的破翻译标签也不算显示内容
            .replace(/[<＜]\s*[/／]?\s*(?:翻[译譯]|原文|[译譯]文)\s*[>＞]?/g, '')
            .replace(/^\s*---\s*$/gm, '')
            .replace(/``+/g, '')
            .replace(/(^|\s)`(\s|$)/gm, '$1$2')
            .replace(/\[\[[\s\S]*?\]\]/g, '')
            .replace(/\[(?:QU[OA]TE|引用)[：:][^\]]*\]/g, '')
            .replace(/\[[^\[\]\n「」]{0,24}引用了[^\[\]\n「」]{0,24}「[^」\n]*?」[^\[\]\n]{0,24}\]\s*/g, '')
            .replace(/\[回复\s*[""\u201C][^""\u201D]*?[""\u201D](?:\.{0,3})\]\s*[：:]?\s*/g, '')
            .replace(/^#{1,6}\s+/gm, '')
            .replace(/^\s*[-*+]\s*$/gm, '')
            .trim();
        return stripped.length > 0;
    },

    // Split text into bubbles (text / emojis / DIY 贴纸)
    splitResponse: (content: string): { type: 'text' | 'emoji' | 'sticker', content: string }[] => {
        // 合并正则：SEND_EMOJI / SEND_STICKER 任一，按出现顺序拆；group1=类型名 group2=名字。
        const actionPattern = /\[\[SEND_(EMOJI|STICKER):\s*(.*?)\]\]/g;
        const parts: {type: 'text' | 'emoji' | 'sticker', content: string}[] = [];
        let lastIndex = 0;
        let match;

        while ((match = actionPattern.exec(content)) !== null) {
            if (match.index > lastIndex) {
                const textBefore = content.slice(lastIndex, match.index).trim();
                if (textBefore) parts.push({ type: 'text', content: textBefore });
            }
            parts.push({ type: match[1] === 'STICKER' ? 'sticker' : 'emoji', content: match[2].trim() });
            lastIndex = match.index + match[0].length;
        }

        if (lastIndex < content.length) {
            const remaining = content.slice(lastIndex).trim();
            if (remaining) parts.push({ type: 'text', content: remaining });
        }

        if (parts.length === 0 && content.trim()) parts.push({ type: 'text', content: content.trim() });
        return parts;
    },

    // Chunking text for typing effect - splits into separate chat bubbles
    // Primary: split on line breaks (AI decides where to break)
    // Fallback: if no line breaks and text is long, split on spaces between CJK characters
    //   (Chinese text normally has no spaces, so "汉字 汉字" means the AI intended a line break)
    chunkText: (text: string): string[] => {
        // CJK character + punctuation ranges (Chinese text normally has no spaces between these)
        const CJK = '\\u4e00-\\u9fff\\u3400-\\u4dbf\\u3000-\\u303f\\uff00-\\uffef\\u2000-\\u206f\\u2e80-\\u2eff\\u3001-\\u3003\\u2018-\\u201f\\u300a-\\u300f\\uff01-\\uff0f\\uff1a-\\uff20';
        // 在两个 CJK 之间的空格处断行. 不用后行断言 (?<=…): iOS Safari <16.4 的 JSC 不支持,
        // 旧设备上 new RegExp 会直接抛 "invalid group specifier name". 改成「捕获左侧 CJK + 零宽
        // 前瞻右侧」, 用 $1 补回左字符, 行为与原 (?<=[CJK])\s+(?=[CJK]) 字节一致 (见 lookbehindFree.test.ts).
        const cjkSplitRe = new RegExp(`([${CJK}])\\s+(?=[${CJK}])`, 'g');
        const SPLIT = String.fromCharCode(1);  // CJK 切点标记

        // 0. 保护 <语音…>…</语音> 原子块。外语语音字幕对齐模式下 (见 chatPrompts
        //    voiceActingGuide) 标签内部常按空行分成好几段，一旦被下面的换行断句切碎，
        //    <语音> 的开 / 闭标签就会散落到不同气泡里；MessageItem 的 hasVoiceTag 要求
        //    开闭成对，配不上就当纯文字漏出原始标签，语音条和翻译也全不渲染 (掉格式)。
        //    跟 worker 端 sanitize.ts 的 Phase 1.5 一样把整块换成独占一行的占位符，
        //    切分后再原样还原成一个 chunk。
        const ATOM = String.fromCharCode(2);
        const voiceBlocks: string[] = [];
        // 语音块 + 紧邻 <字幕> 块是一个原子单元 (字幕是该语音的中文对照, 拆开就配不上)。
        // 闭合标签容许空格 / 简繁互换 (normalizeVoiceTags 在 sanitize 阶段已修, 这里是保险)
        const guardedText = text.replace(/(?:<字幕>[\s\S]*?<\/字幕>\s*)?<[语語]音[^>]*>[\s\S]*?<\/\s*[语語]音\s*>(?:\s*<字幕>[\s\S]*?<\/字幕>)?/g, m => {
            const idx = voiceBlocks.length;
            voiceBlocks.push(m);
            return `\n${ATOM}${idx}${ATOM}\n`;
        });

        // 1. Split on line breaks (AI decides where to break)
        const lineChunks = guardedText.split(/(?:\r\n|\r|\n|\u2028|\u2029)+/)
            .map(c => c.trim())
            .filter(c => c.length > 0);

        // 2. For each chunk, also split on spaces between CJK chars/punctuation
        //    (中文里不该有空格, so "汉字 汉字" means the AI intended a bubble break)
        //    括号内的空格要保护: 否则裸括号表情包 / 标签 (如 "[你 交给我吧]" 或
        //    "[[SEND_EMOJI: a b]]") 会被这条规则劈成 "[你" + "交给我吧]" 掉格式.
        //    做法: 先把 [...] / [[...]] 内空格换成占位符, split 后再换回.
        const SENTINEL = String.fromCharCode(0);
        const ATOM_SOLO = new RegExp(`^${ATOM}(\\d+)${ATOM}$`);
        const ATOM_GLOBAL = new RegExp(`${ATOM}(\\d+)${ATOM}`, 'g');
        const restoreVoice = (s: string) => s.replace(ATOM_GLOBAL, (_m, n) => voiceBlocks[Number(n)] ?? '');
        const result: string[] = [];
        for (const chunk of lineChunks) {
            // 独占一行的语音占位符 → 直接还原成完整语音块，不参与 CJK 空格切分
            const solo = chunk.match(ATOM_SOLO);
            if (solo) { result.push(voiceBlocks[Number(solo[1])]); continue; }
            const guarded = chunk.replace(/\[{1,2}[^\[\]]*\]{1,2}/g, m => m.replace(/\s/g, SENTINEL));
            const sub = guarded.replace(cjkSplitRe, `$1${SPLIT}`).split(SPLIT)
                .map(c => restoreVoice(c.split(SENTINEL).join(' ').trim()))  // 安全网: 同行残留占位符还原
                .filter(c => c.length > 0);
            result.push(...sub);
        }

        return result;
    }
}

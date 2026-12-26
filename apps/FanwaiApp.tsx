/**
 * 拾光 App —— 收藏馆（自 qs 移植，2026-11-08 本地适配）。
 *
 * 从「扁平番外书架」升级为三级收藏馆：
 *   L1 角色卡片横滑（只显示有内容的角色）
 *   L2 角色主页：来信 / 番外 两个入口
 *   L3 番外迷你书网格 → 详情页（可转发/续写）
 *
 * 数据层：番外走 fanwaiStories，在 UI 层用 utils/fanwai/shelfSummary 按角色聚合。
 * 本地适配：来信线暂未移植（本地有自己的信箱 App），来信卡置灰占位；
 * 上游的信件列表/详情/回信逻辑等未来接入信件线时再补。
 * AppID 保持 Fanwai 不变（改名要同步注册点/消息判定/localStorage key，风险远大于收益）。
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useOS } from '../context/OSContext';
import { AppID, CharacterProfile, FanwaiStory } from '../types';
import { DB } from '../utils/db';
import { continueFanwai, type FanwaiApiConfig } from '../utils/fanwaiGenerator';
import { buildMemoryContext } from '../utils/memoryPalace/buildMemoryContext';
import { buildShelfSummaries } from '../utils/fanwai/shelfSummary';
import {
    getStorySegments, replaceSegment, joinStoryContent, contextBeforeSegment, splitStoryText, appendSegment,
} from '../utils/fanwaiSegments';
import { resolveFanwaiApi } from '../utils/fanwaiApi';
import type { FanwaiSegment } from '../utils/fanwaiSegments';
import { storyParts } from '../components/fanwai/fanwaiVisual';
import ShelfCharacterRail from '../components/fanwai/ShelfCharacterRail';
import CharacterShelfHome from '../components/fanwai/CharacterShelfHome';
import FanwaiListView from '../components/fanwai/FanwaiListView';
import FanwaiDetailView from '../components/fanwai/FanwaiDetailView';
import FanwaiSettingsModal from '../components/fanwai/FanwaiSettingsModal';
import { fanwaiTaskStore, useFanwaiTask, useFanwaiTaskDeepLink } from '../utils/fanwai/fanwaiTaskStore';

type ShelfRoute = 'rail' | 'home' | 'fanwai';

const FanwaiApp: React.FC = () => {
    const {
        closeApp, fanwaiStories, deleteFanwaiStory, updateFanwaiStory,
        characters, updateCharacter, addToast, openApp, setActiveCharacterId, apiConfig,
    } = useOS();

    const [route, setRoute] = useState<ShelfRoute>('rail');
    const [charId, setCharId] = useState<string | null>(null);
    const [storyDetail, setStoryDetail] = useState<FanwaiStory | null>(null);
    const [rerolling, setRerolling] = useState(false);
    const shelfTask = useFanwaiTask();
    const fanwaiDeepLink = useFanwaiTaskDeepLink();
    // 只认「拾光书架续写」的后台任务，别误接生成页（那条由 Chat 消费）
    const continuing = shelfTask.status === 'loading' && shelfTask.kind === 'continue' && shelfTask.source === 'shelf';
    // 番外高级设置弹窗（专属 API / 预设 / 提示词），顶部齿轮打开，2026-12-12。
    const [showSettings, setShowSettings] = useState(false);

    // 归一化 + 按角色聚合（只保留有内容的角色）。列表与计数都从这里取，避免多份派生状态。
    const summaries = useMemo(
        () => buildShelfSummaries(characters, fanwaiStories),
        [characters, fanwaiStories],
    );
    const summary = useMemo(
        () => summaries.find(s => s.charId === charId) || null,
        [summaries, charId],
    );

    /** 番外 → 转发给角色：写长期记忆 + 注入私聊卡片 + 跳回私聊。 */
    const handleForward = async (story: FanwaiStory, role: CharacterProfile) => {
        const { title, body } = storyParts(story);
        const dateStr = new Date().toISOString().slice(0, 10);
        const flatBody = body.replace(/\s+/g, ' ');
        const summaryText = `${flatBody.slice(0, 120)}${flatBody.length > 120 ? '…' : ''}`;

        updateCharacter(role.id, {
            memories: [...(role.memories || []), {
                id: `mem-fanwai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                date: dateStr,
                summary: `「${title}」是关于你的一篇番外：${summaryText}`,
                mood: 'creative',
            }],
        });

        await DB.saveMessage({
            charId: role.id,
            role: 'user',
            type: 'fanwai_card',
            content: title,
            metadata: {
                fanwaiStory: {
                    title,
                    summary: summaryText,
                    charName: story.charName,
                    style: story.style,
                    wordCount: story.wordCount,
                    pov: story.pov,
                    content: story.content,
                    ...(story.format === 'html' ? { format: 'html' as const, htmlType: story.htmlType || 'custom' } : {}),
                },
            },
        });

        setStoryDetail(null);
        setActiveCharacterId(role.id);
        openApp(AppID.Chat);
        addToast(`已转发给 ${role.name}，ta 已经读到这篇番外`, 'success');
    };

    /** 番外 → 续写：交给全局 store 后台跑，写好后点提示条深链回来落库。 */
    const handleContinue = (story: FanwaiStory, direction: string) => {
        if (story.format === 'html' || continuing) return;
        const char = characters.find(c => c.id === story.charId);
        if (!char) { addToast('找不到这篇番外的角色', 'error'); return; }
        // 番外专属 API 优先，未配置回落主 API（2026-12-12）。
        const resolved = resolveFanwaiApi(apiConfig);
        // 前置高权重指令：书架续写/重写同样要吃（原来只有私聊旧番外生效）
        const fanwaiPrefixPrompt = resolved.customPrefixPrompt || '';
        const fanwaiApi: FanwaiApiConfig = {
            baseUrl: resolved.baseUrl,
            apiKey: resolved.apiKey,
            model: resolved.model,
            maxTokens: resolved.maxTokens,
        };

        fanwaiTaskStore.start<{
            story: FanwaiStory;
            truncated: boolean;
        }>({
            charId: char.id,
            charName: char.name,
            kind: 'continue',
            source: 'shelf',
            storyId: story.id,
            runner: async () => {
                // 拾光里的续写也走同一份统一记忆上下文（门牌 + 宫殿召回），和生成页保持同源。
                let memoryContext = '';
                try {
                    const mem = await buildMemoryContext({
                        charId: char.id,
                        charName: char.name,
                        enabled: char.memoryPalaceEnabled,
                        charEmbeddingConfig: char.embeddingConfig,
                        queryHint: direction || story.content.slice(0, 60),
                        entryPoint: 'fanwai_shelf_continue',
                        maxChars: 4000,
                    });
                    memoryContext = mem.context;
                } catch { /* 召回失败不阻塞续写 */ }
                const res = await continueFanwai(char, story, fanwaiApi, direction || undefined, memoryContext || undefined, fanwaiPrefixPrompt || undefined);
                if (res.ok && res.content) {
                    // 追加正文 + 同步分段视图（走向随段存，供 reroll 复用）。
                    // ⚠️ 不能只拼 content：详情页优先渲染 segments（getStorySegments 见之即返、忽略 content 新增），
                    // 只写 content 会让「续写成功但界面看不到」——正是此前「什么 API 都续写不了」的假象根因。
                    const next = appendSegment(story, res.content, direction || undefined);
                    const updated: FanwaiStory = {
                        ...story,
                        ...next,
                        continuedAt: Date.now(),
                        // 中段剧情备忘随续写带回：存回书架条目，下一轮续写增量扩充而不是从头压。
                        ...(res.plotDigest ? { plotDigest: res.plotDigest, digestUpTo: res.digestUpTo } : {}),
                        // 截断状态写回：本轮截断存 true（下轮续写优先补完要求），写完翻回 undefined。
                        lastTruncated: res.truncated ? true : undefined,
                    };
                    return { ok: true, data: { story: updated, truncated: !!res.truncated } };
                }
                return { ok: false, reason: res.reason, errorMessage: res.errorMessage };
            },
        });
    };

    /** 全局提示条点「点我阅读」回到拾光：消费续写结果并落库，失败时回到原详情页重试。 */
    useEffect(() => {
        if (!fanwaiDeepLink) return;
        const candidate = fanwaiTaskStore.getFor(fanwaiDeepLink);
        // 只接拾光续写的深链，别误消费生成页任务（那条由 Chat 消费）
        if (candidate.status === 'idle' || candidate.kind !== 'continue' || candidate.source !== 'shelf') return;
        const entry = fanwaiTaskStore.consume(fanwaiDeepLink);
        if (!entry || entry.status === 'loading') return;
        const fallback = fanwaiStories.find(s => s.id === entry.storyId);
        if (entry.status === 'ready') {
            const data = entry.payload as { story?: FanwaiStory; truncated?: boolean } | undefined;
            if (!data?.story) { addToast('这篇番外已不存在，无法写入续写', 'error'); return; }
            setCharId(data.story.charId);
            setRoute('fanwai');
            setStoryDetail(data.story);
            updateFanwaiStory(data.story.id, data.story);
            addToast(data.truncated ? '续写写到本次上限了，可以再点一次续写' : '续写完成', data.truncated ? 'info' : 'success');
        } else {
            if (fallback) { setCharId(fallback.charId); setRoute('fanwai'); setStoryDetail(fallback); }
            addToast(entry.reason === 'no_api' ? '请先在设置里配置好主 API' : `续写失败：${entry.errorMessage?.slice(0, 160) || '模型无响应，请稍后重试'}`, 'error');
        }
    }, [fanwaiDeepLink, fanwaiStories, updateFanwaiStory, addToast]);

    /** 番外 reroll：重写某一段（或该段起全部），落库回书架。 */
    const handleReroll = async (story: FanwaiStory, index: number, feedback: string, mode: 'only' | 'through') => {
        if (story.format === 'html' || continuing || rerolling) return;
        const char = characters.find(c => c.id === story.charId);
        if (!char) { addToast('找不到这篇番外的角色', 'error'); return; }
        const resolved = resolveFanwaiApi(apiConfig);
        // 前置高权重指令：书架续写/重写同样要吃（原来只有私聊旧番外生效）
        const fanwaiPrefixPrompt = resolved.customPrefixPrompt || '';
        const fanwaiApi: FanwaiApiConfig = {
            baseUrl: resolved.baseUrl,
            apiKey: resolved.apiKey,
            model: resolved.model,
            maxTokens: resolved.maxTokens,
        };
        const segs = getStorySegments(story);
        if (index < 0 || index >= segs.length) return;
        const { title } = splitStoryText(story.content);
        const buildTempStory = (prefix: string): FanwaiStory => ({
            ...story,
            content: prefix ? `${title}\n${prefix}` : title,
            // 清掉旧备忘：它描述的是含废弃段的旧剧情，避免干扰重写。
            plotDigest: undefined,
            digestUpTo: undefined,
            lastTruncated: undefined,
            segments: undefined,
        });
        const memoryHint = feedback || segs[index].direction || story.content.slice(0, 60);
        let memoryContext = '';
        try {
            const mem = await buildMemoryContext({
                charId: char.id,
                charName: char.name,
                enabled: char.memoryPalaceEnabled,
                charEmbeddingConfig: char.embeddingConfig,
                queryHint: memoryHint,
                entryPoint: 'fanwai_shelf_reroll',
                maxChars: 4000,
            });
            memoryContext = mem.context;
        } catch { /* 召回失败不阻塞重写 */ }

        setRerolling(true);
        try {
            const before = contextBeforeSegment(story, index);
            const direction = feedback
                ? `请重写这一段。用户对这一段的意见：${feedback}。针对这个意见改写，其余保持一致。`
                : segs[index].direction;
            const first = await continueFanwai(char, buildTempStory(before), fanwaiApi, direction || undefined, memoryContext || undefined, fanwaiPrefixPrompt || undefined);
            if (!first.ok || !first.content) {
                addToast(first.reason === 'no_api' ? '请先在设置里配置好主 API' : '重写失败，请重试', first.reason === 'no_api' ? 'info' : 'error');
                return;
            }
            let nextSegs: FanwaiSegment[] = [
                ...segs.slice(0, index),
                { text: first.content, ...(direction ? { direction } : {}) },
            ];
            if (mode === 'through') {
                for (let j = index + 1; j < segs.length; j++) {
                    const prefix = nextSegs.map(s => s.text).join('\n\n');
                    const res = await continueFanwai(char, buildTempStory(prefix), fanwaiApi, segs[j].direction || undefined, memoryContext || undefined, fanwaiPrefixPrompt || undefined);
                    if (!res.ok || !res.content) {
                        addToast('后面的段落重写中断，已保留成功的部分', 'info');
                        break;
                    }
                    nextSegs.push({ text: res.content, ...(segs[j].direction ? { direction: segs[j].direction } : {}) });
                }
            } else {
                nextSegs = [...nextSegs, ...segs.slice(index + 1)];
            }
            const updated: FanwaiStory = {
                ...story,
                content: joinStoryContent(story.content, nextSegs),
                segments: nextSegs,
                continuedAt: Date.now(),
                // 备忘回退：描述旧剧情，清空让下一轮续写重建。
                plotDigest: undefined,
                digestUpTo: undefined,
                lastTruncated: undefined,
            };
            setStoryDetail(updated);
            updateFanwaiStory(updated.id, updated);
            addToast(mode === 'through' ? '从这里起已重写' : '这一段已重写', 'success');
        } catch (e) {
            console.error('[Shelf] reroll fanwai failed:', e);
            addToast('重写失败，请重试', 'error');
        } finally {
            setRerolling(false);
        }
    };

    // —— 渲染：详情页优先，其次按层级 ——
    const settingsModal = showSettings ? (
        <FanwaiSettingsModal onClose={() => setShowSettings(false)} toast={addToast} />
    ) : null;

    if (storyDetail) {
        return (
            <>
            <FanwaiDetailView
                story={storyDetail}
                characters={characters}
                continuing={continuing || rerolling}
                onForward={handleForward}
                onDelete={async (story) => {
                    await deleteFanwaiStory(story.id);
                    setStoryDetail(null);
                }}
                onContinue={handleContinue}
                onReroll={handleReroll}
                onBack={() => setStoryDetail(null)}
                onClose={closeApp}
                onOpenSettings={() => setShowSettings(true)}
            />
            {settingsModal}
            </>
        );
    }

    if (!summary || route === 'rail') {
        return (
            <ShelfCharacterRail
                summaries={summaries}
                onSelect={(id) => { setCharId(id); setRoute('home'); }}
                onClose={closeApp}
            />
        );
    }

    if (route === 'home') {
        return (
            <CharacterShelfHome
                summary={summary}
                onOpenLetters={() => addToast('来信功能还没搬过来，等后续版本~', 'info')}
                onOpenFanwai={() => setRoute('fanwai')}
                onBack={() => setRoute('rail')}
                onClose={closeApp}
            />
        );
    }

    return (
        <>
        <FanwaiListView
            charName={summary.charName}
            stories={summary.stories}
            onOpen={setStoryDetail}
            onBack={() => setRoute('home')}
            onClose={closeApp}
            onOpenSettings={() => setShowSettings(true)}
        />
        {settingsModal}
        </>
    );
};

export default FanwaiApp;

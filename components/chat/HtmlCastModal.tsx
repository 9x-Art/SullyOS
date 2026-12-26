import React, { useEffect, useRef, useState } from 'react';
import Modal from '../os/Modal';
import HtmlCard from './HtmlCard';
import { CharacterProfile, APIConfig } from '../../types';
import { DB } from '../../utils/db';
import { extractHtmlBlocks, buildHtmlPrompt, htmlToText } from '../../utils/htmlPrompt';
import { safeFetchJson } from '../../utils/safeApi';
import { MagicWand, Sparkle, CaretUp } from '@phosphor-icons/react';

interface HtmlCastModalProps {
    isOpen: boolean;
    onClose: () => void;
    char: CharacterProfile;
    apiConfig: APIConfig;
    /** 发送成功后回调（Chat 层刷新消息 + 可选触发 AI 回复） */
    onSent?: () => void;
}

/**
 * 魔法棒 · 发一张 HTML 卡片
 * 用户写提示词（或直接粘贴 HTML）→ 走聊天 API 生成 [html] 卡片 → 以 user 身份落库为
 * html_card 发给角色看。角色读到的只是 [HTML卡片] 文字摘要（normalizeMessageContent），
 * 用户侧 MessageItem 渲染成 HtmlCard（沙盒 iframe），两边都看不到一堆代码。
 */
const HtmlCastModal: React.FC<HtmlCastModalProps> = ({ isOpen, onClose, char, apiConfig, onSent }) => {
    // 两种模式：'ai' = AI 生成；'paste' = 直接粘贴 HTML
    const [mode, setMode] = useState<'ai' | 'paste'>('ai');
    const [prompt, setPrompt] = useState('');
    const [pasteHtml, setPasteHtml] = useState('');
    const [generatedHtml, setGeneratedHtml] = useState<string | null>(null);
    const [generatedPreview, setGeneratedPreview] = useState('');
    const [generating, setGenerating] = useState(false);
    const [error, setError] = useState('');
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);

    // 打开时重置状态
    useEffect(() => {
        if (isOpen) {
            setMode('ai');
            setPrompt('');
            setPasteHtml('');
            setGeneratedHtml(null);
            setGeneratedPreview('');
            setError('');
            setSent(false);
            setSending(false);
            setGenerating(false);
        }
    }, [isOpen]);

    const run = useRef(async (content: string): Promise<string> => {
        if (!apiConfig?.apiKey) throw new Error('未配置聊天 API，请先在设置里填写 API Key');
        const system = `${buildHtmlPrompt()}

## 你现在是「用户手心里的魔法棒」
用户会给你一个**卡片描述**，你要把它实现成一张漂亮的 HTML 卡片：
1. 只输出 \`[html]<div ...>...</div>[/html]\`，不要输出其它任何文字、解释或注释。
2. 卡片是**用户要发给角色**的礼物 / 纸条 / 邀请函 / 小惊喜，视觉要精致、克制、有情感。
3. 总宽度不超过 \`270px\`，所有样式内联或用卡片内 \`<style>\`，不引外部资源。
4. 禁止 \`<script>\` 和 \`on*\` 事件属性（它们不会执行）。可以做纯 CSS 的 \`:checked\` 展开/折叠、radio 选项切换、\`@keyframes\` 动画。
5. 可见文字以简体中文为主。
6. 最外层 \`<div>\` 不要加 box-shadow / 外发光。
7. 高度交给容器自适应，不要写死 height + 内部滚动。`;
        const data = await safeFetchJson(
            `${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiConfig.apiKey || 'sk-none'}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: [
                        { role: 'system', content: system },
                        { role: 'user', content },
                    ],
                    temperature: 0.8,
                    max_tokens: 4000,
                }),
            },
            2,
            60000,
            { appName: '魔法棒', charId: char.id, charName: char.name, purpose: '生成 HTML 卡片' },
        );
        const text: string = data?.choices?.[0]?.message?.content || '';
        const { blocks } = extractHtmlBlocks(text);
        if (blocks.length === 0) {
            // 模型偶尔忘了包 [html]，兜一层启发式：raw 文本本身以 <div> 开头且含闭合 → 直接当 HTML
            const t = text.trim();
            if (/^<div\b/i.test(t) && /<\/div>\s*$/i.test(t)) {
                return t;
            }
            throw new Error('模型没有生成有效卡片，请换个描述再试');
        }
        return blocks[0].html;
    });

    const handleGenerate = async () => {
        if (!prompt.trim() || generating) return;
        setGenerating(true);
        setError('');
        setGeneratedHtml(null);
        setGeneratedPreview('');
        try {
            const html = await run.current(prompt.trim());
            setGeneratedHtml(html);
            setGeneratedPreview(htmlToText(html).slice(0, 200));
        } catch (e: any) {
            setError(e?.message || '生成失败，请稍后再试');
        } finally {
            setGenerating(false);
        }
    };

    const handlePasteToPreview = () => {
        if (!pasteHtml.trim()) return;
        setError('');
        setGeneratedHtml(pasteHtml.trim());
        setGeneratedPreview(htmlToText(pasteHtml.trim()).slice(0, 200));
    };

    // 目标 HTML：AI 模式取生成结果，粘贴模式取粘贴内容（并规整化，防止漏包 [html]）
    const targetHtml = generatedHtml;

    const handleSend = async () => {
        const html = targetHtml?.trim();
        if (!html || sending || sent) return;
        setSending(true);
        setError('');
        try {
            const preview = generatedPreview || htmlToText(html).slice(0, 200);
            await DB.saveMessage({
                charId: char.id,
                role: 'user',
                type: 'html_card',
                content: preview ? `[HTML卡片] ${preview}` : '[HTML卡片]',
                metadata: {
                    htmlSource: html,
                    htmlTextPreview: preview,
                    castByUser: true,
                },
            } as any);
            setSent(true);
            setSending(false);
            onSent?.();
        } catch (e: any) {
            setError(e?.message || '发送失败，请稍后再试');
            setSending(false);
        }
    };

    const canSend = !!targetHtml && !sending && !sent;
    const canGenerate = mode === 'ai' && !!prompt.trim() && !generating;

    return (
        <Modal
            isOpen={isOpen}
            title="魔法棒 · 发一张 HTML 卡片"
            onClose={onClose}
            footer={
                sent ? (
                    <button onClick={onClose} className="w-full py-3 bg-emerald-500 text-white font-bold rounded-2xl">
                        已发出 ✨ 去聊天里看
                    </button>
                ) : (
                    <>
                        {mode === 'ai' && (
                            <button
                                onClick={handleGenerate}
                                disabled={!canGenerate}
                                className={`flex-1 py-3 rounded-2xl font-bold transition-all ${
                                    canGenerate
                                        ? 'bg-fuchsia-500 text-white active:scale-95 shadow-md shadow-fuchsia-200'
                                        : 'bg-slate-100 text-slate-400'
                                }`}
                            >
                                {generating ? (
                                    <span className="inline-flex items-center gap-2">
                                        <span className="w-4 h-4 border-2 border-fuchsia-300 border-t-transparent rounded-full animate-spin" />
                                        生成中…
                                    </span>
                                ) : (
                                    '生成卡片'
                                )}
                            </button>
                        )}
                        <button
                            onClick={handleSend}
                            disabled={!canSend}
                            className={`flex-1 py-3 rounded-2xl font-bold transition-all ${
                                canSend
                                    ? 'bg-gradient-to-r from-fuchsia-500 to-violet-500 text-white active:scale-95 shadow-md shadow-fuchsia-200'
                                    : 'bg-slate-100 text-slate-400'
                            }`}
                        >
                            {sending ? '发送中…' : '发给 TA'}
                        </button>
                    </>
                )
            }
        >
            <div className="space-y-4">
                {/* 模式切换 */}
                <div className="flex gap-2 rounded-2xl bg-slate-100 p-1">
                    <button
                        onClick={() => { setMode('ai'); setGeneratedHtml(null); setGeneratedPreview(''); setSent(false); setError(''); }}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all ${
                            mode === 'ai' ? 'bg-white text-fuchsia-600 shadow-sm' : 'text-slate-500'
                        }`}
                    >
                        <MagicWand className="w-4 h-4" weight="fill" />
                        AI 生成
                    </button>
                    <button
                        onClick={() => { setMode('paste'); setGeneratedHtml(null); setGeneratedPreview(''); setSent(false); setError(''); }}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all ${
                            mode === 'paste' ? 'bg-white text-fuchsia-600 shadow-sm' : 'text-slate-500'
                        }`}
                    >
                        <CaretUp className="w-4 h-4" weight="bold" />
                        直接粘贴
                    </button>
                </div>

                {mode === 'ai' ? (
                    <div className="space-y-2">
                        <textarea
                            value={prompt}
                            onChange={(e) => { setPrompt(e.target.value); setSent(false); setGeneratedHtml(null); setGeneratedPreview(''); }}
                            rows={3}
                            placeholder={`想要什么样的卡片？比如：\n「做一张晚安纸条，奶油底色，粉玫瑰点缀，写着：今晚早点睡，明天带你去看日出 🌅」`}
                            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] outline-none focus:border-fuchsia-300 focus:bg-white resize-none"
                        />
                        <p className="text-[10px] text-slate-400 leading-relaxed">
                            描述你想要卡片的样子 / 内容，AI 会用 {char.name || '角色'} 的聊天 API 生成一张专属卡片。
                        </p>
                    </div>
                ) : (
                    <div className="space-y-2">
                        <textarea
                            value={pasteHtml}
                            onChange={(e) => { setPasteHtml(e.target.value); setSent(false); setGeneratedHtml(null); setGeneratedPreview(''); }}
                            rows={5}
                            placeholder={'把 HTML 粘贴到这里，例如：\n<div style="width:260px;padding:16px;border-radius:14px;background:#fff5f7;">…</div>'}
                            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[12px] font-mono text-slate-700 outline-none focus:border-fuchsia-300 focus:bg-white resize-none"
                        />
                        <button
                            onClick={handlePasteToPreview}
                            disabled={!pasteHtml.trim()}
                            className={`w-full py-2.5 rounded-2xl text-xs font-bold transition-all ${
                                pasteHtml.trim() ? 'bg-fuchsia-100 text-fuchsia-600 active:scale-95' : 'bg-slate-100 text-slate-400'
                            }`}
                        >
                            预览这张卡片
                        </button>
                    </div>
                )}

                {/* 预览区 */}
                {targetHtml ? (
                    <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <Sparkle className="w-3 h-3" weight="fill" /> 预览 · 点击可展开/切换
                        </div>
                        <div className="rounded-2xl border border-slate-100 bg-gradient-to-br from-slate-50 to-fuchsia-50/40 p-3 flex justify-center">
                            <HtmlCard html={targetHtml} interactive />
                        </div>
                        <div className="flex items-start gap-1.5 text-[10px] text-slate-400 leading-relaxed">
                            <MagicWand className="w-3.5 h-3.5 shrink-0 mt-0.5" weight="fill" />
                            发送后：TA 读到的是这张卡片的文字内容（不是代码），你在这边看到的是卡片本尊。卡片支持点击互动（展开/折叠/选项切换），脚本不执行以保证安全。
                        </div>
                    </div>
                ) : (
                    <div className="rounded-2xl border border-dashed border-slate-200 py-6 flex flex-col items-center justify-center text-center gap-1.5">
                        <MagicWand className="w-6 h-6 text-slate-300" weight="fill" />
                        <div className="text-[11px] text-slate-400">
                            {mode === 'ai' ? '输入描述，点「生成卡片」' : '粘贴 HTML，点「预览这张卡片」'}
                        </div>
                    </div>
                )}

                {error && (
                    <div className="rounded-xl bg-rose-50 border border-rose-100 px-3 py-2 text-[11px] text-rose-500">
                        {error}
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default HtmlCastModal;

import React, { useEffect, useState } from 'react';
import Modal from '../os/Modal';
import { CharacterProfile, APIConfig } from '../../types';
import { DB } from '../../utils/db';
import { generateImageDataUri, FaceSelect } from '../../utils/imageGenConfig';
import { Camera, Sparkle, UserCircle, UserFocus } from '@phosphor-icons/react';

interface SelfieCastModalProps {
    isOpen: boolean;
    onClose: () => void;
    char: CharacterProfile;
    apiConfig: APIConfig;
    /** 发送成功后回调（Chat/Date 层刷新消息 + 触发角色回应） */
    onSent?: () => void;
    /** 默认提示词 / 上下文：约会场景传最近剧情摘要，作为生成的基础画面 */
    contextHint?: string;
    /** 快捷场景（线上用）：点击即填入提示词基础 */
    quickScenes?: { label: string; scene: string }[];
    /** 默认锁脸开关（优先）：char=注入TA的脸；user=注入我的脸 */
    defaultFaces?: FaceSelect;
    /** 兼容旧 prop：'solo'=只开我的脸；'duo'=我的脸和TA的脸都开（合照） */
    defaultMode?: 'solo' | 'duo';
}

const DEFAULT_QUICK_SCENES = [
    { label: '今日 OOTD', scene: '今天穿的新衣服的全身照，随手自拍，阳光自然' },
    { label: '在喝奶茶', scene: '在奶茶店，手里捧着奶茶，对着镜头随手自拍' },
    { label: '在工位摸鱼', scene: '在工位上，慵懒地对着电脑，随手自拍' },
    { label: '在路上', scene: '走在街上，路边的风景做背景，随手拍一张' },
];

/**
 * 📸 发照片 · 通用双向生图弹窗
 * 用户写提示词（或点快捷场景）→ 调统一生图引擎（锁脸 + 4 槽位预设）生成一张
 * 自己的照片 → 以 role:'user' type:'image' 发进聊天 + 存入全局相册 Gallery。
 * 线上线下（聊天 / 约会）共用同一套 UI，仅通过 props 区分默认上下文与模式。
 */
const SelfieCastModal: React.FC<SelfieCastModalProps> = ({
    isOpen,
    onClose,
    char,
    apiConfig,
    onSent,
    contextHint,
    quickScenes = DEFAULT_QUICK_SCENES,
    defaultFaces,
    defaultMode = 'solo',
}) => {
    // 锁脸开关：char=注入TA的脸；user=注入我的脸
    // 默认推导：duo → 都开；solo → 只开我的；显式 defaultFaces 优先
    const resolveDefaultFaces = (): FaceSelect => {
        if (defaultFaces) return { char: defaultFaces.char !== false, user: defaultFaces.user === true };
        if (defaultMode === 'duo') return { char: true, user: true };
        return { char: false, user: true };
    };

    const [prompt, setPrompt] = useState('');
    const [faces, setFaces] = useState<FaceSelect>(resolveDefaultFaces);
    const [generatedUri, setGeneratedUri] = useState<string | null>(null);
    const [generating, setGenerating] = useState(false);
    const [error, setError] = useState('');
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    // 可选：写在这张照片背面的话（拍立得背面寄语），不填就没有
    const [backNote, setBackNote] = useState('');

    // 打开时重置状态，并预填默认提示词（约会剧情上下文）与默认锁脸开关
    useEffect(() => {
        if (isOpen) {
            setPrompt(contextHint || '');
            setFaces(resolveDefaultFaces());
            setGeneratedUri(null);
            setError('');
            setSent(false);
            setSending(false);
            setGenerating(false);
            setBackNote('');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    const applyScene = (scene: string) => {
        setPrompt(scene);
        setGeneratedUri(null);
        setSent(false);
        setError('');
    };

    const handleGenerate = async () => {
        const description = prompt.trim();
        if (!description || generating) return;
        setGenerating(true);
        setError('');
        setGeneratedUri(null);
        try {
            // mode 传 duo 仅影响 4 槽位匹配，真正决定画面主体的是 faces 锁脸开关
            const mode = faces.char && faces.user ? 'duo' : 'solo';
            // 描述兜底截断：防止用户/预填上下文把整段剧情带进来，浪费 token 且画面不准
            const trimmed = description.length > 120 ? description.slice(0, 120) + '…' : description;
            const { dataUri } = await generateImageDataUri({
                charId: char.id,
                description: trimmed,
                mode,
                faces: { char: faces.char, user: faces.user },
            });
            setGeneratedUri(dataUri);
        } catch (e: any) {
            setError(e?.message || '生成失败，请稍后再试（检查生图 API 是否已配置）');
        } finally {
            setGenerating(false);
        }
    };

    const handleSend = async () => {
        const dataUri = generatedUri?.trim();
        if (!dataUri || sending || sent) return;
        setSending(true);
        setError('');
        try {
            const now = Date.now();
            const savedDate = new Date(now).toISOString().slice(0, 10);
            // 发进聊天：以用户身份、图片类型落库，TA 能看到这张照片
            const note = backNote.trim();
            await DB.saveMessage({
                charId: char.id,
                role: 'user',
                type: 'image',
                content: dataUri,
                metadata: note ? { backNote: note } : undefined,
            } as any);
            // 存进全局相册
            await DB.saveGalleryImage({
                id: `img_${now}_${Math.random().toString(36).slice(2, 8)}`,
                charId: char.id,
                url: dataUri,
                timestamp: now,
                savedDate,
            } as any);
            setSent(true);
            setSending(false);
            onSent?.();
        } catch (e: any) {
            setError(e?.message || '发送失败，请稍后再试');
            setSending(false);
        }
    };

    const canGenerate = !!prompt.trim() && !generating;
    const canSend = !!generatedUri && !sending && !sent;

    return (
        <Modal
            isOpen={isOpen}
            title="📸 发一张照片给 TA"
            onClose={onClose}
            footer={
                sent ? (
                    <button onClick={onClose} className="w-full py-3 bg-emerald-500 text-white font-bold rounded-2xl">
                        已发出 ✨ 去聊天里看
                    </button>
                ) : (
                    <>
                        <button
                            onClick={handleGenerate}
                            disabled={!canGenerate}
                            className={`flex-1 py-3 rounded-2xl font-bold transition-all ${
                                canGenerate
                                    ? 'bg-pink-500 text-white active:scale-95 shadow-md shadow-pink-200'
                                    : 'bg-slate-100 text-slate-400'
                            }`}
                        >
                            {generating ? (
                                <span className="inline-flex items-center gap-2">
                                    <span className="w-4 h-4 border-2 border-pink-300 border-t-transparent rounded-full animate-spin" />
                                    生成中…
                                </span>
                            ) : (
                                '生成照片'
                            )}
                        </button>
                        <button
                            onClick={handleSend}
                            disabled={!canSend}
                            className={`flex-1 py-3 rounded-2xl font-bold transition-all ${
                                canSend
                                    ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white active:scale-95 shadow-md shadow-pink-200'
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
                {/* 锁脸开关：控制画面里出现谁的脸（我的 / TA的），都可关可开 */}
                <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <UserFocus className="w-3 h-3" weight="fill" /> 画面里要有谁
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => { setFaces(f => ({ ...f, user: !f.user })); setGeneratedUri(null); setSent(false); setError(''); }}
                            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-xs font-bold border transition-all active:scale-95 ${
                                faces.user
                                    ? 'bg-pink-100 text-pink-600 border-pink-200'
                                    : 'bg-slate-50 text-slate-400 border-slate-200'
                            }`}
                        >
                            <UserCircle className="w-4 h-4" weight={faces.user ? 'fill' : 'regular'} />
                            我的脸 {faces.user ? '· 开' : '· 关'}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setFaces(f => ({ ...f, char: !f.char })); setGeneratedUri(null); setSent(false); setError(''); }}
                            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-xs font-bold border transition-all active:scale-95 ${
                                faces.char
                                    ? 'bg-indigo-100 text-indigo-600 border-indigo-200'
                                    : 'bg-slate-50 text-slate-400 border-slate-200'
                            }`}
                        >
                            <UserFocus className="w-4 h-4" weight={faces.char ? 'fill' : 'regular'} />
                            {char.name || 'TA'} 的脸 {faces.char ? '· 开' : '· 关'}
                        </button>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                        {!faces.user && !faces.char
                            ? '都不开 = 纯画面（静物 / 风景 / 无人脸）'
                            : faces.user && faces.char
                                ? '都开 = 我们俩的合照'
                                : faces.user
                                    ? '只开我的脸 = 我的自拍'
                                    : `只开${char.name || 'TA'}的脸 = 拍${char.name || 'TA'}`}
                    </p>
                </div>

                {/* 快捷场景（线上用） */}
                {quickScenes.length > 0 && (
                    <div>
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                            <Sparkle className="w-3 h-3" weight="fill" /> 快捷场景
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {quickScenes.map(s => (
                                <button
                                    key={s.label}
                                    onClick={() => applyScene(s.scene)}
                                    className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium transition-all active:scale-95 ${
                                        prompt === s.scene
                                            ? 'bg-pink-100 text-pink-600 border border-pink-200'
                                            : 'bg-slate-50 text-slate-500 border border-slate-200 hover:bg-pink-50'
                                    }`}
                                >
                                    {s.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* 手写提示词 */}
                <div className="space-y-2">
                    <textarea
                        value={prompt}
                        onChange={(e) => { setPrompt(e.target.value); setSent(false); setGeneratedUri(null); setError(''); }}
                        rows={3}
                        placeholder={`想拍一张什么样的照片？比如：\n「今天穿的白裙子，在落地窗边回头一笑，阳光洒进来」`}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] outline-none focus:border-pink-300 focus:bg-white resize-none"
                    />
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                        用上方锁脸开关决定画面主体，配合「统一画风预设」生成专属照片。发送后 TA 会看到并回应你。
                    </p>
                </div>

                {/* 背后的话（可选）：写在这张照片背面的寄语，像拍立得背面，不填就没有 */}
                <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <Camera className="w-3 h-3" weight="fill" /> 背后的话（可选）
                    </div>
                    <input
                        value={backNote}
                        onChange={(e) => setBackNote(e.target.value)}
                        maxLength={60}
                        placeholder="写一句想留在这张照片背面的心里话…（不填就没有）"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] outline-none focus:border-pink-300 focus:bg-white"
                    />
                </div>

                {/* 预览区 */}
                {generatedUri ? (
                    <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <Camera className="w-3 h-3" weight="fill" /> 预览
                        </div>
                        <div className="rounded-2xl border border-slate-100 bg-gradient-to-br from-slate-50 to-pink-50/40 p-3 flex justify-center">
                            <img src={generatedUri} alt="生成的照片预览" className="max-h-64 rounded-xl object-contain" />
                        </div>
                    </div>
                ) : (
                    <div className="rounded-2xl border border-dashed border-slate-200 py-6 flex flex-col items-center justify-center text-center gap-1.5">
                        <Camera className="w-6 h-6 text-slate-300" weight="fill" />
                        <div className="text-[11px] text-slate-400">
                            写一句描述，点「生成照片」，TA 就能看到你的这一面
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

export default SelfieCastModal;

import React, { useState, useEffect } from 'react';
import { useOS } from '../context/OSContext';
import { getLetters, markLetterRead, deleteLetter, Letter } from '../utils/letterbox';
import { makeManualEvent, writeEventLetter } from '../utils/letterEventEngine';
import { LetterEventKind } from '../utils/letterbox';
import { CaretLeft, EnvelopeSimple, EnvelopeSimpleOpen, PenNib, Trash } from '@phosphor-icons/react';

/** 日期事件类型的展示文案 */
const EVENT_KIND_LABEL: Record<LetterEventKind, string> = {
    birthday: '生日',
    festival: '节日',
    anniversary: '纪念日',
    big_event: '大事',
    char_initiative: '来信',
};

const LetterboxApp: React.FC = () => {
 const { closeApp, activeCharacterId, characters, apiConfig, userProfile, memoryPalaceConfig, addToast } = useOS();
 const [viewingCharId, setViewingCharId] = useState<string | null>(activeCharacterId);
 const [letters, setLetters] = useState<Letter[]>([]);
 const [openId, setOpenId] = useState<string | null>(null);
 // 手动触发写信（大事 / 他想写）
 const [showCompose, setShowCompose] = useState(false);
 const [composeKind, setComposeKind] = useState<LetterEventKind>('char_initiative');
 const [composeTitle, setComposeTitle] = useState('');
 const [composing, setComposing] = useState(false);

 // 角色主动来信时，刷新信列表（前台更新）
 useEffect(() => {
   const onLetter = () => reload();
   window.addEventListener('proactive-letter-sent', onLetter as EventListener);
   return () => window.removeEventListener('proactive-letter-sent', onLetter as EventListener);
 }, [viewingCharId]);

 useEffect(() => {
 setViewingCharId(activeCharacterId);
 }, [activeCharacterId]);

 const char = characters.find(c => c.id === viewingCharId);

 const reload = () => {
 if (viewingCharId) setLetters(getLetters(viewingCharId));
 };

 useEffect(() => {
 reload();
 }, [viewingCharId]);

 const handleOpen = (letter: Letter) => {
 if (openId === letter.id) {
 setOpenId(null);
 return;
 }
 setOpenId(letter.id);
 if (!letter.read && viewingCharId) {
 markLetterRead(viewingCharId, letter.id);
 reload();
 }
 };

 return (
 <div className="h-full w-full bg-[#fbf9f6] flex flex-col animate-fade-in font-serif text-slate-800">
 {/* 顶栏 */}
 <div className="flex items-center px-4 py-3 shrink-0 border-b border-orange-900/5 bg-[#fbf9f6]/80 backdrop-blur-md z-10 sticky top-0">
 <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform text-slate-600">
 <CaretLeft size={24} weight="bold" />
 </button>
 <div className="flex-1 text-center">
 <h1 className="text-lg font-bold tracking-widest text-[#8b7355]">信 箱</h1>
 <p className="text-[10px] text-slate-400 -mt-1">{char?.name} 写给你的信</p >
 </div>
 <div className="w-10 flex items-center justify-end">
 <button
 onClick={() => { setShowCompose(true); setComposeKind('char_initiative'); setComposeTitle(''); }}
 title="让他写一封信"
 className="p-2 -mr-1 rounded-full hover:bg-black/5 active:scale-90 transition-transform text-[#a38c75]"
 >
 <PenNib size={18} />
 </button>
 </div>
 </div>

 {/* 角色切换条 */}
 {characters.length > 1 && (
 <div className="flex gap-2 px-4 py-2.5 overflow-x-auto shrink-0 border-b border-orange-900/5 bg-[#fbf9f6]/60">
 {characters.map(c => {
 const active = c.id === viewingCharId;
 return (
 <button
 key={c.id}
 onClick={() => { setViewingCharId(c.id); setOpenId(null); }}
 className={`shrink-0 px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap ${
 active ? 'bg-[#8b7355] text-white' : 'bg-white text-[#a38c75] border border-[#e8e1d5]'
 }`}
 >
 {c.name}
 </button>
 );
 })}
 </div>
 )}

 {/* 信列表 */}
 <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-20">
 {letters.length === 0 ? (
 <div className="flex flex-col items-center justify-center h-full text-[#c4b5a2] opacity-60 mt-20">
 <EnvelopeSimple size={48} weight="thin" className="mb-2" />
 <p className="text-sm tracking-widest">还没有收到信...</p >
 </div>
 ) : (
 letters.map(letter => {
 const isOpen = openId === letter.id;
 const isPositive = letter.sentiment === 'positive';
 const isProactive = letter.origin === 'proactive';
 return (
 <div
 key={letter.id}
 onClick={() => handleOpen(letter)}
 className={`relative rounded-2xl border shadow-sm cursor-pointer active:scale-[0.99] transition-all duration-300 overflow-hidden ${
 isPositive
 ? 'bg-[#fffdf5] border-[#f0e6c8]'
 : 'bg-white border-[#ece5da]'
 }`}
 >
 {/* 未读标记 */}
 {!letter.read && (
 <div className="absolute top-3 right-3 w-2 h-2 rounded-full bg-[#d88a8a]" />
 )}

 <div className="p-4">
 {/* 时间 + 图标 */}
 <div className="flex items-center gap-2 mb-2">
 {letter.read
 ? <EnvelopeSimpleOpen size={15} className="text-[#c4b5a2] shrink-0" />
 : <EnvelopeSimple size={15} weight="fill" className="text-[#b09a80] shrink-0" />}
 <span className="text-[10px] text-[#b4a592] font-sans">
 {new Date(letter.createdAt).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
 </span>
 {isProactive ? (
 <span className="text-[9px] px-2 py-0.5 rounded-full ml-auto mr-4 bg-[#f0e6f6] text-[#8a6ba6]">
 来信
 </span>
 ) : (
 <span className={`text-[9px] px-2 py-0.5 rounded-full ml-auto mr-4 ${
 isPositive ? 'bg-[#f6edd0] text-[#8a7239]' : 'bg-[#f2ebe4] text-[#9c8778]'
 }`}>
 {isPositive ? '想记住' : '回神'}
 </span>
 )}
 </div>

 {/* 因为什么写的 */}
 {isProactive ? (
 <div className="text-[10px] text-[#a48bb0] mb-2 italic leading-relaxed">
 ✦ {char?.name} 主动写给你的信
 </div>
 ) : letter.origin === 'event' && letter.event ? (
 <div className="mb-2 flex items-center gap-1.5 flex-wrap">
 <span className={`text-[9px] px-2 py-0.5 rounded-full font-sans ${
 letter.event.kind === 'birthday'
 ? 'bg-[#fbe3e3] text-[#b06a6a]'
 : letter.event.kind === 'festival'
 ? 'bg-[#fbeed3] text-[#a0793a]'
 : letter.event.kind === 'big_event'
 ? 'bg-[#e3edf7] text-[#5f7fa3]'
 : 'bg-[#eef0e4] text-[#7d8a55]'
 }`}>
 {EVENT_KIND_LABEL[letter.event.kind]}
 </span>
 <span className="text-[10px] text-[#b4a592] italic leading-relaxed">
 ✦ 因为{EVENT_KIND_LABEL[letter.event.kind] === '来信' ? '' : '「'}{letter.event.title}{EVENT_KIND_LABEL[letter.event.kind] === '来信' ? '' : '」'}写的
 </span>
 </div>
 ) : (
 <div className="text-[10px] text-[#b4a592] mb-2 italic leading-relaxed">
 因为你说：{letter.reason}
 </div>
 )}

 {/* 信正文 */}
 <p className={`text-[14px] leading-[1.9] tracking-wide text-[#5c4d3c] whitespace-pre-wrap ${
 isOpen ? '' : 'line-clamp-3'
 }`}>
 {letter.content}
 </p >

 {/* 记忆留痕：这封信基于哪些真实素材写的 */}
 {isOpen && letter.memorySources && letter.memorySources.length > 0 && (
 <div className="mt-3 pt-2.5 border-t border-[#f0e8db]">
 <div className="text-[9px] text-[#c4b5a2] font-sans tracking-wider mb-1">这次写信用到的真实记忆</div>
 <div className="flex flex-wrap gap-1">
 {letter.memorySources.map(s => (
 <span key={s} className="text-[9px] px-1.5 py-0.5 rounded bg-[#f5f0e6] text-[#9c8778] font-sans">
 {s}
 </span>
 ))}
 </div>
 </div>
 )}

 {isOpen && viewingCharId && (
 <div className="mt-2.5 flex justify-end">
 <button
 onClick={e => {
 e.stopPropagation();
 if (window.confirm('这封信就收起来了，确定删掉吗？')) {
 deleteLetter(viewingCharId, letter.id);
 reload();
 }
 }}
 className="flex items-center gap-1 text-[10px] text-[#c4b5a2] hover:text-[#d88a8a] active:scale-95 transition-all font-sans"
 >
 <Trash size={11} /> 删掉这封信
 </button>
 </div>
 )}

 {!isOpen && (
 <div className="text-[10px] text-[#d3c5b3] mt-2 tracking-widest font-sans">
 点击展开全文
 </div>
 )}
 </div>
 </div>
 );
 } )
 )}
 </div>

 {/* 手动触发写信弹窗：大事 / 他想写 */}
 {showCompose && (
 <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-6" onClick={() => !composing && setShowCompose(false)}>
 <div className="w-full max-w-xs bg-[#fffdf5] rounded-2xl p-5 shadow-xl border border-[#f0e6c8]" onClick={e => e.stopPropagation()}>
 <h3 className="text-[15px] font-bold text-[#8b7355] tracking-wider mb-3">让 {char?.name || '他'} 写一封信</h3>
 <div className="flex gap-2 mb-3">
 {([['char_initiative', '他想写'], ['big_event', '发生了大事']] as [LetterEventKind, string][]).map(([k, label]) => (
 <button
 key={k}
 onClick={() => setComposeKind(k)}
 className={`flex-1 py-1.5 rounded-full text-[12px] transition-colors ${
 composeKind === k ? 'bg-[#8b7355] text-white' : 'bg-white text-[#a38c75] border border-[#e8e1d5]'
 }`}
 >
 {label}
 </button>
 ))}
 </div>
 <input
 value={composeTitle}
 onChange={e => setComposeTitle(e.target.value)}
 placeholder={composeKind === 'big_event' ? '比如：他换了新工作' : '比如：今天特别想你'}
 className="w-full px-3 py-2 rounded-lg border border-[#e8e1d5] bg-white text-[13px] text-slate-700 outline-none focus:border-[#b09a80] mb-2"
 maxLength={40}
 />
 <p className="text-[9px] text-[#c4b5a2] font-sans leading-relaxed mb-3">
 生日 / 节日 / 纪念日的信会自动写——生日和纪念日要先在日程 App 里记一笔，节日（春节、中秋…）不用记。
 </p>
 <div className="flex gap-2 justify-end">
 <button onClick={() => setShowCompose(false)} disabled={composing}
 className="px-4 py-1.5 rounded-full text-[12px] text-[#a38c75] hover:bg-black/5 disabled:opacity-50">
 取消
 </button>
 <button
 disabled={composing || !composeTitle.trim()}
 onClick={async () => {
 if (!char || composing || !composeTitle.trim()) return;
 if (!apiConfig?.apiKey || !apiConfig?.baseUrl) {
 addToast?.('还没配置模型接口，写不了信哦', 'error');
 return;
 }
 setComposing(true);
 try {
 const result = await writeEventLetter({
 char,
 event: makeManualEvent(composeTitle.trim(), composeKind),
 api: apiConfig,
 userName: userProfile?.name || '你',
 embedding: memoryPalaceConfig?.embedding,
 });
 if (result) {
 addToast?.(`${char.name} 写好了一封信，收在信箱里啦`, 'success');
 setShowCompose(false);
 setComposeTitle('');
 reload();
 } else {
 addToast?.('这封今天已经写过了，或写信没成功', 'info');
 }
 } finally {
 setComposing(false);
 }
 }}
 className="px-4 py-1.5 rounded-full text-[12px] bg-[#8b7355] text-white disabled:opacity-40 active:scale-95 transition-transform"
 >
 {composing ? '写信中…' : '请他写'}
 </button>
 </div>
 </div>
 </div>
 )}
 </div>
 );
};

export default LetterboxApp;
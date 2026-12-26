import React, { useState, useEffect } from 'react';
import { useOS } from '../context/OSContext';
import { getMemos, MemoEntry } from '../utils/memoStorage';
import { CaretLeft, Star, Heart } from '@phosphor-icons/react';

const MemoApp: React.FC = () => {
 const { closeApp, activeCharacterId, characters } = useOS();
 const [viewingCharId, setViewingCharId] = useState<string | null>(activeCharacterId);
 const [memos, setMemos] = useState<MemoEntry[]>([]);
 const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

 // 默认跟随当前活跃角色；只有第一次打开或活跃角色变化时才自动跳，
 // 你手动点了别的角色之后就不会被自动切回来。
 useEffect(() => {
 setViewingCharId(activeCharacterId);
 }, [activeCharacterId]);

 const char = characters.find(c => c.id === viewingCharId);

 useEffect(() => {
 if (viewingCharId) {
 const allMemos = getMemos(viewingCharId);
 // 排序：critical 最前面，然后按时间倒序
 allMemos.sort((a, b) => {
 if (a.importance === 'critical' && b.importance !== 'critical') return -1;
 if (b.importance === 'critical' && a.importance !== 'critical') return 1;
 return b.createdAt - a.createdAt;
 });
 setMemos(allMemos);
 }
 }, [viewingCharId]);

 const toggleExpand = (id: string) => {
 const next = new Set(expandedIds);
 if (next.has(id)) next.delete(id);
 else next.add(id);
 setExpandedIds(next);
 };

 return (
 <div className="h-full w-full bg-[#fdfbf7] flex flex-col animate-fade-in font-serif text-slate-800">
 {/* 顶栏 */}
 <div className="flex items-center px-4 py-3 shrink-0 border-b border-orange-900/5 bg-[#fdfbf7]/80 backdrop-blur-md z-10 sticky top-0">
 <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform text-slate-600">
 <CaretLeft size={24} weight="bold" />
 </button>
 <div className="flex-1 text-center">
 <h1 className="text-lg font-bold tracking-widest text-[#8b7355]">心 记</h1>
 <p className="text-[10px] text-slate-400 -mt-1">{char?.name} 的私密便签</p >
 </div>
 <div className="w-10" />
 </div>

 {/* 角色切换条 */}
 {characters.length > 1 && (
 <div className="flex gap-2 px-4 py-2.5 overflow-x-auto shrink-0 border-b border-orange-900/5 bg-[#fdfbf7]/60">
 {characters.map(c => {
 const active = c.id === viewingCharId;
 return (
 <button
 key={c.id}
 onClick={() => setViewingCharId(c.id)}
 className={`shrink-0 px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap ${
 active
 ? 'bg-[#8b7355] text-white'
 : 'bg-white text-[#a38c75] border border-[#e8e1d5]'
 }`}
 >
 {c.name}
 </button>
 );
 })}
 </div>
 )}

 {/* 列表 */}
 <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-20">
 {memos.length === 0 ? (
 <div className="flex flex-col items-center justify-center h-full text-[#c4b5a2] opacity-60 mt-20">
 <NotePencil size={48} weight="thin" className="mb-2" />
 <p className="text-sm tracking-widest">本子里还是空的...</p >
 </div>
 ) : (
 memos.map(memo => {
 const isCritical = memo.importance === 'critical';
 const hasVoice = !!memo.innerVoice;
 const isExpanded = expandedIds.has(memo.id);

 return (
 <div
 key={memo.id}
 onClick={() => hasVoice && toggleExpand(memo.id)}
 className={`relative p-4 rounded-xl border transition-all duration-300 ${
 isCritical
 ? 'bg-[#fff5f5] border-[#f4dcdc] shadow-sm'
 : 'bg-white border-[#f0ebe1] shadow-sm'
 } ${hasVoice ? 'cursor-pointer active:scale-[0.98]' : ''}`}
 >
 {/* 装饰图钉 */}
 <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-8 h-3 bg-[#e8e1d5]/40 rounded-full shadow-inner" />

 {/* 头部时间与标记 */}
 <div className="flex justify-between items-start mb-2">
 <span className="text-[11px] text-[#b4a592] font-sans">
 {new Date(memo.createdAt).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
 </span>
 {isCritical && <Star size={14} weight="fill" className="text-[#e29c9c]" />}
 </div>

 {/* 正文 */}
 <p className="text-[15px] leading-relaxed tracking-wide text-[#5c4d3c]">
 {memo.content}
 </p >

 {/* 心声折叠区 */}
 {hasVoice && (
 <div className={`mt-3 pt-3 border-t border-dashed border-[#e8e1d5] overflow-hidden transition-all duration-500 ease-in-out ${isExpanded ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0 pt-0 border-transparent'}`}>
 <div className="flex gap-2 items-start">
 <Heart size={14} weight="fill" className="text-[#d8a8a8] mt-1 shrink-0" />
 <p className="text-[13px] italic text-[#a38c75] leading-relaxed">
 {memo.innerVoice}
 </p >
 </div>
 </div>
 )}

 {/* 折叠提示小箭头 */}
 {hasVoice && !isExpanded && (
 <div className="absolute bottom-2 right-3 text-[#d3c5b3]">
 <span className="text-[10px] tracking-widest font-sans">点击翻看背面</span>
 </div>
 )}
 </div>
 );
 })
 )}
 </div>
 </div>
 );
};

export default MemoApp;

// 补一个空状态用的图标，免得报错
const NotePencil = ({ size, weight, className }: any) => (
 <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} fill="currentColor" viewBox="0 0 256 256" className={className}>
 <path d="M227.32,73.37l-44.69-44.68a16,16,0,0,0-22.63,0L36.69,152A15.86,15.86,0,0,0,32,163.31V208a16,16,0,0,0,16,16H92.69A15.86,15.86,0,0,0,104,219.31L227.32,96A16,16,0,0,0,227.32,73.37ZM92.69,208H48V163.31l88-88L180.69,120ZM192,108.69,147.32,64l24-24L216,84.69Z"></path>
 </svg>
);
import React, { useState } from 'react';
import { runHuishen, HuishenResult } from '../../utils/huishen';

interface HuishenModalProps {
 isOpen: boolean;
 onClose: () => void;
 charId: string;
 charName: string;
 charPersona: string;
 userName: string;
 apiConfig: { baseUrl: string; apiKey: string; model: string };
 quotedText?: string;
 addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

const HuishenModal: React.FC<HuishenModalProps> = ({
 isOpen, onClose, charId, charName, charPersona, userName, apiConfig, quotedText, addToast,
}) => {
 const [text, setText] = useState('');
 const [sending, setSending] = useState(false);
 const [result, setResult] = useState<HuishenResult | null>(null);

 if (!isOpen) return null;

 const handleSend = async () => {
 if (!text.trim()) { addToast('写点什么再送出吧', 'info'); return; }
 setSending(true);
 try {
 const r = await runHuishen(charId, charName, charPersona, text.trim(), userName, apiConfig);
 setResult(r);
 } catch (e: any) {
 console.error('[回神] 失败:', e);
 addToast('回神失败：' + (e?.message || '未知错误'), 'error');
 } finally {
 setSending(false);
 }
 };

 const handleFinish = () => {
 setText('');
 setResult(null);
 onClose();
 };

 return (
 <div
 className="fixed inset-0 z-[9999] flex items-center justify-center p-5"
 style={{ background: 'rgba(8,10,26,0.94)', backdropFilter: 'blur(8px)' }}
 onClick={result ? undefined : onClose}
 >
 {/* 星点 */}
 <div className="absolute inset-0 overflow-hidden pointer-events-none">
 {Array.from({ length: 44 }).map((_, i) => {
 const size = 1 + (i % 3);
 const top = (i * 37) % 100;
 const left = (i * 53) % 100;
 const delay = (i % 10) * 0.4;
 return (
 <span
 key={i}
 style={{
 position: 'absolute',
 top: top + '%',
 left: left + '%',
 width: size + 'px',
 height: size + 'px',
 borderRadius: '50%',
 background: '#fff',
 opacity: 0.35 + (i % 4) * 0.15,
 animation: `hsTwinkle 3.2s ease-in-out ${delay}s infinite`,
 }}
 />
 );
 })}
 </div>
 <style>{`
 @keyframes hsTwinkle {
 0%, 100% { opacity: 0.15; transform: scale(0.85); }
 50% { opacity: 0.9; transform: scale(1.15); }
 }
 @keyframes hsLetterIn {
 from { opacity: 0; transform: translateY(14px); }
 to { opacity: 1; transform: translateY(0); }
 }
 `}</style>

 <div
 className="relative w-full max-w-sm rounded-3xl p-6"
 style={{
 background: 'linear-gradient(165deg, rgba(30,34,66,0.95), rgba(16,18,40,0.98))',
 border: '1px solid rgba(150,160,220,0.22)',
 boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
 maxHeight: '86vh',
 display: 'flex',
 flexDirection: 'column',
 }}
 onClick={e => e.stopPropagation()}
 >
 {/* ───── 还没送出：输入态 ───── */}
 {!result && (
 <>
 <div className="text-center mb-4">
 <div className="text-[17px] font-bold tracking-[0.3em] text-[#e8e6f5]">回 神</div>
 <div className="text-[10px] mt-1.5 text-[#9b9ac4] leading-relaxed">
 说出这一刻你真实的感受<br />他会听见，并记住
 </div>
 </div>

 {quotedText && (
 <div
 className="mb-3 px-3 py-2 rounded-xl text-[11px] leading-relaxed"
 style={{ background: 'rgba(255,255,255,0.06)', color: '#a9a8cf', border: '1px solid rgba(255,255,255,0.08)' }}
 >
 <span className="opacity-60">关于这句：</span>
 {quotedText.length > 60 ? quotedText.slice(0, 60) + '…' : quotedText}
 </div>
 )}

 <textarea
 value={text}
 onChange={e => setText(e.target.value)}
 disabled={sending}
 placeholder="他哪里不对劲了？让你难过了？&#10;或者，你想让他记住这一刻的好？"
 className="w-full rounded-2xl px-4 py-3 text-[13px] leading-relaxed outline-none resize-none"
 style={{
 minHeight: '120px',
 background: 'rgba(255,255,255,0.05)',
 border: '1px solid rgba(150,160,220,0.2)',
 color: '#e8e6f5',
 }}
 />

 <div className="flex gap-2.5 mt-4">
 <button
 onClick={onClose}
 disabled={sending}
 className="flex-1 py-2.5 rounded-2xl text-[13px] font-medium transition-colors"
 style={{ background: 'rgba(255,255,255,0.07)', color: '#9b9ac4' }}
 >
 算了
 </button>
 <button
 onClick={handleSend}
 disabled={sending}
 className="flex-1 py-2.5 rounded-2xl text-[13px] font-bold transition-all active:scale-95"
 style={{
 background: sending
 ? 'rgba(120,125,190,0.4)'
 : 'linear-gradient(135deg, #7c7fd4, #9a8fd8)',
 color: '#fff',
 }}
 >
 {sending ? '正在传达…' : '送 出'}
 </button>
 </div>
 </>
 )}

 {/* ───── 已收到回信：展信态 ───── */}
 {result && (
 <>
 <div className="text-center mb-4 shrink-0" style={{ animation: 'hsLetterIn .5s ease-out' }}>
 <div className="text-[11px] tracking-[0.25em] text-[#9b9ac4] mb-1">
 {result.sentiment === 'positive' ? '他把这一刻收好了' : '他听见了'}
 </div>
 <div className="text-[15px] font-bold tracking-widest text-[#e8e6f5]">
 {charName} 写给你的信
 </div>
 </div>

 <div
 className="flex-1 overflow-y-auto rounded-2xl px-4 py-4 mb-4"
 style={{
 background: 'rgba(255,255,255,0.055)',
 border: '1px solid rgba(150,160,220,0.18)',
 animation: 'hsLetterIn .6s ease-out .1s both',
 }}
 >
 <p
 className="text-[13px] whitespace-pre-wrap"
 style={{ color: '#dcdaf0', lineHeight: 2.05, letterSpacing: '0.02em' }}
 >
 {result.letterToUser}
 </p >
 </div>

 <button
 onClick={handleFinish}
 className="w-full py-2.5 rounded-2xl text-[13px] font-bold transition-all active:scale-95 shrink-0"
 style={{
 background: 'linear-gradient(135deg, #7c7fd4, #9a8fd8)',
 color: '#fff',
 animation: 'hsLetterIn .6s ease-out .2s both',
 }}
 >
 收下这封信
 </button>
 <div className="text-[9px] text-center mt-2.5 text-[#7a79a8] shrink-0">
 这封信已存进信箱，随时可以再翻开
 </div>
 </>
 )}
 </div>
 </div>
 );
};

export default HuishenModal;
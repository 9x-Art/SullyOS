import React, { useRef, useState } from 'react';
import { X, Camera, Sparkle } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { KanataSeasonProvider, useKanataSeason } from './KanataSeason';
import { KanataHolidayDialogue } from './KanataHolidayDialogue';
import ChristmasPhotoStudio from './ChristmasPhotoStudio';
import { CHRISTMAS_TITLES, christmasCompleted, type ChristmasPhase } from '../../utils/vrWorld/kanataChristmas';
import { CHRISTMAS_COSTUMES } from '../../utils/vrWorld/kanataChristmas';
import type { HolidayTalk } from '../../utils/vrWorld/kanataHolidayScenes';
import type { SARDialogueSpeaker } from '../../utils/vrWorld/sarClub';
import './kanata-christmas.css';

const NPCS: { id: SARDialogueSpeaker; name: string; icon: string }[] = [
    { id: 'caian', name: '凯恩', icon: '🎄' },
    { id: 'aiven', name: '艾文', icon: '🦕' },
];

const HubBody: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { userProfile, characters, addToast } = useOS();
    const { holiday, dialogueHoliday, phase, completed, christmas, error } = useKanataSeason();
    const [talk, setTalk] = useState<HolidayTalk | null>(null);
    const [photoOpen, setPhotoOpen] = useState(false);
    const saving = useRef(false);

    const active = holiday === 'christmas' && dialogueHoliday === 'christmas';
    const currentPhase: ChristmasPhase = phase ?? 'prelude';
    const done = christmasCompleted(christmas, currentPhase);
    const photoAvailable = active && phase === 'christmas' && completed.includes('caian') && completed.includes('aiven');

    return <div className="fixed inset-0 z-[540] flex items-end bg-black/60" role="presentation" onClick={() => { if (!saving.current && !talk) onClose(); }}>
        <section role="dialog" aria-modal="true" aria-label="圣诞活动"
            className="kanata-season-sheet w-full rounded-t-2xl p-5 text-[#f6efe2] bg-[#1a2236]"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 1rem)' }} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
                <div>
                    <div className="text-[10px] tracking-[0.28em] text-amber-200/70">SULLYOS · HOLIDAY EXPRESS</div>
                    <strong className="text-lg">圣诞活动 · {CHRISTMAS_TITLES[currentPhase]}</strong>
                </div>
                <button className="p-3" onClick={onClose} aria-label="关闭"><X size={20} /></button>
            </div>
            {error && <p className="text-xs text-rose-200 mb-3">{error}</p>}
            <p className="text-[11px] text-indigo-100/70 leading-relaxed mb-4">
                12.20 换上雪景，12.21 起筹备，12.24 中午 12 点开启平安夜，12.25 收礼物、拍合照，26 日恢复原景。
                每段按时段分别收录，错过前面也能接着看。
            </p>

            {active ? <>
                <div className="space-y-2.5">
                    {NPCS.map(({ id, name, icon }) => {
                        const finished = done.includes(id);
                        return <button key={id} type="button"
                            onClick={() => setTalk({ holiday: 'christmas', npc: id, phase: currentPhase })}
                            className="w-full min-h-[56px] flex items-center gap-3 rounded-xl bg-white/8 px-4 text-left active:scale-[0.99] transition-transform">
                            <span className="text-2xl">{icon}</span>
                            <div className="flex-1">
                                <div className="font-bold text-sm">{name} · {CHRISTMAS_TITLES[currentPhase]}</div>
                                <div className="text-[11px] text-indigo-100/60">
                                    {finished ? '这段回忆已收录，可回看' : phase === 'christmas' ? '收下礼物，听听 ta 的话' : '听 ta 讲一段节日故事'}
                                </div>
                            </div>
                            <span className="text-[11px] text-amber-200/80">{finished ? '已收录 ✓' : '前往 ›'}</span>
                        </button>;
                    })}
                    <button type="button" disabled={!photoAvailable}
                        onClick={() => setPhotoOpen(true)}
                        className="w-full min-h-[56px] flex items-center gap-3 rounded-xl bg-amber-200/12 disabled:opacity-40 px-4 text-left">
                        <Camera size={22} className="text-amber-200" />
                        <div className="flex-1">
                            <div className="font-bold text-sm">圣诞合照</div>
                            <div className="text-[11px] text-indigo-100/60">
                                {photoAvailable ? '邀请自己的角色合影，留存图鉴' : '12.25 收齐两人礼物后解锁'}
                            </div>
                        </div>
                        <span className="text-[11px] text-amber-200/80">{photoAvailable ? '拍照 ›' : '待解锁'}</span>
                    </button>
                </div>
                <div className="mt-4 flex items-center gap-1.5 text-[10px] text-indigo-100/45">
                    <Sparkle size={12} /> 节日装扮 {CHRISTMAS_COSTUMES.length} 套 · 桌宠圣诞衣柜与 3D 家园「圣诞小屋」同步开放
                </div>
            </> : <>
                <div className="rounded-xl bg-white/6 p-4 text-center text-sm text-indigo-100/75">
                    圣诞活动未开启（12.20 — 12.25）
                </div>
            </>}
        </section>

        {talk && <KanataHolidayDialogue {...talk} userName={userProfile.name || '我'} saving={saving}
            onClose={() => setTalk(null)}
            onPhoto={photoAvailable ? () => { setTalk(null); setPhotoOpen(true); } : undefined} />}
        {photoOpen && photoAvailable && <ChristmasPhotoStudio user={userProfile} characters={characters}
            onClose={() => setPhotoOpen(false)} />}
    </div>;
};

export const ChristmasEventHub: React.FC<{ onClose: () => void }> = ({ onClose }) =>
    <KanataSeasonProvider><HubBody onClose={onClose} /></KanataSeasonProvider>;

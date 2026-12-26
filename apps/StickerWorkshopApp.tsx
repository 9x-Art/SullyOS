/**
 * 表情工坊 App（上游 #989 捏人表情包，本地 fork 2026-12-16 移植）。
 *
 * 把角色的捏人造型（chibiStudio.vectorPet.project）套 56 种预设动作逐帧渲染，
 * 导出 GIF / 动态 PNG 表情包，或导出 1024×1024 透明立绘。
 * 按用户确认：砍掉上游的"寄到私聊专属表情"（依赖桌宠 DB + 云签收），只保留导出功能。
 *
 * 渲染底座是 public/like520/vector-studio/ 下的独立 JS（运行时动态加载）。
 */
import React, { useState } from 'react';
import { useOS } from '../context/OSContext';
import { AppID, type CharacterProfile } from '../types';
import StickerWorkshop from '../components/character/StickerWorkshop';
import { segmentedProject } from '../utils/desktopPet/runtime';
import './stickerWorkshopApp.css';

const StickerWorkshopApp: React.FC = () => {
    const { characters, closeApp, activeCharacterId, setActiveCharacterId } = useOS();
    const [pickedId, setPickedId] = useState<string | null>(activeCharacterId || null);
    const picked = characters.find(c => c.id === pickedId) || null;

    const goBack = () => { setPickedId(null); setActiveCharacterId(''); };

    if (!picked) {
        return <div className="sw-app">
            <header className="sw-app-head">
                <button type="button" aria-label="返回桌面" onClick={closeApp}>✕</button>
                <b>表情工坊</b>
            </header>
            <p className="sw-app-hint">选一个角色，用 TA 的捏人造型做动态表情或透明立绘。动态表情需要角色在造型室保存过分片素体 01 或 02。</p>
            <div className="sw-app-list">
                {characters.map(char => {
                    const hasAnimated = !!segmentedProject(char);
                    const hasLook = !!char.chibiStudio?.vectorPet?.project;
                    return <button key={char.id} type="button" className="sw-app-char" onClick={() => setPickedId(char.id)}>
                        <span className="sw-app-avatar">
                            {char.avatar ? <img src={char.avatar} alt="" /> : <span>{char.name.slice(0, 1)}</span>}
                        </span>
                        <span className="sw-app-char-meta">
                            <strong>{char.name}</strong>
                            <small>{hasAnimated ? '动态表情 + 透明立绘' : hasLook ? '透明立绘' : '暂无造型，去造型室捏一个'}</small>
                        </span>
                    </button>;
                })}
                {!characters.length && <p className="sw-app-empty">还没有角色，先去神经链接添加一个吧。</p>}
            </div>
        </div>;
    }

    return <div className="sw-app">
        <header className="sw-app-head">
            <button type="button" aria-label="返回角色列表" onClick={goBack}>‹</button>
            <b>{picked.name} · 表情工坊</b>
        </header>
        <StickerWorkshop char={picked} standalone />
    </div>;
};

export default StickerWorkshopApp;

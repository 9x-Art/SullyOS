import React from 'react';
import type { APIConfig, CharacterProfile, SpriteConfig, UserProfile } from '../../../types';
import type { QixiEventChatCard } from '../../../utils/qixiChatCard';

// 本地精简存根：七夕《星月梦境童话》整套未搬，仅保留类型与占位提示，
// 保证「特别时光」入口与圣诞《第五分钟》完整可用。
export const QIXI_DEMO_RECORD_KEY = 'qixi_2026_dual_layer_v7';
export const QIXI_MODEL_API_CALL_COUNT = 4;

export type QixiSessionMode = 'fresh' | 'replay';
export interface QixiGameV8 {
    version: 8;
    stage: string;
    sceneIndex: number;
    decisions?: Record<string, string[]>;
    results?: Record<string, string[]>;
    [key: string]: unknown;
}
export interface QixiReplaySnapshot {
    version: 8;
    bundle: unknown;
    game: QixiGameV8;
}
export interface QixiReturnPayload {
    message: string;
    card: QixiEventChatCard;
    replaySnapshot: QixiReplaySnapshot;
}

type Props = {
    char: CharacterProfile;
    user: UserProfile;
    apiConfig: APIConfig;
    onClose: () => void;
    sessionMode?: QixiSessionMode;
    replaySnapshot?: QixiReplaySnapshot | null;
    onReturnToChat?: (payload: QixiReturnPayload) => Promise<void> | void;
    onPortraitConfigSave?: (config: SpriteConfig) => void;
};

export const QixiDemoSession: React.FC<Props> = ({ char, onClose }) => (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-6">
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center text-slate-700">
            <div className="text-2xl mb-2">✦</div>
            <h3 className="font-bold text-base mb-2">{char.name} · 星月梦境童话</h3>
            <p className="text-xs text-slate-500 leading-relaxed mb-4">
                七夕《星月梦境童话》暂未在本地实装，当前可体验「圣诞 · 第五分钟」特别活动。
            </p>
            <button onClick={onClose} className="px-6 py-2 rounded-xl bg-violet-500 text-white text-sm font-bold">返回</button>
        </div>
    </div>
);

import React from 'react';
import type { APIConfig } from '../../types';

// 本地精简版：节日活动弹窗里的 API 配置入口，直接编辑全局主对话 API。
type Props = {
    slotName?: string;
    allowFollow?: boolean;
    value?: APIConfig;
    onCommit?: (next?: APIConfig | null) => void;
    helperText?: string;
    meta?: Record<string, unknown>;
};

export default function ApiSlotEditor({ value, onCommit, helperText }: Props) {
    const [baseUrl, setBaseUrl] = React.useState(value?.baseUrl || '');
    const [apiKey, setApiKey] = React.useState(value?.apiKey || '');
    const [model, setModel] = React.useState(value?.model || '');
    const commit = () => {
        if (!baseUrl.trim() || !apiKey.trim() || !model.trim()) return;
        onCommit?.({ ...(value || {}), baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), model: model.trim() } as APIConfig);
    };
    return <div className="space-y-2.5 text-xs text-slate-600">
        <label className="block">API 地址<input value={baseUrl} onChange={e => setBaseUrl(e.target.value)} onBlur={commit}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" placeholder="https://…/v1" /></label>
        <label className="block">API Key<input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} onBlur={commit}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" placeholder="sk-…" /></label>
        <label className="block">模型名<input value={model} onChange={e => setModel(e.target.value)} onBlur={commit}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" placeholder="模型名" /></label>
        {helperText && <p className="text-[11px] text-slate-400">{helperText}</p>}
    </div>;
}

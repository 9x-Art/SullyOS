import { useEffect, useState } from 'react';
import { getMemoryStatus, subscribeMemoryStatus, type MemoryStatusEntry } from '../utils/memoryPalace/statusStore';

/**
 * 记忆状态灯（T2-P1）：把最近一次记忆召回结果用一盏小灯显示出来。
 * 之前召回失败会被 console.warn 静默吞掉，用户在聊天里完全无感；
 * 现在在记忆宫殿选人页每个角色卡片下亮一盏灯，开 app 就能看到健康度。
 */
export function MemoryStatusBadge({ charId, enabled }: { charId: string; enabled?: boolean }) {
    const [entry, setEntry] = useState<MemoryStatusEntry | undefined>(() => getMemoryStatus(charId));

    useEffect(() => {
        setEntry(getMemoryStatus(charId));
        return subscribeMemoryStatus(() => setEntry(getMemoryStatus(charId)));
    }, [charId]);

    if (!entry) {
        const color = enabled ? '#d1d5db' : '#e2e8f0';
        const label = enabled ? '尚未召回' : '未启用';
        return <Pill color={color} label={label} title={enabled ? '还没有过召回记录' : '记忆宫殿未开启'} />;
    }

    const MAP = {
        ok: { c: '#22c55e', t: `已召回 ${entry.chars} 字` },
        empty: { c: '#f59e0b', t: '无相关记忆' },
        skipped: { c: '#9ca3af', t: entry.reason || '已跳过' },
        error: { c: '#ef4444', t: `召回失败：${entry.reason || '未知'}` },
    } as const;
    const info = MAP[entry.status];
    return (
        <Pill
            color={info.c}
            label={info.t}
            title={`${info.t}（${new Date(entry.ts).toLocaleTimeString()}）`}
        />
    );
}

function Pill({ color, label, title }: { color: string; label: string; title: string }) {
    return (
        <span
            title={title}
            style={{
                fontSize: 10,
                color,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                lineHeight: 1.4,
            }}
        >
            <span
                style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: color,
                    display: 'inline-block',
                    flexShrink: 0,
                    boxShadow: `0 0 0 3px ${color}22`,
                }}
            />
            {label}
        </span>
    );
}

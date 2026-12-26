import React, { useCallback, useEffect, useRef, useState } from 'react';
import ConfirmDialog from '../components/os/ConfirmDialog';

export interface ConfirmRequestOptions {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'warning' | 'info';
    /** 本地 ConfirmDialog 不支持延迟确认，此参数保留兼容但忽略 */
    confirmDelaySeconds?: number;
}

/**
 * 基于 Promise 的应用内二次确认 Hook（上游 PR #909）。
 * 本地 ConfirmDialog 无 portal/zIndex 参数，按需忽略；其余行为与上游一致。
 */
export function useConfirmDialog(_options?: { portal?: boolean; zIndex?: number }): {
    requestConfirm: (req: ConfirmRequestOptions) => Promise<boolean>;
    confirmDialog: React.ReactNode;
} {
    const [pending, setPending] = useState<ConfirmRequestOptions | null>(null);
    const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);

    const settle = useCallback((confirmed: boolean) => {
        const resolve = resolverRef.current;
        resolverRef.current = null;
        setPending(null);
        resolve?.(confirmed);
    }, []);

    const requestConfirm = useCallback((req: ConfirmRequestOptions): Promise<boolean> => {
        if (resolverRef.current) {
            const prevResolve = resolverRef.current;
            resolverRef.current = null;
            prevResolve(false);
        }
        return new Promise<boolean>((resolve) => {
            resolverRef.current = resolve;
            setPending(req);
        });
    }, []);

    useEffect(() => () => {
        const resolve = resolverRef.current;
        resolverRef.current = null;
        resolve?.(false);
    }, []);

    const confirmDialog = (
        <ConfirmDialog
            isOpen={!!pending}
            title={pending?.title ?? ''}
            message={pending?.message ?? ''}
            confirmText={pending?.confirmText ?? '确认'}
            cancelText={pending?.cancelText ?? '取消'}
            variant={pending?.variant ?? 'danger'}
            onConfirm={() => settle(true)}
            onCancel={() => settle(false)}
        />
    );

    return { requestConfirm, confirmDialog };
}

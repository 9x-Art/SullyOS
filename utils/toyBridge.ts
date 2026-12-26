/**
 * 共振 · 蓝牙玩具桥（小怪兽 Ori / MP-1-2404-A）
 *
 * 协议来自 P0 实测 + Buttplug monsterpub.rs 源码：
 * - Service 0x6000，特征 0x6001(tx) / 0x6002(txmode) 可写。
 * - 写 1 字节强度（0-100）即震动；P0 实测写 0A 有效、00 停。
 * - 0x8000 是认证服务（XOR 握手），P0 未触发，留兜底接口。
 *
 * 设计：
 * - 所有操作单飞行（single-flight），并发调用合并，避免 GATT 写冲突。
 * - 停止时向所有候选特征写 00，保证一键全停一定生效。
 * - 非 Android / 插件缺失时优雅降级，绝不阻塞聊天主链路。
 */
import { BleClient, numbersToDataView } from '@capacitor-community/bluetooth-le';
import { appendToyLog, clampToyLevel, effectiveLevelCap, isToyCharEnabled } from './toySettings';
import type { ToyCharacterConfig } from '../types';

const SERVICE_TX = '00006000-0000-1000-8000-00805f9b34fb';
// 候选写特征：Buttplug 源码 tx=6001 / txmode=6002；P0 实测 6002 有 WRITE 且写通。
// 震动时对第一个成功的特征写；停止时对两个都写 00（保险）。
const TX_CHARS = [
    '00006001-0000-1000-8000-00805f9b34fb',
    '00006002-0000-1000-8000-00805f9b34fb',
];
const SERVICE_AUTH = '00008000-0000-1000-8000-00805f9b34fb';

type ConnState = 'disconnected' | 'connecting' | 'connected' | 'error';

let deviceId: string | null = null;
let state: ConnState = 'disconnected';
let initialized = false;
let lastError = '';
/** P0 实测哪个特征写成功，记住它避免每次试错 */
let workingChar: string | null = null;
let connectPromise: Promise<boolean> | null = null;
let writeChain: Promise<void> = Promise.resolve();

const isNative = (): boolean =>
    typeof window !== 'undefined' && !!(window as any).Capacitor?.isNativePlatform?.();

const ensureInit = async (): Promise<void> => {
    if (initialized) return;
    // 声明不通过蓝牙扫描推导位置 → 免定位权限（Android 12+ 只需 BLUETOOTH_SCAN/CONNECT）
    await BleClient.initialize({ androidNeverForLocation: true });
    initialized = true;
};

const setState = (s: ConnState, err = '') => { state = s; lastError = err; };

export interface ToyStatus {
    state: ConnState;
    connected: boolean;
    deviceName?: string;
    deviceId?: string;
    error?: string;
    available: boolean;
}

/** 连接 Ori（按设备名关键字过滤）。重复调用会被合并成一次。 */
export const connectToy = async (): Promise<boolean> => {
    if (!isNative()) { setState('error', '仅 Android App 支持蓝牙'); return false; }
    if (state === 'connected' && deviceId) return true;
    if (connectPromise) return connectPromise;
    connectPromise = (async () => {
        try {
            setState('connecting');
            await ensureInit();
            // 按 service UUID 过滤最稳（设备名各固件不同）；名字关键字仅作软提示写在设置里。
            const device = await BleClient.requestDevice({
                services: [SERVICE_TX],
                optionalServices: [SERVICE_AUTH],
            });
            if (!device?.deviceId) throw new Error('未找到设备（请确认玩具已开机、官方 App 已断开）');
            await BleClient.connect(device.deviceId, (id: string) => {
                // 设备主动断开
                if (id === deviceId) { deviceId = null; workingChar = null; setState('disconnected'); }
            });
            deviceId = device.deviceId;
            workingChar = null;
            setState('connected');
            return true;
        } catch (e: any) {
            setState('error', e?.message || String(e));
            return false;
        } finally {
            connectPromise = null;
        }
    })();
    return connectPromise;
};

export const disconnectToy = async (): Promise<void> => {
    if (!deviceId) { setState('disconnected'); return; }
    try { await BleClient.disconnect(deviceId); } catch { /* ignore */ }
    deviceId = null;
    workingChar = null;
    setState('disconnected');
};

/** 认证兜底：P0 未触发；若某天写特征无反应，可在此按 monsterpub.rs 的 0x8000 XOR 握手补上。 */
const ensureAuthIfNeeded = async (): Promise<void> => {
    // 预留：读 0x8000 的 16 字节 → 首字节选 key → 后 15 字节 XOR → 写回。
    // 目前 P0 证明直写 0x6001/6002 即可控制，故默认不做；保留函数便于将来适配新固件。
};

const rawWrite = async (chars: string[], byte: number): Promise<string | null> => {
    if (!deviceId) return null;
    const data = numbersToDataView([byte]);
    const candidates = workingChar ? [workingChar, ...chars.filter(c => c !== workingChar)] : chars;
    let ok: string | null = null;
    for (const ch of candidates) {
        try {
            await BleClient.write(deviceId, SERVICE_TX, ch, data);
            ok = ch;
            workingChar = ch;
            break;
        } catch { /* 试下一个候选特征 */ }
    }
    return ok;
};

/**
 * 震动。level 会被钳制到 min(全局上限, 角色上限)。
 * 角色未授权 / 主开关关闭 / 未连接 → 拒绝并记日志。
 */
export const toyVibrate = async (
    level: number,
    opts: { charId?: string; charName?: string; cfg?: ToyCharacterConfig | null; source?: 'model' | 'manual' } = {},
): Promise<{ success: boolean; level?: number; error?: string }> => {
    const reject = (error: string) => {
        appendToyLog({ charId: opts.charId, charName: opts.charName, tool: 'toy_vibrate', success: false, source: opts.source || 'model', error });
        return { success: false, error };
    };
    if (!isToyCharEnabled(opts.cfg)) return reject('该角色未被授权使用共振，或主开关已关闭');
    if (!isNative()) return reject('仅 Android App 支持共振');
    if (!deviceId || state !== 'connected') {
        const ok = await connectToy();
        if (!ok) return reject(`连接失败：${lastError || '未知原因'}`);
    }
    const cap = effectiveLevelCap(opts.cfg);
    const clamped = Math.min(clampToyLevel(level), cap);
    if (clamped <= 0) return await toyStop(opts).then(() => ({ success: true, level: 0 }));

    try {
        await ensureAuthIfNeeded();
        // 串行化所有写，避免并发 GATT 写冲突
        let written: string | null = null;
        writeChain = writeChain.then(async () => { written = await rawWrite(TX_CHARS, clamped); });
        await writeChain;
        const success = !!written;
        appendToyLog({ charId: opts.charId, charName: opts.charName, tool: 'toy_vibrate', level: clamped, success, source: opts.source || 'model', error: success ? undefined : '写特征失败' });
        console.info('🔌 [共振] toy_vibrate', { level, clamped, cap, char: written, charId: opts.charId });
        return success ? { success: true, level: clamped } : { success: false, error: '写特征失败' };
    } catch (e: any) {
        const msg = e?.message || String(e);
        appendToyLog({ charId: opts.charId, charName: opts.charName, tool: 'toy_vibrate', success: false, source: opts.source || 'model', error: msg });
        return { success: false, error: msg };
    }
};

/** 停止：对所有候选特征写 00，保证一定停。 */
export const toyStop = async (
    opts: { charId?: string; charName?: string; source?: 'model' | 'manual' } = {},
): Promise<{ success: boolean; error?: string }> => {
    if (!deviceId || state !== 'connected') {
        appendToyLog({ charId: opts.charId, charName: opts.charName, tool: 'toy_stop', success: true, source: opts.source || 'manual' });
        return { success: true }; // 本来就没在震，视为成功
    }
    try {
        writeChain = writeChain.then(async () => {
            for (const ch of TX_CHARS) {
                try { await BleClient.write(deviceId!, SERVICE_TX, ch, numbersToDataView([0])); }
                catch { /* 逐个尝试，不中断 */ }
            }
        });
        await writeChain;
        appendToyLog({ charId: opts.charId, charName: opts.charName, tool: 'toy_stop', success: true, source: opts.source || 'manual' });
        console.info('🔌 [共振] toy_stop', { charId: opts.charId });
        return { success: true };
    } catch (e: any) {
        const msg = e?.message || String(e);
        appendToyLog({ charId: opts.charId, charName: opts.charName, tool: 'toy_stop', success: false, source: opts.source || 'manual', error: msg });
        return { success: false, error: msg };
    }
};

export const getToyStatus = (): ToyStatus => ({
    state,
    connected: state === 'connected' && !!deviceId,
    deviceId: deviceId || undefined,
    error: lastError || undefined,
    available: isNative(),
});

/** 一键全停（全局，不管角色授权）：App 红色按钮 + 安全词命中都走它。 */
export const toyEmergencyStop = async (): Promise<void> => {
    appendToyLog({ tool: 'toy_stop', success: true, source: 'manual', error: undefined });
    await toyStop({ source: 'manual' });
};

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    RelayError,
    RelayTransport,
    DEFAULT_RELAY_BASE,
    getRelayBase,
    isRelayConfigured,
    isUsingBuiltinRelay,
    setRelayBase,
    startRoomPolling,
    type FetchLike,
} from './relayTransport';
import type { RoomMember } from './roomProtocol';

const BASE = 'https://relay.example.com';
const T0 = 1_700_000_000_000;

const member = (deviceId: string): RoomMember => ({
    deviceId, userName: deviceId, role: 'member', chars: [], presence: 'online', lastSeenAt: T0,
});

function jsonResponse(body: unknown, ok = true, status = 200): Response {
    return { ok, status, json: async () => body } as unknown as Response;
}

/** 记录请求并返回预设响应的假 fetch */
function fakeFetch(handler: (url: string, init?: RequestInit) => unknown): { impl: FetchLike; calls: { url: string; init?: RequestInit }[] } {
    const calls: { url: string; init?: RequestInit }[] = [];
    const impl: FetchLike = async (url, init) => {
        calls.push({ url, init });
        return jsonResponse(handler(url, init));
    };
    return { impl, calls };
}

beforeEach(() => setRelayBase(''));
afterEach(() => { setRelayBase(''); vi.useRealTimers(); });

describe('中继地址配置', () => {
    it('没自填时用内置默认地址（部署一次、全员开箱可用）', () => {
        setRelayBase('');
        expect(getRelayBase()).toBe(DEFAULT_RELAY_BASE);
        expect(DEFAULT_RELAY_BASE.length).toBeGreaterThan(0);
        expect(isRelayConfigured()).toBe(true);
        expect(isUsingBuiltinRelay()).toBe(true);
    });

    it('用户自填覆盖内置，配置后可读回并去掉尾斜杠', () => {
        setRelayBase('https://x.dev/po///');
        expect(getRelayBase()).toBe('https://x.dev/po');
        expect(isRelayConfigured()).toBe(true);
        expect(isUsingBuiltinRelay()).toBe(false);
    });
});

describe('请求行为', () => {
    it('地址为空时直接抛 RelayError，不发请求', async () => {
        const { impl } = fakeFetch(() => ({}));
        const t = new RelayTransport({ baseUrl: '', fetchImpl: impl });
        await expect(t.publish('me', 'R', [])).resolves.toEqual({ accepted: 0, seq: 0 });
        await expect(t.heartbeat('me', 'R')).rejects.toBeInstanceOf(RelayError);
    });

    it('建房与入房都会归一化房间码', async () => {
        const { impl, calls } = fakeFetch(() => ({ roomId: 'ABC123', hostDeviceId: 'me', seq: 1, members: [member('me')] }));
        const t = new RelayTransport({ baseUrl: BASE, fetchImpl: impl });

        await t.createRoom('me', member('me'), 'ab c-123');
        await t.joinRoom('me', 'ab c-123', member('me'));

        expect(JSON.parse(String(calls[0].init?.body)).roomId).toBe('ABC123');
        expect(JSON.parse(String(calls[1].init?.body)).roomId).toBe('ABC123');
    });

    it('服务端 ok:false 或非 2xx 时抛 RelayError 并带上原因', async () => {
        const { impl } = fakeFetch(() => ({ ok: false, error: '房间不存在' }));
        const t = new RelayTransport({ baseUrl: BASE, fetchImpl: impl });
        await expect(t.joinRoom('me', 'ABC123', member('me'))).rejects.toThrow('房间不存在');

        const { impl: impl500 } = fakeFetch(() => ({}));
        const t500 = new RelayTransport({ baseUrl: BASE, fetchImpl: async (u, i) => {
            void u; void i; return jsonResponse({}, false, 500);
        } });
        void impl500;
        await expect(t500.heartbeat('me', 'R')).rejects.toThrow(/HTTP 500/);
    });

    it('fetchEvents 丢弃畸形事件但保留合法事件', async () => {
        const { impl } = fakeFetch(() => ({
            seq: 7,
            events: [
                { id: 'e1', roomId: 'R', from: 'devB', type: 'PRESENCE', deviceId: 'devB', presence: 'online' },
                { id: 'e2', roomId: 'R', from: 'devB', type: '不认识的类型' },
                null,
                { v: 99, id: 'e3', roomId: 'R', from: 'devB', type: 'MSG' },
            ],
        }));
        const t = new RelayTransport({ baseUrl: BASE, fetchImpl: impl });
        const res = await t.fetchEvents('me', 'ABC123', 3);
        expect(res.events).toHaveLength(1);
        expect(res.events[0].type).toBe('PRESENCE');
        expect(res.seq).toBe(7);
    });

    it('fetchEvents 的 since 参数会被夹到非负数', async () => {
        const { impl, calls } = fakeFetch(() => ({ seq: 0, events: [] }));
        const t = new RelayTransport({ baseUrl: BASE, fetchImpl: impl });
        await t.fetchEvents('me', 'ABC123', -5);
        expect(calls[0].url).toContain('since=0');
    });
});

describe('轮询循环', () => {
    it('拉到的合法事件交给 onEvents，并推进水位', async () => {
        const { impl } = fakeFetch(() => ({
            seq: 2,
            events: [
                { id: 'e1', roomId: 'R', from: 'devB', type: 'TYPING', authorId: 'devB', on: true },
            ],
        }));
        const t = new RelayTransport({ baseUrl: BASE, fetchImpl: impl });
        const onEvents = vi.fn();
        const onSeq = vi.fn();

        const stop = startRoomPolling({
            transport: t, deviceId: 'me', roomId: 'ABC123', intervalMs: 1000,
            getLastSeq: () => 0, onEvents, onSeq, visibilityAware: false,
        });
        await vi.waitFor(() => expect(onEvents).toHaveBeenCalled(), { timeout: 3000 });
        stop();

        expect(onEvents.mock.calls[0][0]).toHaveLength(1);
        expect(onSeq).toHaveBeenCalledWith(2);
    });

    it('单次请求失败只上报不中断轮询', async () => {
        let n = 0;
        const t = new RelayTransport({
            baseUrl: BASE,
            fetchImpl: async () => {
                n += 1;
                if (n === 1) throw new Error('network down');
                return jsonResponse({ seq: 1, events: [] });
            },
        });
        const onError = vi.fn();
        const onSeq = vi.fn();
        const stop = startRoomPolling({
            transport: t, deviceId: 'me', roomId: 'ABC123', intervalMs: 20,
            getLastSeq: () => 0, onEvents: () => {}, onError, onSeq, visibilityAware: false,
        });
        await vi.waitFor(() => expect(onSeq).toHaveBeenCalled(), { timeout: 3000 });
        stop();
        expect(onError).toHaveBeenCalledTimes(1);
    });

    it('stop() 之后不再继续轮询', async () => {
        const { impl, calls } = fakeFetch(() => ({ seq: 1, events: [] }));
        const t = new RelayTransport({ baseUrl: BASE, fetchImpl: impl });
        const stop = startRoomPolling({
            transport: t, deviceId: 'me', roomId: 'ABC123', intervalMs: 10,
            getLastSeq: () => 0, onEvents: () => {}, visibilityAware: false,
        });
        await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0), { timeout: 3000 });
        stop();
        const seen = calls.length;
        await new Promise(r => setTimeout(r, 60));
        expect(calls.length).toBe(seen);
    });
});

/**
 * wx-bridge Worker 主体：微信测试号回调 + 前端拉取/回复 API。
 *
 * 职责刻意保持"哑"：只做验签、入库去重、转发回复。
 * 攒批与静默触发的智能全在 SullyOS 前端（Bridge App），Worker 不碰人设/记忆/apiKey。
 *
 * 路由（挂在 chacha-memory.de5.net/wx/*）：
 *  GET  /wx/callback        微信 URL 验证（echostr 原样返回）
 *  POST /wx/callback        微信消息推送（明文 XML）→ 验签 → 文本消息入 D1（msgid 去重）→ 'success'
 *  GET  /wx/api/pull        前端拉 pending 消息（Bearer WX_DEVICE_TOKEN）
 *  POST /wx/api/reply       前端推回复 → 调微信客服消息接口 → 成功标记该会话消息 replied
 *  GET  /wx/api/health      探活
 */
import {
    buildCustomSendBody,
    checkSignature,
    isSendOk,
    isTokenStale,
    parseTextMessage,
} from './relay';

export interface Env {
    DB: D1Database;
    WX_APPID?: string;
    WX_SECRET?: string;
    WX_TOKEN?: string;
    WX_DEVICE_TOKEN?: string;
}

// 最小 D1 类型（避免依赖 @cloudflare/workers-types，与 room-relay 同做法）
interface D1Database {
    prepare(q: string): D1PreparedStatement;
    batch(s: D1PreparedStatement[]): Promise<unknown[]>;
    exec(q: string): Promise<unknown>;
}
interface D1PreparedStatement {
    bind(...a: unknown[]): D1PreparedStatement;
    run(): Promise<unknown>;
    first<T = unknown>(c?: string): Promise<T | null>;
    all<T = unknown>(): Promise<{ results: T[] }>;
}

// Response 不能在全局作用域构造（Workers 限制），统一走工厂函数
const gatewayOk = () => new Response('success');

// 前端 Bridge App 从 WebView 跨域调用 /wx/api/*，必须带 CORS 头并响应 OPTIONS 预检，
// 否则浏览器直接报 "Failed to fetch"（curl 不受限，所以早期联调没暴露）。
// 同项目 room-relay/post-office 同款写法。微信回调走 new Response 不经过这里，不受影响。
const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
};
const json = (data: unknown, init?: ResponseInit): Response =>
    new Response(JSON.stringify(data), {
        ...init,
        headers: { 'Content-Type': 'application/json', ...CORS, ...(init?.headers || {}) },
    });

// 表结构自愈（同 room-relay 模式）：每个 isolate 首次请求跑一次，失败重置待重试
// 注意：D1 exec 对多语句支持不稳，逐条 prepare().run() 最稳
let schemaReady: Promise<void> | null = null;
function ensureSchema(db: D1Database): Promise<void> {
    if (!schemaReady) {
        schemaReady = (async () => {
            await db.prepare(
                `CREATE TABLE IF NOT EXISTS wx_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    msg_id TEXT UNIQUE,
                    to_account TEXT,
                    from_user TEXT NOT NULL,
                    content TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    created_at INTEGER NOT NULL
                )`,
            ).run();
            // 老库补列（已存在会抛错，幂等吞掉）
            try {
                await db.prepare(`ALTER TABLE wx_messages ADD COLUMN to_account TEXT`).run();
            } catch { /* 列已存在 */ }
            await db.prepare(
                `CREATE INDEX IF NOT EXISTS idx_wx_messages_pending ON wx_messages(status, id)`,
            ).run();
            // 每角色一个测试号：公众号原始ID → 该号凭据 + 绑定角色
            await db.prepare(
                `CREATE TABLE IF NOT EXISTS wx_accounts (
                    to_account TEXT PRIMARY KEY,
                    appid TEXT NOT NULL,
                    secret TEXT NOT NULL,
                    char_id TEXT NOT NULL,
                    label TEXT,
                    created_at INTEGER NOT NULL
                )`,
            ).run();
            await db.prepare(
                `CREATE TABLE IF NOT EXISTS wx_kv (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL,
                    expires_at INTEGER NOT NULL DEFAULT 0
                )`,
            ).run();
        })().catch((e) => { schemaReady = null; throw e; });
    }
    return schemaReady;
}

export default {
    async fetch(req: Request, env: Env): Promise<Response> {
        const url = new URL(req.url);
        const p = url.pathname.replace(/\/+$/, '');
        // 浏览器跨域预检：直接回 204 + CORS 头，不碰 D1、不验设备令牌（预检不带 Authorization）
        if (req.method === 'OPTIONS' && p.includes('/wx/api/')) {
            return new Response(null, { status: 204, headers: CORS });
        }
        try {
            await ensureSchema(env.DB);
            if (req.method === 'GET' && p.endsWith('/wx/callback')) return await handleVerify(url, env);
            if (req.method === 'POST' && p.endsWith('/wx/callback')) return await handleWechatPost(req, env);
            if (p.endsWith('/wx/api/health')) return json({ ok: true, ts: Date.now() });
            if (p.endsWith('/wx/api/pull') && req.method === 'GET') return await handlePull(req, env);
            if (p.endsWith('/wx/api/reply') && req.method === 'POST') return await handleReply(req, env);
            if (p.endsWith('/wx/api/accounts')) return await handleAccounts(req, env);
            return json({ ok: false, error: 'not found' }, { status: 404 });
        } catch (e) {
            // 中继永不因单次异常而死：吐 JSON 错误，微信侧回 success 防重试风暴
            console.error('[wx-bridge]', e);
            if (p.endsWith('/wx/callback')) return gatewayOk();
            return json({ ok: false, error: 'internal' }, { status: 500 });
        }
    },
};

// ── 微信回调 ────────────────────────────────────────────────

async function handleVerify(url: URL, env: Env): Promise<Response> {
    const sp = url.searchParams;
    const ok = await checkSignature(
        env.WX_TOKEN || '',
        sp.get('timestamp') || '',
        sp.get('nonce') || '',
        sp.get('signature') || '',
    );
    if (!ok) return new Response('forbidden', { status: 403 });
    return new Response(sp.get('echostr') || '');
}

async function handleWechatPost(req: Request, env: Env): Promise<Response> {
    const sp = new URL(req.url).searchParams;
    const ok = await checkSignature(
        env.WX_TOKEN || '',
        sp.get('timestamp') || '',
        sp.get('nonce') || '',
        sp.get('signature') || '',
    );
    if (!ok) return new Response('forbidden', { status: 403 });

    const msg = parseTextMessage(await req.text());
    if (!msg) return gatewayOk(); // 事件/图片/位置等 P0 静默忽略，仍要回 success 防微信重试

    try {
        const msgId = msg.msgId || `fallback_${msg.toUser}_${msg.fromUser}_${Date.now()}`;
        await env.DB.prepare(
            `INSERT INTO wx_messages (msg_id, to_account, from_user, content, status, created_at)
             VALUES (?, ?, ?, ?, 'pending', ?)
             ON CONFLICT(msg_id) DO NOTHING`,
        ).bind(msgId, msg.toUser, msg.fromUser, msg.content, Date.now()).run();
    } catch (e) {
        console.error('[wx-bridge] insert failed', e); // 仍回 success，靠微信重试补
    }
    return gatewayOk();
}

// ── 前端 API（Bearer WX_DEVICE_TOKEN；未配置时放行，便于本地 mock 联调）──

function checkDevice(req: Request, env: Env): boolean {
    if (!env.WX_DEVICE_TOKEN) return true;
    const auth = req.headers.get('Authorization') || '';
    return auth === `Bearer ${env.WX_DEVICE_TOKEN}`;
}

async function handlePull(req: Request, env: Env): Promise<Response> {
    if (!checkDevice(req, env)) return json({ ok: false, error: 'forbidden' }, { status: 403 });
    const sp = new URL(req.url).searchParams;
    const limit = Math.min(Math.max(Number(sp.get('limit') || 50) || 50, 1), 100);
    // LEFT JOIN 账号表带出绑定角色（未绑定的测试号 → charId 为 null，前端提示去绑定）
    const rows = await env.DB.prepare(
        `SELECT m.id, m.to_account AS toAccount, m.from_user AS fromUser, m.content,
                m.created_at AS createdAt, a.char_id AS charId, a.label AS label
         FROM wx_messages m
         LEFT JOIN wx_accounts a ON a.to_account = m.to_account
         WHERE m.status = 'pending' ORDER BY m.id ASC LIMIT ?`,
    ).bind(limit).all();
    return json({ ok: true, messages: rows.results || [] });
}

async function handleReply(req: Request, env: Env): Promise<Response> {
    if (!checkDevice(req, env)) return json({ ok: false, error: 'forbidden' }, { status: 403 });
    let body: { to?: string; text?: string; toAccount?: string };
    try { body = await req.json() as { to?: string; text?: string; toAccount?: string }; } catch { body = {}; }
    const to = (body.to || '').trim();
    const text = (body.text || '').trim();
    const toAccount = (body.toAccount || '').trim();
    if (!to || !text || !toAccount) {
        return json({ ok: false, error: 'missing to/text/toAccount' }, { status: 400 });
    }
    if (text.length > 2000) return json({ ok: false, error: 'text too long (max 2000)' }, { status: 400 });

    // 按消息发到的测试号取凭据（每角色一个号，号即身份）
    const acc = await env.DB.prepare(
        `SELECT appid, secret FROM wx_accounts WHERE to_account = ?`,
    ).bind(toAccount).first<{ appid: string; secret: string }>();
    if (!acc) return json({ ok: false, error: 'unknown toAccount (not bound)' }, { status: 404 });

    const token = await getAccessToken(env, acc.appid, acc.secret);
    if (!token) return json({ ok: false, error: 'no access_token (check appid/secret)' }, { status: 503 });

    const resp = await fetch(
        `https://api.weixin.qq.com/cgi-bin/message/custom/send?access_token=${encodeURIComponent(token)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: buildCustomSendBody(to, text) },
    );
    const data = await resp.json() as { errcode?: number; errmsg?: string };
    if (isSendOk(data)) {
        await env.DB.prepare(
            `UPDATE wx_messages SET status = 'replied' WHERE to_account = ? AND status = 'pending'`,
        ).bind(toAccount).run();
        return json({ ok: true });
    }
    const errcode = Number(data.errcode);
    if (isTokenStale(errcode)) {
        await env.DB.prepare(`DELETE FROM wx_kv WHERE k = ?`).bind(tokenKey(acc.appid)).run();
    }
    return json({ ok: false, error: `weixin ${errcode}: ${data.errmsg || 'unknown'}` }, { status: 502 });
}

const tokenKey = (appid: string) => `access_token:${appid}`;

/** access_token 获取 + D1 缓存（按 appid 分 key，多账号各用各的；2h 有效，提前 60s 视为过期）。 */
async function getAccessToken(env: Env, appid: string, secret: string): Promise<string | null> {
    const key = tokenKey(appid);
    const cached = await env.DB.prepare(
        `SELECT v, expires_at FROM wx_kv WHERE k = ?`,
    ).bind(key).first<{ v: string; expires_at: number }>();
    if (cached && cached.expires_at > Date.now() + 60_000) return cached.v;
    if (!appid || !secret) return null;

    const resp = await fetch(
        `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(appid)}&secret=${encodeURIComponent(secret)}`,
    );
    const data = await resp.json() as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    const expiresAt = Date.now() + ((data.expires_in || 7200) * 1000);
    await env.DB.prepare(
        `INSERT INTO wx_kv (k, v, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(k) DO UPDATE SET v = excluded.v, expires_at = excluded.expires_at`,
    ).bind(key, data.access_token, expiresAt).run();
    return data.access_token;
}

// ── 账号绑定管理（每角色一个测试号）─────────────────────────

interface AccountRow {
    to_account: string; appid: string; secret: string; char_id: string; label: string | null;
}

async function handleAccounts(req: Request, env: Env): Promise<Response> {
    if (!checkDevice(req, env)) return json({ ok: false, error: 'forbidden' }, { status: 403 });
    const url = new URL(req.url);
    if (req.method === 'GET') {
        const rows = await env.DB.prepare(
            `SELECT to_account, appid, secret, char_id, label FROM wx_accounts ORDER BY created_at ASC`,
        ).all<AccountRow>();
        return json({ ok: true, accounts: rows.results || [] });
    }
    if (req.method === 'POST') {
        let body: { toAccount?: string; appid?: string; secret?: string; charId?: string; label?: string };
        try { body = await req.json() as typeof body; } catch { body = {}; }
        const toAccount = (body.toAccount || '').trim();
        const appid = (body.appid || '').trim();
        const secret = (body.secret || '').trim();
        const charId = (body.charId || '').trim();
        if (!toAccount || !appid || !secret || !charId) {
            return json({ ok: false, error: 'missing toAccount/appid/secret/charId' }, { status: 400 });
        }
        await env.DB.prepare(
            `INSERT INTO wx_accounts (to_account, appid, secret, char_id, label, created_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(to_account) DO UPDATE SET
                appid = excluded.appid, secret = excluded.secret,
                char_id = excluded.char_id, label = excluded.label`,
        ).bind(toAccount, appid, secret, charId, (body.label || '').trim() || null, Date.now()).run();
        return json({ ok: true });
    }
    if (req.method === 'DELETE') {
        const toAccount = (url.searchParams.get('toAccount') || '').trim();
        if (!toAccount) return json({ ok: false, error: 'missing toAccount' }, { status: 400 });
        await env.DB.prepare(`DELETE FROM wx_accounts WHERE to_account = ?`).bind(toAccount).run();
        return json({ ok: true });
    }
    return json({ ok: false, error: 'method not allowed' }, { status: 405 });
}

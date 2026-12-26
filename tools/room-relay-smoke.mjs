#!/usr/bin/env node
/**
 * 联机中继 · 线上冒烟测试（End-to-End）
 *
 * 用法：
 *   node tools/room-relay-smoke.mjs https://你的域名/rr
 *   node tools/room-relay-smoke.mjs            # 不传地址就读环境变量 SULLY_ROOM_RELAY
 *
 * 它做的事：模拟两台设备（A 房主 / B 成员）把整套接口跑一遍，并**逐个验证服务端的守卫**：
 *   ① 建房 → 房间码合法、成员表正确
 *   ② 入房 → 对方能看到彼此
 *   ③ A 发消息 → B 能拉到，且 **seq 已由服务端回写进载荷**（跨设备排序的唯一依据）
 *   ④ B 回消息 → A 能拉到
 *   ⑤ 守卫：伪造 from / 含 base64 / 非成员偷看 / 房间不存在 —— 必须全部被拒
 *   ⑥ 退房 → 最后一人走掉时房间自动销毁
 *
 * 设计原则：**只验证，不修改任何数据**（跑完会把房间清干净）。
 * 任何一项没过都会打印原因并以非 0 退出，方便你直接贴给别人看结论。
 */

const BASE = (process.argv[2] || process.env.SULLY_ROOM_RELAY || '').replace(/\/+$/, '');
if (!BASE) {
    console.error('用法：node tools/room-relay-smoke.mjs https://你的域名/rr');
    console.error('（也可以设环境变量 SULLY_ROOM_RELAY）');
    process.exit(2);
}

const DEV_A = `smoke-a-${Date.now().toString(36)}`;
const DEV_B = `smoke-b-${Date.now().toString(36)}`;

let passed = 0;
let failed = 0;
const failures = [];

function ok(label, detail = '') {
    passed++;
    console.log(`  ✓ ${label}${detail ? `  ${detail}` : ''}`);
}
function bad(label, detail = '') {
    failed++;
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${label}${detail ? `  ${detail}` : ''}`);
}
function check(label, cond, detail = '') {
    if (cond) ok(label, detail); else bad(label, detail);
}

const card = (deviceId, name, role = 'member') => ({
    deviceId, userName: name, role, presence: 'online', lastSeenAt: Date.now(),
    chars: [{ id: `char-${deviceId}`, name: `${name}的角色`, bio: '冒烟测试用', ownerDevice: deviceId }],
});

async function call(path, init = {}) {
    const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
}

const msgEvent = (device, content, uuid) => ({
    v: 1, id: uuid, type: 'MSG', roomId: 'PLACEHOLDER', from: device, at: Date.now(),
    message: {
        uuid, seq: 0, originDevice: device, authorKind: 'localUser',
        authorId: device, authorName: '冒烟', type: 'text', content, at: Date.now(),
    },
});

async function main() {
    console.log(`\n联机中继冒烟测试 → ${BASE}\n`);

    // ① 健康检查
    console.log('[1/6] 健康检查');
    const health = await call('/health');
    check('GET /health 返回 200', health.status === 200, `status=${health.status}`);
    check('服务标识正确', health.data?.service === 'sullyos-room-relay', String(health.data?.service));
    check('声明了 9 类事件', Array.isArray(health.data?.eventTypes) && health.data.eventTypes.length >= 9,
        `${health.data?.eventTypes?.length} 类`);
    if (!health.ok) {
        console.log('\n健康检查就没过，后面的测试没有意义，先看看中继是否部署成功、地址是否带对了路径前缀。\n');
        return;
    }

    // ② 建房
    console.log('\n[2/6] 建房 / 入房');
    const create = await call('/room/create', {
        method: 'POST',
        body: JSON.stringify({ device: DEV_A, member: card(DEV_A, '房主A', 'host'), title: '冒烟测试房' }),
    });
    const roomId = create.data?.roomId;
    check('建房成功', create.ok && typeof roomId === 'string', create.data?.error || '');
    check('房间码是 6 位合法码', /^[0-9A-HJKMNP-TV-Z]{6}$/.test(roomId || ''), String(roomId));
    check('成员表里只有房主', create.data?.members?.length === 1, `${create.data?.members?.length} 人`);
    check('房主身份由服务端判定', create.data?.members?.[0]?.role === 'host', String(create.data?.members?.[0]?.role));
    if (!roomId) return;

    // 房间码归一化：小写 + 空格也要能进
    const messy = ` ${roomId.toLowerCase()} `;
    const join = await call('/room/join', {
        method: 'POST',
        body: JSON.stringify({ device: DEV_B, roomId: messy, member: card(DEV_B, '成员B') }),
    });
    check('小写/空格的房间码也能进（归一化生效）', join.ok, join.data?.error || '');
    check('入住后成员数 = 2', join.data?.members?.length === 2, `${join.data?.members?.length} 人`);
    check('客户端自称 admin 被降级', (join.data?.members || []).every(m => m.role !== 'admin'),
        (join.data?.members || []).map(m => `${m.userName}:${m.role}`).join(','));
    check('成员名片带回了角色', (join.data?.members || []).some(m => (m.chars || []).length === 1));

    // ③ A 发消息 → B 拉取
    console.log('\n[3/6] 消息同步（含 seq 回写）');
    const uuidA = `smoke-msg-a-${Date.now()}`;
    const evtA = msgEvent(DEV_A, '你好，我是 A', uuidA);
    evtA.roomId = roomId;
    const pub = await call('/room/events', {
        method: 'POST',
        body: JSON.stringify({ device: DEV_A, roomId, events: [evtA] }),
    });
    check('A 发布成功', pub.ok && pub.data?.accepted === 1, JSON.stringify(pub.data));
    check('服务端分配了 seq', (pub.data?.seq ?? 0) >= 1, `seq=${pub.data?.seq}`);

    const pullB = await call(`/room/events?device=${DEV_B}&roomId=${roomId}&since=0`);
    const gotA = (pullB.data?.events || []).find(e => e?.message?.uuid === uuidA);
    check('B 能拉到 A 的消息', !!gotA, `拉到 ${pullB.data?.events?.length ?? 0} 条`);
    check('seq 已回写进事件本体', typeof gotA?.seq === 'number' && gotA.seq >= 1, `event.seq=${gotA?.seq}`);
    check('seq 已回写进 message', typeof gotA?.message?.seq === 'number' && gotA.message.seq >= 1,
        `message.seq=${gotA?.message?.seq}`);
    check('B 侧看到 A 在线', (pullB.data?.members || []).find(m => m.deviceId === DEV_A)?.presence === 'online');

    // ④ B 回消息 → A 拉取
    const uuidB = `smoke-msg-b-${Date.now()}`;
    const evtB = msgEvent(DEV_B, '收到，我是 B', uuidB);
    evtB.roomId = roomId;
    await call('/room/events', { method: 'POST', body: JSON.stringify({ device: DEV_B, roomId, events: [evtB] }) });
    const pullA = await call(`/room/events?device=${DEV_A}&roomId=${roomId}&since=0`);
    check('A 能拉到 B 的消息', (pullA.data?.events || []).some(e => e?.message?.uuid === uuidB));
    const seqs = (pullA.data?.events || []).map(e => e.seq);
    check('事件按 seq 升序返回', seqs.every((s, i) => i === 0 || s > seqs[i - 1]), seqs.join(','));

    // ⑤ 守卫
    console.log('\n[5/6] 服务端守卫（这几条最关键）');
    const forged = msgEvent(DEV_A, '我冒充别人', `smoke-forge-${Date.now()}`);
    forged.from = DEV_B;
    forged.roomId = roomId;
    const forgeRes = await call('/room/events', {
        method: 'POST',
        body: JSON.stringify({ device: DEV_A, roomId, events: [forged] }),
    });
    check('伪造 from 被拒收', (forgeRes.data?.rejected ?? 0) >= 1, JSON.stringify(forgeRes.data));

    const b64 = msgEvent(DEV_A, `data:image/jpeg;base64,${'A'.repeat(900)}`, `smoke-b64-${Date.now()}`);
    b64.roomId = roomId;
    const b64Res = await call('/room/events', {
        method: 'POST',
        body: JSON.stringify({ device: DEV_A, roomId, events: [b64] }),
    });
    check('含 base64 的消息被拒收（中继不是图床）', (b64Res.data?.rejected ?? 0) >= 1, JSON.stringify(b64Res.data));

    const outsider = await call(`/room/events?device=smoke-outsider&roomId=${roomId}&since=0`);
    check('非成员偷看被拒', outsider.status === 403, `status=${outsider.status}`);

    const wrongRoom = await call('/room/join', {
        method: 'POST',
        body: JSON.stringify({ device: 'smoke-x', roomId: 'ZZZZZZ', member: card('smoke-x', '路人') }),
    });
    check('不存在的房间返回 404', wrongRoom.status === 404, `status=${wrongRoom.status}`);

    // ⑤.5 媒体管线（上传换 URL，P1）：未绑 R2 时预期 503，也算"行为正确"
    console.log('\n[5.5/6] 媒体管线');
    // 1x1 透明 PNG（67 字节 base64）
    const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const upRes = await fetch(`${BASE}/media?roomId=${roomId}&device=${DEV_A}`, {
        method: 'POST', body: tinyPng, headers: { 'Content-Type': 'image/png' },
    });
    const upData = await upRes.json().catch(() => ({}));
    if (upRes.status === 503) {
        check('媒体端点存在（未绑 R2 → 503）', true, '503');
    } else {
        check('成员上传图片成功', upRes.ok && !!upData?.url, `status=${upRes.status}`);
        if (upData?.url) {
            const getRes = await fetch(upData.url);
            const got = new Uint8Array(await getRes.arrayBuffer());
            check('回读图片字节一致', getRes.ok && got.length === tinyPng.length
                && got.every((b, i) => b === tinyPng[i]), `status=${getRes.status}, ${got.length}B`);
            check('回读 Content-Type 正确', (getRes.headers.get('content-type') || '') === 'image/png',
                getRes.headers.get('content-type'));
        }
        const badCt = await fetch(`${BASE}/media?roomId=${roomId}&device=${DEV_A}`, {
            method: 'POST', body: 'hello', headers: { 'Content-Type': 'text/plain' },
        });
        check('非图片类型被拒', badCt.status === 415, `status=${badCt.status}`);
        const stranger = await fetch(`${BASE}/media?roomId=${roomId}&device=${DEV_B}-fake`, {
            method: 'POST', body: tinyPng, headers: { 'Content-Type': 'image/png' },
        });
        check('非成员上传被拒', stranger.status === 403, `status=${stranger.status}`);
    }

    // ⑥ 退房与销毁
    console.log('\n[6/6] 退房 / 房间销毁');
    const leaveB = await call('/room/leave', { method: 'POST', body: JSON.stringify({ device: DEV_B, roomId }) });
    check('B 退房后房间还在', leaveB.ok && leaveB.data?.closed === false, JSON.stringify(leaveB.data));
    check('B 退房后成员数 = 1', leaveB.data?.members?.length === 1, `${leaveB.data?.members?.length} 人`);
    const leaveA = await call('/room/leave', { method: 'POST', body: JSON.stringify({ device: DEV_A, roomId }) });
    check('最后一人退房 → 房间销毁', leaveA.ok && leaveA.data?.closed === true, JSON.stringify(leaveA.data));
    const afterClose = await call(`/room/events?device=${DEV_A}&roomId=${roomId}&since=0`);
    check('销毁后房间不可访问', afterClose.status === 404, `status=${afterClose.status}`);

    // 汇总
    console.log(`\n${'─'.repeat(52)}`);
    if (failed === 0) {
        console.log(`✅ 全部通过：${passed} 项。这台中继可以交给朋友用了。`);
    } else {
        console.log(`❌ ${passed} 项通过 / ${failed} 项失败：`);
        for (const f of failures) console.log(`   · ${f}`);
        console.log('\n提示：如果是"守卫"几项失败，说明服务端跑的不是本仓库的 worker/room-relay —— 安全边界不能省。');
    }
    console.log(`${'─'.repeat(52)}\n`);
}

main().catch(e => {
    console.error(`\n冒烟测试异常中断：${e?.message || e}`);
    console.error('常见原因：地址写错 / 还没部署 / 没配 D1 绑定 / 网络不通。\n');
    process.exit(1);
}).then(() => process.exit(failed === 0 ? 0 : 1));

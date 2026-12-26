# SullyOS 联机房间中继（room-relay）

多真人联机群聊的中转后端：Cloudflare Worker + D1，匿名 `deviceId` 身份，无登录无 PII。
与「彼方虚拟邮局」（`worker/post-office`）同一套骨架与部署方式。

## 为什么是中继而不是 WebRTC

P2P 建连要先交换 SDP/ICE，那本身就需要一台双方都能访问的服务器（信令）；对称 NAT 下打不通
还得再上 TURN —— 服务器一样省不掉，却多了打洞与维护成本。而文字群聊的带宽需求极小
（一场 200 条 × 100 字 ≈ 60KB），轮询中继完全够用，且天然支持「离线排队 + 上线补答」。

客户端已把协议层与传输层解耦（`utils/online/`），将来换 WebRTC 只是多写一个传输实现，
业务层零改动。

## 部署

```bash
cd worker/room-relay
wrangler d1 create sullyos-room-relay      # 记下 database_id 填进 wrangler.toml
wrangler secret put RR_IP_SALT             # 限流哈希盐（建议配）
wrangler secret put ADMIN_TOKEN            # 可选：开管理接口
wrangler deploy
```

部署后把地址填到 App 的「设置 → 联机 → 中继地址」（客户端存 `sully_room_relay_base`）。

表结构 Worker 会自动建（加性），也可 `wrangler d1 execute sullyos-room-relay --file schema.sql`。

## 接口

| 方法 | 路径 | 载荷 | 返回 |
|---|---|---|---|
| GET | `…/health` | — | 服务信息 + 支持的事件类型 |
| POST | `…/room/create` | `{ device, member, roomId?, title? }` | `{ roomId, hostDeviceId, seq, members }` |
| POST | `…/room/join` | `{ device, roomId, member }` | `{ hostDeviceId, seq, members }` |
| POST | `…/room/events` | `{ device, roomId, events: [] }` | `{ accepted, rejected, seq }` |
| GET | `…/room/events` | `?device&roomId&since` | `{ events, seq, members }` |
| POST | `…/room/heartbeat` | `{ device, roomId }` | `{ seq }` |
| POST | `…/room/leave` | `{ device, roomId }` | `{ closed }` |
| GET | `…/room/admin-rooms` | `+ token` | 房间列表（含人数/水位/最后活跃） |
| POST | `…/room/admin-delete` | `{ roomId } + token` | 删除房间及其事件/成员 |

约定：`seq` 由服务端单调分配并**回写进事件载荷**（`MSG` 事件同时写进 `message.seq`）；
`since` 之后的事件按 seq 升序返回，单次最多 200 条。

## 服务端负责的三件事（客户端做不到）

1. **seq 分配**：顺序以服务端为准。客户端时钟一定有偏差，不能用时间戳排序。
   实现用一条 `UPDATE … SET last_seq = last_seq + n … RETURNING last_seq` 原子拿到整段序号。
2. **在线状态**：`presence` 由 `last_seen_at` 实算（45 秒内算在线），**不信客户端自称**。
   拉取增量 / 心跳都会续命，所以正常轮询的用户不会被误判离线。
3. **身份与内容守卫**（`src/guard.ts`，有单测）：
   - `from` 必须等于请求方 `device` —— 事件只能以自己的名义发，杜绝伪造他人身份；
   - 含 base64（`data:image/...;base64,` 或裸大块 base64）的消息一律拒 —— **中继不是图床**，
     图片必须走对象存储换 URL；
   - 成员名片只保留白名单字段（id / 名字 / 头像 / 一句话 bio），
     **人设全文与记忆库不允许过境**（隐私红线，不是性能优化）；
   - `role` 由服务端判定：只有房主是 `host`，**不接受客户端自称 `admin`**（房主授予权限属 P1）。

## 防护与清理

- 限流：入房 20 次/分钟/IP，事件 240 条/分钟/IP（批量按条数计费），IP 加盐哈希后入桶。
- 单房间最多 8 人；成员名片 ≤ 8KB；单事件 ≤ 16KB；正文 ≤ 2000 字；批量 ≤ 20 条。
- 每个房间只保留最近 2000 条事件，更早的滚动删除。
- 房间静默 30 天后在下次建房时顺带清理；最后一个成员退房即销毁房间与其事件。
- 房间码强度：6 位 Crockford base32 ≈ **10.7 亿**组合，配合过期与限流，暴力扫号不现实。
  （注意：若改成 6 位纯数字只有 100 万，那才需要额外做房主审批。）

## 隐私说明（需在客户端 UI 明示）

不加密时**服务端能读到聊天正文**。这是选择中继方案的已知代价；客户端协议里已预留
`encrypted` 位，P1 可加「房间级加密开关」（服务端只存密文）。

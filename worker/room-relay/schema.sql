-- SullyOS 联机房间中继 · D1 schema
-- 默认无需手动执行：Worker 启动时会自动建表（加性、不破坏老数据）。
-- 想提前建表 / 排查时可手动：
--   wrangler d1 create sullyos-room-relay
--   wrangler d1 execute sullyos-room-relay --file schema.sql

-- 房间：房间码为主键；last_seq 是服务端单调序号水位（顺序的唯一权威）
CREATE TABLE IF NOT EXISTS rr_rooms (
  room_id        TEXT    PRIMARY KEY,          -- 6 位 Crockford base32 房间码
  host_device    TEXT    NOT NULL,             -- 房主的匿名 deviceId
  title          TEXT,
  created_at     INTEGER NOT NULL,             -- ms epoch
  last_active_at INTEGER NOT NULL,             -- 用于 30 天过期清理
  last_seq       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_rr_rooms_active ON rr_rooms(last_active_at);

-- 成员：member_json 只存服务端白名单归一化后的名片
-- （id / 名字 / 头像 / 一句话 bio），人设全文与记忆库不允许过境
CREATE TABLE IF NOT EXISTS rr_members (
  room_id      TEXT    NOT NULL,
  device       TEXT    NOT NULL,
  member_json  TEXT    NOT NULL,
  joined_at    INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,               -- 在线状态由它实算（45s 内算在线）
  PRIMARY KEY (room_id, device)
);

-- 事件：seq 由服务端分配并回写进 payload；(room_id, seq) 主键天然保证不重不跳。
-- 每个房间只保留最近 2000 条（MAX_EVENTS_PER_ROOM），更早的滚动删除。
CREATE TABLE IF NOT EXISTS rr_events (
  room_id     TEXT    NOT NULL,
  seq         INTEGER NOT NULL,
  kind        TEXT    NOT NULL,                -- 事件类型，便于排查/统计
  from_device TEXT    NOT NULL,
  payload     TEXT    NOT NULL,                -- 完整事件 JSON（含 seq）
  at          INTEGER NOT NULL,
  PRIMARY KEY (room_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_rr_events_room_seq ON rr_events(room_id, seq);

-- 限流计数（固定窗口，按 IP 加盐哈希做桶，不存原始 IP）
CREATE TABLE IF NOT EXISTS rr_ratelimit (
  bucket   TEXT    PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- 被踢名单：房主踢出后，房间存活期内（30 天）不可再入。
-- 加性变更：Worker 启动时会自动建这张表，老部署无需手动执行。
CREATE TABLE IF NOT EXISTS rr_banned (
  room_id   TEXT    NOT NULL,
  device    TEXT    NOT NULL,
  banned_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, device)
);

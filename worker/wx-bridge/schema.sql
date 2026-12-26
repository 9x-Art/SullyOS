-- wx-bridge D1 表结构（Worker 启动时自动建，加性、幂等，参考 room-relay 模式）
CREATE TABLE IF NOT EXISTS wx_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  msg_id TEXT UNIQUE,                -- 微信 MsgId，天然去重（重推不重记）
  to_account TEXT,                   -- 消息发给了哪个测试号（XML ToUserName，多账号路由依据）
  from_user TEXT NOT NULL,           -- 发送者 openid（测试号里每个关注者一个）
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending：已入库未被回复；replied：该会话已被回复
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wx_messages_pending ON wx_messages(status, id);

-- 每角色一个测试号：公众号原始ID → 该号凭据 + 绑定的角色
CREATE TABLE IF NOT EXISTS wx_accounts (
  to_account TEXT PRIMARY KEY,       -- 公众号原始 ID（XML ToUserName，gh_ 开头）
  appid TEXT NOT NULL,
  secret TEXT NOT NULL,
  char_id TEXT NOT NULL,             -- 绑定的 SullyOS 角色
  label TEXT,                        -- 备注名（如角色名）
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wx_kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  expires_at INTEGER NOT NULL DEFAULT 0
);

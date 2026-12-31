-- Phones that read MoMo texts, and when they last checked in. Kept when the session ends by itself, because then reading has stopped too
CREATE TABLE phones (
  session_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, shop_id TEXT NOT NULL, name TEXT NOT NULL,
  seen_at INTEGER NOT NULL, quiet_hours INTEGER NOT NULL, blocked_at INTEGER, told_at INTEGER
);
CREATE INDEX phones_shop ON phones (shop_id);

-- Accounts and sessions only. Shop figures stay in each shop's Google Sheet and are never stored here.
CREATE TABLE users (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','staff','admin')),
  shop_id TEXT, shop_name TEXT,
  pw_salt TEXT NOT NULL, pw_iter INTEGER NOT NULL, pw_hash TEXT NOT NULL, pin_hash TEXT NOT NULL,
  totp_enc TEXT NOT NULL, totp_last INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX users_shop ON users (shop_id);
CREATE TABLE codes (          -- activation codes: single use, tied to one phone number
  id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  shop_id TEXT, shop_name TEXT, created_by TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE TABLE setups (         -- between "activate" and the first authenticator code
  token_hash TEXT PRIMARY KEY, code_id TEXT NOT NULL, pw_salt TEXT NOT NULL, pw_iter INTEGER NOT NULL, pw_hash TEXT NOT NULL,
  pin_hash TEXT NOT NULL, totp_enc TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE challenges (     -- password was right, waiting for the second factor
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, client TEXT NOT NULL, device TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client TEXT NOT NULL, device TEXT NOT NULL, ip TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL,
  expires_at INTEGER NOT NULL, pin_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE TABLE recovery (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, PRIMARY KEY (user_id, hash));
CREATE TABLE strikes (key TEXT PRIMARY KEY, bad INTEGER NOT NULL, lock INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE rate (key TEXT PRIMARY KEY, start INTEGER NOT NULL, n INTEGER NOT NULL);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT, shop_id TEXT, event TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT ''
);
CREATE INDEX audit_user ON audit (user_id, id);
CREATE TABLE push_subs (       -- outlives the 10-minute web session on purpose: alerts carry no figures. Signing out or being thrown out ends it
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, session_id TEXT NOT NULL,
  kind TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
);
CREATE TABLE devices (        -- a phone app's background token: it can read alerts and, if allowed, send in SMS. Nothing else.
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL, shop_id TEXT, name TEXT NOT NULL, sms INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE sms_seen (shop_id TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (shop_id, id));
CREATE TABLE alerts (         -- no amounts or names in here
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX alerts_user ON alerts (user_id, id);
CREATE TABLE shop_agents (shop_id TEXT NOT NULL, agent_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('on','soon','off')), PRIMARY KEY (shop_id, agent_id));
CREATE TABLE subs (           -- the last answer from the subscription service about each shop
  shop_id TEXT PRIMARY KEY, phone TEXT NOT NULL, name TEXT NOT NULL, device TEXT NOT NULL, token_enc TEXT,
  answer TEXT, checked INTEGER NOT NULL DEFAULT 0, asked INTEGER NOT NULL DEFAULT 0
);

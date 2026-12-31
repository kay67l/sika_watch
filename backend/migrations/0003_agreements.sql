-- Who agreed to the client agreement, when, and to which wording. Kept as proof, also after the account is removed
CREATE TABLE agreements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, phone TEXT NOT NULL, name TEXT NOT NULL, shop_id TEXT, shop_name TEXT,
  version TEXT NOT NULL, text_hash TEXT NOT NULL, at INTEGER NOT NULL, ip TEXT NOT NULL, device TEXT NOT NULL,
  UNIQUE (user_id, version)
);

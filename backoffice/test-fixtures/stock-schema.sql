-- A3D Stock Room database (Cloudflare D1)

CREATE TABLE IF NOT EXISTS items (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  cat         TEXT NOT NULL DEFAULT 'filament',   -- filament | nfc | ring-s | ring-l | claw | part
  unit        TEXT NOT NULL DEFAULT 'g',
  material    TEXT DEFAULT '',
  color       TEXT DEFAULT '',
  brand       TEXT DEFAULT '',
  location    TEXT DEFAULT '',
  qty         REAL NOT NULL DEFAULT 0,
  min         REAL NOT NULL DEFAULT 0,
  cost        REAL NOT NULL DEFAULT 0,              -- XCG per unit (per gram for filament), weighted average
  last_cost   REAL,                                 -- XCG per unit from the most recent order, shipping and tax included
  notes       TEXT DEFAULT '',
  match_key   TEXT DEFAULT '',                      -- normalized Bambu product + variant, used to match order lines
  sealed      INTEGER NOT NULL DEFAULT 0,           -- filament: closed rolls
  opened      INTEGER NOT NULL DEFAULT 0,           -- filament: open rolls in use
  roll_g      REAL NOT NULL DEFAULT 1000,           -- filament: grams in a full roll
  open_g      TEXT NOT NULL DEFAULT '[]',           -- filament: grams left in each open spool, JSON list
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS printers (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  model       TEXT NOT NULL DEFAULT 'A1',
  ams         INTEGER NOT NULL DEFAULT 1,
  status      TEXT NOT NULL DEFAULT 'idle',
  slots       TEXT NOT NULL DEFAULT '[null,null,null,null]',
  note        TEXT DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL
);

-- One row per Bambu order email
CREATE TABLE IF NOT EXISTS purchases (
  id           TEXT PRIMARY KEY,
  order_no     TEXT,
  order_date   TEXT,
  currency     TEXT DEFAULT 'USD',
  subtotal     REAL DEFAULT 0,
  shipping     REAL DEFAULT 0,
  tax          REAL DEFAULT 0,
  discount     REAL DEFAULT 0,
  total        REAL DEFAULT 0,
  rate         REAL DEFAULT 1.79,                   -- XCG per 1 unit of currency at import time
  lines        TEXT NOT NULL DEFAULT '[]',          -- JSON: [{title, variant, qty, amount, grams, item_id}]
  status       TEXT NOT NULL DEFAULT 'review',      -- review | stocked | sent | error
  stocked      INTEGER NOT NULL DEFAULT 0,
  qb_id        TEXT,
  error        TEXT,
  raw_subject  TEXT,
  raw_text     TEXT,
  created_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS purchases_order_no ON purchases(order_no);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

-- Your own categories (keyrings, magnets, packaging...). step = how much the +/- buttons move.
CREATE TABLE IF NOT EXISTS categories (
  key   TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  unit  TEXT NOT NULL DEFAULT 'pcs',
  step  REAL NOT NULL DEFAULT 1,
  tag   TEXT NOT NULL DEFAULT '',
  sort  INTEGER NOT NULL DEFAULT 0
);

-- Products you make, with what goes into one piece
CREATE TABLE IF NOT EXISTS products (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  price       REAL NOT NULL DEFAULT 0,          -- selling price per piece in XCG, before OB
  minutes     REAL NOT NULL DEFAULT 0,          -- print time per piece
  parts       TEXT NOT NULL DEFAULT '[]',       -- JSON: [{item_id, qty}]  (qty in the item's unit, grams for filament)
  notes       TEXT DEFAULT '',
  made        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Every stock change, so you can see what happened and who did it
CREATE TABLE IF NOT EXISTS moves (
  id         TEXT PRIMARY KEY,
  item_id    TEXT,
  item_name  TEXT,
  delta      REAL NOT NULL,
  unit       TEXT,
  reason     TEXT NOT NULL,                     -- adjust | edit | new | delete | order | made
  ref        TEXT,
  who        TEXT,
  at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS moves_at ON moves(at);
CREATE INDEX IF NOT EXISTS moves_item ON moves(item_id, at);

-- Customers (Papagayo, Corendon, walk-ins...)
CREATE TABLE IF NOT EXISTS customers (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  contact     TEXT DEFAULT '',
  notes       TEXT DEFAULT '',
  created_at  TEXT NOT NULL
);

-- Jobs for customers: what they ordered and which filament each piece uses.
-- A new order from the same customer starts as a copy of their last job.
CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT PRIMARY KEY,
  customer_id  TEXT,
  title        TEXT NOT NULL,
  qty          INTEGER NOT NULL DEFAULT 1,
  lines        TEXT NOT NULL DEFAULT '[]',   -- JSON: [{item_id, code, name, hex, unit, per}]  per = grams (or pieces) for ONE piece
  waste        REAL NOT NULL DEFAULT 5,      -- % extra for purge, failed prints, supports
  price_each   REAL NOT NULL DEFAULT 0,      -- XCG before OB
  minutes      REAL NOT NULL DEFAULT 0,      -- print time per piece
  status       TEXT NOT NULL DEFAULT 'quote',-- quote | printing | done | cancelled
  due          TEXT,
  notes        TEXT DEFAULT '',
  done_at      TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_customer ON jobs(customer_id, created_at);

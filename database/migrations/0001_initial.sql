PRAGMA foreign_keys = ON;

-- A family is the tenant boundary. Each family has isolated records and access.
CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Login identities are separate from the people whose medicines are tracked.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS family_user_access (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'viewer')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (family_id, user_id)
);

-- People whose medicines are being managed (e.g. father, mother, self).
CREATE TABLE IF NOT EXISTS family_people (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  relationship TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES family_people(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  strength TEXT,
  tablets_per_sheet REAL NOT NULL CHECK (tablets_per_sheet > 0),
  tablets_per_dose REAL NOT NULL CHECK (tablets_per_dose > 0),
  doses_per_day REAL NOT NULL CHECK (doses_per_day > 0),
  dose_schedule_json TEXT NOT NULL DEFAULT '[]',
  available_tablets REAL NOT NULL DEFAULT 0 CHECK (available_tablets >= 0),
  refill_alert_days INTEGER NOT NULL DEFAULT 2 CHECK (refill_alert_days >= 0),
  expiry_date TEXT,
  instructions TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Orders do not increase available stock. Stock is increased only on receipt.
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES family_people(id) ON DELETE CASCADE,
  supplier TEXT,
  ordered_at TEXT,
  received_at TEXT,
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'received', 'cancelled')),
  notes TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
  sheets REAL NOT NULL CHECK (sheets > 0),
  tablets_received REAL NOT NULL DEFAULT 0 CHECK (tablets_received >= 0),
  expiry_date TEXT
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  purchase_item_id TEXT REFERENCES purchase_items(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase_received', 'manual_add', 'manual_remove', 'correction', 'consumption')),
  tablets_delta REAL NOT NULL CHECK (tablets_delta != 0),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_family_people_family ON family_people(family_id, is_active);
CREATE INDEX IF NOT EXISTS idx_medicines_person ON medicines(family_id, person_id, is_active);
CREATE INDEX IF NOT EXISTS idx_purchases_family ON purchases(family_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_movements_medicine ON stock_movements(medicine_id, created_at);
CREATE INDEX IF NOT EXISTS idx_family_access_user ON family_user_access(user_id, family_id);

-- Administrator-set member PINs replace legacy generated six-digit one-time pairing codes.
ALTER TABLE family_people ADD COLUMN pin_hash TEXT;
ALTER TABLE family_people ADD COLUMN pin_lookup_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_family_people_personal_pin
  ON family_people(pin_lookup_hash) WHERE pin_lookup_hash IS NOT NULL;
ALTER TABLE read_only_devices ADD COLUMN person_id TEXT REFERENCES family_people(id) ON DELETE CASCADE;
-- Existing family-wide devices must reconnect using an individual member PIN.
UPDATE read_only_devices SET revoked_at=CURRENT_TIMESTAMP WHERE person_id IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_read_only_devices_person ON read_only_devices(person_id,revoked_at);
CREATE TABLE IF NOT EXISTS medicine_dose_logs (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES family_people(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  tablets_scheduled REAL NOT NULL CHECK (tablets_scheduled > 0),
  tablets_deducted REAL NOT NULL DEFAULT 0 CHECK (tablets_deducted >= 0),
  status TEXT NOT NULL CHECK (status IN ('auto_recorded','partially_recorded','stock_empty')),
  stock_applied INTEGER NOT NULL DEFAULT 0 CHECK (stock_applied IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(medicine_id,scheduled_date,scheduled_time)
);
CREATE INDEX IF NOT EXISTS idx_dose_logs_person_date
  ON medicine_dose_logs(family_id,person_id,scheduled_date DESC,scheduled_time DESC);
ALTER TABLE stock_movements ADD COLUMN dose_log_id TEXT REFERENCES medicine_dose_logs(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_dose_log
  ON stock_movements(dose_log_id) WHERE dose_log_id IS NOT NULL;

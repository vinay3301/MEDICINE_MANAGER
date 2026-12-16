-- Family-scoped refill requests submitted by paired read-only devices.
CREATE TABLE IF NOT EXISTS medicine_refill_requests (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES family_people(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES read_only_devices(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ordered','dismissed')),
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at TEXT,
  handled_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_refill_requests_family_status
  ON medicine_refill_requests(family_id,status,requested_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_refill_requests_one_pending_per_family_medicine
  ON medicine_refill_requests(family_id,medicine_id) WHERE status='pending';

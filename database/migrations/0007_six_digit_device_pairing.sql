-- Short-lived, one-time pairing codes are stored only as keyed hashes.
ALTER TABLE read_only_devices ADD COLUMN pairing_code_hash TEXT;
ALTER TABLE read_only_devices ADD COLUMN pairing_expires_at TEXT;
ALTER TABLE read_only_devices ADD COLUMN paired_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_read_only_devices_pairing_hash
  ON read_only_devices(pairing_code_hash) WHERE pairing_code_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS device_pairing_throttles (
  throttle_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Existing long-token devices remain paired and valid after this upgrade.
UPDATE read_only_devices
SET paired_at = created_at
WHERE paired_at IS NULL AND pairing_code_hash IS NULL;

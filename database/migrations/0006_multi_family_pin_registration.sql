-- A keyed PIN fingerprint enforces global uniqueness without storing the PIN.
-- The original salted PBKDF2 hash remains the credential verifier.
ALTER TABLE users ADD COLUMN pin_lookup_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_pin_lookup_hash
  ON users(pin_lookup_hash) WHERE pin_lookup_hash IS NOT NULL;

-- Login throttling is scoped to a hashed client address, not globally shared by all families.
CREATE TABLE IF NOT EXISTS pin_login_throttles (
  throttle_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

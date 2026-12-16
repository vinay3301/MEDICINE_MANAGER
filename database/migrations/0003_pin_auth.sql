-- Administrator PIN hashes and persistent throttling for the low-entropy 4-digit PIN.
ALTER TABLE users ADD COLUMN pin_hash TEXT;

CREATE TABLE IF NOT EXISTS pin_login_attempts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

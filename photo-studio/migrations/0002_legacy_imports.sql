-- A completed source remains a tombstone even after the owner removes its photo.
-- Deliberately no photos foreign key: deleting a live image must never re-enable its import.
CREATE TABLE IF NOT EXISTS studio_photo_import_ledger (
  source_key TEXT PRIMARY KEY,
  photo_id TEXT NOT NULL CHECK(length(photo_id) = 36),
  state TEXT NOT NULL CHECK(state IN ('pending','complete')),
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS studio_photo_import_jobs (
  job_id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK(state IN ('pending','complete')),
  owner_token TEXT,
  lease_until TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

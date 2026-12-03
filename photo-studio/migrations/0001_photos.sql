CREATE TABLE IF NOT EXISTS studio_photos (
  id TEXT PRIMARY KEY CHECK(length(id) = 36),
  state TEXT NOT NULL CHECK(state IN ('pending', 'published', 'hidden', 'deleting')),
  category TEXT NOT NULL CHECK(category IN ('manicure','pedicure','builder-gel','dip','acrylic','nail-art','other')),
  alt_text TEXT NOT NULL DEFAULT '' CHECK(length(alt_text) <= 160),
  featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1)),
  width INTEGER NOT NULL CHECK(width BETWEEN 1 AND 1440),
  height INTEGER NOT NULL CHECK(height BETWEEN 1 AND 1440),
  image_hash TEXT NOT NULL UNIQUE CHECK(length(image_hash) = 64),
  source_hash TEXT UNIQUE CHECK(source_hash IS NULL OR length(source_hash) = 64),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS studio_photos_public ON studio_photos (state, featured DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS studio_photos_recent ON studio_photos (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS studio_photos_by_uploader ON studio_photos (uploaded_by, created_at DESC);

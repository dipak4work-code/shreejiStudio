-- Admin panel content store (Cloudflare D1 / SQLite).
-- Field values live in `data` (JSON text), validated against src/lib/cms/schema.json by the API.
-- Timestamps are ISO-8601 UTC strings.

CREATE TABLE content_entry (
  id           TEXT PRIMARY KEY,
  collection   TEXT NOT NULL,
  slug         TEXT NOT NULL,
  data         TEXT NOT NULL DEFAULT '{}',
  body         TEXT,
  status       TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  sort_order   INTEGER NOT NULL DEFAULT 100,
  published_at TEXT,
  created_by   TEXT,
  updated_by   TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  version      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (collection, slug)
);
CREATE INDEX ix_content_entry_collection ON content_entry (collection, sort_order);

-- Photos in the media library. Files live in R2 under storage_key.
CREATE TABLE media_asset (
  id            TEXT PRIMARY KEY,
  storage_key   TEXT NOT NULL UNIQUE,
  filename      TEXT NOT NULL,
  original_name TEXT,
  content_type  TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  width         INTEGER,
  height        INTEGER,
  default_alt   TEXT,
  uploaded_by   TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX ix_media_asset_created ON media_asset (created_at DESC);

-- Each "Publish site" press.
CREATE TABLE site_publish (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  requested_by TEXT,
  requested_at TEXT NOT NULL,
  hook_called  INTEGER NOT NULL,
  hook_status  INTEGER,
  message      TEXT
);

-- Who changed what (never store secrets here).
CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL,
  actor       TEXT,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  details     TEXT
);
CREATE INDEX ix_audit_log_time ON audit_log (occurred_at DESC);

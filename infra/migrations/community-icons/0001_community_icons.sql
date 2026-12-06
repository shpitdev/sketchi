CREATE TABLE IF NOT EXISTS community_icons (
  slug TEXT PRIMARY KEY, name TEXT NOT NULL, recipe TEXT NOT NULL, colors TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE, verdict TEXT, created_at TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0
 );
CREATE INDEX IF NOT EXISTS community_icons_recent ON community_icons (hidden, created_at DESC, slug DESC);

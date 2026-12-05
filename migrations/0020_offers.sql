-- 0020_offers: referral codes, promotional offers and campaign banners for tool pages (src/lib/offers, docs/offers.md).
-- Rollback: db/rollback/0020_offers.down.sql
-- Additive only: three new tables, their indexes and one settings row. No existing table or row is changed; tool
-- affiliate/official URLs stay where they are (tools.url) and work with or without any offer.
--
-- One row per offer or campaign. `data` is the working copy the Admin edits (saved without publishing); `published` is
-- the frozen copy the public site renders, written only by an explicit Publish and cleared by Unpublish/Disable.
-- live_starts_at / live_expires_at are the published copy's dates, so the public read is one indexed range.
-- Targets (tool ids, category ids, vendor domain, or "all") live inside the JSON: ids, not slugs, so a renamed tool
-- keeps its offers; a deleted tool or category simply matches nothing.
CREATE TABLE offers (
  id              TEXT PRIMARY KEY,
  kind            TEXT NOT NULL DEFAULT 'offer' CHECK (kind IN ('offer','campaign')),
  title           TEXT NOT NULL,
  data            TEXT NOT NULL CHECK (json_valid(data)),
  published       TEXT CHECK (published IS NULL OR json_valid(published)),
  -- draft: never public. pending_review: found by discovery, waiting for the owner. published: public while its dates
  -- allow (Scheduled / Active / Expired are derived from the dates, never stored). disabled: switched off, never public.
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','published','disabled')),
  live_starts_at  TEXT,
  live_expires_at TEXT,
  priority        INTEGER NOT NULL DEFAULT 0,
  origin          TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','discovered')),
  source_url      TEXT,
  discovered_at   TEXT,
  published_at    TEXT,
  created_by      TEXT NOT NULL,
  updated_by      TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  -- a public copy exists exactly when the offer is published
  CHECK ((status = 'published') = (published IS NOT NULL))
);
CREATE INDEX idx_offers_public ON offers(status, live_expires_at);
CREATE INDEX idx_offers_updated ON offers(updated_at);

-- Official vendor/promo pages the owner explicitly configured for automatic offer discovery. Nothing else is fetched.
CREATE TABLE offer_sources (
  id              TEXT PRIMARY KEY,
  url             TEXT NOT NULL UNIQUE CHECK (url LIKE 'https://%'),
  tool_id         TEXT,
  label           TEXT,
  enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  last_checked_at TEXT,
  last_result     TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- What discovery found, once per distinct finding (fingerprint), with the exact page text it came from.
CREATE TABLE offer_discoveries (
  id           TEXT PRIMARY KEY,
  source_id    TEXT NOT NULL REFERENCES offer_sources(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  fingerprint  TEXT NOT NULL UNIQUE,
  excerpt      TEXT NOT NULL,
  extracted    TEXT NOT NULL CHECK (json_valid(extracted)),
  offer_id     TEXT,
  found_at     TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  seen_count   INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_offer_discoveries_source ON offer_discoveries(source_id, last_seen_at);

-- Discovery is OFF until the owner turns it on in Admin > Offers.
INSERT OR IGNORE INTO site_settings (key, value) VALUES ('offer_discovery', '{"enabled":false}');

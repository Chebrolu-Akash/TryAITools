-- 0015_gadgets_directory: turns AI Gadgets into a researched directory. (0014 is reserved for the blog automation work.)
-- The gadgets table is rebuilt because SQLite cannot change a CHECK constraint in place:
--   * gadget_type gains: smart-glasses, companion-robots, educational-robots, robots, toys, drones, audio, productivity,
--     pets, health-fitness, automotive, creative
--     (the seven original values stay, so every existing row and the admin's old choices remain valid);
--   * new columns: official_url (the maker's page, not an affiliate link), availability (available | preorder |
--     announced | limited | concept | discontinued), subcategory and region (free text), capabilities and use_cases (JSON arrays of short phrases), sources (JSON array
--     of the official https pages checked) and verified_at (YYYY-MM-DD the facts were checked).
-- Every existing row and column is copied unchanged; the new columns start empty / 'available'.
-- Rollback: db/rollback/0015_gadgets_directory.down.sql
PRAGMA defer_foreign_keys = on;

CREATE TABLE gadgets_new (
  id              TEXT PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title           TEXT NOT NULL,
  brand           TEXT,
  gadget_type     TEXT NOT NULL DEFAULT 'other' CHECK (gadget_type IN ('smart-speakers','wearables','cameras','translators','home-robots','ai-pcs','other','smart-glasses','companion-robots','educational-robots','robots','toys','drones','audio','productivity','pets','health-fitness','automotive','creative')),
  summary         TEXT,
  features        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(features)),
  review_md       TEXT NOT NULL DEFAULT '',
  price_text      TEXT,
  retailer        TEXT,
  affiliate_url   TEXT,
  alt_retailers   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(alt_retailers)),
  image_id        TEXT REFERENCES media(id) ON DELETE RESTRICT,
  featured        INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0,1)),
  sort_order      INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  indexing        TEXT NOT NULL DEFAULT 'noindex' CHECK (indexing IN ('index','noindex')),
  seo_title       TEXT,
  seo_description TEXT,
  published_at    TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  official_url    TEXT CHECK (official_url IS NULL OR official_url LIKE 'https://%'),
  availability    TEXT NOT NULL DEFAULT 'available' CHECK (availability IN ('available','preorder','announced','limited','concept','discontinued')),
  subcategory     TEXT,
  region          TEXT,
  capabilities    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(capabilities)),
  use_cases       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(use_cases)),
  sources         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sources)),
  verified_at     TEXT,
  CHECK (status <> 'published' OR published_at IS NOT NULL)
);

INSERT INTO gadgets_new (id, slug, title, brand, gadget_type, summary, features, review_md, price_text, retailer,
  affiliate_url, alt_retailers, image_id, featured, sort_order, status, indexing, seo_title, seo_description,
  published_at, created_at, updated_at)
SELECT id, slug, title, brand, gadget_type, summary, features, review_md, price_text, retailer,
  affiliate_url, alt_retailers, image_id, featured, sort_order, status, indexing, seo_title, seo_description,
  published_at, created_at, updated_at
FROM gadgets;

DROP TABLE gadgets;
ALTER TABLE gadgets_new RENAME TO gadgets;
CREATE INDEX idx_gadgets_list ON gadgets(status, gadget_type, sort_order);
CREATE INDEX idx_gadgets_changed ON gadgets(status, updated_at);

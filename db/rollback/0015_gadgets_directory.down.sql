-- Rollback of 0015_gadgets_directory: back to the 0004 gadgets table. The new columns are dropped and the new gadget
-- types become 'other' (the original seven values are kept). DESTROYS the 0015 columns' data (official link, availability,
-- capabilities, use cases, sources, verified date). Take a backup first (bun scripts/db/preview-d1.mjs backup).
PRAGMA defer_foreign_keys = on;

CREATE TABLE gadgets_old (
  id              TEXT PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title           TEXT NOT NULL,
  brand           TEXT,
  gadget_type     TEXT NOT NULL DEFAULT 'other' CHECK (gadget_type IN ('smart-speakers','wearables','cameras','translators','home-robots','ai-pcs','other')),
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
  CHECK (status <> 'published' OR published_at IS NOT NULL)
);
INSERT INTO gadgets_old (id, slug, title, brand, gadget_type, summary, features, review_md, price_text, retailer,
  affiliate_url, alt_retailers, image_id, featured, sort_order, status, indexing, seo_title, seo_description,
  published_at, created_at, updated_at)
SELECT id, slug, title, brand,
  CASE WHEN gadget_type IN ('smart-speakers','wearables','cameras','translators','home-robots','ai-pcs','other')
       THEN gadget_type ELSE 'other' END,
  summary, features, review_md, price_text, retailer, affiliate_url, alt_retailers, image_id, featured, sort_order,
  status, indexing, seo_title, seo_description, published_at, created_at, updated_at
FROM gadgets;
DROP TABLE gadgets;
ALTER TABLE gadgets_old RENAME TO gadgets;
CREATE INDEX idx_gadgets_list ON gadgets(status, gadget_type, sort_order);
CREATE INDEX idx_gadgets_changed ON gadgets(status, updated_at);
DELETE FROM d1_migrations WHERE name = '0015_gadgets_directory.sql';

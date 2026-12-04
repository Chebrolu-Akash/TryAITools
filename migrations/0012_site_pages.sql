-- 0012_site_pages: editable versions of the site's fixed content pages (About, How we review, Privacy, Terms, Affiliate
-- disclosure), managed from Admin > Pages. Additive only: one new table, no existing row or column is changed.
-- A page with no row, or with published = NULL, keeps rendering its built-in content, so the site looks exactly the same
-- until an editor publishes a change.
-- Rollback: db/rollback/0012_site_pages.down.sql
--   path          the page URL; only the five managed pages are allowed (new URLs need a route, not just a row)
--   published     JSON {title, intro, body, seo_title, seo_description, canonical} shown on the site; NULL = built-in
--   draft         JSON of the same fields, saved but not published; NULL = no pending changes
--   published_at  when the current published version went live (shown as "Last updated" on legal pages)
--   updated_at    optimistic-concurrency token: every write must quote the value it read
CREATE TABLE site_pages (
  path         TEXT PRIMARY KEY CHECK (path IN ('/about', '/how-we-review', '/privacy', '/terms', '/affiliate-disclosure')),
  published    TEXT CHECK (published IS NULL OR json_valid(published)),
  draft        TEXT CHECK (draft IS NULL OR json_valid(draft)),
  published_at TEXT,
  updated_at   TEXT NOT NULL,
  updated_by   TEXT NOT NULL
);

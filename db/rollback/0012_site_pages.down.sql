-- Rollback for migrations/0012_site_pages.sql. DESTROYS every page edit made in Admin > Pages; the five pages fall back
-- to their built-in content (the code renders built-in content when the table is missing).
-- PREVIEW database only. Take `wrangler d1 export` first.
DROP TABLE IF EXISTS site_pages;
DELETE FROM d1_migrations WHERE name = '0012_site_pages.sql';

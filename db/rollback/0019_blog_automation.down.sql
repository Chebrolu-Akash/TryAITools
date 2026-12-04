-- Rollback for migrations/0019_blog_automation.sql. DESTROYS every automation run, topic tombstone and draft source row,
-- and the automation fields of blog posts (posts themselves, including automated drafts, are KEPT as ordinary posts).
-- Take a database export first. Deploy code without blog automation BEFORE running this (the code reads these columns).
DROP TABLE IF EXISTS blog_sources;
DROP TABLE IF EXISTS blog_topics;
DROP TABLE IF EXISTS blog_runs;
DROP INDEX IF EXISTS idx_blog_review;
ALTER TABLE blog_posts DROP COLUMN scheduled_for;
ALTER TABLE blog_posts DROP COLUMN run_id;
ALTER TABLE blog_posts DROP COLUMN quality;
ALTER TABLE blog_posts DROP COLUMN research;
ALTER TABLE blog_posts DROP COLUMN topic_key;
ALTER TABLE blog_posts DROP COLUMN search_intent;
ALTER TABLE blog_posts DROP COLUMN main_keyword;
ALTER TABLE blog_posts DROP COLUMN review_state;
ALTER TABLE blog_posts DROP COLUMN origin;
ALTER TABLE blog_posts DROP COLUMN category;
DELETE FROM site_settings WHERE key = 'blog_automation';
DELETE FROM meta WHERE key = 'blog_version';
DELETE FROM d1_migrations WHERE name = '0019_blog_automation.sql';

-- Rollback of 0017_learn_media: drops the added image / tutorial-format columns. DESTROYS their data (image links,
-- tutorial content types, YouTube video IDs); every other column is untouched. Rows added after 0017 (for example the
-- YouTube tutorials) stay, as plain tutorials linking to their video.
-- Take a backup first (bun scripts/db/preview-d1.mjs backup).
ALTER TABLE courses DROP COLUMN image_url;
ALTER TABLE tutorials DROP COLUMN image_url;
ALTER TABLE tutorials DROP COLUMN content_type;
ALTER TABLE tutorials DROP COLUMN video_id;
DELETE FROM d1_migrations WHERE name = '0017_learn_media.sql';

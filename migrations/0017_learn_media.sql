-- 0017_learn_media: images for AI Books / AI Courses / AI Tutorials, and tutorial formats incl. YouTube videos.
-- Columns are only ADDED (no table rebuild, no data changed); every existing row reads as before (all NULL).
--   courses.image_url / tutorials.image_url  an image on the entry's official source (book cover, the course page's
--                    preview image, a YouTube thumbnail). Only the sources in src/lib/content/learn-media.ts are
--                    accepted by Admin and allowed by the Content-Security-Policy. An uploaded image (image_id) wins.
--   tutorials.content_type  'video' | 'article' | 'hands-on' | 'lab' (NULL = not yet classified)
--   tutorials.video_id      the 11-character YouTube video ID of resource_url, when it is a single YouTube video
-- Rollback: db/rollback/0017_learn_media.down.sql
ALTER TABLE courses ADD COLUMN image_url TEXT;
ALTER TABLE tutorials ADD COLUMN image_url TEXT;
ALTER TABLE tutorials ADD COLUMN content_type TEXT
  CHECK (content_type IS NULL OR content_type IN ('video', 'article', 'hands-on', 'lab'));
ALTER TABLE tutorials ADD COLUMN video_id TEXT
  CHECK (video_id IS NULL OR (length(video_id) = 11 AND video_id NOT GLOB '*[^A-Za-z0-9_-]*'));

-- 0019_blog_automation: automated blog drafts (src/lib/blog-auto, docs/blog-automation.md). Never publishes by itself.
-- NUMBER IS PROVISIONAL: the shared checkout's highest migration on 2026-11-29 was 0018 (0014 unused). Re-check the
-- sequence on integration and renumber this file and its rollback if anything newer exists.
-- Rollback: db/rollback/0019_blog_automation.down.sql
-- Additive only: new nullable/defaulted columns on blog_posts, three new tables, one settings row and one meta row.
-- Kept apart from AI News: nothing here references news_* tables.

-- Automation fields on the existing posts table. Manual posts keep origin = 'manual' and review_state = NULL.
ALTER TABLE blog_posts ADD COLUMN category TEXT CHECK (category IS NULL OR category IN
  ('news-trends','tool-comparisons','guides-tutorials','use-cases','new-tools-updates'));
ALTER TABLE blog_posts ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','auto'));
-- pending_review: every mandatory gate passed, waiting for the owner. needs_research: a gate failed (reasons in quality).
ALTER TABLE blog_posts ADD COLUMN review_state TEXT CHECK (review_state IS NULL OR review_state IN
  ('pending_review','needs_research','approved','rejected'));
ALTER TABLE blog_posts ADD COLUMN main_keyword TEXT;
ALTER TABLE blog_posts ADD COLUMN search_intent TEXT CHECK (search_intent IS NULL OR search_intent IN
  ('informational','commercial','navigational','transactional'));
ALTER TABLE blog_posts ADD COLUMN topic_key TEXT;
ALTER TABLE blog_posts ADD COLUMN research TEXT CHECK (research IS NULL OR json_valid(research));
ALTER TABLE blog_posts ADD COLUMN quality TEXT CHECK (quality IS NULL OR json_valid(quality));
ALTER TABLE blog_posts ADD COLUMN run_id TEXT;
ALTER TABLE blog_posts ADD COLUMN scheduled_for TEXT;
CREATE INDEX idx_blog_review ON blog_posts(origin, review_state, created_at);

-- The pages a draft was written from. text is the extract the claims were checked against (Admin only, never public).
CREATE TABLE blog_sources (
  id          TEXT PRIMARY KEY,
  post_id     TEXT NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  ref         TEXT NOT NULL,             -- S1, S2, ... as cited by the claims
  url         TEXT NOT NULL CHECK (url LIKE 'https://%'),
  title       TEXT,
  publisher   TEXT NOT NULL,
  fetched_at  TEXT NOT NULL,
  http_status INTEGER,
  text        TEXT NOT NULL DEFAULT '',
  UNIQUE (post_id, ref)
);
CREATE INDEX idx_blog_sources_post ON blog_sources(post_id);

-- Every topic ever generated, rejected, deleted or published. No foreign key on purpose: the row outlives a deleted post,
-- so the same topic is never generated again.
CREATE TABLE blog_topics (
  topic_key     TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  main_keyword  TEXT NOT NULL,
  state         TEXT NOT NULL CHECK (state IN ('generated','needs_research','rejected','deleted','published')),
  post_id       TEXT,
  run_id        TEXT,
  first_seen_at TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- One row per run. slot_key UNIQUE = one run per scheduled slot, ever. status 'running' doubles as the lock.
-- queued: stopped at a stage boundary to stay within the per-invocation subrequest limit; the next tick continues it.
CREATE TABLE blog_runs (
  id           TEXT PRIMARY KEY,
  slot_key     TEXT NOT NULL UNIQUE,
  trigger      TEXT NOT NULL CHECK (trigger IN ('cron','manual','test','regenerate')),
  status       TEXT NOT NULL CHECK (status IN
                 ('running','queued','draft_created','needs_research','tested','skipped','failed','cancelled')),
  stage        TEXT NOT NULL DEFAULT 'topic' CHECK (stage IN ('topic','research','write','check','gates','save','done')),
  started_at   TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL,
  finished_at  TEXT,
  attempts     INTEGER NOT NULL DEFAULT 1,
  topic        TEXT,
  topic_key    TEXT,
  post_id      TEXT,
  model        TEXT,
  gemini_calls INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  error        TEXT,
  state        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(state)),
  log          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(log))
);
CREATE INDEX idx_blog_runs_status ON blog_runs(status, started_at);
CREATE INDEX idx_blog_runs_topic ON blog_runs(topic_key);

-- Settings (validated by src/lib/blog-auto/settings.ts). Automation starts OFF.
INSERT INTO site_settings (key, value) VALUES ('blog_automation', '{"enabled":false}') ON CONFLICT(key) DO NOTHING;
-- Freshness key for /blog (separate from content_version); wired into the static gate at integration.
INSERT INTO meta (key, value) VALUES ('blog_version', 'initial') ON CONFLICT(key) DO NOTHING;

-- 0013_agents: the AI Agents directory (/agents and /agents/<slug>), managed from Admin > AI Agents.
-- Additive only: one new table; no existing table or row changes. Writes bump meta.content_version like the other
-- content sections, so the static gate re-renders /agents pages after an edit.
-- Rollback: db/rollback/0013_agents.down.sql
--   agent_type     dedicated | framework | platform | assistant | workflow (what kind of product it is)
--   category       one of the fixed directory categories (src/lib/content/model.ts AGENT_CATEGORIES)
--   pricing_model  free | freemium | paid | contact | open-source; price_text is the official page's wording
--   sources        JSON array of the official https URLs the facts were checked against; verified_at = that date
--   Lists (capabilities, use_cases, ...) are JSON arrays of short plain-text strings.
CREATE TABLE agents (
  id              TEXT PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title           TEXT NOT NULL,
  vendor          TEXT,
  agent_type      TEXT NOT NULL DEFAULT 'dedicated' CHECK (agent_type IN ('dedicated','framework','platform','assistant','workflow')),
  category        TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('coding','general','research','workflow','builders','support','sales-marketing','productivity','frameworks')),
  subcategory     TEXT,
  summary         TEXT,
  review_md       TEXT NOT NULL DEFAULT '',
  capabilities    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(capabilities)),
  use_cases       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(use_cases)),
  audience        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(audience)),
  integrations    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(integrations)),
  platforms       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(platforms)),
  languages       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(languages)),
  pros            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(pros)),
  limitations     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(limitations)),
  pricing_model   TEXT NOT NULL DEFAULT 'paid' CHECK (pricing_model IN ('free','freemium','paid','contact','open-source')),
  price_text      TEXT,
  has_free_plan   INTEGER NOT NULL DEFAULT 0 CHECK (has_free_plan IN (0,1)),
  is_open_source  INTEGER NOT NULL DEFAULT 0 CHECK (is_open_source IN (0,1)),
  is_no_code      INTEGER NOT NULL DEFAULT 0 CHECK (is_no_code IN (0,1)),
  license         TEXT,
  official_url    TEXT,
  docs_url        TEXT,
  pricing_url     TEXT,
  repo_url        TEXT,
  sources         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sources)),
  verified_at     TEXT,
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
CREATE INDEX idx_agents_list ON agents(status, sort_order);
CREATE INDEX idx_agents_changed ON agents(status, updated_at);

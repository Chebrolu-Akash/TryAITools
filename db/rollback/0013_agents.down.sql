-- Rollback for migrations/0013_agents.sql. DESTROYS every AI Agents directory row.
-- PREVIEW database only. Take `wrangler d1 export` (bun scripts/db/preview-d1.mjs backup) first.
DROP TABLE IF EXISTS agents;
DELETE FROM d1_migrations WHERE name = '0013_agents.sql';

-- Owner override (2026-12-11): index both Maestro Labs listings although the index gate (G2-G7, G9, G10) does not pass.
-- The gate code is unchanged and no editor approval is recorded. Apply to preview and production.
-- Rollback: UPDATE tools SET indexing='noindex' WHERE id IN ('mailmaestro-ai-writing-tools','teamsmaestro-ai-chatbots-assistants');
UPDATE tools SET indexing='index', updated_at='2026-12-11T01:52:51.000Z' WHERE id IN ('mailmaestro-ai-writing-tools','teamsmaestro-ai-chatbots-assistants') AND status='published';

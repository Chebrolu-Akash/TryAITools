-- Rollback of 0016_learning_details: drops the added Learning Hub columns. DESTROYS their data (category, subcategory,
-- objectives, prerequisites, certificate, hands-on, sources, verified date); every other column is untouched.
-- Take a backup first (bun scripts/db/preview-d1.mjs backup).
ALTER TABLE courses DROP COLUMN category;
ALTER TABLE courses DROP COLUMN subcategory;
ALTER TABLE courses DROP COLUMN objectives;
ALTER TABLE courses DROP COLUMN prerequisites;
ALTER TABLE courses DROP COLUMN certificate;
ALTER TABLE courses DROP COLUMN hands_on;
ALTER TABLE courses DROP COLUMN sources;
ALTER TABLE courses DROP COLUMN verified_at;
ALTER TABLE tutorials DROP COLUMN category;
ALTER TABLE tutorials DROP COLUMN subcategory;
ALTER TABLE tutorials DROP COLUMN objectives;
ALTER TABLE tutorials DROP COLUMN prerequisites;
ALTER TABLE tutorials DROP COLUMN certificate;
ALTER TABLE tutorials DROP COLUMN hands_on;
ALTER TABLE tutorials DROP COLUMN sources;
ALTER TABLE tutorials DROP COLUMN verified_at;
DELETE FROM d1_migrations WHERE name = '0016_learning_details.sql';

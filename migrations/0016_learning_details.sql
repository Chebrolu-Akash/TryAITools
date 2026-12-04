-- 0016_learning_details: the Learning Hub's directory fields for courses/books and tutorials (guides, docs, videos,
-- certifications, projects, papers, roadmaps). Columns are only ADDED (no table rebuild, no data changed):
--   category / subcategory  the hub's category key (src/lib/content/model.ts LEARN_CATEGORIES) and a free-text subcategory
--   objectives / prerequisites  JSON arrays of short phrases taken from the provider's page
--   certificate  how a certificate is offered, as the provider states it (NULL when none or not stated)
--   hands_on     what practical work it includes (exercises, notebooks, projects), as stated; NULL when none
--   sources      JSON array of the https pages checked;  verified_at  YYYY-MM-DD they were checked
-- Rollback: db/rollback/0016_learning_details.down.sql
ALTER TABLE courses ADD COLUMN category TEXT;
ALTER TABLE courses ADD COLUMN subcategory TEXT;
ALTER TABLE courses ADD COLUMN objectives TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(objectives));
ALTER TABLE courses ADD COLUMN prerequisites TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(prerequisites));
ALTER TABLE courses ADD COLUMN certificate TEXT;
ALTER TABLE courses ADD COLUMN hands_on TEXT;
ALTER TABLE courses ADD COLUMN sources TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sources));
ALTER TABLE courses ADD COLUMN verified_at TEXT;
ALTER TABLE tutorials ADD COLUMN category TEXT;
ALTER TABLE tutorials ADD COLUMN subcategory TEXT;
ALTER TABLE tutorials ADD COLUMN objectives TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(objectives));
ALTER TABLE tutorials ADD COLUMN prerequisites TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(prerequisites));
ALTER TABLE tutorials ADD COLUMN certificate TEXT;
ALTER TABLE tutorials ADD COLUMN hands_on TEXT;
ALTER TABLE tutorials ADD COLUMN sources TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sources));
ALTER TABLE tutorials ADD COLUMN verified_at TEXT;

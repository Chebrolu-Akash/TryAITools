-- Reverts migrations/0018_gadget_media.sql: drops the three added columns (rows and all other columns are kept).
ALTER TABLE gadgets DROP COLUMN specs;
ALTER TABLE gadgets DROP COLUMN image_source_url;
ALTER TABLE gadgets DROP COLUMN image_url;
DELETE FROM d1_migrations WHERE name = '0018_gadget_media.sql';

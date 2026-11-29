-- 0018_gadget_media: self-hosted product images and key specifications for AI Gadgets.
--   * image_url: the site's own optimised copy, '/gadget-images/<name>.webp' (an .avif twin sits beside it);
--     used when no image is uploaded (image_id). Only that same-origin path is allowed.
--   * image_source_url: where the image came from on the maker's own site (traceability).
--   * specs: JSON array of "Label: value" lines, only what the maker's product page states.
-- Columns are only added: existing rows read as before (NULL / '[]'). Rollback: db/rollback/0018_gadget_media.down.sql
ALTER TABLE gadgets ADD COLUMN image_url TEXT
  CHECK (image_url IS NULL OR (image_url GLOB '/gadget-images/[a-z0-9]*.webp' AND image_url NOT GLOB '*[^a-z0-9./-]*'));
ALTER TABLE gadgets ADD COLUMN image_source_url TEXT CHECK (image_source_url IS NULL OR image_source_url LIKE 'http%://%');
ALTER TABLE gadgets ADD COLUMN specs TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(specs));

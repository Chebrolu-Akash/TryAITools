-- Self-hosted images for the gadgets added 2026-12-04 (files in public/gadget-images). Apply to preview and production.
-- Echo images are crops of Amazon's launch photos (two devices per photo); Vanguard is Meta's store product shot.
-- Rollback: UPDATE gadgets SET image_url = NULL, image_source_url = NULL WHERE slug IN (...the five slugs below);
UPDATE gadgets SET image_url = '/gadget-images/amazon-echo-dot-max.webp',
  image_source_url = 'https://assets.aboutamazon.com/e7/d3/295651cd4ac4ba0c96216ae6fad7/echo-speaker-family-2.png'
  WHERE slug = 'amazon-echo-dot-max';
UPDATE gadgets SET image_url = '/gadget-images/amazon-echo-studio-2025.webp',
  image_source_url = 'https://assets.aboutamazon.com/e7/d3/295651cd4ac4ba0c96216ae6fad7/echo-speaker-family-2.png'
  WHERE slug = 'amazon-echo-studio-2025';
UPDATE gadgets SET image_url = '/gadget-images/amazon-echo-show-8-2025.webp',
  image_source_url = 'https://assets.aboutamazon.com/bf/31/8816a5c8413fa12d51759c86fbbf/echo-show-11-echo-show-8-2.png'
  WHERE slug = 'amazon-echo-show-8-2025';
UPDATE gadgets SET image_url = '/gadget-images/amazon-echo-show-11.webp',
  image_source_url = 'https://assets.aboutamazon.com/bf/31/8816a5c8413fa12d51759c86fbbf/echo-show-11-echo-show-8-2.png'
  WHERE slug = 'amazon-echo-show-11';
UPDATE gadgets SET image_url = '/gadget-images/oakley-meta-vanguard.webp',
  image_source_url = 'https://lookaside.fbsbx.com/elementpath/media/?media_id=1421292315741697&version=1784146145&transcode_extension=webp'
  WHERE slug = 'oakley-meta-vanguard';

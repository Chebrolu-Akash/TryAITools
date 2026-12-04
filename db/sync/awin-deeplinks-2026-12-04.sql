-- APPLIED to preview and production 2026-12-04. Awin links carry the tool's own site as `ued` (Awin's deep-link
-- destination), so cards show and dedupe on the real domain and logo (src/lib/tool-utils.ts domainOf). Same tracking ids.
-- Rollback: set url back to the same links without the trailing &ued=... part.
UPDATE tools SET url = 'https://www.awin1.com/cread.php?awinmid=131137&awinaffid=3164640&ued=https%3A%2F%2Fwww.shortcutchat.com%2F'
  WHERE slug = 'shortcut-chat' AND url = 'https://www.awin1.com/cread.php?awinmid=131137&awinaffid=3164640';
UPDATE tools SET url = 'https://www.awin1.com/cread.php?awinmid=131179&awinaffid=3164640&ued=https%3A%2F%2Fpixasocial.com%2F'
  WHERE slug = 'pixasocial' AND url = 'https://www.awin1.com/cread.php?awinmid=131179&awinaffid=3164640';

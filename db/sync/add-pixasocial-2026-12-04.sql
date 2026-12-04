-- New tool: PixaSocial (affiliate link via Awin). Apply the SAME statement to preview and production so the next
-- release sync sees identical rows. Facts from app.pixasocial.com and /pricing, read 2026-12-04.
-- Rollback: DELETE FROM tools WHERE id = 'pixasocial-ai-social-media-tools';
INSERT INTO tools (
  id, slug, name, url, category_id, subcategory, tags, tagline, overview, best_for,
  features, pros, limits, steps, tips, pricing_note, pricing_source, platforms,
  seo_title, seo_description, status, indexing, needs_review, content_source, sort_order,
  created_at, updated_at, pricing_model, pricing_plans, pricing_checked_at,
  review_status, reviewed_at, review_sources, url_status, url_checked_at
) VALUES (
  'pixasocial-ai-social-media-tools',
  'pixasocial',
  'PixaSocial',
  'https://www.awin1.com/cread.php?awinmid=131179&awinaffid=3164640',
  'ai-social-media-tools',
  'AI Social Media Content Creation Tools',
  '["Social Media"]',
  'Psychology-driven AI suite that creates social content and posts it to 14 networks',
  'PixaSocial is an all-in-one AI marketing suite for social media. You build audience models that describe who you are selling to, what they want and what they fear, and its agentic operators draft hooks and posts written for that audience in your brand voice. A built-in studio generates images, voice, posters, logos, decks and short hook videos, adds styled captions to video and stills, and lets you preview how an audience may react before publishing. Posts are scheduled and published to 14 networks, including Instagram, TikTok, YouTube, LinkedIn, X, Threads, Pinterest, Reddit, Bluesky and Telegram, with a monthly post allowance instead of per-channel pricing. Optional add-ons include bots that plan, create and publish around the clock, and Reel Factory, which cuts long videos into 9:16 shorts.',
  'Small businesses and creators who want one tool to write, design and publish social posts; Marketing teams replacing a separate scheduler, design tool and video tool; Brands posting in several languages across many networks',
  '["Build audience models that capture who your customers are, what they want and what they fear.","Agentic operators draft hooks and posts tuned to a specific audience in your brand voice.","Generate images, voice, posters, logos, decks and short hook videos in one studio.","Add styled captions (TikTok, Classic, Comic and more) to video and stills in many languages.","Preview how an audience may react to a post before you publish it.","Schedule and publish to 14 networks from one plan, with no per-channel fees.","Optional bots that plan, create and publish content around the clock.","Reel Factory add-on cuts long videos into 9:16 clips for TikTok, Reels and Shorts."]',
  '["Content creation, design, video and scheduling in a single subscription","All 14 networks included on every plan instead of paying per channel","Supports around 60 languages","Introductory pricing for the first 3 months on Start and Workspace, and 17% off annual billing"]',
  '["No free plan; paid plans start at $49 per month","Premium video modules are a paid top-up; only short hook videos are included","Bots and Reel Factory are billed separately from the main plan","Post allowances are capped below the Scale plan (300, 500 or 1,000 posts a month)"]',
  '["Sign up and pick a plan.","Describe your business and create an audience model for the customers you want to reach.","Let the operator draft hooks and posts, then generate images, voice or hook videos in the studio.","Add captions and preview how the audience may react.","Connect your social accounts and schedule or publish across your networks."]',
  '["Create separate audience models for each customer segment so posts speak to one group at a time.","Use the pre-publish preview to test a few hook variations before scheduling.","Choose annual billing to save 17% if you plan to post every month."]',
  'Paid plans from $49/month (Start), with an introductory $39/month for the first 3 months. Workspace $99, Studio $179 and Scale $349 per month. Annual billing saves 17%. Bots and Reel Factory are optional add-ons.',
  'https://app.pixasocial.com/pricing',
  '["Web"]',
  'PixaSocial: AI Social Media Content and Publishing Suite',
  'PixaSocial builds audience models, writes posts, generates images, voice and hook videos, and publishes to 14 social networks from one plan.',
  'published', 'index', 0, 'admin',
  (SELECT COALESCE(MAX(sort_order),0)+1 FROM tools),
  '2026-12-04T12:00:00.000Z', '2026-12-04T12:00:00.000Z',
  'paid',
  '{"groups":[{"name":"Plans","plans":[{"name":"Start","kind":"paid","from":false,"prices":[{"amount":49,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"$39/month for the first 3 months. 300 posts a month across 14 networks."},{"name":"Workspace","kind":"paid","from":false,"prices":[{"amount":99,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"$79/month for the first 3 months. 4x Start usage, 500 posts a month."},{"name":"Studio","kind":"paid","from":false,"prices":[{"amount":179,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"10x Start usage, 1,000 posts a month, priority support."},{"name":"Scale","kind":"paid","from":false,"prices":[{"amount":349,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"25x Start usage, unlimited posts (fair use), priority onboarding."}]},{"name":"Bots add-on","plans":[{"name":"Solo","kind":"paid","from":false,"prices":[{"amount":149,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"3 bots, 300 posts a month."},{"name":"Pro","kind":"paid","from":false,"prices":[{"amount":399,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"10 bots, 500 posts a month."},{"name":"Agency","kind":"paid","from":false,"prices":[{"amount":999,"currency":"USD","period":"month","billing":"monthly"}],"unit":null,"note":"20 bots, 1,000 posts a month."},{"name":"Enterprise","kind":"custom","from":false,"prices":[],"unit":null,"note":null}]}]}',
  '2026-12-04',
  'reviewed', '2026-12-04T12:00:00.000Z',
  '{"version":2,"sources":[{"url":"https://app.pixasocial.com/","checked_at":"2026-12-04T12:00:00.000Z","kind":"home"},{"url":"https://app.pixasocial.com/pricing","checked_at":"2026-12-04T12:00:00.000Z","kind":"pricing"}]}',
  'ok', '2026-12-04T12:00:00.000Z'
);

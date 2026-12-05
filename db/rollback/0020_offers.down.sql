-- Rollback for migrations/0020_offers.sql. DESTROYS every offer, campaign, discovery source and discovery record.
-- Take a database export first. Deploy code without offers BEFORE running this is optional: the public reader treats a
-- missing offers table as "no offers", but Admin > Offers would fail. Rebuild the static site afterwards so no
-- pre-rendered page still shows an offer. Audit rows (audit_events, entity_type 'offer'/'offer_page') are kept.
DROP INDEX IF EXISTS idx_offer_discoveries_source;
DROP TABLE IF EXISTS offer_discoveries;
DROP TABLE IF EXISTS offer_sources;
DROP INDEX IF EXISTS idx_offers_updated;
DROP INDEX IF EXISTS idx_offers_public;
DROP TABLE IF EXISTS offers;
DELETE FROM site_settings WHERE key = 'offer_discovery';
DELETE FROM d1_migrations WHERE name = '0020_offers.sql';

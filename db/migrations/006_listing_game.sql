-- Catalog identity is independent of a seller's physical copy and platform.
ALTER TABLE listings ADD COLUMN steam_app_id BIGINT CHECK (steam_app_id BETWEEN 1 AND 9007199254740991);
CREATE INDEX listings_steam_app_id_idx ON listings(steam_app_id);

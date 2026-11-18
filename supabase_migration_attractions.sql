-- Extend the existing Destinations table so Gemini-generated attractions can
-- be cached in Supabase instead of a serverless-unfriendly JSON file.
-- Run once in the Supabase SQL Editor. Existing rows are left untouched: they
-- are treated as curated attractions (source = 'curated').

ALTER TABLE Destinations
  ADD COLUMN IF NOT EXISTS distance_km NUMERIC(8, 1),
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'curated',
  ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_destinations_ai_cache
  ON Destinations (nearest_station_id, source, generated_at);

COMMENT ON COLUMN Destinations.distance_km IS 'Approximate straight-line distance from the nearest station (km)';
COMMENT ON COLUMN Destinations.source IS 'curated = verified on-file data, ai = Gemini-generated suggestion';
COMMENT ON COLUMN Destinations.generated_at IS 'When an AI row was generated (7-day cache TTL)';

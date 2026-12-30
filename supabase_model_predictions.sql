-- ==========================================================
-- Prediction results for the live website
-- NOT USED NOW: the website uses the model saved in GitHub (ml/README.md).
-- ----------------------------------------------------------
-- Run this whole file once in the Supabase SQL Editor. It is safe to run
-- again, and it does not change any existing table.
--
-- After retraining, the admin presses "Update Live Website". The new results
-- are saved here and the live website reads them. Do not confuse this with:
--   Ridership          real past passengers (never replaced by predictions)
--   PredictionResults  the history of predictions users asked for
-- ==========================================================

BEGIN;

-- An older version of this system had a ModelVersions table with other columns.
-- Keep it under a new name (its rows are not deleted) and make the new one.
DO $$
BEGIN
  IF to_regclass('public.modelversions') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'modelversions' AND column_name = 'is_live'
  ) THEN
    ALTER TABLE ModelVersions RENAME TO ModelVersions_old;
    ALTER TABLE ModelVersions_old ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

-- One row per update. Old rows are kept as a record of past training results.
CREATE TABLE IF NOT EXISTS ModelVersions (
  id SERIAL PRIMARY KEY,
  trained_at TEXT NOT NULL,
  mae NUMERIC,
  rmse NUMERIC,
  r2 NUMERIC,
  total_records INTEGER,
  prediction_count INTEGER NOT NULL DEFAULT 0,
  is_live BOOLEAN NOT NULL DEFAULT FALSE,
  metrics JSONB NOT NULL,
  route_facts JSONB,
  updated_by INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON COLUMN ModelVersions.is_live IS 'TRUE = the version the website is using now';
COMMENT ON COLUMN ModelVersions.route_facts IS 'Popular routes and busy hours; kept for the live version only';

-- Predicted passengers for each route, day of the week and hour with a train.
CREATE TABLE IF NOT EXISTS ModelPredictions (
  id BIGSERIAL PRIMARY KEY,
  version_id INTEGER NOT NULL REFERENCES ModelVersions(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  hour SMALLINT NOT NULL CHECK (hour BETWEEN 0 AND 23),
  predicted_ridership INTEGER NOT NULL,
  std NUMERIC NOT NULL DEFAULT 0,
  UNIQUE (version_id, origin, destination, weekday, hour)
);

COMMENT ON COLUMN ModelPredictions.origin IS 'Spelled as in the historical data (Ridership)';
COMMENT ON COLUMN ModelPredictions.weekday IS '1 = Monday ... 7 = Sunday';

-- Only the server may read or write these tables directly.
ALTER TABLE ModelVersions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ModelPredictions ENABLE ROW LEVEL SECURITY;

COMMIT;

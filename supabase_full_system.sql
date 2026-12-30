-- ==========================================================
-- ETS Rider Predict System - FULL DATABASE (all tables)
-- ----------------------------------------------------------
-- Run this whole file in the Supabase SQL Editor. This is the only SQL file
-- needed. It works on a new database and on the existing one, and it is safe
-- to run again. If anything fails, nothing is changed.
--
-- Not changed: Users, Ridership, trips, feedback, holidays, search history.
-- Changed: station details and direct connections follow the KTMB timetable
-- from 1 January 2027. Old connections are copied to Routes_backup_before_2027.
--
-- NEW DATABASE ONLY: this file creates no accounts, so no password is written
-- here. Register in the website first, then make that account an admin:
--   UPDATE Users SET role = 'admin', status = 'active' WHERE username = 'your_username';
-- ==========================================================

BEGIN;

-- ==========================================================
-- 1. exec_sql RPC (required by src/db/sqlite.ts)
-- ==========================================================
CREATE OR REPLACE FUNCTION exec_sql(query TEXT)
RETURNS SETOF JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY EXECUTE 'WITH _r AS (' || query || ') SELECT row_to_json(_r.*)::jsonb FROM _r';
EXCEPTION
  WHEN feature_not_supported THEN
    EXECUTE query;
  WHEN OTHERS THEN
    RAISE EXCEPTION 'exec_sql error: %', SQLERRM;
END;
$$;

-- Remove a broken Supabase Auth template trigger that used to block Google
-- sign-up (it inserted into public.profiles, which this app does not use).
-- The app creates/links public.Users rows itself in POST /api/auth/supabase.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();

-- ==========================================================
-- 2. TABLES (core tables + per-user Google Calendar connection)
-- ==========================================================

-- Accounts for all three roles. Google sign-in links to these rows through
-- supabase_uid / email, so no separate accounts table is needed.
CREATE TABLE IF NOT EXISTS Users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'passenger'
    CHECK (role IN ('passenger', 'operator', 'admin')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'pending', 'approved', 'rejected')),
  language TEXT DEFAULT 'en'
    CHECK (language IN ('en', 'bm')),
  email TEXT,
  supabase_uid UUID,
  auth_provider TEXT DEFAULT 'password',
  avatar_url TEXT,
  login_count INTEGER NOT NULL DEFAULT 0,
  tutorial_completed BOOLEAN NOT NULL DEFAULT FALSE,
  tutorial_completed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE Users
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'passenger' CHECK (role IN ('passenger', 'operator', 'admin')),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'en' CHECK (language IN ('en', 'bm')),
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS supabase_uid UUID,
  ADD COLUMN IF NOT EXISTS auth_provider TEXT DEFAULT 'password',
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tutorial_completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tutorial_completed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_supabase_uid
  ON Users (supabase_uid) WHERE supabase_uid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON Users (LOWER(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_email ON Users (LOWER(email));

-- Stations served by ETS (KTMB ETS timetable effective 2027-01-01).
CREATE TABLE IF NOT EXISTS Stations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'Other',
  ets_only BOOLEAN NOT NULL DEFAULT FALSE,
  ktmb_name TEXT,
  corridor_order INTEGER,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  active BOOLEAN NOT NULL DEFAULT TRUE
);
ALTER TABLE Stations
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'Other',
  ADD COLUMN IF NOT EXISTS ets_only BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ktmb_name TEXT,
  ADD COLUMN IF NOT EXISTS corridor_order INTEGER,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

-- Routes: stations with a direct train between them. Used for availability checks and admin CRUD.
-- (The old duplicate RouteConnections table is intentionally gone.)
CREATE TABLE IF NOT EXISTS Routes (
  id SERIAL PRIMARY KEY,
  origin_station_id INTEGER NOT NULL REFERENCES Stations(id) ON DELETE CASCADE,
  destination_station_id INTEGER NOT NULL REFERENCES Stations(id) ON DELETE CASCADE,
  UNIQUE(origin_station_id, destination_station_id)
);

-- Points of interest mapped to the nearest station. Curated rows are verified
-- on file; AI rows are Gemini suggestions cached with a 7-day TTL.
CREATE TABLE IF NOT EXISTS Destinations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  nearest_station_id INTEGER REFERENCES Stations(id) ON DELETE SET NULL,
  notes TEXT,
  distance_km NUMERIC(8, 1),
  source TEXT NOT NULL DEFAULT 'curated',
  generated_at TIMESTAMPTZ,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE Destinations
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS nearest_station_id INTEGER REFERENCES Stations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS distance_km NUMERIC(8, 1),
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'curated',
  ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_destinations_station ON Destinations (nearest_station_id);
CREATE INDEX IF NOT EXISTS idx_destinations_name ON Destinations (name);
CREATE INDEX IF NOT EXISTS idx_destinations_ai_cache
  ON Destinations (nearest_station_id, source, generated_at);

COMMENT ON COLUMN Destinations.distance_km IS 'Approximate straight-line distance from the nearest station (km)';
COMMENT ON COLUMN Destinations.source IS 'curated = verified on-file data, ai = Gemini-generated suggestion';
COMMENT ON COLUMN Destinations.generated_at IS 'When an AI row was generated (7-day cache TTL)';

-- Imported historical ridership dataset used by analytics and retraining.
CREATE TABLE IF NOT EXISTS Ridership (
  id SERIAL PRIMARY KEY,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  ridership_count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ridership_origin_dest ON Ridership (origin, destination);
CREATE INDEX IF NOT EXISTS idx_ridership_date_time ON Ridership (date, time);

-- Dataset upload audit. Historical CSVs remain the source of truth; this table
-- only records which files were validated/uploaded and by whom.
CREATE TABLE IF NOT EXISTS DatasetVersions (
  id SERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  original_file_name TEXT,
  uploaded_by INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  row_count INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  rejected_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'validated'
    CHECK (status IN ('pending', 'validating', 'validated', 'imported', 'failed')),
  source_period_start TEXT,
  source_period_end TEXT,
  checksum TEXT,
  error_summary TEXT,
  notes TEXT
);
ALTER TABLE DatasetVersions
  ADD COLUMN IF NOT EXISTS original_file_name TEXT,
  ADD COLUMN IF NOT EXISTS uploaded_by INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS row_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valid_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rejected_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'validated' CHECK (status IN ('pending', 'validating', 'validated', 'imported', 'failed')),
  ADD COLUMN IF NOT EXISTS source_period_start TEXT,
  ADD COLUMN IF NOT EXISTS source_period_end TEXT,
  ADD COLUMN IF NOT EXISTS checksum TEXT,
  ADD COLUMN IF NOT EXISTS error_summary TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- User searches are analytics only. They are NEVER copied into Ridership and
-- are NEVER used as historical/model training data.
CREATE TABLE IF NOT EXISTS RouteSearches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  session_id TEXT,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  travel_date TEXT,
  travel_time TEXT,
  predicted_ridership INTEGER,
  demand_level TEXT
    CHECK (demand_level IN ('Low', 'Medium', 'High', 'Very High')),
  route_available BOOLEAN,
  search_source TEXT DEFAULT 'web',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE RouteSearches
  ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS session_id TEXT,
  ADD COLUMN IF NOT EXISTS travel_date TEXT,
  ADD COLUMN IF NOT EXISTS travel_time TEXT,
  ADD COLUMN IF NOT EXISTS predicted_ridership INTEGER,
  ADD COLUMN IF NOT EXISTS demand_level TEXT CHECK (demand_level IN ('Low', 'Medium', 'High', 'Very High')),
  ADD COLUMN IF NOT EXISTS route_available BOOLEAN,
  ADD COLUMN IF NOT EXISTS search_source TEXT DEFAULT 'web',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_route_searches_user ON RouteSearches (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_route_searches_route ON RouteSearches (origin, destination, created_at);

-- Every displayed prediction result is stored here, separately from Ridership.
-- Fallback estimates are explicitly marked is_model_prediction = FALSE.
CREATE TABLE IF NOT EXISTS PredictionResults (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  travel_date TEXT,
  travel_time TEXT,
  predicted_ridership INTEGER,
  demand_level TEXT CHECK (demand_level IN ('Low', 'Medium', 'High', 'Very High')),
  source TEXT NOT NULL DEFAULT 'model',
  is_model_prediction BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE PredictionResults
  ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES Users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS travel_date TEXT,
  ADD COLUMN IF NOT EXISTS travel_time TEXT,
  ADD COLUMN IF NOT EXISTS predicted_ridership INTEGER,
  ADD COLUMN IF NOT EXISTS demand_level TEXT CHECK (demand_level IN ('Low', 'Medium', 'High', 'Very High')),
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'model',
  ADD COLUMN IF NOT EXISTS is_model_prediction BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS note TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
-- A search without a prediction is saved with an empty number and level.
ALTER TABLE PredictionResults ALTER COLUMN predicted_ridership DROP NOT NULL;
ALTER TABLE PredictionResults ALTER COLUMN demand_level DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_prediction_results_user ON PredictionResults (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_prediction_results_route ON PredictionResults (origin, destination, created_at);
CREATE INDEX IF NOT EXISTS idx_prediction_results_source ON PredictionResults (source, is_model_prediction);

-- Passenger-saved itineraries.
CREATE TABLE IF NOT EXISTS SavedTrips (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  travel_date TEXT NOT NULL,
  travel_time TEXT NOT NULL,
  predicted_ridership INTEGER,
  demand_level TEXT CHECK (demand_level IN ('Low', 'Medium', 'High', 'Very High')),
  note TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE SavedTrips
  ADD COLUMN IF NOT EXISTS predicted_ridership INTEGER,
  ADD COLUMN IF NOT EXISTS demand_level TEXT CHECK (demand_level IN ('Low', 'Medium', 'High', 'Very High')),
  ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_saved_trips_user ON SavedTrips (user_id, created_at);

-- Crowd feedback submitted by passengers/operators.
CREATE TABLE IF NOT EXISTS Feedback (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  travel_date TEXT NOT NULL,
  crowd_level TEXT NOT NULL CHECK (crowd_level IN ('Low', 'Medium', 'High', 'Very High')),
  comfort_rating INTEGER NOT NULL CHECK (comfort_rating BETWEEN 1 AND 5),
  delay_reported BOOLEAN DEFAULT FALSE,
  delay_minutes INTEGER DEFAULT 0,
  comment TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE Feedback
  ADD COLUMN IF NOT EXISTS delay_reported BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS delay_minutes INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS comment TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_feedback_user ON Feedback (user_id, created_at);

-- Holidays stay in the database: the prediction engine reads them to set the
-- is_holiday feature, and the dashboard lists them. The only automated source
-- is Google's public "Holidays in Malaysia" calendar; no holiday rows are
-- hardcoded in this schema.
CREATE TABLE IF NOT EXISTS Holidays (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  country TEXT DEFAULT 'Malaysia',
  state TEXT DEFAULT 'ALL',
  source TEXT DEFAULT 'manual',
  external_uid TEXT,
  UNIQUE(name, date)
);
ALTER TABLE Holidays
  ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'Malaysia',
  ADD COLUMN IF NOT EXISTS state TEXT DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS external_uid TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_external_uid
  ON Holidays (external_uid) WHERE external_uid IS NOT NULL;

-- Per-user Google Calendar connection (refresh token) and holiday → event map.
-- Tokens are only ever read/written by the server with the service-role key.
CREATE TABLE IF NOT EXISTS UserGoogleCalendarTokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES Users(id) ON DELETE CASCADE,
  google_email TEXT,
  refresh_token TEXT NOT NULL,
  access_token TEXT,
  access_token_expires_at TIMESTAMPTZ,
  scope TEXT,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE UserGoogleCalendarTokens
  ADD COLUMN IF NOT EXISTS google_email TEXT,
  ADD COLUMN IF NOT EXISTS access_token TEXT,
  ADD COLUMN IF NOT EXISTS access_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scope TEXT,
  ADD COLUMN IF NOT EXISTS calendar_id TEXT NOT NULL DEFAULT 'primary',
  ADD COLUMN IF NOT EXISTS connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS UserGoogleCalendarEvents (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  holiday_id INTEGER NOT NULL REFERENCES Holidays(id) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  event_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, holiday_id)
);
ALTER TABLE UserGoogleCalendarEvents
  ADD COLUMN IF NOT EXISTS calendar_id TEXT NOT NULL DEFAULT 'primary',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_google_calendar_events_user
  ON UserGoogleCalendarEvents (user_id, holiday_id);

-- Monthly reports generated by operators.
CREATE TABLE IF NOT EXISTS Reports (
  id SERIAL PRIMARY KEY,
  operator_id INTEGER NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  year INTEGER NOT NULL,
  generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  report_data TEXT,
  UNIQUE(operator_id, month, year)
);
ALTER TABLE Reports
  ADD COLUMN IF NOT EXISTS generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS report_data TEXT;

-- ==========================================================
-- 3. SEED DATA
-- ==========================================================

-- Stations: all 46 ETS stations, north to south (KTMB timetable effective 2027-01-01).
-- Subang Jaya is on the Port Klang branch, so it is last.
INSERT INTO Stations (name, state, ets_only, ktmb_name, corridor_order, latitude, longitude, active) VALUES
  ('Padang Besar', 'Perlis', FALSE, 'Padang Besar', 1, 6.660000, 100.320000, TRUE),
  ('Arau', 'Perlis', FALSE, 'Arau', 2, 6.430000, 100.270000, TRUE),
  ('Anak Bukit', 'Kedah', FALSE, 'Anak Bukit', 3, 6.200000, 100.370000, TRUE),
  ('Alor Setar', 'Kedah', FALSE, 'Alor Setar', 4, 6.120000, 100.370000, TRUE),
  ('Gurun', 'Kedah', FALSE, 'Gurun', 5, 5.820000, 100.470000, TRUE),
  ('Sungai Petani', 'Kedah', FALSE, 'Sungai Petani', 6, 5.650000, 100.490000, TRUE),
  ('Tasek Gelugor', 'Penang', FALSE, 'Tasek Gelugor', 7, 5.480000, 100.490000, TRUE),
  ('Butterworth', 'Penang', FALSE, 'Butterworth', 8, 5.400000, 100.370000, TRUE),
  ('Bukit Mertajam', 'Penang', FALSE, 'Bukit Mertajam', 9, 5.360000, 100.460000, TRUE),
  ('Nibong Tebal', 'Penang', FALSE, 'Nibong Tebal', 10, 5.170000, 100.480000, TRUE),
  ('Parit Buntar', 'Perak', FALSE, 'Parit Buntar', 11, 5.130000, 100.480000, TRUE),
  ('Bagan Serai', 'Perak', FALSE, 'Bagan Serai', 12, 5.010000, 100.540000, TRUE),
  ('Taiping', 'Perak', FALSE, 'Taiping', 13, 4.850000, 100.740000, TRUE),
  ('Kuala Kangsar', 'Perak', FALSE, 'Kuala Kangsar', 14, 4.770000, 100.940000, TRUE),
  ('Sungai Siput', 'Perak', FALSE, 'Sungai Siput', 15, 4.680000, 101.070000, TRUE),
  ('Ipoh', 'Perak', FALSE, 'Ipoh', 16, 4.600000, 101.080000, TRUE),
  ('Batu Gajah', 'Perak', TRUE, 'Batu Gajah', 17, 4.470000, 101.040000, TRUE),
  ('Kampar', 'Perak', TRUE, 'Kampar', 18, 4.300000, 101.150000, TRUE),
  ('Tapah Road', 'Perak', TRUE, 'Tapah Road', 19, 4.170000, 101.200000, TRUE),
  ('Sungkai', 'Perak', TRUE, 'Sungkai', 20, 4.000000, 101.300000, TRUE),
  ('Slim River', 'Perak', TRUE, 'Slim River', 21, 3.830000, 101.400000, TRUE),
  ('Tanjung Malim', 'Perak', FALSE, 'Tanjung Malim', 22, 3.680000, 101.520000, TRUE),
  ('Batang Kali', 'Selangor', FALSE, 'Batang Kali', 23, 3.470000, 101.640000, TRUE),
  ('Rawang', 'Selangor', FALSE, 'Rawang', 24, 3.320000, 101.580000, TRUE),
  ('Sungai Buloh', 'Selangor', FALSE, 'Sungai Buloh', 25, 3.210000, 101.580000, TRUE),
  ('Kepong Sentral', 'Kuala Lumpur', FALSE, 'Kepong Sentral', 26, 3.220000, 101.640000, TRUE),
  ('Kuala Lumpur', 'Kuala Lumpur', FALSE, 'Kuala Lumpur', 27, 3.140000, 101.690000, TRUE),
  ('KL Sentral', 'Kuala Lumpur', FALSE, 'KL Sentral', 28, 3.130000, 101.690000, TRUE),
  ('Bandar Tasik Selatan', 'Kuala Lumpur', FALSE, 'Bandar Tasik Selatan', 29, 3.080000, 101.710000, TRUE),
  ('Kajang', 'Selangor', FALSE, 'Kajang', 30, 2.980000, 101.790000, TRUE),
  ('Seremban', 'Negeri Sembilan', FALSE, 'Seremban', 31, 2.720000, 101.940000, TRUE),
  ('Rembau', 'Negeri Sembilan', FALSE, 'Rembau', 32, 2.590000, 102.090000, TRUE),
  ('Pulau Sebang/Tampin', 'Melaka', FALSE, 'Pulau Sebang/Tampin', 33, 2.470000, 102.230000, TRUE),
  ('Batang Melaka', 'Melaka', FALSE, 'Batang Melaka', 34, 2.410000, 102.280000, TRUE),
  ('Gemas', 'Negeri Sembilan', FALSE, 'Gemas', 35, 2.580000, 102.610000, TRUE),
  ('Segamat', 'Johor', FALSE, 'Segamat', 36, 2.510000, 102.810000, TRUE),
  ('Labis', 'Johor', FALSE, 'Labis', 37, 2.380000, 103.020000, TRUE),
  ('Bekok', 'Johor', FALSE, 'Bekok', 38, 2.350000, 103.130000, TRUE),
  ('Paloh', 'Johor', FALSE, 'Paloh', 39, 2.280000, 103.200000, TRUE),
  ('Kluang', 'Johor', FALSE, 'Kluang', 40, 2.030000, 103.320000, TRUE),
  ('Rengam', 'Johor', FALSE, 'Rengam', 41, 1.880000, 103.400000, TRUE),
  ('Layang-Layang', 'Johor', FALSE, 'Layang-Layang', 42, 1.750000, 103.500000, TRUE),
  ('Kulai', 'Johor', FALSE, 'Kulai', 43, 1.660000, 103.600000, TRUE),
  ('Kempas Baru', 'Johor', FALSE, 'Kempas Baru', 44, 1.530000, 103.720000, TRUE),
  ('JB Sentral', 'Johor', FALSE, 'JB Sentral', 45, 1.460000, 103.760000, TRUE),
  ('Subang Jaya', 'Selangor', FALSE, 'Subang Jaya', 46, 3.080000, 101.590000, TRUE)
ON CONFLICT (name) DO UPDATE SET
  state = EXCLUDED.state,
  ets_only = EXCLUDED.ets_only,
  ktmb_name = EXCLUDED.ktmb_name,
  corridor_order = EXCLUDED.corridor_order,
  latitude = EXCLUDED.latitude,
  longitude = EXCLUDED.longitude,
  active = TRUE;

-- Direct connections: two stations are connected when at least one ETS train
-- stops at both. Each line is one stopping pattern and its trains.
CREATE TEMP TABLE ets_patterns (id INTEGER, stops TEXT[]) ON COMMIT DROP;
INSERT INTO ets_patterns (id, stops) VALUES
  -- EP9522, EP9524, EP9528, EP9530, EP9534, EP9523, EP9529, EP9531, EP9535, EP9537
  (1, ARRAY['KL Sentral', 'Bandar Tasik Selatan', 'Kajang', 'Seremban', 'Pulau Sebang/Tampin', 'Batang Melaka', 'Gemas', 'Segamat', 'Labis', 'Bekok', 'Paloh', 'Kluang', 'Rengam', 'Layang-Layang', 'Kulai', 'Kempas Baru', 'JB Sentral']),
  -- EP9526, EP9574, EP9533, EP9577
  (2, ARRAY['Kuala Lumpur', 'Bandar Tasik Selatan', 'Kajang', 'Seremban', 'Pulau Sebang/Tampin', 'Batang Melaka', 'Gemas', 'Segamat', 'Labis', 'Bekok', 'Paloh', 'Kluang', 'Rengam', 'Layang-Layang', 'Kulai', 'Kempas Baru', 'JB Sentral']),
  -- EG9550, EG9557
  (3, ARRAY['KL Sentral', 'Rembau', 'Bandar Tasik Selatan', 'Kajang', 'Seremban', 'Pulau Sebang/Tampin', 'Batang Melaka', 'Gemas', 'Segamat', 'Labis', 'Bekok', 'Paloh', 'Kluang', 'Rengam', 'Layang-Layang', 'Kulai', 'Kempas Baru', 'JB Sentral']),
  -- EG9562, EG9555
  (4, ARRAY['Subang Jaya', 'KL Sentral', 'Rembau', 'Bandar Tasik Selatan', 'Kajang', 'Seremban', 'Pulau Sebang/Tampin', 'Batang Melaka', 'Gemas', 'Segamat', 'Labis', 'Bekok', 'Paloh', 'Kluang', 'Rengam', 'Layang-Layang', 'Kulai', 'Kempas Baru', 'JB Sentral']),
  -- EP9028, EP9034, EP9025, EP9031
  (5, ARRAY['KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Tanjung Malim', 'Kampar', 'Batu Gajah', 'Ipoh']),
  -- EG9042, EG9058, EG9041, EG9055
  (6, ARRAY['KL Sentral', 'Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang', 'Tanjung Malim', 'Slim River', 'Sungkai', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh']),
  -- EG9050, EG9074, EG9078, EG9049, EG9073, EG9077
  (7, ARRAY['Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang', 'Tanjung Malim', 'Slim River', 'Sungkai', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh']),
  -- EP9124, EP9132, EP9136, EP9138, EP9121, EP9123, EP9127, EP9133
  (8, ARRAY['KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Tanjung Malim', 'Kampar', 'Batu Gajah', 'Ipoh', 'Kuala Kangsar', 'Taiping', 'Parit Buntar', 'Bukit Mertajam', 'Butterworth']),
  -- EP9120, EP9135
  (9, ARRAY['Subang Jaya', 'KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Tanjung Malim', 'Kampar', 'Batu Gajah', 'Ipoh', 'Kuala Kangsar', 'Taiping', 'Parit Buntar', 'Bukit Mertajam', 'Butterworth']),
  -- EG9148, EG9145
  (10, ARRAY['KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Batang Kali', 'Tanjung Malim', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh', 'Sungai Siput', 'Kuala Kangsar', 'Taiping', 'Bagan Serai', 'Parit Buntar', 'Nibong Tebal', 'Bukit Mertajam', 'Butterworth']),
  -- EP9222, EP9226, EP9232, EP9234, EP9238, EP9221, EP9225, EP9227, EP9231, EP9235
  (11, ARRAY['KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Tanjung Malim', 'Kampar', 'Batu Gajah', 'Ipoh', 'Kuala Kangsar', 'Taiping', 'Parit Buntar', 'Tasek Gelugor', 'Sungai Petani', 'Alor Setar', 'Arau', 'Padang Besar']),
  -- EP9276, EP9275
  (12, ARRAY['Kuala Lumpur', 'Sungai Buloh', 'Tanjung Malim', 'Kampar', 'Batu Gajah', 'Ipoh', 'Kuala Kangsar', 'Taiping', 'Parit Buntar', 'Tasek Gelugor', 'Sungai Petani', 'Alor Setar', 'Arau', 'Padang Besar']),
  -- EG9256, EG9251
  (13, ARRAY['KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Rawang', 'Tanjung Malim', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh', 'Sungai Siput', 'Kuala Kangsar', 'Taiping', 'Bagan Serai', 'Parit Buntar', 'Nibong Tebal', 'Tasek Gelugor', 'Sungai Petani', 'Gurun', 'Alor Setar', 'Anak Bukit', 'Arau', 'Padang Besar']);

CREATE TEMP TABLE ets_pairs ON COMMIT DROP AS
SELECT DISTINCT o.id AS origin_id, d.id AS destination_id
FROM ets_patterns p
JOIN Stations o ON o.name = ANY (p.stops)
JOIN Stations d ON d.name = ANY (p.stops) AND d.id <> o.id;

-- First run only: hide (not delete) stations that ETS does not serve, keep a copy
-- of the old connections, then remove those without a direct train. Later runs
-- never touch stations or connections the admin has added.
DO $$
BEGIN
  IF to_regclass('public.routes_backup_before_2027') IS NULL THEN
    UPDATE Stations SET active = FALSE
    WHERE name NOT IN (
      'Padang Besar',
      'Arau',
      'Anak Bukit',
      'Alor Setar',
      'Gurun',
      'Sungai Petani',
      'Tasek Gelugor',
      'Butterworth',
      'Bukit Mertajam',
      'Nibong Tebal',
      'Parit Buntar',
      'Bagan Serai',
      'Taiping',
      'Kuala Kangsar',
      'Sungai Siput',
      'Ipoh',
      'Batu Gajah',
      'Kampar',
      'Tapah Road',
      'Sungkai',
      'Slim River',
      'Tanjung Malim',
      'Batang Kali',
      'Rawang',
      'Sungai Buloh',
      'Kepong Sentral',
      'Kuala Lumpur',
      'KL Sentral',
      'Bandar Tasik Selatan',
      'Kajang',
      'Seremban',
      'Rembau',
      'Pulau Sebang/Tampin',
      'Batang Melaka',
      'Gemas',
      'Segamat',
      'Labis',
      'Bekok',
      'Paloh',
      'Kluang',
      'Rengam',
      'Layang-Layang',
      'Kulai',
      'Kempas Baru',
      'JB Sentral',
      'Subang Jaya'
    );
    CREATE TABLE Routes_backup_before_2027 AS SELECT * FROM Routes;
    DELETE FROM Routes r WHERE NOT EXISTS (
      SELECT 1 FROM ets_pairs p
      WHERE p.origin_id = r.origin_station_id AND p.destination_id = r.destination_station_id
    );
  END IF;
END $$;

INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT origin_id, destination_id FROM ets_pairs
ON CONFLICT (origin_station_id, destination_station_id) DO NOTHING;

-- ==========================================================
-- 4. PREDICTION RESULTS FOR THE LIVE WEBSITE
-- ==========================================================
-- Not used now: the website uses the model saved in GitHub (ml/README.md).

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

-- ==========================================================
-- 5. SECURITY
-- ==========================================================
-- Only the server (secret key) may run exec_sql. Without this, anyone with the
-- public website key could read or change the database.
REVOKE EXECUTE ON FUNCTION public.exec_sql(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exec_sql(TEXT) TO service_role;

-- Block direct access to the tables with the public website key. The system
-- always goes through its own server, which is not affected.
ALTER TABLE Users ENABLE ROW LEVEL SECURITY;
ALTER TABLE Stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE Routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE Destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE Ridership ENABLE ROW LEVEL SECURITY;
ALTER TABLE DatasetVersions ENABLE ROW LEVEL SECURITY;
ALTER TABLE RouteSearches ENABLE ROW LEVEL SECURITY;
ALTER TABLE PredictionResults ENABLE ROW LEVEL SECURITY;
ALTER TABLE SavedTrips ENABLE ROW LEVEL SECURITY;
ALTER TABLE Feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE Holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE UserGoogleCalendarTokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE UserGoogleCalendarEvents ENABLE ROW LEVEL SECURITY;
ALTER TABLE Reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE ModelVersions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ModelPredictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE Routes_backup_before_2027 ENABLE ROW LEVEL SECURITY;

-- Tables left over from older versions. Not used now; kept, but blocked too.
DO $$
DECLARE old_table TEXT;
BEGIN
  FOREACH old_table IN ARRAY ARRAY['datasetstagingrows', 'googleaccounts', 'historicaldata',
    'predictions', 'routeconnections', 'routeoutcomes'] LOOP
    IF to_regclass('public.' || old_table) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', old_table);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- ==========================================================
-- 6. CHECK: expect 46 active stations; your other totals stay the same
-- ==========================================================
SELECT 'Stations (active)' AS item, COUNT(*) AS total FROM Stations WHERE active
UNION ALL SELECT 'Routes', COUNT(*) FROM Routes
UNION ALL SELECT 'Users', COUNT(*) FROM Users
UNION ALL SELECT 'Ridership', COUNT(*) FROM Ridership
UNION ALL SELECT 'Holidays', COUNT(*) FROM Holidays
UNION ALL SELECT 'SavedTrips', COUNT(*) FROM SavedTrips
UNION ALL SELECT 'Feedback', COUNT(*) FROM Feedback
UNION ALL SELECT 'RouteSearches', COUNT(*) FROM RouteSearches
UNION ALL SELECT 'PredictionResults', COUNT(*) FROM PredictionResults
UNION ALL SELECT 'ModelVersions', COUNT(*) FROM ModelVersions
UNION ALL SELECT 'ModelPredictions', COUNT(*) FROM ModelPredictions;

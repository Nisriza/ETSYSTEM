-- ==========================================================
-- ETS Rider Predict System - Supabase Schema (fresh database)
-- Run this whole script once in the new Supabase project's SQL Editor.
--
-- This is the ONLY schema file needed for a clean install. It replaces the
-- old migration sequence and already includes: ETS network metadata,
-- AI destination cache, Google holiday sync, dataset audit, route searches,
-- and separately stored prediction/fallback results.
-- ==========================================================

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

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_supabase_uid
  ON Users (supabase_uid) WHERE supabase_uid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON Users (LOWER(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_email ON Users (LOWER(email));

-- Stations served by ETS (KTMB ETS timetable effective 2026-06-01).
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

-- Routes connects stations. Used for availability checks and admin CRUD.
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

CREATE TABLE IF NOT EXISTS UserGoogleCalendarEvents (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
  holiday_id INTEGER NOT NULL REFERENCES Holidays(id) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  event_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, holiday_id)
);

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

-- ==========================================================
-- 3. SEED DATA
-- ==========================================================

-- Stations: all 44 ETS stops, north to south (KTMB timetable effective 2026-06-01).
INSERT INTO Stations (name, state, ets_only, ktmb_name, corridor_order, latitude, longitude) VALUES
  ('Padang Besar', 'Perlis', FALSE, 'Padang Besar', 1, 6.660000, 100.320000),
  ('Arau', 'Perlis', FALSE, 'Arau', 2, 6.430000, 100.270000),
  ('Anak Bukit', 'Kedah', FALSE, 'Anak Bukit', 3, 6.200000, 100.370000),
  ('Alor Setar', 'Kedah', FALSE, 'Alor Setar', 4, 6.120000, 100.370000),
  ('Gurun', 'Kedah', FALSE, 'Gurun', 5, 5.820000, 100.470000),
  ('Sungai Petani', 'Kedah', FALSE, 'Sungai Petani', 6, 5.650000, 100.490000),
  ('Tasek Gelugor', 'Penang', FALSE, 'Tasek Gelugor', 7, 5.480000, 100.490000),
  ('Butterworth', 'Penang', FALSE, 'Butterworth', 8, 5.400000, 100.370000),
  ('Bukit Mertajam', 'Penang', FALSE, 'Bukit Mertajam', 9, 5.360000, 100.460000),
  ('Nibong Tebal', 'Penang', FALSE, 'Nibong Tebal', 10, 5.170000, 100.480000),
  ('Parit Buntar', 'Perak', FALSE, 'Parit Buntar', 11, 5.130000, 100.480000),
  ('Bagan Serai', 'Perak', FALSE, 'Bagan Serai', 12, 5.010000, 100.540000),
  ('Taiping', 'Perak', FALSE, 'Taiping', 13, 4.850000, 100.740000),
  ('Kuala Kangsar', 'Perak', FALSE, 'Kuala Kangsar', 14, 4.770000, 100.940000),
  ('Sungai Siput', 'Perak', FALSE, 'Sungai Siput', 15, 4.680000, 101.070000),
  ('Ipoh', 'Perak', FALSE, 'Ipoh', 16, 4.600000, 101.080000),
  ('Batu Gajah', 'Perak', TRUE, 'Batu Gajah', 17, 4.470000, 101.040000),
  ('Kampar', 'Perak', TRUE, 'Kampar', 18, 4.300000, 101.150000),
  ('Tapah Road', 'Perak', TRUE, 'Tapah Road', 19, 4.170000, 101.200000),
  ('Sungkai', 'Perak', TRUE, 'Sungkai', 20, 4.000000, 101.300000),
  ('Slim River', 'Perak', TRUE, 'Slim River', 21, 3.830000, 101.400000),
  ('Tanjung Malim', 'Perak', FALSE, 'Tanjung Malim', 22, 3.680000, 101.520000),
  ('Batang Kali', 'Selangor', FALSE, 'Batang Kali', 23, 3.470000, 101.640000),
  ('Rawang', 'Selangor', FALSE, 'Rawang', 24, 3.320000, 101.580000),
  ('Sungai Buloh', 'Selangor', FALSE, 'Sungai Buloh', 25, 3.210000, 101.580000),
  ('Kepong Sentral', 'Kuala Lumpur', FALSE, 'Kepong Sentral', 26, 3.220000, 101.640000),
  ('Kuala Lumpur', 'Kuala Lumpur', FALSE, 'Kuala Lumpur', 27, 3.140000, 101.690000),
  ('KL Sentral', 'Kuala Lumpur', FALSE, 'KL Sentral', 28, 3.130000, 101.690000),
  ('Bandar Tasik Selatan', 'Kuala Lumpur', FALSE, 'Bandar Tasik Selatan', 29, 3.080000, 101.710000),
  ('Kajang', 'Selangor', FALSE, 'Kajang', 30, 2.980000, 101.790000),
  ('Seremban', 'Negeri Sembilan', FALSE, 'Seremban', 31, 2.720000, 101.940000),
  ('Pulau Sebang/Tampin', 'Melaka', FALSE, 'Pulau Sebang/Tampin', 32, 2.470000, 102.230000),
  ('Batang Melaka', 'Melaka', FALSE, 'Batang Melaka', 33, 2.410000, 102.280000),
  ('Gemas', 'Negeri Sembilan', FALSE, 'Gemas', 34, 2.580000, 102.610000),
  ('Segamat', 'Johor', FALSE, 'Segamat', 35, 2.510000, 102.810000),
  ('Labis', 'Johor', FALSE, 'Labis', 36, 2.380000, 103.020000),
  ('Bekok', 'Johor', FALSE, 'Bekok', 37, 2.350000, 103.130000),
  ('Paloh', 'Johor', FALSE, 'Paloh', 38, 2.280000, 103.200000),
  ('Kluang', 'Johor', FALSE, 'Kluang', 39, 2.030000, 103.320000),
  ('Rengam', 'Johor', FALSE, 'Rengam', 40, 1.880000, 103.400000),
  ('Layang-Layang', 'Johor', FALSE, 'Layang-Layang', 41, 1.750000, 103.500000),
  ('Kulai', 'Johor', FALSE, 'Kulai', 42, 1.660000, 103.600000),
  ('Kempas Baru', 'Johor', FALSE, 'Kempas Baru', 43, 1.530000, 103.720000),
  ('JB Sentral', 'Johor', FALSE, 'JB Sentral', 44, 1.460000, 103.760000)
ON CONFLICT (name) DO NOTHING;

-- Adjacent station connections (both directions)
INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT o.id, d.id
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY id) rn FROM Stations) o
JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY id) rn FROM Stations) d
  ON d.rn = o.rn + 1
ON CONFLICT DO NOTHING;

INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT d.id, o.id
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY id) rn FROM Stations) o
JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY id) rn FROM Stations) d
  ON d.rn = o.rn + 1
ON CONFLICT DO NOTHING;

-- Popular direct routes (both directions)
INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT o.id, d.id FROM Stations o, Stations d
WHERE (o.name, d.name) IN (
  ('Butterworth', 'KL Sentral'),
  ('KL Sentral', 'Butterworth'),
  ('Padang Besar', 'KL Sentral'),
  ('KL Sentral', 'Padang Besar'),
  ('Ipoh', 'KL Sentral'),
  ('KL Sentral', 'Ipoh')
)
ON CONFLICT DO NOTHING;

-- Direct ETS connections for the five ETS-only stations (both directions).
-- Long-distance services reach the whole corridor from Batu Gajah, Kampar and
-- Tapah Road; Sungkai and Slim River are served by the KL Sentral–Ipoh pattern.
CREATE TEMP TABLE ets_only_pairs (origin TEXT, destination TEXT);
INSERT INTO ets_only_pairs
SELECT 'Batu Gajah', name FROM Stations WHERE name <> 'Batu Gajah'
UNION ALL
SELECT 'Kampar', name FROM Stations WHERE name <> 'Kampar'
UNION ALL
SELECT 'Tapah Road', name FROM Stations WHERE name <> 'Tapah Road'
UNION ALL
SELECT 'Sungkai', name FROM Stations WHERE name IN (
  'KL Sentral', 'Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang',
  'Tanjung Malim', 'Slim River', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh'
)
UNION ALL
SELECT 'Slim River', name FROM Stations WHERE name IN (
  'KL Sentral', 'Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang',
  'Tanjung Malim', 'Sungkai', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh'
);

INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT o.id, d.id
FROM ets_only_pairs p
JOIN Stations o ON o.name = p.origin
JOIN Stations d ON d.name = p.destination
ON CONFLICT DO NOTHING;

INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT d.id, o.id
FROM ets_only_pairs p
JOIN Stations o ON o.name = p.origin
JOIN Stations d ON d.name = p.destination
ON CONFLICT DO NOTHING;

DROP TABLE ets_only_pairs;

-- ==========================================================
-- 4. SEED ACCOUNTS (same roles/passwords as before, new usernames)
--    Change these immediately after first login.
--
--    Role       Username        Password
--    admin      ets_admin       Admin@12345!
--    operator   ets_operator    Operator@12345!
--    passenger  ets_passenger   Passenger@12345!
-- ==========================================================
INSERT INTO Users (full_name, username, password_hash, role, status, language) VALUES
  ('System Admin', 'ets_admin', '$2b$10$BZbV.cwnP6S9DgBseMNhaeufp1Nkx.bAEZN8ykNJqFyo27fclwZJm', 'admin', 'active', 'en'),
  ('ETS Station Controller', 'ets_operator', '$2b$10$ZPRckVq/Fg.1o1.I3vO5BulPLViqvgLiXIPhXmOgycDB4LDNdVdni', 'operator', 'approved', 'en'),
  ('John Doe Passenger', 'ets_passenger', '$2b$10$n0rHu3m6FQvEreYCttUtluExFghjUOs6STWFBwHjtT5h8iQi5s35W', 'passenger', 'active', 'en')
ON CONFLICT (username) DO NOTHING;

-- ==========================================================
-- 5. VERIFY (optional)
-- ==========================================================
-- SELECT 'Users' AS table_name, COUNT(*) FROM Users
-- UNION ALL SELECT 'Stations', COUNT(*) FROM Stations
-- UNION ALL SELECT 'Routes', COUNT(*) FROM Routes
-- UNION ALL SELECT 'Holidays', COUNT(*) FROM Holidays
-- UNION ALL SELECT 'Ridership', COUNT(*) FROM Ridership;

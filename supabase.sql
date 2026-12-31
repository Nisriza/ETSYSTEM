-- ==========================================================
-- ETS Rider Predict System - database
-- ----------------------------------------------------------
-- Run this whole file once in the Supabase SQL Editor to set up a new
-- database. It holds only what the system uses, and no accounts or passwords.
-- Running it again deletes nothing, but the 46 stations get the details below
-- again and their routes are added back.
-- ==========================================================

BEGIN;

-- ==========================================================
-- 1. FUNCTION: the server sends its queries through this (src/db/sqlite.ts)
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

-- ==========================================================
-- 2. TABLES
-- ==========================================================

-- Accounts. Google sign-in links to them through supabase_uid and email.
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

-- The 46 ETS stations.
CREATE TABLE IF NOT EXISTS Stations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'Other',
  corridor_order INTEGER,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Stations with a direct train between them.
CREATE TABLE IF NOT EXISTS Routes (
  id SERIAL PRIMARY KEY,
  origin_station_id INTEGER NOT NULL REFERENCES Stations(id) ON DELETE CASCADE,
  destination_station_id INTEGER NOT NULL REFERENCES Stations(id) ON DELETE CASCADE,
  UNIQUE(origin_station_id, destination_station_id)
);

-- Places to visit near a station: checked by hand (curated) or suggested by AI,
-- which is kept for 7 days.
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
CREATE INDEX IF NOT EXISTS idx_destinations_name ON Destinations (name);
CREATE INDEX IF NOT EXISTS idx_destinations_ai_cache
  ON Destinations (nearest_station_id, source, generated_at);

-- Public holidays from Google Calendar, and those added by hand.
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

-- Every search. Never used for training.
CREATE TABLE IF NOT EXISTS RouteSearches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES Users(id) ON DELETE SET NULL,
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

-- Every prediction shown. An empty number means no prediction was possible.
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

-- Trips saved by a passenger.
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

-- Crowd feedback.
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

-- Which data files were uploaded, and when. The data itself is in ml/dataset.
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
  notes TEXT
);

-- ==========================================================
-- 3. STATIONS AND ROUTES (KTMB timetable from 1 January 2027)
-- ==========================================================

-- Stations: all 46 ETS stations, north to south (KTMB timetable effective 2027-01-01).
-- Subang Jaya is on the Port Klang branch, so it is last.
INSERT INTO Stations (name, state, corridor_order, latitude, longitude, active) VALUES
  ('Padang Besar', 'Perlis', 1, 6.660000, 100.320000, TRUE),
  ('Arau', 'Perlis', 2, 6.430000, 100.270000, TRUE),
  ('Anak Bukit', 'Kedah', 3, 6.200000, 100.370000, TRUE),
  ('Alor Setar', 'Kedah', 4, 6.120000, 100.370000, TRUE),
  ('Gurun', 'Kedah', 5, 5.820000, 100.470000, TRUE),
  ('Sungai Petani', 'Kedah', 6, 5.650000, 100.490000, TRUE),
  ('Tasek Gelugor', 'Penang', 7, 5.480000, 100.490000, TRUE),
  ('Butterworth', 'Penang', 8, 5.400000, 100.370000, TRUE),
  ('Bukit Mertajam', 'Penang', 9, 5.360000, 100.460000, TRUE),
  ('Nibong Tebal', 'Penang', 10, 5.170000, 100.480000, TRUE),
  ('Parit Buntar', 'Perak', 11, 5.130000, 100.480000, TRUE),
  ('Bagan Serai', 'Perak', 12, 5.010000, 100.540000, TRUE),
  ('Taiping', 'Perak', 13, 4.850000, 100.740000, TRUE),
  ('Kuala Kangsar', 'Perak', 14, 4.770000, 100.940000, TRUE),
  ('Sungai Siput', 'Perak', 15, 4.680000, 101.070000, TRUE),
  ('Ipoh', 'Perak', 16, 4.600000, 101.080000, TRUE),
  ('Batu Gajah', 'Perak', 17, 4.470000, 101.040000, TRUE),
  ('Kampar', 'Perak', 18, 4.300000, 101.150000, TRUE),
  ('Tapah Road', 'Perak', 19, 4.170000, 101.200000, TRUE),
  ('Sungkai', 'Perak', 20, 4.000000, 101.300000, TRUE),
  ('Slim River', 'Perak', 21, 3.830000, 101.400000, TRUE),
  ('Tanjung Malim', 'Perak', 22, 3.680000, 101.520000, TRUE),
  ('Batang Kali', 'Selangor', 23, 3.470000, 101.640000, TRUE),
  ('Rawang', 'Selangor', 24, 3.320000, 101.580000, TRUE),
  ('Sungai Buloh', 'Selangor', 25, 3.210000, 101.580000, TRUE),
  ('Kepong Sentral', 'Kuala Lumpur', 26, 3.220000, 101.640000, TRUE),
  ('Kuala Lumpur', 'Kuala Lumpur', 27, 3.140000, 101.690000, TRUE),
  ('KL Sentral', 'Kuala Lumpur', 28, 3.130000, 101.690000, TRUE),
  ('Bandar Tasik Selatan', 'Kuala Lumpur', 29, 3.080000, 101.710000, TRUE),
  ('Kajang', 'Selangor', 30, 2.980000, 101.790000, TRUE),
  ('Seremban', 'Negeri Sembilan', 31, 2.720000, 101.940000, TRUE),
  ('Rembau', 'Negeri Sembilan', 32, 2.590000, 102.090000, TRUE),
  ('Pulau Sebang/Tampin', 'Melaka', 33, 2.470000, 102.230000, TRUE),
  ('Batang Melaka', 'Melaka', 34, 2.410000, 102.280000, TRUE),
  ('Gemas', 'Negeri Sembilan', 35, 2.580000, 102.610000, TRUE),
  ('Segamat', 'Johor', 36, 2.510000, 102.810000, TRUE),
  ('Labis', 'Johor', 37, 2.380000, 103.020000, TRUE),
  ('Bekok', 'Johor', 38, 2.350000, 103.130000, TRUE),
  ('Paloh', 'Johor', 39, 2.280000, 103.200000, TRUE),
  ('Kluang', 'Johor', 40, 2.030000, 103.320000, TRUE),
  ('Rengam', 'Johor', 41, 1.880000, 103.400000, TRUE),
  ('Layang-Layang', 'Johor', 42, 1.750000, 103.500000, TRUE),
  ('Kulai', 'Johor', 43, 1.660000, 103.600000, TRUE),
  ('Kempas Baru', 'Johor', 44, 1.530000, 103.720000, TRUE),
  ('JB Sentral', 'Johor', 45, 1.460000, 103.760000, TRUE),
  ('Subang Jaya', 'Selangor', 46, 3.080000, 101.590000, TRUE)
ON CONFLICT (name) DO UPDATE SET
  state = EXCLUDED.state,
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

INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT origin_id, destination_id FROM ets_pairs
ON CONFLICT (origin_station_id, destination_station_id) DO NOTHING;

-- ==========================================================
-- 4. SECURITY
-- ==========================================================

-- Only the server (secret key) may run exec_sql. Without this, anyone with the
-- public website key could read or change the database.
REVOKE EXECUTE ON FUNCTION public.exec_sql(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exec_sql(TEXT) TO service_role;

-- Block direct access to the tables with the public website key.
ALTER TABLE Users ENABLE ROW LEVEL SECURITY;
ALTER TABLE Stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE Routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE Destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE Holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE RouteSearches ENABLE ROW LEVEL SECURITY;
ALTER TABLE PredictionResults ENABLE ROW LEVEL SECURITY;
ALTER TABLE SavedTrips ENABLE ROW LEVEL SECURITY;
ALTER TABLE Feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE DatasetVersions ENABLE ROW LEVEL SECURITY;

COMMIT;

-- Check: expect 46 stations.
SELECT 'Stations' AS item, COUNT(*) AS total FROM Stations WHERE active
UNION ALL SELECT 'Routes', COUNT(*) FROM Routes;

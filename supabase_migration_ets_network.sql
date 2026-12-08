-- ==========================================================
-- ETS network alignment
-- Source: KTMB "Jadual Tren ETS" timetable effective 2026-06-01
-- ----------------------------------------------------------
-- Run once in the Supabase SQL Editor after supabase_schema.sql.
-- Adds station metadata, upserts all 44 ETS stops, marks the five
-- ETS-only Perak stops, and seeds their direct destination routes.
-- Existing rows and IDs are kept so historical Ridership data and the
-- prediction model continue to work.
-- ==========================================================

ALTER TABLE Stations
  ADD COLUMN IF NOT EXISTS ets_only BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ktmb_name TEXT,
  ADD COLUMN IF NOT EXISTS corridor_order INTEGER,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE Stations SET ktmb_name = name WHERE ktmb_name IS NULL;

-- 44 ETS stops, north to south. Names follow KTMB's current spelling.
INSERT INTO Stations (name, state, ets_only, ktmb_name, corridor_order, latitude, longitude, active)
VALUES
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
  ('Pulau Sebang/Tampin', 'Melaka', FALSE, 'Pulau Sebang/Tampin', 32, 2.470000, 102.230000, TRUE),
  ('Batang Melaka', 'Melaka', FALSE, 'Batang Melaka', 33, 2.410000, 102.280000, TRUE),
  ('Gemas', 'Negeri Sembilan', FALSE, 'Gemas', 34, 2.580000, 102.610000, TRUE),
  ('Segamat', 'Johor', FALSE, 'Segamat', 35, 2.510000, 102.810000, TRUE),
  ('Labis', 'Johor', FALSE, 'Labis', 36, 2.380000, 103.020000, TRUE),
  ('Bekok', 'Johor', FALSE, 'Bekok', 37, 2.350000, 103.130000, TRUE),
  ('Paloh', 'Johor', FALSE, 'Paloh', 38, 2.280000, 103.200000, TRUE),
  ('Kluang', 'Johor', FALSE, 'Kluang', 39, 2.030000, 103.320000, TRUE),
  ('Rengam', 'Johor', FALSE, 'Rengam', 40, 1.880000, 103.400000, TRUE),
  ('Layang-Layang', 'Johor', FALSE, 'Layang-Layang', 41, 1.750000, 103.500000, TRUE),
  ('Kulai', 'Johor', FALSE, 'Kulai', 42, 1.660000, 103.600000, TRUE),
  ('Kempas Baru', 'Johor', FALSE, 'Kempas Baru', 43, 1.530000, 103.720000, TRUE),
  ('JB Sentral', 'Johor', FALSE, 'JB Sentral', 44, 1.460000, 103.760000, TRUE)
ON CONFLICT (name) DO UPDATE SET
  state = EXCLUDED.state,
  ets_only = EXCLUDED.ets_only,
  ktmb_name = EXCLUDED.ktmb_name,
  corridor_order = EXCLUDED.corridor_order,
  latitude = EXCLUDED.latitude,
  longitude = EXCLUDED.longitude,
  active = TRUE;

-- Keep legacy rows (for ML/analytics) but hide stations that ETS does not serve.
UPDATE Stations
SET active = FALSE
WHERE name NOT IN (
  'Padang Besar', 'Arau', 'Anak Bukit', 'Alor Setar', 'Gurun', 'Sungai Petani',
  'Tasek Gelugor', 'Butterworth', 'Bukit Mertajam', 'Nibong Tebal', 'Parit Buntar',
  'Bagan Serai', 'Taiping', 'Kuala Kangsar', 'Sungai Siput', 'Ipoh', 'Batu Gajah',
  'Kampar', 'Tapah Road', 'Sungkai', 'Slim River', 'Tanjung Malim', 'Batang Kali',
  'Rawang', 'Sungai Buloh', 'Kepong Sentral', 'Kuala Lumpur', 'KL Sentral',
  'Bandar Tasik Selatan', 'Kajang', 'Seremban', 'Pulau Sebang/Tampin',
  'Batang Melaka', 'Gemas', 'Segamat', 'Labis', 'Bekok', 'Paloh', 'Kluang',
  'Rengam', 'Layang-Layang', 'Kulai', 'Kempas Baru', 'JB Sentral'
);

-- Adjacent corridor connections in both directions.
INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT a.id, b.id
FROM Stations a
JOIN Stations b ON b.corridor_order = a.corridor_order + 1
WHERE a.active AND b.active
ON CONFLICT DO NOTHING;

INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT b.id, a.id
FROM Stations a
JOIN Stations b ON b.corridor_order = a.corridor_order + 1
WHERE a.active AND b.active
ON CONFLICT DO NOTHING;

-- Direct ETS connections for the five ETS-only stations, both directions.
-- Batu Gajah, Kampar and Tapah Road are served by long-distance ETS trips and
-- therefore reach the whole corridor. Sungkai and Slim River are served only by
-- the KL Sentral–Ipoh shuttle pattern.
WITH ets_only_pairs AS (
  SELECT 'Batu Gajah'::text AS origin, name AS destination
  FROM Stations WHERE active AND name <> 'Batu Gajah'
  UNION ALL
  SELECT 'Kampar', name FROM Stations WHERE active AND name <> 'Kampar'
  UNION ALL
  SELECT 'Tapah Road', name FROM Stations WHERE active AND name <> 'Tapah Road'
  UNION ALL
  SELECT 'Sungkai', name FROM Stations
  WHERE active AND name IN (
    'KL Sentral', 'Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang',
    'Tanjung Malim', 'Slim River', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh'
  )
  UNION ALL
  SELECT 'Slim River', name FROM Stations
  WHERE active AND name IN (
    'KL Sentral', 'Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang',
    'Tanjung Malim', 'Sungkai', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh'
  )
), directed_pairs AS (
  SELECT origin, destination FROM ets_only_pairs
  UNION
  SELECT destination, origin FROM ets_only_pairs
)
INSERT INTO Routes (origin_station_id, destination_station_id)
SELECT o.id, d.id
FROM directed_pairs p
JOIN Stations o ON o.name = p.origin
JOIN Stations d ON d.name = p.destination
ON CONFLICT DO NOTHING;

COMMENT ON COLUMN Stations.ets_only IS 'TRUE when no KTM Komuter/Intercity diesel service calls at this station';
COMMENT ON COLUMN Stations.corridor_order IS 'Position on the ETS corridor, 1 = Padang Besar, 44 = JB Sentral';
COMMENT ON COLUMN Stations.active IS 'FALSE for legacy stations kept only for historical/ML data';

/**
 * The ETS network as published by KTMB in the "Jadual Tren ETS" timetable
 * effective 1 January 2027. This is the single source of truth for the landing
 * page map. Which stations share a train is in etsConnections.ts.
 *
 * Naming follows KTMB's current station names. Station positions are from
 * OpenStreetMap (openstreetmap.org/copyright), checked on 31 December 2026.
 */
export interface EtsStation {
  name: string;
  state: string;
  latitude: number;
  longitude: number;
  /** True when no KTM Komuter / Intercity diesel service calls here. */
  etsOnly: boolean;
  /** 1 = Padang Besar (north) … 45 = JB Sentral (south). */
  order: number;
  /** Major interchange / endpoint shown with a larger bubble. */
  hub?: boolean;
}

export const ETS_STATIONS: EtsStation[] = [
  { name: 'Padang Besar', state: 'Perlis', latitude: 6.6627, longitude: 100.3202, etsOnly: false, order: 1, hub: true },
  { name: 'Arau', state: 'Perlis', latitude: 6.4319, longitude: 100.2683, etsOnly: false, order: 2 },
  { name: 'Anak Bukit', state: 'Kedah', latitude: 6.1833, longitude: 100.3748, etsOnly: false, order: 3 },
  { name: 'Alor Setar', state: 'Kedah', latitude: 6.1134, longitude: 100.3696, etsOnly: false, order: 4 },
  { name: 'Gurun', state: 'Kedah', latitude: 5.8244, longitude: 100.4777, etsOnly: false, order: 5 },
  { name: 'Sungai Petani', state: 'Kedah', latitude: 5.6431, longitude: 100.4902, etsOnly: false, order: 6 },
  { name: 'Tasek Gelugor', state: 'Penang', latitude: 5.4821, longitude: 100.4979, etsOnly: false, order: 7 },
  { name: 'Butterworth', state: 'Penang', latitude: 5.3934, longitude: 100.3666, etsOnly: false, order: 8, hub: true },
  { name: 'Bukit Mertajam', state: 'Penang', latitude: 5.3664, longitude: 100.4475, etsOnly: false, order: 9 },
  { name: 'Nibong Tebal', state: 'Penang', latitude: 5.1695, longitude: 100.4798, etsOnly: false, order: 10 },
  { name: 'Parit Buntar', state: 'Perak', latitude: 5.1307, longitude: 100.4864, etsOnly: false, order: 11 },
  { name: 'Bagan Serai', state: 'Perak', latitude: 5.0284, longitude: 100.5273, etsOnly: false, order: 12 },
  { name: 'Taiping', state: 'Perak', latitude: 4.8529, longitude: 100.7321, etsOnly: false, order: 13 },
  { name: 'Kuala Kangsar', state: 'Perak', latitude: 4.7762, longitude: 100.9319, etsOnly: false, order: 14 },
  { name: 'Sungai Siput', state: 'Perak', latitude: 4.8188, longitude: 101.0713, etsOnly: false, order: 15 },
  { name: 'Ipoh', state: 'Perak', latitude: 4.5981, longitude: 101.0734, etsOnly: false, order: 16, hub: true },
  { name: 'Batu Gajah', state: 'Perak', latitude: 4.4598, longitude: 101.0495, etsOnly: true, order: 17 },
  { name: 'Kampar', state: 'Perak', latitude: 4.3027, longitude: 101.1535, etsOnly: true, order: 18 },
  { name: 'Tapah Road', state: 'Perak', latitude: 4.1738, longitude: 101.1895, etsOnly: true, order: 19 },
  { name: 'Sungkai', state: 'Perak', latitude: 4.0060, longitude: 101.3014, etsOnly: true, order: 20 },
  { name: 'Slim River', state: 'Perak', latitude: 3.8268, longitude: 101.4023, etsOnly: true, order: 21 },
  { name: 'Tanjung Malim', state: 'Perak', latitude: 3.6848, longitude: 101.5182, etsOnly: false, order: 22 },
  { name: 'Batang Kali', state: 'Selangor', latitude: 3.4685, longitude: 101.6377, etsOnly: false, order: 23 },
  { name: 'Rawang', state: 'Selangor', latitude: 3.3189, longitude: 101.5750, etsOnly: false, order: 24 },
  { name: 'Sungai Buloh', state: 'Selangor', latitude: 3.2062, longitude: 101.5800, etsOnly: false, order: 25 },
  { name: 'Kepong Sentral', state: 'Kuala Lumpur', latitude: 3.2087, longitude: 101.6285, etsOnly: false, order: 26 },
  { name: 'Kuala Lumpur', state: 'Kuala Lumpur', latitude: 3.1408, longitude: 101.6938, etsOnly: false, order: 27 },
  { name: 'KL Sentral', state: 'Kuala Lumpur', latitude: 3.1343, longitude: 101.6864, etsOnly: false, order: 28, hub: true },
  { name: 'Bandar Tasik Selatan', state: 'Kuala Lumpur', latitude: 3.0763, longitude: 101.7111, etsOnly: false, order: 29 },
  { name: 'Kajang', state: 'Selangor', latitude: 2.9827, longitude: 101.7905, etsOnly: false, order: 30 },
  { name: 'Seremban', state: 'Negeri Sembilan', latitude: 2.7186, longitude: 101.9408, etsOnly: false, order: 31 },
  { name: 'Rembau', state: 'Negeri Sembilan', latitude: 2.5929, longitude: 102.0944, etsOnly: false, order: 32 },
  { name: 'Pulau Sebang/Tampin', state: 'Melaka', latitude: 2.4639, longitude: 102.2263, etsOnly: false, order: 33 },
  { name: 'Batang Melaka', state: 'Melaka', latitude: 2.4738, longitude: 102.4156, etsOnly: false, order: 34 },
  { name: 'Gemas', state: 'Negeri Sembilan', latitude: 2.5797, longitude: 102.6138, etsOnly: false, order: 35, hub: true },
  { name: 'Segamat', state: 'Johor', latitude: 2.5074, longitude: 102.8132, etsOnly: false, order: 36 },
  { name: 'Labis', state: 'Johor', latitude: 2.3835, longitude: 103.0198, etsOnly: false, order: 37 },
  { name: 'Bekok', state: 'Johor', latitude: 2.2969, longitude: 103.1291, etsOnly: false, order: 38 },
  { name: 'Paloh', state: 'Johor', latitude: 2.1909, longitude: 103.1899, etsOnly: false, order: 39 },
  { name: 'Kluang', state: 'Johor', latitude: 2.0353, longitude: 103.3166, etsOnly: false, order: 40 },
  { name: 'Rengam', state: 'Johor', latitude: 1.8840, longitude: 103.4040, etsOnly: false, order: 41 },
  { name: 'Layang-Layang', state: 'Johor', latitude: 1.8118, longitude: 103.4775, etsOnly: false, order: 42 },
  { name: 'Kulai', state: 'Johor', latitude: 1.6642, longitude: 103.5981, etsOnly: false, order: 43 },
  { name: 'Kempas Baru', state: 'Johor', latitude: 1.5358, longitude: 103.7235, etsOnly: false, order: 44 },
  { name: 'JB Sentral', state: 'Johor', latitude: 1.4630, longitude: 103.7646, etsOnly: false, order: 45, hub: true },
];

/** Off the main corridor, on the Port Klang line. A few ETS trains start or end here. */
export const SUBANG_JAYA: EtsStation = {
  name: 'Subang Jaya', state: 'Selangor', latitude: 3.0846, longitude: 101.5874, etsOnly: false, order: 0,
};

export const ALL_ETS_STATIONS: EtsStation[] = [...ETS_STATIONS, SUBANG_JAYA];

export const ETS_ONLY_STATIONS = ETS_STATIONS.filter((station) => station.etsOnly).map(
  (station) => station.name
);

export function etsStationByName(name: string): EtsStation | undefined {
  return ALL_ETS_STATIONS.find((station) => station.name === name);
}

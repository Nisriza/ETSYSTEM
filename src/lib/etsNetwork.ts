/**
 * The ETS network as published by KTMB in the "Jadual Tren ETS" timetable
 * effective 1 June 2026. This is the single source of truth for the landing
 * page map and for the ETS-only station connections shown in the UI.
 *
 * Naming follows KTMB's current station names. Coordinates are approximate
 * station locations used only to draw the schematic corridor map; they are not
 * navigation data.
 */
export interface EtsStation {
  name: string;
  state: string;
  latitude: number;
  longitude: number;
  /** True when no KTM Komuter / Intercity diesel service calls here. */
  etsOnly: boolean;
  /** 1 = Padang Besar (north) … 44 = JB Sentral (south). */
  order: number;
  /** Major interchange / endpoint shown with a larger bubble. */
  hub?: boolean;
}

export const ETS_STATIONS: EtsStation[] = [
  { name: 'Padang Besar', state: 'Perlis', latitude: 6.66, longitude: 100.32, etsOnly: false, order: 1, hub: true },
  { name: 'Arau', state: 'Perlis', latitude: 6.43, longitude: 100.27, etsOnly: false, order: 2 },
  { name: 'Anak Bukit', state: 'Kedah', latitude: 6.2, longitude: 100.37, etsOnly: false, order: 3 },
  { name: 'Alor Setar', state: 'Kedah', latitude: 6.12, longitude: 100.37, etsOnly: false, order: 4 },
  { name: 'Gurun', state: 'Kedah', latitude: 5.82, longitude: 100.47, etsOnly: false, order: 5 },
  { name: 'Sungai Petani', state: 'Kedah', latitude: 5.65, longitude: 100.49, etsOnly: false, order: 6 },
  { name: 'Tasek Gelugor', state: 'Penang', latitude: 5.48, longitude: 100.49, etsOnly: false, order: 7 },
  { name: 'Butterworth', state: 'Penang', latitude: 5.4, longitude: 100.37, etsOnly: false, order: 8, hub: true },
  { name: 'Bukit Mertajam', state: 'Penang', latitude: 5.36, longitude: 100.46, etsOnly: false, order: 9 },
  { name: 'Nibong Tebal', state: 'Penang', latitude: 5.17, longitude: 100.48, etsOnly: false, order: 10 },
  { name: 'Parit Buntar', state: 'Perak', latitude: 5.13, longitude: 100.48, etsOnly: false, order: 11 },
  { name: 'Bagan Serai', state: 'Perak', latitude: 5.01, longitude: 100.54, etsOnly: false, order: 12 },
  { name: 'Taiping', state: 'Perak', latitude: 4.85, longitude: 100.74, etsOnly: false, order: 13 },
  { name: 'Kuala Kangsar', state: 'Perak', latitude: 4.77, longitude: 100.94, etsOnly: false, order: 14 },
  { name: 'Sungai Siput', state: 'Perak', latitude: 4.68, longitude: 101.07, etsOnly: false, order: 15 },
  { name: 'Ipoh', state: 'Perak', latitude: 4.6, longitude: 101.08, etsOnly: false, order: 16, hub: true },
  { name: 'Batu Gajah', state: 'Perak', latitude: 4.47, longitude: 101.04, etsOnly: true, order: 17 },
  { name: 'Kampar', state: 'Perak', latitude: 4.3, longitude: 101.15, etsOnly: true, order: 18 },
  { name: 'Tapah Road', state: 'Perak', latitude: 4.17, longitude: 101.2, etsOnly: true, order: 19 },
  { name: 'Sungkai', state: 'Perak', latitude: 4.0, longitude: 101.3, etsOnly: true, order: 20 },
  { name: 'Slim River', state: 'Perak', latitude: 3.83, longitude: 101.4, etsOnly: true, order: 21 },
  { name: 'Tanjung Malim', state: 'Perak', latitude: 3.68, longitude: 101.52, etsOnly: false, order: 22 },
  { name: 'Batang Kali', state: 'Selangor', latitude: 3.47, longitude: 101.64, etsOnly: false, order: 23 },
  { name: 'Rawang', state: 'Selangor', latitude: 3.32, longitude: 101.58, etsOnly: false, order: 24 },
  { name: 'Sungai Buloh', state: 'Selangor', latitude: 3.21, longitude: 101.58, etsOnly: false, order: 25 },
  { name: 'Kepong Sentral', state: 'Kuala Lumpur', latitude: 3.22, longitude: 101.64, etsOnly: false, order: 26 },
  { name: 'Kuala Lumpur', state: 'Kuala Lumpur', latitude: 3.14, longitude: 101.69, etsOnly: false, order: 27 },
  { name: 'KL Sentral', state: 'Kuala Lumpur', latitude: 3.13, longitude: 101.69, etsOnly: false, order: 28, hub: true },
  { name: 'Bandar Tasik Selatan', state: 'Kuala Lumpur', latitude: 3.08, longitude: 101.71, etsOnly: false, order: 29 },
  { name: 'Kajang', state: 'Selangor', latitude: 2.98, longitude: 101.79, etsOnly: false, order: 30 },
  { name: 'Seremban', state: 'Negeri Sembilan', latitude: 2.72, longitude: 101.94, etsOnly: false, order: 31 },
  { name: 'Pulau Sebang/Tampin', state: 'Melaka', latitude: 2.47, longitude: 102.23, etsOnly: false, order: 32 },
  { name: 'Batang Melaka', state: 'Melaka', latitude: 2.41, longitude: 102.28, etsOnly: false, order: 33 },
  { name: 'Gemas', state: 'Negeri Sembilan', latitude: 2.58, longitude: 102.61, etsOnly: false, order: 34, hub: true },
  { name: 'Segamat', state: 'Johor', latitude: 2.51, longitude: 102.81, etsOnly: false, order: 35 },
  { name: 'Labis', state: 'Johor', latitude: 2.38, longitude: 103.02, etsOnly: false, order: 36 },
  { name: 'Bekok', state: 'Johor', latitude: 2.35, longitude: 103.13, etsOnly: false, order: 37 },
  { name: 'Paloh', state: 'Johor', latitude: 2.28, longitude: 103.2, etsOnly: false, order: 38 },
  { name: 'Kluang', state: 'Johor', latitude: 2.03, longitude: 103.32, etsOnly: false, order: 39 },
  { name: 'Rengam', state: 'Johor', latitude: 1.88, longitude: 103.4, etsOnly: false, order: 40 },
  { name: 'Layang-Layang', state: 'Johor', latitude: 1.75, longitude: 103.5, etsOnly: false, order: 41 },
  { name: 'Kulai', state: 'Johor', latitude: 1.66, longitude: 103.6, etsOnly: false, order: 42 },
  { name: 'Kempas Baru', state: 'Johor', latitude: 1.53, longitude: 103.72, etsOnly: false, order: 43 },
  { name: 'JB Sentral', state: 'Johor', latitude: 1.46, longitude: 103.76, etsOnly: false, order: 44, hub: true },
];

export const ETS_ONLY_STATIONS = ETS_STATIONS.filter((station) => station.etsOnly).map(
  (station) => station.name
);

/**
 * Direct ETS destinations from the five ETS-only stops, read from the same
 * timetable. Batu Gajah, Kampar and Tapah Road are served by long-distance
 * services, so they reach the whole corridor. Sungkai and Slim River are only
 * served by the KL Sentral–Ipoh shuttle pattern.
 */
const KL_IPOH_CORRIDOR = [
  'KL Sentral',
  'Kuala Lumpur',
  'Kepong Sentral',
  'Sungai Buloh',
  'Rawang',
  'Tanjung Malim',
  'Slim River',
  'Sungkai',
  'Tapah Road',
  'Kampar',
  'Batu Gajah',
  'Ipoh',
];

const ALL_OTHER_STATIONS = ETS_STATIONS.map((station) => station.name);

export const ETS_ONLY_CONNECTIONS: Record<string, string[]> = {
  'Batu Gajah': ALL_OTHER_STATIONS.filter((name) => name !== 'Batu Gajah'),
  Kampar: ALL_OTHER_STATIONS.filter((name) => name !== 'Kampar'),
  'Tapah Road': ALL_OTHER_STATIONS.filter((name) => name !== 'Tapah Road'),
  Sungkai: KL_IPOH_CORRIDOR.filter((name) => name !== 'Sungkai'),
  'Slim River': KL_IPOH_CORRIDOR.filter((name) => name !== 'Slim River'),
};

/** Short endpoint summary used in the map detail panel. */
export const ETS_ONLY_SUMMARY: Record<string, { en: string; bm: string }> = {
  'Batu Gajah': {
    en: 'Long-distance ETS services: KL Sentral, Ipoh, Butterworth, Padang Besar, Segamat and JB Sentral.',
    bm: 'Perkhidmatan ETS jarak jauh: KL Sentral, Ipoh, Butterworth, Padang Besar, Segamat dan JB Sentral.',
  },
  Kampar: {
    en: 'Long-distance ETS services: KL Sentral, Ipoh, Butterworth, Padang Besar, Segamat and JB Sentral.',
    bm: 'Perkhidmatan ETS jarak jauh: KL Sentral, Ipoh, Butterworth, Padang Besar, Segamat dan JB Sentral.',
  },
  'Tapah Road': {
    en: 'Long-distance ETS services: KL Sentral, Ipoh, Butterworth, Padang Besar, Segamat and JB Sentral.',
    bm: 'Perkhidmatan ETS jarak jauh: KL Sentral, Ipoh, Butterworth, Padang Besar, Segamat dan JB Sentral.',
  },
  Sungkai: {
    en: 'KL Sentral–Ipoh ETS services only, following the 11 intermediate stops on that corridor.',
    bm: 'Perkhidmatan ETS KL Sentral–Ipoh sahaja, melalui 11 perhentian pertengahan di koridor itu.',
  },
  'Slim River': {
    en: 'KL Sentral–Ipoh ETS services only, following the 11 intermediate stops on that corridor.',
    bm: 'Perkhidmatan ETS KL Sentral–Ipoh sahaja, melalui 11 perhentian pertengahan di koridor itu.',
  },
};

export function etsStationByName(name: string): EtsStation | undefined {
  return ETS_STATIONS.find((station) => station.name === name);
}

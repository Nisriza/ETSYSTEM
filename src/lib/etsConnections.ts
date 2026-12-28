/**
 * Direct ETS connections: two stations are connected when at least one ETS
 * train stops at both, so nobody has to change trains.
 *
 * Read train by train from KTMB's official "Jadual Tren ETS" PDFs (northbound
 * and southbound) effective 1 January 2027. The 1 March 2027 PDFs have the same
 * stopping patterns; only the times of EP9031 and EP9034 change.
 * https://www.ktmb.com.my/train-timetable/
 *
 * From 1 January 2027 no train runs through Kuala Lumpur between the northern
 * and southern halves of the line, so for example Ipoh - JB Sentral needs a
 * change of train.
 *
 * When KTMB publishes a new timetable, update TRAIN_PATTERNS and the date.
 */
import { ALL_ETS_STATIONS } from './etsNetwork.ts';

export const ETS_CONNECTIONS_EFFECTIVE = { en: '1 January 2027', bm: '1 Januari 2027' };
export const KTMB_TIMETABLE_URL = 'https://www.ktmb.com.my/train-timetable/';

interface TrainPattern {
  trains: string[];
  stops: string[];
}

/** Every southern train stops at all of these. */
const SOUTH = [
  'Bandar Tasik Selatan', 'Kajang', 'Seremban', 'Pulau Sebang/Tampin', 'Batang Melaka', 'Gemas', 'Segamat', 'Labis',
  'Bekok', 'Paloh', 'Kluang', 'Rengam', 'Layang-Layang', 'Kulai', 'Kempas Baru', 'JB Sentral',
];

/** Kuala Lumpur - Ipoh on Platinum trains. */
const KL_IPOH_FAST = ['Kuala Lumpur', 'Sungai Buloh', 'Tanjung Malim', 'Kampar', 'Batu Gajah', 'Ipoh'];
/** Kuala Lumpur - Ipoh on Gold trains that end in Ipoh. */
const KL_IPOH_GOLD = [
  'Kuala Lumpur', 'Kepong Sentral', 'Sungai Buloh', 'Rawang', 'Tanjung Malim', 'Slim River', 'Sungkai', 'Tapah Road',
  'Kampar', 'Batu Gajah', 'Ipoh',
];
const IPOH_PARIT_BUNTAR_FAST = ['Kuala Kangsar', 'Taiping', 'Parit Buntar'];
const IPOH_NIBONG_TEBAL_GOLD = ['Sungai Siput', 'Kuala Kangsar', 'Taiping', 'Bagan Serai', 'Parit Buntar', 'Nibong Tebal'];
const TO_BUTTERWORTH = ['Bukit Mertajam', 'Butterworth'];
const TO_PADANG_BESAR_FAST = ['Tasek Gelugor', 'Sungai Petani', 'Alor Setar', 'Arau', 'Padang Besar'];

export const TRAIN_PATTERNS: TrainPattern[] = [
  // South: Kuala Lumpur - JB Sentral
  {
    trains: ['EP9522', 'EP9524', 'EP9528', 'EP9530', 'EP9534', 'EP9523', 'EP9529', 'EP9531', 'EP9535', 'EP9537'],
    stops: ['KL Sentral', ...SOUTH],
  },
  { trains: ['EP9526', 'EP9574', 'EP9533', 'EP9577'], stops: ['Kuala Lumpur', ...SOUTH] },
  { trains: ['EG9550', 'EG9557'], stops: ['KL Sentral', 'Rembau', ...SOUTH] },
  { trains: ['EG9562', 'EG9555'], stops: ['Subang Jaya', 'KL Sentral', 'Rembau', ...SOUTH] },

  // North: Kuala Lumpur - Ipoh
  { trains: ['EP9028', 'EP9034', 'EP9025', 'EP9031'], stops: ['KL Sentral', ...KL_IPOH_FAST] },
  { trains: ['EG9042', 'EG9058', 'EG9041', 'EG9055'], stops: ['KL Sentral', ...KL_IPOH_GOLD] },
  { trains: ['EG9050', 'EG9074', 'EG9078', 'EG9049', 'EG9073', 'EG9077'], stops: KL_IPOH_GOLD },

  // North: Kuala Lumpur - Butterworth
  {
    trains: ['EP9124', 'EP9132', 'EP9136', 'EP9138', 'EP9121', 'EP9123', 'EP9127', 'EP9133'],
    stops: ['KL Sentral', ...KL_IPOH_FAST, ...IPOH_PARIT_BUNTAR_FAST, ...TO_BUTTERWORTH],
  },
  {
    trains: ['EP9120', 'EP9135'],
    stops: ['Subang Jaya', 'KL Sentral', ...KL_IPOH_FAST, ...IPOH_PARIT_BUNTAR_FAST, ...TO_BUTTERWORTH],
  },
  {
    trains: ['EG9148', 'EG9145'],
    stops: [
      'KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Batang Kali', 'Tanjung Malim', 'Tapah Road', 'Kampar', 'Batu Gajah',
      'Ipoh', ...IPOH_NIBONG_TEBAL_GOLD, ...TO_BUTTERWORTH,
    ],
  },

  // North: Kuala Lumpur - Padang Besar (these trains do not stop at Butterworth)
  {
    trains: ['EP9222', 'EP9226', 'EP9232', 'EP9234', 'EP9238', 'EP9221', 'EP9225', 'EP9227', 'EP9231', 'EP9235'],
    stops: ['KL Sentral', ...KL_IPOH_FAST, ...IPOH_PARIT_BUNTAR_FAST, ...TO_PADANG_BESAR_FAST],
  },
  { trains: ['EP9276', 'EP9275'], stops: [...KL_IPOH_FAST, ...IPOH_PARIT_BUNTAR_FAST, ...TO_PADANG_BESAR_FAST] },
  {
    trains: ['EG9256', 'EG9251'],
    stops: [
      'KL Sentral', 'Kuala Lumpur', 'Sungai Buloh', 'Rawang', 'Tanjung Malim', 'Tapah Road', 'Kampar', 'Batu Gajah', 'Ipoh',
      ...IPOH_NIBONG_TEBAL_GOLD, 'Tasek Gelugor', 'Sungai Petani', 'Gurun', 'Alor Setar', 'Anak Bukit', 'Arau', 'Padang Besar',
    ],
  },
];

/** Station name -> stations reachable without changing trains, north to south. */
export const ETS_CONNECTIONS: Record<string, string[]> = Object.fromEntries(
  ALL_ETS_STATIONS.map(({ name }) => {
    const reachable = new Set(TRAIN_PATTERNS.filter((p) => p.stops.includes(name)).flatMap((p) => p.stops));
    return [name, ALL_ETS_STATIONS.map((s) => s.name).filter((other) => other !== name && reachable.has(other))];
  })
);

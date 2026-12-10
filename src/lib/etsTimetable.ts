/**
 * Reference ETS timetable, transcribed from KTMB's "Jadual Tren ETS"
 * effective 1 June 2026 (update 3 April 2026). Only a compact, passenger-facing
 * summary is kept here — the full PDF remains the authority.
 *
 * Times in the departure boards are departures from KL Sentral, with the
 * scheduled arrival at the destination. "+1" marks an arrival on the next day.
 */

export const ETS_TIMETABLE_EFFECTIVE = '1 June 2026';

export interface EtsTimetableRow {
  from: string;
  to: string;
  direction: 'north' | 'south';
  departures: number;
  first: string;
  last: string;
  duration: string;
}

export const ETS_TIMETABLE_ROWS: EtsTimetableRow[] = [
  { from: 'KL Sentral', to: 'Ipoh', direction: 'north', departures: 18, first: '07:20', last: '22:50', duration: '2h 00m–2h 35m' },
  { from: 'KL Sentral', to: 'Butterworth', direction: 'north', departures: 7, first: '08:05', last: '20:15', duration: '3h 35m–4h 20m' },
  { from: 'KL Sentral', to: 'Padang Besar', direction: 'north', departures: 6, first: '07:20', last: '22:50', duration: '4h 50m–5h 40m' },
  { from: 'KL Sentral', to: 'JB Sentral', direction: 'south', departures: 7, first: '07:55', last: '20:00', duration: '4h 10m–4h 40m' },
  { from: 'Butterworth', to: 'KL Sentral', direction: 'south', departures: 7, first: '05:15', last: '18:45', duration: '3h 35m–4h 25m' },
  { from: 'Padang Besar', to: 'KL Sentral', direction: 'south', departures: 6, first: '07:20', last: '17:00', duration: '4h 50m–5h 45m' },
];

export type EtsServiceClass = 'Platinum' | 'Gold' | 'Express';

export interface EtsDeparture {
  time: string;
  destination: string;
  arrival: string;
  /** Arrival falls on the following calendar day. */
  nextDay?: boolean;
  train: string;
  service: EtsServiceClass;
}

/** Northbound departures from KL Sentral (towards Ipoh, Butterworth and Padang Besar). */
export const KL_SENTRAL_NORTHBOUND: EtsDeparture[] = [
  { time: '07:20', destination: 'Padang Besar', arrival: '12:41', train: 'EP9224', service: 'Platinum' },
  { time: '08:05', destination: 'Butterworth', arrival: '12:10', train: 'EP9124', service: 'Platinum' },
  { time: '08:55', destination: 'Ipoh', arrival: '11:29', train: 'EG9044', service: 'Gold' },
  { time: '09:55', destination: 'Padang Besar', arrival: '15:16', train: 'EP9226', service: 'Platinum' },
  { time: '11:40', destination: 'Butterworth', arrival: '15:15', train: 'EX9108', service: 'Express' },
  { time: '12:00', destination: 'Ipoh', arrival: '14:00', train: 'EX9008', service: 'Express' },
  { time: '12:16', destination: 'Padang Besar', arrival: '17:53', train: 'EG9442', service: 'Gold' },
  { time: '13:40', destination: 'Butterworth', arrival: '17:45', train: 'EP9130', service: 'Platinum' },
  { time: '14:10', destination: 'Butterworth', arrival: '18:15', train: 'EP9326', service: 'Platinum' },
  { time: '15:00', destination: 'Ipoh', arrival: '17:34', train: 'EG9052', service: 'Gold' },
  { time: '15:40', destination: 'Padang Besar', arrival: '21:01', train: 'EP9428', service: 'Platinum' },
  { time: '15:55', destination: 'Butterworth', arrival: '20:00', train: 'EP9136', service: 'Platinum' },
  { time: '18:00', destination: 'Padang Besar', arrival: '22:50', train: 'EX9214', service: 'Express' },
  { time: '18:22', destination: 'Butterworth', arrival: '22:42', train: 'EG9352', service: 'Gold' },
  { time: '19:05', destination: 'Ipoh', arrival: '21:39', train: 'EG9056', service: 'Gold' },
  { time: '20:15', destination: 'Butterworth', arrival: '00:20', nextDay: true, train: 'EP9138', service: 'Platinum' },
  { time: '22:00', destination: 'Ipoh', arrival: '00:34', nextDay: true, train: 'EG9058', service: 'Gold' },
  { time: '22:50', destination: 'Padang Besar', arrival: '04:11', nextDay: true, train: 'EP9238', service: 'Platinum' },
];

/** Southbound departures from KL Sentral towards Johor Bahru. */
export const KL_SENTRAL_SOUTHBOUND: EtsDeparture[] = [
  { time: '07:55', destination: 'JB Sentral', arrival: '12:15', train: 'EP9523', service: 'Platinum' },
  { time: '11:10', destination: 'JB Sentral', arrival: '15:20', train: 'EP9323', service: 'Platinum' },
  { time: '13:45', destination: 'JB Sentral', arrival: '17:55', train: 'EP9425', service: 'Platinum' },
  { time: '15:15', destination: 'JB Sentral', arrival: '19:35', train: 'EP9531', service: 'Platinum' },
  { time: '17:35', destination: 'JB Sentral', arrival: '21:55', train: 'EP9533', service: 'Platinum' },
  { time: '17:50', destination: 'JB Sentral', arrival: '22:30', train: 'EG9449', service: 'Gold' },
  { time: '20:00', destination: 'JB Sentral', arrival: '00:20', nextDay: true, train: 'EP9535', service: 'Platinum' },
];

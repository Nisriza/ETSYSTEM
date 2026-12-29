/**
 * Journey facts for the "How long is the train ride?" section, worked out from
 * the full KTMB timetable (etsSchedule.ts) so both always agree.
 */
import { getScheduledTrains } from './etsSchedule.ts';

export const ETS_TIMETABLE_EFFECTIVE = { en: '1 January 2027', bm: '1 Januari 2027' };

export type Direction = 'north' | 'south';

export interface EtsRide {
  train: string;
  destination: string;
  direction: Direction;
  time: string;
  arrival: string;
  /** Arrival falls on the following calendar day. */
  nextDay: boolean;
  minutes: number;
  /** Runs on Friday to Sunday only. */
  friSunOnly: boolean;
}

export interface EtsRouteSummary {
  to: string;
  /** Trains that run every day. */
  perDay: number;
  first: string;
  last: string;
  /** Shortest and longest journey. */
  minMinutes: number;
  maxMinutes: number;
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Trains leaving `from`, earliest first. Without `to`, each ride goes to the train's last stop. */
export function getRides(from: string, to?: string): EtsRide[] {
  return getScheduledTrains()
    .flatMap((t): EtsRide[] => {
      const start = t.stops.findIndex((s) => s.station === from);
      const end = to ? t.stops.findIndex((s) => s.station === to) : t.stops.length - 1;
      if (start < 0 || end <= start) return [];
      const { time } = t.stops[start];
      const { station, time: arrival } = t.stops[end];
      const nextDay = arrival < time;
      return [{
        train: t.train,
        destination: station,
        direction: t.direction,
        time,
        arrival,
        nextDay,
        minutes: toMinutes(arrival) - toMinutes(time) + (nextDay ? 1440 : 0),
        friSunOnly: t.friSunOnly,
      }];
    })
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** The places most people know, north to south. */
const MAIN_STATIONS = ['Padang Besar', 'Alor Setar', 'Butterworth', 'Ipoh', 'KL Sentral', 'Seremban', 'JB Sentral'];

/** One summary for the chosen destination, or for each main station with a direct train. */
export function getRouteSummaries(from: string, to?: string): EtsRouteSummary[] {
  return (to ? [to] : MAIN_STATIONS).flatMap((station) => {
    const rides = getRides(from, station);
    if (!rides.length) return [];
    const minutes = rides.map((r) => r.minutes);
    return [{
      to: station,
      perDay: rides.filter((r) => !r.friSunOnly).length,
      first: rides[0].time,
      last: rides[rides.length - 1].time,
      minMinutes: Math.min(...minutes),
      maxMinutes: Math.max(...minutes),
    }];
  });
}

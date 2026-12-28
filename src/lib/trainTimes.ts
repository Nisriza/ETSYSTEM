/**
 * Server-side helper: which trains can a passenger actually pick on a route,
 * and which routes are the most travelled.
 *
 * Three sources are combined:
 *  1. KTMB timetable (etsTimetable.ts): exact minutes, KL Sentral departures only.
 *  2. src/data/routeFacts.json: built by ml/build_route_facts.py from recent
 *     historical data. Hour only, because the dataset has no minutes.
 *  3. Full KTMB timetable (etsSchedule.ts): used when a route has no records.
 */
import fs from 'fs';
import path from 'path';
import bundledFacts from '../data/routeFacts.json';
import { ALL_ETS_STATIONS, ETS_STATIONS } from './etsNetwork.ts';
import { getScheduledTrains } from './etsSchedule.ts';
import { KL_SENTRAL_NORTHBOUND, KL_SENTRAL_SOUTHBOUND, type EtsDeparture } from './etsTimetable.ts';
import { toDatasetStation } from './stationNames.ts';

interface RouteFact {
  perDay: number;
  /** [hour, average passengers on this route in that hour] */
  hours: number[][];
  /** 0 = Monday ... 6 = Sunday */
  busyDay: number;
  quietDay: number;
}

interface RouteFacts {
  from: string;
  to: string;
  days: number;
  routes: Record<string, RouteFact>;
}

export interface TrainOption {
  /** HH:MM sent to the prediction API. */
  value: string;
  /** True: real KTMB departure minute. False: only the hour is known. */
  exact: boolean;
  arrival?: string;
  nextDay?: boolean;
  service?: string;
  /** Runs on Friday to Sunday only. */
  friSunOnly?: boolean;
}

const FACTS_PATH = path.resolve(process.cwd(), 'src', 'data', 'routeFacts.json');
let cached: { mtimeMs: number; facts: RouteFacts } | null = null;

/** Local runs re-read the file after a retrain; Vercel uses the bundled copy. */
function getFacts(): RouteFacts {
  try {
    const { mtimeMs } = fs.statSync(FACTS_PATH);
    if (!cached || cached.mtimeMs !== mtimeMs) {
      cached = { mtimeMs, facts: JSON.parse(fs.readFileSync(FACTS_PATH, 'utf8')) };
    }
    return cached.facts;
  } catch {
    return bundledFacts as RouteFacts;
  }
}

function findFact(origin: string, destination: string): RouteFact | undefined {
  return getFacts().routes[`${toDatasetStation(origin)}|${toDatasetStation(destination)}`];
}

const ORDER = new Map(ETS_STATIONS.map((s) => [toDatasetStation(s.name), s.order]));
const KL_SENTRAL_ORDER = ORDER.get('KL Sentral')!;
const BUTTERWORTH_ORDER = ORDER.get('Butterworth')!;
const SEGAMAT_ORDER = ORDER.get('Segamat')!;
const IPOH_ORDER = ORDER.get('Ipoh')!;

/** KL Sentral trains that run at least as far as this destination. */
function timetableTrains(destination: string): EtsDeparture[] {
  const order = ORDER.get(toDatasetStation(destination));
  if (!order || order === KL_SENTRAL_ORDER) return [];
  if (order > KL_SENTRAL_ORDER) {
    // Our southbound list has only the JB Sentral trains. Other trains also run
    // as far as Segamat, so up to there the exact minute cannot be known.
    return order > SEGAMAT_ORDER ? KL_SENTRAL_SOUTHBOUND : [];
  }
  if (order >= IPOH_ORDER) return KL_SENTRAL_NORTHBOUND;
  // Butterworth is on its own branch: Padang Besar trains do not call there.
  if (order === BUTTERWORTH_ORDER) return KL_SENTRAL_NORTHBOUND.filter((t) => t.destination === 'Butterworth');
  if (order < BUTTERWORTH_ORDER) return KL_SENTRAL_NORTHBOUND.filter((t) => t.destination === 'Padang Besar');
  return KL_SENTRAL_NORTHBOUND.filter((t) => t.destination !== 'Ipoh');
}

function toOption(train: EtsDeparture, destination: string): TrainOption {
  const isFinalStop = train.destination === destination;
  return {
    value: train.time,
    exact: true,
    service: train.service,
    ...(isFinalStop ? { arrival: train.arrival, nextDay: train.nextDay } : {}),
  };
}

const hourOf = (time: string) => parseInt(time.slice(0, 2), 10);

/** Every direct train on this route in the KTMB timetable, earliest first. */
export function getScheduledOptions(origin: string, destination: string): TrainOption[] {
  const from = toDatasetStation(origin);
  const to = toDatasetStation(destination);
  const options = getScheduledTrains().flatMap((t): TrainOption[] => {
    const start = t.stops.findIndex((s) => toDatasetStation(s.station) === from);
    const end = t.stops.findIndex((s) => toDatasetStation(s.station) === to);
    if (start < 0 || end <= start) return [];
    const value = t.stops[start].time;
    const arrival = t.stops[end].time;
    return [{
      value,
      exact: true,
      arrival,
      nextDay: arrival < value,
      service: t.service,
      ...(t.friSunOnly ? { friSunOnly: true } : {}),
    }];
  });
  return options.sort((a, b) => a.value.localeCompare(b.value));
}

const ETS_NAMES = new Set(ALL_ETS_STATIONS.map((s) => toDatasetStation(s.name)));

export function getTrainOptions(origin: string, destination: string): TrainOption[] {
  const fact = findFact(origin, destination);
  if (!fact) return [];
  const trains = toDatasetStation(origin) === 'KL Sentral' ? timetableTrains(destination) : [];

  // Every listed train calls at these stations, so the timetable is complete.
  if (trains.length && ['Ipoh', 'Butterworth', 'Padang Besar', 'JB Sentral'].includes(destination)) {
    return trains.map((t) => toOption(t, destination));
  }

  return fact.hours.map(([hour]) => {
    const sameHour = trains.filter((t) => hourOf(t.time) === hour);
    // With two trains in the hour we cannot tell which one stops here.
    if (sameHour.length === 1) return toOption(sameHour[0], destination);
    return { value: `${String(hour).padStart(2, '0')}:00`, exact: false };
  });
}

/** Stations with no records that sit next to one that has them. */
const NEAREST_WITH_DATA: Record<string, string> = { Kamunting: 'Taiping', Nilai: 'Seremban' };

/** The closest similar route that does have recent data. */
function nearbyRoute(origin: string, destination: string): { origin: string; destination: string } | null {
  const candidates = (name: string): string[] => {
    const canonical = toDatasetStation(name);
    if (NEAREST_WITH_DATA[canonical]) return [NEAREST_WITH_DATA[canonical]];
    const order = ORDER.get(canonical);
    if (!order) return [name];
    return [...ETS_STATIONS].sort((a, b) => Math.abs(a.order - order) - Math.abs(b.order - order)).slice(0, 4).map((s) => s.name);
  };
  for (const from of candidates(origin)) {
    for (const to of candidates(destination)) {
      if (from !== to && findFact(from, to)) return { origin: from, destination: to };
    }
  }
  return null;
}

export function getRouteTimes(origin: string, destination: string) {
  const recorded = getTrainOptions(origin, destination);
  // No records for this route: show the trains KTMB has scheduled instead.
  const options = recorded.length ? recorded : getScheduledOptions(origin, destination);
  const bothEts = [origin, destination].every((name) => ETS_NAMES.has(toDatasetStation(name)));
  const { from, to } = getFacts();
  return {
    origin,
    destination,
    options,
    /** True: the times come from the full KTMB timetable, not from records. */
    fromTimetable: !recorded.length && options.length > 0,
    /** True: both are ETS stations but no single train links them. */
    needsChange: !options.length && bothEts,
    dataFrom: from,
    dataTo: to,
    nearby: options.length ? null : nearbyRoute(origin, destination),
  };
}

/** Busiest normal train hour as HH:00, used for the holiday advice. */
export function getBusiestTime(origin: string, destination: string): string | null {
  const fact = findFact(origin, destination);
  if (!fact) return null;
  const [hour] = fact.hours.reduce((a, b) => (b[1] > a[1] ? b : a));
  return `${String(hour).padStart(2, '0')}:00`;
}

/** Routes with the most passengers, described with everyday facts. */
export function getPopularRoutes(limit = 5) {
  return Object.entries(getFacts().routes)
    .sort((a, b) => b[1].perDay - a[1].perDay)
    .slice(0, limit)
    .map(([key, fact]) => {
      const [origin, destination] = key.split('|');
      const busiest = fact.hours.reduce((a, b) => (b[1] > a[1] ? b : a));
      const fewest = fact.hours.reduce((a, b) => (b[1] < a[1] ? b : a));
      return {
        origin,
        destination,
        perDay: fact.perDay,
        busiestHour: busiest[0],
        busiestPassengers: busiest[1],
        fewestHour: fewest[0],
        fewestPassengers: fewest[1],
        busyDay: fact.busyDay,
        quietDay: fact.quietDay,
      };
    });
}

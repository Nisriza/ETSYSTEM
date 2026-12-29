/**
 * Server-side helper: which trains can a passenger actually pick on a route,
 * and which routes are the most travelled.
 *
 * Two sources are combined:
 *  1. Full KTMB timetable (etsSchedule.ts): which trains run, with exact minutes.
 *  2. src/data/routeFacts.json: how many people travelled, built by
 *     ml/build_route_facts.py from recent historical data.
 */
import fs from 'fs';
import path from 'path';
import bundledFacts from '../data/routeFacts.json';
import { ALL_ETS_STATIONS, ETS_STATIONS } from './etsNetwork.ts';
import { getScheduledTrains } from './etsSchedule.ts';
import { toDatasetStation } from './stationNames.ts';

interface RouteFact {
  perDay: number;
  /** [hour, average passengers on this route in that hour] */
  hours: number[][];
  /** 0 = Monday ... 6 = Sunday */
  busyDay: number;
  quietDay: number;
}

export interface RouteFacts {
  from: string;
  to: string;
  days: number;
  routes: Record<string, RouteFact>;
}

export interface TrainOption {
  /** HH:MM sent to the prediction API. */
  value: string;
  arrival?: string;
  nextDay?: boolean;
  service?: string;
  /** Runs on Friday to Sunday only. */
  friSunOnly?: boolean;
}

const FACTS_PATH = path.resolve(process.cwd(), 'src', 'data', 'routeFacts.json');
let cached: { mtimeMs: number; facts: RouteFacts } | null = null;

/** Newer facts saved in Supabase; set on the live website only (liveModel.ts). */
let liveFacts: RouteFacts | null = null;
export function setLiveFacts(facts: RouteFacts): void {
  liveFacts = facts;
}

/** Local runs re-read the file after a retrain; Vercel uses the bundled copy. */
function getFacts(): RouteFacts {
  if (liveFacts) return liveFacts;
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
      arrival,
      nextDay: arrival < value,
      service: t.service,
      ...(t.friSunOnly ? { friSunOnly: true } : {}),
    }];
  });
  return options.sort((a, b) => a.value.localeCompare(b.value));
}

const ETS_NAMES = new Set(ALL_ETS_STATIONS.map((s) => toDatasetStation(s.name)));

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
      if (from !== to && findFact(from, to) && getScheduledOptions(from, to).length) return { origin: from, destination: to };
    }
  }
  return null;
}

export function getRouteTimes(origin: string, destination: string) {
  const options = getScheduledOptions(origin, destination);
  const bothEts = [origin, destination].every((name) => ETS_NAMES.has(toDatasetStation(name)));
  const { from, to } = getFacts();
  return {
    origin,
    destination,
    options,
    /** True: both are ETS stations but no single train links them. */
    needsChange: !options.length && bothEts,
    dataFrom: from,
    dataTo: to,
    nearby: options.length ? null : nearbyRoute(origin, destination),
  };
}

/** Past [hour, passengers] pairs, only for hours that still have a train. */
function hoursWithTrains(origin: string, destination: string, fact: RouteFact): number[][] {
  const running = new Set(getScheduledOptions(origin, destination).map((o) => parseInt(o.value, 10)));
  return fact.hours.filter(([hour]) => running.has(hour));
}

const mostPeople = (hours: number[][]) => hours.reduce((a, b) => (b[1] > a[1] ? b : a));
const fewestPeople = (hours: number[][]) => hours.reduce((a, b) => (b[1] < a[1] ? b : a));

/** The hour with the most passengers on this route, among hours with a train. */
export function getBusiestTime(origin: string, destination: string): string | null {
  const fact = findFact(origin, destination);
  if (!fact) return null;
  const hours = hoursWithTrains(origin, destination, fact);
  // The timetable changed: no train runs in any recorded hour.
  if (!hours.length) return getScheduledOptions(origin, destination)[0]?.value ?? null;
  return `${String(mostPeople(hours)[0]).padStart(2, '0')}:00`;
}

/** Routes with the most passengers, described with everyday facts. */
export function getPopularRoutes(limit = 5) {
  return Object.entries(getFacts().routes)
    .map(([key, fact]) => {
      const [origin, destination] = key.split('|');
      return { origin, destination, fact };
    })
    .sort((a, b) => b.fact.perDay - a.fact.perDay)
    .map((r) => ({ ...r, hours: hoursWithTrains(r.origin, r.destination, r.fact) }))
    .filter((r) => r.hours.length > 0)
    .slice(0, limit)
    .map(({ origin, destination, fact, hours }) => {
      const busiest = mostPeople(hours);
      const fewest = fewestPeople(hours);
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

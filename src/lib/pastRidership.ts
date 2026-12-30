/**
 * Real past passengers for each month, for the operator charts and reports.
 *
 * Everything is counted from ml/dataset/ets_YYYY.csv. That takes a few seconds,
 * so on Vercel it is done once in every deployment (scripts/countRidership.ts).
 * Each data upload makes a new deployment, so the charts follow the data.
 */
import fs from 'fs';
import path from 'path';

export interface MonthRidership {
  /** How many dates have data. */
  days: number;
  /** [hour, passengers] */
  hours: [number, number][];
  /** [origin, destination, rows, passengers], sorted by name. */
  routes: [string, string, number, number][];
}

/** "2026-12" -> that month. */
export type PastRidership = Record<string, MonthRidership>;

const FOLDER = path.resolve(process.cwd(), 'ml', 'dataset');
export const COUNTED_FILE = 'ridership_by_month.json';

const dataFiles = () => fs.readdirSync(FOLDER).filter((name) => /^ets_\d{4}\.csv$/.test(name)).sort();

export async function countRidership(): Promise<PastRidership> {
  const months = new Map<string, { days: Set<string>; hours: Map<number, number>; routes: Map<string, [number, number]> }>();
  for (const name of dataFiles()) {
    // Reading with await lets the server answer other requests between files.
    const content = await fs.promises.readFile(path.join(FOLDER, name), 'utf8');
    for (const line of content.split('\n')) {
      const [date, time, origin, destination, count] = line.split(',');
      const passengers = Number(count);
      // Skips the header, empty lines and broken rows.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !count?.trim() || !(passengers >= 0)) continue;
      const key = date.slice(0, 7);
      let month = months.get(key);
      if (!month) months.set(key, month = { days: new Set(), hours: new Map(), routes: new Map() });
      const hour = parseInt(time, 10);
      month.days.add(date);
      month.hours.set(hour, (month.hours.get(hour) ?? 0) + passengers);
      const route = month.routes.get(`${origin},${destination}`);
      if (route) {
        route[0] += 1;
        route[1] += passengers;
      } else month.routes.set(`${origin},${destination}`, [1, passengers]);
    }
  }
  return Object.fromEntries([...months].map(([key, m]) => [key, {
    days: m.days.size,
    hours: [...m.hours].sort((a, b) => a[0] - b[0]),
    routes: [...m.routes].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([route, [rows, passengers]]) => {
      const [origin, destination] = route.split(',');
      return [origin, destination, rows, passengers] as [string, string, number, number];
    }),
  }]));
}

let cached: { version: string; data: Promise<PastRidership> } | null = null;

export function getPastRidership(): Promise<PastRidership> {
  const hosted = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  // On a laptop the files are counted again after they change.
  const version = hosted ? 'deployed' : dataFiles().map((name) => `${name}${fs.statSync(path.join(FOLDER, name)).mtimeMs}`).join();
  if (cached?.version !== version) {
    cached = {
      version,
      data: hosted
        ? fs.promises.readFile(path.resolve(process.cwd(), COUNTED_FILE), 'utf8').then((text) => JSON.parse(text))
        : countRidership(),
    };
    // After an error, the next request tries again.
    cached.data.catch(() => { cached = null; });
  }
  return cached.data;
}

export const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

/** Months with data, newest first. */
export function getMonths(data: PastRidership) {
  return Object.keys(data).sort().reverse()
    .map((key) => ({ year: Number(key.slice(0, 4)), month: Number(key.slice(5)), days: data[key].days }));
}

import { holidayEffect, type HolidayAlert } from './holidayEffect.ts';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import util from 'util';

const execFileAsync = util.promisify(execFile);

export interface DailyPredictionMetrics {
  dates: number;
  from: string;
  to: string;
  /** null when the data is too short to test. */
  holdoutMae: number | null;
  holdoutRmse: number | null;
  holdoutR2: number | null;
  holdoutDates: number;
  generatedAt: string;
  thresholds: { lowMax: number; mediumMax: number; highMax: number };
  /** How far the daily totals were off in the test, in percent. */
  percentOff?: number | null;
  /** The 90 days after the last date in the data. Models made before this was added have none. */
  forecast?: { date: string; passengers: number; level: DemandLevel; holiday?: { date: string; name: string } | null }[];
  /** True when the daily model learned public holidays. */
  usesHolidays?: boolean;
}

export interface ModelMetrics {
  mae: number;
  rmse: number;
  r2: number;
  trainedAt: string;
  totalRecords: number;
  notes: string;
  processingTime?: number;
  /** Per-date forecast summary, regenerated on every training run. */
  daily?: DailyPredictionMetrics;
}

const METADATA_PATH = path.resolve(process.cwd(), 'model_metadata.json');

// Default starting metrics if no training has occurred
const defaultMetrics: ModelMetrics = {
  mae: 0,
  rmse: 0,
  r2: 0,
  trainedAt: '',
  totalRecords: 0,
  notes: "No model yet. Run ml/START_TRAINING.py on your laptop, then upload ets_model.zip."
};

export function getModelMetrics(): ModelMetrics {
  try {
    if (fs.existsSync(METADATA_PATH)) {
      const data = fs.readFileSync(METADATA_PATH, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error("Failed to read model metadata:", error);
  }
  return defaultMetrics;
}


export interface DailyPredictionRow {
  date: string;
  /** null for a future date. */
  actual_ridership: number | null;
  predicted_ridership: number;
  error: number | null;
  demand_level: 'Low' | 'Medium' | 'High' | 'Very High';
}

/**
 * Reads the per-date prediction CSV made by the training.
 * `limit` returns only the most recent rows with a real number (the CSV is chronological).
 */
export function getDailyPredictions(limit: number, csv: string): DailyPredictionRow[] {
  try {
    const lines = csv.trim().split('\n');
    const dataLines = lines.slice(1).filter(l => l.trim());
    const rows: DailyPredictionRow[] = [];
    for (const line of dataLines) {
      const [date, actual, predicted, error, level] = line.split(',').map(v => v.trim());
      if (!date || !actual) continue;
      rows.push({
        date,
        actual_ridership: parseInt(actual, 10) || 0,
        predicted_ridership: parseInt(predicted, 10) || 0,
        error: parseInt(error, 10) || 0,
        demand_level: (level || 'Low') as DailyPredictionRow['demand_level'],
      });
    }
    return rows.slice(-limit);
  } catch (error) {
    console.error("Failed to read per-date predictions:", error);
    return [];
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * One row per calendar date (1 Jan to 31 Dec), the average of that date in every
 * year. The level compares the dates with each other: the quietest quarter is
 * Low, the busiest quarter is Very High.
 */
export function averageByCalendarDate(csv: string) {
  const dates = new Map<string, DailyPredictionRow[]>();
  for (const row of getDailyPredictions(Infinity, csv)) {
    const key = row.date.slice(5); // "2026-01-08" -> "01-08"
    dates.set(key, [...(dates.get(key) ?? []), row]);
  }
  const average = (rows: DailyPredictionRow[], pick: (r: DailyPredictionRow) => number) =>
    Math.round(rows.reduce((sum, r) => sum + pick(r), 0) / rows.length);
  const averages = [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, rows]) => ({
    date,
    years: rows.length,
    actual_ridership: average(rows, (r) => r.actual_ridership ?? 0),
    predicted_ridership: average(rows, (r) => r.predicted_ridership),
  }));
  const sorted = averages.map((r) => r.predicted_ridership).sort((a, b) => a - b);
  const limit = (share: number) => sorted[Math.ceil(sorted.length * share) - 1];
  const thresholds = { lowMax: limit(0.25), mediumMax: limit(0.5), highMax: limit(0.75) };
  const level = (n: number): DemandLevel =>
    n <= thresholds.lowMax ? 'Low' : n <= thresholds.mediumMax ? 'Medium' : n <= thresholds.highMax ? 'High' : 'Very High';
  return { thresholds, rows: averages.map((r) => ({ ...r, demand_level: level(r.predicted_ridership) })) };
}

/** The CSV the admin downloads. */
export function calendarDateCsv(csv: string): string {
  const lines = averageByCalendarDate(csv).rows.map((r) => {
    const [month, day] = r.date.split('-').map(Number);
    return [`${day} ${MONTHS[month - 1]}`, r.years, r.actual_ridership, r.predicted_ridership, r.demand_level].join(',');
  });
  return ['date,years_counted,average_actual,average_predicted,demand_level', ...lines].join('\n') + '\n';
}

/**
 * Runs a prediction for a route based on date, time, origin, and destination.
 * The model is read by api/predict.py.
 */
export type DemandLevel = 'Low' | 'Medium' | 'High' | 'Very High';

/** 'no_data': station not in the historical data. 'unavailable': service problem. */
export type NoPredictionReason = 'no_data' | 'unavailable';

export interface PredictionResult {
  supported: boolean;
  isModelPrediction: boolean;
  predictedRidership: number | null;
  demandLevel: DemandLevel | null;
  /** False: no past data for this route, so the number is a rough estimate. */
  hasPastData?: boolean;
  std?: number;
  message?: string;
  reason?: NoPredictionReason;
  /** The holiday on or near the travel date. */
  holiday?: HolidayAlert | null;
}

/** No number and no level: a made-up estimate would look like an empty train. */
function noPrediction(reason: NoPredictionReason): PredictionResult {
  return {
    supported: false,
    isModelPrediction: false,
    predictedRidership: null,
    demandLevel: null,
    reason,
    message: reason === 'no_data'
      ? 'Crowd estimate not available for this route yet.'
      : 'The prediction service is not available right now.',
  };
}

export async function predictRidership(
  origin: string,
  destination: string,
  dateStr: string,
  timeStr: string
): Promise<PredictionResult> {
  // 1. Holidays: the newest dates from Google Calendar and the admin page.
  const holidays = await holidayEffect(dateStr);

  // 2. Run inference. Vercel functions cannot spawn a child process, so there
  //    the model lives in the Python function at /api/predict. Local dev still
  //    runs api/predict.py directly.
  let prediction: number;
  let std = 0;
  let hasPastData = true;
  try {
    let result: any;
    if (process.env.VERCEL || process.env.VERCEL_ENV) {
      // VERCEL_URL is the per-deployment address, which Vercel can put behind a
      // login page. In production, call the public address instead.
      const hostName = process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? process.env.VERCEL_PROJECT_PRODUCTION_URL
        : process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
      const host = hostName ? `https://${hostName}` : '';
      const res = await fetch(`${host}/api/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin,
          destination,
          date: dateStr,
          time: timeStr,
        }),
      });
      if (!res.ok) throw new Error(`Predictor returned ${res.status}`);
      result = await res.json();
    } else {
      const scriptPath = path.resolve(process.cwd(), 'api', 'predict.py');
      const { stdout } = await execFileAsync('python', [
        scriptPath,
        JSON.stringify({ origin, destination, date: dateStr, time: timeStr }),
      ]);
      result = JSON.parse(stdout.trim());
    }

    if (result?.supported === false) {
      if (result.error) console.warn('Prediction service error:', result.error);
      return noPrediction(result.reason === 'no_data' ? 'no_data' : 'unavailable');
    }
    if (typeof result?.predictedRidership !== 'number') throw new Error('Predictor returned no number');

    prediction = result.predictedRidership;
    if (typeof result.std === 'number') std = result.std;
    hasPastData = result.hasPastData !== false;
  } catch (error) {
    console.warn('Prediction failed (model/Python unavailable):', error);
    return noPrediction('unavailable');
  }

  // 3. The model gives a normal day; holidays make it busier or quieter.
  prediction = Math.max(1, Math.min(Math.round(prediction * holidays.factor), 650));

  // Determine Demand Level Badge
  let demandLevel: DemandLevel = 'Low';
  if (prediction <= 50) demandLevel = 'Low';
  else if (prediction <= 100) demandLevel = 'Medium';
  else if (prediction <= 250) demandLevel = 'High';
  else demandLevel = 'Very High';

  return {
    supported: true,
    isModelPrediction: true,
    predictedRidership: prediction,
    demandLevel,
    hasPastData,
    std,
    holiday: holidays.alert,
    ...(hasPastData ? {} : { message: 'No past data for this route: rough estimate.' }),
  };
}

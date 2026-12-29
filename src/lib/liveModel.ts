/**
 * Prediction results shared through Supabase (supabase_model_predictions.sql).
 *
 * The admin's computer trains the model and saves the results with
 * publishModel(). The live website reads them with the functions below. If the
 * tables are missing or empty, it uses the model files that came with the code.
 */
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { getDB, type AppDatabase } from '../db/sqlite.ts';
import { getScheduledTrains } from './etsSchedule.ts';
import { toDatasetStation } from './stationNames.ts';
import { setLiveFacts, type RouteFacts } from './trainTimes.ts';
import type { ModelMetrics } from './predictor.ts';

const MODEL_FILES = {
  forest: 'ml/model_forest.bin.gz',
  columns: 'ml/model_columns.json',
  coverage: 'ml/route_coverage.json',
  metrics: 'model_metadata.json',
  facts: 'src/data/routeFacts.json',
};
const ROWS_PER_INSERT = 2000;

/** `code` lets the page show the message in the right language. */
export type PublishCode = 'published' | 'no_model' | 'busy' | 'no_table' | 'no_database';

type PredictionRow = [origin: string, destination: string, weekday: number, hour: number, passengers: number, std: number];

let publishing = false;

/** Every route and departure hour in the timetable, including the March 2027 changes. */
function scheduledHours(): [string, string, number[]][] {
  const hours = new Map<string, Set<number>>();
  for (const at of [Date.now(), Date.parse('2027-03-01T00:00:00+08:00')]) {
    for (const { stops } of getScheduledTrains(at)) {
      stops.forEach((from, i) => {
        for (const to of stops.slice(i + 1)) {
          const key = `${toDatasetStation(from.station)}|${toDatasetStation(to.station)}`;
          if (!hours.has(key)) hours.set(key, new Set());
          hours.get(key)!.add(parseInt(from.time, 10));
        }
      });
    }
  }
  return [...hours].map(([key, set]) => {
    const [origin, destination] = key.split('|');
    return [origin, destination, [...set].sort((a, b) => a - b)];
  });
}

function calculatePredictions(): Promise<PredictionRow[]> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'python',
      [path.resolve('ml', 'export_predictions.py')],
      { maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000 },
      (error, stdout) => {
        if (error) return reject(error);
        try {
          resolve(JSON.parse(stdout));
        } catch (parseError) {
          reject(parseError);
        }
      }
    );
    child.stdin?.on('error', () => { /* reported by the callback above */ });
    child.stdin?.end(JSON.stringify(scheduledHours()));
  });
}

/** Saves the newly trained results. The website keeps the old ones until every row is in. */
export async function publishModel(userId: number): Promise<PublishCode> {
  if (publishing) return 'busy';
  // "Reset Model" deletes these. Never replace good results with nothing.
  if (Object.values(MODEL_FILES).some((file) => !fs.existsSync(path.resolve(file)))) return 'no_model';

  publishing = true;
  let db: AppDatabase | null = null;
  let versionId: number | undefined;
  try {
    try {
      db = await getDB();
    } catch (error) {
      console.error('Update website: no database:', error);
      return 'no_database';
    }
    try {
      await db.get('SELECT (SELECT COUNT(*) FROM ModelVersions) + (SELECT COUNT(*) FROM ModelPredictions) AS n');
    } catch (error) {
      if (/does not exist/i.test(String((error as Error)?.message))) return 'no_table';
      throw error;
    }

    const metrics: ModelMetrics = JSON.parse(fs.readFileSync(path.resolve(MODEL_FILES.metrics), 'utf8'));
    const facts = JSON.stringify(JSON.parse(fs.readFileSync(path.resolve(MODEL_FILES.facts), 'utf8')));
    const rows = await calculatePredictions();
    if (!rows.length) return 'no_model';

    const { lastID } = await db.run(
      `INSERT INTO ModelVersions (trained_at, mae, rmse, r2, total_records, prediction_count, metrics, route_facts, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?)`,
      [metrics.trainedAt, metrics.mae, metrics.rmse, metrics.r2, metrics.totalRecords, rows.length, JSON.stringify(metrics), facts, userId]
    );
    if (!lastID) throw new Error('Could not create a new model version.');
    versionId = lastID;

    for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
      const part = rows.slice(i, i + ROWS_PER_INSERT);
      await db.run(
        `INSERT INTO ModelPredictions (version_id, origin, destination, weekday, hour, predicted_ridership, std)
         VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        part.flatMap((row) => [versionId, ...row])
      );
    }
    const saved = await db.get('SELECT COUNT(*) AS n FROM ModelPredictions WHERE version_id = ?', [versionId]);
    if (Number(saved?.n) !== rows.length) throw new Error(`Saved ${saved?.n} of ${rows.length} predictions.`);

    // One statement, so the website never sees two live versions or none.
    await db.run('UPDATE ModelVersions SET is_live = (id = ?) WHERE is_live OR id = ?', [versionId, versionId]);
  } catch (error) {
    if (db && versionId) {
      await db.run('DELETE FROM ModelVersions WHERE id = ? AND NOT is_live', [versionId]).catch(() => {});
    }
    throw error;
  } finally {
    publishing = false;
  }

  // The new results are live. Failing to tidy up the old ones is harmless.
  try {
    await db.run('DELETE FROM ModelPredictions WHERE version_id <> ?', [versionId]);
    await db.run('UPDATE ModelVersions SET route_facts = NULL WHERE id <> ?', [versionId]);
  } catch (error) {
    console.warn('Update website: old results not removed:', (error as Error)?.message);
  }
  return 'published';
}

const isLiveWebsite = () => Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

const REFRESH_MS = 60 * 1000;
let checkedAt = 0;
let liveVersionId = 0;
let liveMetrics: ModelMetrics | null = null;

/** Picks up a new version within a minute. Does nothing on the admin's computer. */
export async function refreshLiveModel(): Promise<ModelMetrics | null> {
  if (!isLiveWebsite() || Date.now() - checkedAt < REFRESH_MS) return liveMetrics;
  checkedAt = Date.now();
  try {
    const db = await getDB();
    const live = await db.get('SELECT id FROM ModelVersions WHERE is_live');
    if (live && live.id !== liveVersionId) {
      const version = await db.get('SELECT metrics, route_facts FROM ModelVersions WHERE id = ?', [live.id]);
      if (version?.route_facts) {
        setLiveFacts(version.route_facts as RouteFacts);
        liveMetrics = version.metrics;
        liveVersionId = live.id;
      }
    }
  } catch (error) {
    console.warn('Saved model results not available:', (error as Error)?.message);
  }
  return liveMetrics;
}

/** The saved prediction for this trip, or null when there is none. Live website only. */
export async function getSavedPrediction(
  origin: string, destination: string, date: string, time: string
): Promise<{ predictedRidership: number; std: number } | null> {
  if (!isLiveWebsite()) return null;
  // Searches send D/MM/YYYY; holiday advice sends YYYY-MM-DD.
  const [, d, m, y] = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) ?? [];
  const iso = y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : date;
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  const hour = parseInt(time, 10);
  if (Number.isNaN(day) || !(hour >= 0 && hour <= 23)) return null;
  try {
    const db = await getDB();
    const row = await db.get(
      `SELECT p.predicted_ridership, p.std
       FROM ModelPredictions p JOIN ModelVersions v ON v.id = p.version_id AND v.is_live
       WHERE p.origin = ? AND p.destination = ? AND p.weekday = ? AND p.hour = ?`,
      [toDatasetStation(origin), toDatasetStation(destination), day || 7, hour]
    );
    return row ? { predictedRidership: Number(row.predicted_ridership), std: Number(row.std) } : null;
  } catch (error) {
    console.warn('Saved prediction not available:', (error as Error)?.message);
    return null;
  }
}

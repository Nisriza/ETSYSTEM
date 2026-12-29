import { getDB } from '../db/sqlite.ts';
import { getSavedPrediction } from './liveModel.ts';
import fs from 'fs';
import path from 'path';
import { exec, execFile } from 'child_process';
import util from 'util';

const execFileAsync = util.promisify(execFile);

export interface DailyPredictionMetrics {
  dates: number;
  from: string;
  to: string;
  holdoutMae: number;
  holdoutRmse: number;
  holdoutR2: number;
  holdoutDates: number;
  generatedAt: string;
  file: string;
  model: string;
  thresholds: { lowMax: number; mediumMax: number; highMax: number };
  levelMethod: string;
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
  trainedAt: new Date().toISOString(),
  totalRecords: 0,
  notes: "Awaiting Python ML Pipeline execution. Please click Retrain to generate pickled model."
};

// Training state tracking for async background training
export const trainingState: { isTraining: boolean; algorithm: string; error: string | null; progress: number; logs: string[] } = {
  isTraining: false,
  algorithm: 'auto',
  error: null,
  progress: 0,
  logs: [],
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

export function saveModelMetrics(metrics: ModelMetrics) {
  try {
    fs.writeFileSync(METADATA_PATH, JSON.stringify(metrics, null, 2), 'utf8');
  } catch (error) {
    console.error("Failed to write model metadata:", error);
  }
}

export const PREDICTIONS_CSV_PATH = path.resolve(process.cwd(), 'ml', 'predictions_by_date.csv');

export interface DailyPredictionRow {
  date: string;
  actual_ridership: number;
  predicted_ridership: number;
  error: number;
  demand_level: 'Low' | 'Medium' | 'High' | 'Very High';
}

/**
 * Reads the per-date prediction CSV written by `ml/train/train.py`.
 * `limit` returns only the most recent rows (the CSV is chronological).
 */
export function getDailyPredictions(limit?: number): DailyPredictionRow[] {
  try {
    if (!fs.existsSync(PREDICTIONS_CSV_PATH)) return [];
    const lines = fs.readFileSync(PREDICTIONS_CSV_PATH, 'utf8').trim().split('\n');
    const dataLines = lines.slice(1).filter(l => l.trim());
    const rows: DailyPredictionRow[] = [];
    for (const line of dataLines) {
      const [date, actual, predicted, error, level] = line.split(',').map(v => v.trim());
      if (!date) continue;
      rows.push({
        date,
        actual_ridership: parseInt(actual, 10) || 0,
        predicted_ridership: parseInt(predicted, 10) || 0,
        error: parseInt(error, 10) || 0,
        demand_level: (level || 'Low') as DailyPredictionRow['demand_level'],
      });
    }
    return typeof limit === 'number' && limit > 0 ? rows.slice(-limit) : rows;
  } catch (error) {
    console.error("Failed to read per-date predictions:", error);
    return [];
  }
}

export function resetModel(): ModelMetrics {
  try {
    if (fs.existsSync(METADATA_PATH)) fs.unlinkSync(METADATA_PATH);
    const mlDir = path.resolve(process.cwd(), 'ml');
    ['model.pkl', 'model.pkl.gz', 'model_cols.pkl', 'model_daily.pkl', 'model_forest.bin.gz', 'model_columns.json', 'predictions_by_date.csv'].forEach(f => {
      const p = path.resolve(mlDir, f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    });
  } catch (error) {
    console.error("Failed to delete model files:", error);
  }
  return defaultMetrics;
}

/**
 * Runs a prediction for a route based on date, time, origin, and destination.
 * We invoke the local Python script `ml/predict.py` using Child Process.
 */
export type DemandLevel = 'Low' | 'Medium' | 'High' | 'Very High';

/** 'no_data': route not in the historical data. 'unavailable': service problem. */
export type NoPredictionReason = 'no_data' | 'unavailable';

export interface PredictionResult {
  supported: boolean;
  isModelPrediction: boolean;
  predictedRidership: number | null;
  demandLevel: DemandLevel | null;
  std?: number;
  message?: string;
  reason?: NoPredictionReason;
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
  const db = await getDB();

  // 1. Holiday Check (actual DB record; no fabricated holiday)
  const isHolidayRecord = await db.get('SELECT id FROM Holidays WHERE date = ?', [dateStr]);
  const isHolidayFlag = isHolidayRecord ? 1 : 0;

  // 2. The live website first looks for the result saved by the admin's last
  //    update. Anything not saved there is calculated with the bundled model.
  const saved = await getSavedPrediction(origin, destination, dateStr, timeStr);

  // 3. Run inference. Vercel functions cannot spawn a child process, so there
  //    the model lives in the Python function at /api/predict. Local dev still
  //    calls ml/predict.py directly.
  let prediction: number;
  let std = 0;
  try {
    let result: any;
    if (saved) {
      result = saved;
    } else if (process.env.VERCEL || process.env.VERCEL_ENV) {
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
          isHoliday: isHolidayFlag,
        }),
      });
      if (!res.ok) throw new Error(`Predictor returned ${res.status}`);
      result = await res.json();
    } else {
      const scriptPath = path.resolve(process.cwd(), 'ml', 'predict.py');
      const { stdout } = await execFileAsync('python', [scriptPath, origin, destination, dateStr, timeStr, String(isHolidayFlag)]);
      result = JSON.parse(stdout.trim());
    }

    if (result?.supported === false) {
      if (result.error) console.warn('Prediction service error:', result.error);
      return noPrediction(result.reason === 'no_data' ? 'no_data' : 'unavailable');
    }
    if (typeof result?.predictedRidership !== 'number') throw new Error('Predictor returned no number');

    prediction = result.predictedRidership;
    if (typeof result.std === 'number') std = result.std;
  } catch (error) {
    console.warn('Prediction failed (model/Python unavailable):', error);
    return noPrediction('unavailable');
  }

  prediction = Math.max(1, Math.min(Math.round(prediction), 650));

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
    std,
  };
}

export const TRAIN_DIR = path.resolve(process.cwd(), 'ml', 'train');

/** Files added from the admin page. The original yearly files never match this. */
export function listUploadedDatasets(): string[] {
  if (!fs.existsSync(TRAIN_DIR)) return [];
  return fs.readdirSync(TRAIN_DIR).filter(f => /^ets_historical_.+\.csv$/i.test(f)).sort();
}

/**
 * Everything the model learns from: the yearly files (ets_YYYY.csv) first, then
 * admin uploads. Order matters: train.py keeps the last copy of a repeated row,
 * so an upload replaces older data for the same date, hour and route.
 */
export function listTrainingDatasets(): string[] {
  if (!fs.existsSync(TRAIN_DIR)) return [];
  const yearly = fs.readdirSync(TRAIN_DIR).filter(f => /^ets_\d{4}\.csv$/i.test(f)).sort();
  return [...yearly, ...listUploadedDatasets()];
}

export function startTraining(): void {
  if (trainingState.isTraining) return;

  const trainDir = TRAIN_DIR;
  if (!fs.existsSync(trainDir)) fs.mkdirSync(trainDir, { recursive: true });

  trainingState.isTraining = true;
  trainingState.error = null;
  trainingState.algorithm = 'rf';
  trainingState.progress = 0;
  trainingState.logs = ['Scanning ml/train/ folder for datasets...'];

  // Old and new data are always trained together, from scratch.
  try {
    const csvFiles = listTrainingDatasets();

    if (csvFiles.length === 0) {
      trainingState.error = 'No dataset files found in ml/train/ folder.';
      trainingState.isTraining = false;
      return;
    }

    const csvPaths = csvFiles.map(f => path.resolve(trainDir, f));

    let rowCount = 0;
    for (const p of csvPaths) {
      const content = fs.readFileSync(p, 'utf8');
      rowCount += Math.max(0, content.trim().split('\n').length - 1);
    }

    trainingState.logs = [
      `Found ${csvFiles.length} dataset file(s): ${csvFiles.join(', ')}.`,
      `Total ${rowCount} records. Starting training...`
    ];

    const scriptPath = path.resolve(process.cwd(), 'ml', 'train', 'train.py');
    const args = csvPaths.map(p => `"${p}"`).join(' ');
    const command = `python "${scriptPath}" ${args}`;
    const progressPath = path.resolve(process.cwd(), 'ml', 'train', 'train_progress.json');

    // Write initial progress
    fs.writeFileSync(progressPath, JSON.stringify({ progress: 0, log: 'Training started...' }));

    // Poll the progress file every 1.5s while training
    const progressInterval = setInterval(() => {
      try {
        if (fs.existsSync(progressPath)) {
          const data = JSON.parse(fs.readFileSync(progressPath, 'utf8'));
          trainingState.progress = data.progress || 0;
          if (data.log && !trainingState.logs.includes(data.log)) {
            trainingState.logs = [...trainingState.logs, data.log];
          }
        }
      } catch { /* ignore read errors */ }
    }, 1500);

    exec(command, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      clearInterval(progressInterval);

      // Clean up progress file
      try { fs.unlinkSync(progressPath); } catch { /* ignore */ }

      if (err) {
        const errMsg = stderr?.trim() || err.message || `Python exited with code ${err.code}`;
        console.error('Python training failed:', errMsg);
        trainingState.error = errMsg;
        trainingState.logs = [...trainingState.logs, 'Error: ' + errMsg];
        trainingState.isTraining = false;
        return;
      }
      try {
        const metrics: ModelMetrics = JSON.parse(stdout.trim());
        saveModelMetrics(metrics);
        trainingState.progress = 100;
        trainingState.logs = [...trainingState.logs, 'Training complete.'];
      } catch (parseErr) {
        console.error('Failed to parse Python output:', stdout?.slice(0, 500), stderr?.slice(0, 500));
        trainingState.error = 'Failed to parse model output from Python. Check Python dependencies.';
        trainingState.logs = [...trainingState.logs, 'Error: Failed to parse Python output.'];
      }
      trainingState.isTraining = false;
    });
  } catch (err: any) {
    trainingState.error = err.message || 'Failed to read uploaded CSV.';
    trainingState.isTraining = false;
  }
}

export function getTrainingReport(): string {
  const metrics = getModelMetrics();
  const lines = [
    '===========================================',
    '   ETS Rider Predict System - Training Report',
    '===========================================',
    '',
    `Date Trained:     ${metrics.trainedAt ? new Date(metrics.trainedAt).toLocaleString() : 'N/A'}`,
    `Total Records:    ${metrics.totalRecords.toLocaleString()}`,
    `Processing Time:  ${metrics.processingTime ? metrics.processingTime + 's' : 'N/A'}`,
    '',
    '--- Model Performance ---',
    `R² Score:         ${metrics.r2}`,
    `MAE (Mean Abs Error): ${metrics.mae}`,
    `RMSE (Root Mean Sq):  ${metrics.rmse}`,
    '',
    `Notes: ${metrics.notes}`,
    '',
  ];

  if (metrics.daily && metrics.daily.dates > 0) {
    const d = metrics.daily;
    lines.push(
      '--- Per-Date Demand Forecast ---',
      `Dates Covered:    ${d.dates} (${d.from} to ${d.to})`,
      `Forecast MAE:     ${d.holdoutMae} riders/day (time-aware holdout, ${d.holdoutDates} dates)`,
      `Forecast RMSE:    ${d.holdoutRmse}`,
      `Forecast R²:      ${d.holdoutR2}`,
      `Demand Bands:     Low <= ${d.thresholds.lowMax} | Medium <= ${d.thresholds.mediumMax} | High <= ${d.thresholds.highMax} | Very High`,
      `Band Method:      ${d.levelMethod}`,
      `Output File:      ${d.file} (rewritten on every training run)`,
      '',
    );
  }

  lines.push('===========================================');
  return lines.join('\r\n');
}


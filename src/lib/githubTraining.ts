/**
 * Connects the admin page to GitHub, where the data is kept and the model is
 * trained (.github/workflows/train.yml).
 *
 * Needs GITHUB_TRAINING_TOKEN: a fine-grained GitHub token for this repository
 * only, with "Contents" and "Actions" set to read and write.
 */
import { gzipSync } from 'zlib';

const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const REPO = process.env.GITHUB_TRAINING_REPO || 'Nisriza/ETSYSTEM';
const WORKFLOW = 'train.yml';
const UPLOADS = 'ml/uploads';

interface GithubFile { name: string; path: string; sha: string }
interface GithubRun { id: number; status: string; conclusion: string | null; html_url: string }

const token = () => (process.env.GITHUB_TRAINING_TOKEN || '').trim();

export const isGithubConnected = () => Boolean(token());

async function github(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${API}/repos/${REPO}/${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      // The repository is public, so reading works without a token.
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      'X-GitHub-Api-Version': '2022-11-28',
      ...init.headers,
    },
  });
  if (!res.ok && res.status !== 404) {
    console.error('GitHub error:', res.status, (await res.text()).slice(0, 300));
    throw new Error(
      res.status === 401 || res.status === 403
        ? 'GitHub refused the request. Check GITHUB_TRAINING_TOKEN: it may be expired or missing a permission.'
        : 'GitHub is not available right now. Please try again.'
    );
  }
  return res;
}

async function listFolder(folder: string): Promise<GithubFile[]> {
  const res = await github(`contents/${folder}?ref=main`);
  return res.status === 404 ? [] : res.json();
}

async function readText(path: string, range?: string): Promise<string | null> {
  const res = await github(`contents/${path}?ref=main`, {
    headers: { Accept: 'application/vnd.github.raw+json', ...(range ? { Range: range } : {}) },
  });
  return res.status === 404 ? null : res.text();
}

const listUploads = async () => (await listFolder(UPLOADS)).filter((f) => f.name.endsWith('.csv.gz'));
const listYearlyFiles = async () =>
  (await listFolder('ml/dataset')).filter((f) => /^ets_\d{4}\.csv$/.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1));

/** Saves checked rows on GitHub. The next training adds them to ets_YYYY.csv. */
export async function saveUpload(csv: string, years: string[]): Promise<string> {
  // The years are in the name, so the page can show them before training.
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}_${years.join('_')}.csv.gz`;
  const res = await github(`contents/${UPLOADS}/${name}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'Upload new ridership data',
      content: gzipSync(csv).toString('base64'),
      branch: 'main',
    }),
  });
  if (!res.ok) throw new Error('The repository was not found on GitHub. Check GITHUB_TRAINING_TOKEN.');
  return name;
}

export async function removeUploads(): Promise<number> {
  const files = await listUploads();
  for (const { path, sha } of files) {
    await github(`contents/${path}`, {
      method: 'DELETE',
      body: JSON.stringify({ message: 'Remove uploaded data', sha, branch: 'main' }),
    });
  }
  return files.length;
}

export interface TrainingFile {
  name: string;
  /** null = not counted yet */
  rows: number | null;
  /** The current model was trained with this file. */
  used: boolean;
  /** Has uploaded rows that are added when training starts. */
  waiting: boolean;
}

export async function getTrainingFiles(): Promise<TrainingFile[]> {
  const [yearly, uploads, summary] = await Promise.all([
    listYearlyFiles(), listUploads(), readText('ml/output/cleaning_summary.csv'),
  ]);
  // One line per file, made by clean_data.py in the last training.
  const [header = [], ...lines] = (summary ?? '').trim().split(/\r?\n/).map((line) => line.split(','));
  const usedColumn = header.indexOf('used_in_training');
  const rowsColumn = header.indexOf('clean_rows');
  const checked = new Map(lines.map((line) => [line[0], line]));
  const waiting = new Set(uploads.flatMap((f) => f.name.split('_').slice(1).join('_').match(/\d{4}/g) ?? []).map((year) => `ets_${year}.csv`));

  return [...new Set([...yearly.map((f) => f.name), ...waiting])].sort().map((name) => {
    const line = checked.get(name);
    return {
      name,
      rows: line ? Number(line[rowsColumn]) : null,
      used: line?.[usedColumn] === 'yes',
      waiting: waiting.has(name),
    };
  });
}

/** The first lines of the newest yearly file. */
export async function getPreviewText(): Promise<string | null> {
  const newest = (await listYearlyFiles()).pop();
  // About 50 rows. If GitHub ignores the range, the caller still keeps only 50.
  return newest ? readText(newest.path, 'bytes=0-8000') : null;
}

export async function getGithubMetrics() {
  const text = await readText('model_metadata.json');
  return text ? JSON.parse(text) : null;
}

/** Actual and predicted passengers for each date, made by the last training. */
export const getPredictionsCsv = () => readText('ml/output/predictions_by_date.csv');

async function listRuns(): Promise<GithubRun[]> {
  const res = await github(`actions/workflows/${WORKFLOW}/runs?per_page=10`);
  return res.ok ? (await res.json()).workflow_runs ?? [] : [];
}

const isActive = (run: GithubRun) => run.status !== 'completed';

/** Trains with these files only. Returns false when training is already running. */
export async function startGithubTraining(files: string[]): Promise<boolean> {
  const before = await listRuns();
  if (before.some(isActive)) return false;
  const res = await github(`actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main', inputs: { files: files.join(' ') } }),
  });
  if (!res.ok) throw new Error('The training workflow was not found on GitHub.');
  // GitHub lists the new run a few seconds later. Wait, so that the page does
  // not read the old run and think that training has already finished.
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if ((await listRuns())[0]?.id !== before[0]?.id) break;
  }
  return true;
}

/** Stops every training that is running or waiting. */
export async function stopGithubTraining(): Promise<void> {
  for (const run of (await listRuns()).filter(isActive)) {
    await github(`actions/runs/${run.id}/cancel`, { method: 'POST' });
  }
}

/** Same shape as the local training state, so the page shows both the same way. */
export async function getGithubTrainingStatus() {
  const runs = await listRuns();
  // An older training can still be waiting after a newer one was stopped.
  const run = runs.find((r) => r.status === 'in_progress') ?? runs.find(isActive) ?? runs[0];
  const status = { isTraining: false, algorithm: 'rf', error: null as string | null, progress: 0, logs: [] as string[] };
  if (!run) return status;

  const res = await github(`actions/runs/${run.id}/jobs`);
  const steps: { name: string; status: string; conclusion: string | null }[] = res.ok ? (await res.json()).jobs?.[0]?.steps ?? [] : [];
  const done = steps.filter((step) => step.status === 'completed').length;
  status.isTraining = run.status !== 'completed';
  status.progress = status.isTraining ? Math.min(95, Math.round((done / Math.max(steps.length, 1)) * 100)) : 100;
  status.logs = steps.length
    ? steps.filter((step) => step.status !== 'queued' && step.status !== 'pending' && step.conclusion !== 'skipped')
        .map((step) => `${step.name}${step.status === 'completed' ? (step.conclusion === 'success' ? ' - done' : ' - failed') : '...'}`)
    : ['Waiting for GitHub to start the training. This is GitHub\'s queue, not an error in your data.'];
  if (!status.isTraining && run.conclusion !== 'success') {
    status.error = run.conclusion === 'cancelled'
      ? 'Training was stopped. No new model was saved.'
      : `Training on GitHub did not finish. No new model was saved. Details: ${run.html_url}`;
  }
  return status;
}

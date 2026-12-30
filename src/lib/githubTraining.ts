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
      Authorization: `Bearer ${token()}`,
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
  (await listFolder('ml/train')).filter((f) => /^ets_\d{4}\.csv$/.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1));

/** Saves checked rows on GitHub. The next training adds them to ets_YYYY.csv. */
export async function saveUpload(csv: string): Promise<string> {
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}.csv.gz`;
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

export async function getDataset() {
  const [yearly, uploads, summary] = await Promise.all([
    listYearlyFiles(), listUploads(), readText('ml/train/cleaning_summary.csv'),
  ]);
  const total = summary?.split(/\r?\n/).find((line) => line.startsWith('TOTAL,'));
  return {
    exists: yearly.length > 0,
    fileName: yearly.length ? `${yearly.length} files (${yearly[0].name} to ${yearly[yearly.length - 1].name})` : null,
    totalRows: Number(total?.split(',').pop()) || 0,
    uploadedFiles: uploads.length,
  };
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

async function latestRun(): Promise<GithubRun | null> {
  const res = await github(`actions/workflows/${WORKFLOW}/runs?per_page=1`);
  return res.ok ? (await res.json()).workflow_runs?.[0] ?? null : null;
}

/** Returns false when training is already running. */
export async function startGithubTraining(): Promise<boolean> {
  const before = await latestRun();
  if (before && before.status !== 'completed') return false;
  const res = await github(`actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main' }),
  });
  if (!res.ok) throw new Error('The training workflow was not found on GitHub.');
  // GitHub lists the new run a few seconds later. Wait, so that the page does
  // not read the old run and think that training has already finished.
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if ((await latestRun())?.id !== before?.id) break;
  }
  return true;
}

/** Same shape as the local training state, so the page shows both the same way. */
export async function getGithubTrainingStatus() {
  const run = await latestRun();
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
    : ['Waiting for a GitHub computer...'];
  if (!status.isTraining && run.conclusion !== 'success') {
    status.error = `Training on GitHub did not finish. The old model is still used. Details: ${run.html_url}`;
  }
  return status;
}

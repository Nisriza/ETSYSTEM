/**
 * Sends the newly trained model to GitHub. Vercel then rebuilds the live
 * website with it. Runs only on the admin's own computer, using the Git login
 * already saved there.
 */
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import util from 'util';

const run = util.promisify(execFile);

/** Everything the live website reads from a training run. Nothing else is sent. */
export const MODEL_FILES = [
  'ml/model_forest.bin.gz',
  'ml/model_columns.json',
  'ml/route_coverage.json',
  'model_metadata.json',
  'src/data/routeFacts.json',
];

/** `code` lets the page show the message in the right language. */
export type PublishCode =
  | 'published' | 'up_to_date' | 'no_model' | 'busy' | 'not_main'
  | 'other_changes' | 'behind' | 'no_connection' | 'push_failed';

let publishing = false;

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run('git', args, {
    cwd,
    timeout: 5 * 60 * 1000,
    // Fail instead of waiting for a password nobody can type here.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout.trim();
}

export async function publishModel(cwd = process.cwd()): Promise<PublishCode> {
  if (publishing) return 'busy';
  // "Reset Model" deletes these. Never publish a website without a model.
  if (MODEL_FILES.some((file) => !fs.existsSync(path.resolve(cwd, file)))) return 'no_model';

  publishing = true;
  try {
    if (await git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD') !== 'main') return 'not_main';
    try {
      await git(cwd, 'fetch', 'origin', 'main');
    } catch (error) {
      console.error('Publish: fetch failed:', error);
      return 'no_connection';
    }
    if (await git(cwd, 'rev-list', '--count', 'HEAD..origin/main') !== '0') return 'behind';

    // A push sends every waiting commit, so stop if any holds unfinished code.
    const waiting = (await git(cwd, 'log', '--format=', '--name-only', 'origin/main..HEAD')).split('\n').filter(Boolean);
    if (waiting.some((file) => !MODEL_FILES.includes(file))) return 'other_changes';

    if (await git(cwd, 'status', '--porcelain', '--', ...MODEL_FILES)) {
      await git(cwd, 'add', '--', ...MODEL_FILES);
      // Naming the files leaves any other edited file out of the commit.
      await git(cwd, 'commit', '-m', 'Update prediction model after retraining', '--', ...MODEL_FILES);
    } else if (!waiting.length) {
      return 'up_to_date';
    }

    try {
      await git(cwd, 'push', 'origin', 'main');
    } catch (error) {
      // The commit stays on this computer, so pressing the button again retries.
      console.error('Publish: push failed:', error);
      return 'push_failed';
    }
    return 'published';
  } finally {
    publishing = false;
  }
}

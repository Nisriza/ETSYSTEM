/**
 * Reads and saves the data and model files of this project.
 *
 * On the website they are on GitHub, because Vercel cannot keep files. Saving
 * makes a commit, and Vercel then deploys it. Without GITHUB_TRAINING_TOKEN on
 * a normal computer, the files in this folder are used instead.
 *
 * GITHUB_TRAINING_TOKEN: a fine-grained GitHub token for this repository only,
 * with "Contents" set to read and write.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const REPO = process.env.GITHUB_TRAINING_REPO || 'Nisriza/ETSYSTEM';

export interface ProjectFile { path: string; content: Buffer }

const token = () => (process.env.GITHUB_TRAINING_TOKEN || '').trim();
export const isHosted = () => Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const usesGithub = () => Boolean(token()) || isHosted();

/** False only on the website without a token: files can be read, not saved. */
export const canSave = () => Boolean(token()) || !isHosted();

async function github(url: string, init: RequestInit = {}, raw = false): Promise<Response> {
  const res = await fetch(`${API}/repos/${REPO}/${url}`, {
    ...init,
    headers: {
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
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
        : res.status === 422 || res.status === 409
          ? 'Another change was saved at the same time. Please try again.'
          : 'GitHub is not available right now. Please try again.'
    );
  }
  return res;
}

async function githubJson(url: string, body?: unknown, method = 'POST'): Promise<any> {
  const res = await github(url, body === undefined ? {} : { method, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('Not found on GitHub. Check that GITHUB_TRAINING_TOKEN can write to the repository.');
  return res.json();
}

const localPath = (file: string) => path.resolve(process.cwd(), file);

/** File names in a folder of the project. */
export async function listFolder(folder: string): Promise<string[]> {
  if (!usesGithub()) return fs.existsSync(localPath(folder)) ? fs.readdirSync(localPath(folder)) : [];
  const res = await github(`contents/${folder}?ref=main`);
  return res.status === 404 ? [] : (await res.json()).map((f: { name: string }) => f.name);
}

/** null when the file does not exist. `firstBytes`: read only the start. */
export async function readFile(file: string, firstBytes?: number): Promise<Buffer | null> {
  if (!usesGithub()) return fs.existsSync(localPath(file)) ? fs.readFileSync(localPath(file)) : null;
  const res = await github(`contents/${file}?ref=main`, firstBytes ? { headers: { Range: `bytes=0-${firstBytes - 1}` } } : {}, true);
  return res.status === 404 ? null : Buffer.from(await res.arrayBuffer());
}

export const currentVersion = async (): Promise<string | null> =>
  usesGithub() ? (await githubJson('git/ref/heads/main')).object.sha : null;

/**
 * Saves all files together: either every file is saved, or none.
 * `basedOn`: the version that was read before. If somebody saved in between,
 * this fails instead of removing their change.
 */
export async function saveFiles(message: string, files: ProjectFile[], basedOn?: string | null): Promise<void> {
  if (!usesGithub()) {
    for (const { path: file, content } of files) {
      fs.mkdirSync(path.dirname(localPath(file)), { recursive: true });
      fs.writeFileSync(localPath(file), content);
    }
    return;
  }
  const parent = basedOn ?? (await currentVersion())!;
  const base = await githubJson(`git/commits/${parent}`);
  const entries = [];
  for (const { path: file, content } of files) {
    const blob = await githubJson('git/blobs', { content: content.toString('base64'), encoding: 'base64' });
    entries.push({ path: file, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const tree = await githubJson('git/trees', { base_tree: base.tree.sha, tree: entries });
  const commit = await githubJson('git/commits', { message, tree: tree.sha, parents: [parent] });
  await githubJson('git/refs/heads/main', { sha: commit.sha, force: false }, 'PATCH');
}

// A model file is bigger than one upload to Vercel may be (4.5 MB), so the page
// sends it in parts. The parts are not in the project until saveFiles is called.
const partPath = (id: string) => path.join(os.tmpdir(), `ets-model-part-${id}`);

export async function savePart(content: Buffer): Promise<string> {
  if (usesGithub()) {
    return (await githubJson('git/blobs', { content: content.toString('base64'), encoding: 'base64' })).sha;
  }
  const id = createHash('sha1').update(content).digest('hex');
  fs.writeFileSync(partPath(id), content);
  return id;
}

export async function readParts(ids: string[]): Promise<Buffer> {
  return Buffer.concat(await Promise.all(ids.map(async (id) => {
    if (!usesGithub()) {
      const content = fs.readFileSync(partPath(id));
      fs.unlinkSync(partPath(id));
      return content;
    }
    const res = await github(`git/blobs/${id}`, {}, true);
    if (!res.ok) throw new Error('A part of the upload is missing. Please upload the file again.');
    return Buffer.from(await res.arrayBuffer());
  })));
}

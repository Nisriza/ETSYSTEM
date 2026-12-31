/**
 * Checks ets_model.zip, the training result made by ml/START_TRAINING.py, before the website uses it.
 */
import { gunzipSync, inflateRawSync } from 'zlib';
import type { ProjectFile } from './projectFiles.ts';

const MAX_SIZE = 300 * 1024 * 1024;

/** File in the ZIP -> place in the project. Other files are not accepted. */
const PLACES: Record<string, string> = {
  'model_forest.bin.gz': 'ml/output/model_forest.bin.gz',
  'model_columns.json': 'ml/output/model_columns.json',
  'route_coverage.json': 'ml/output/route_coverage.json',
  'cleaning_summary.csv': 'ml/output/cleaning_summary.csv',
  'predictions_by_date.csv': 'ml/output/predictions_by_date.csv',
  'model_metadata.json': 'model_metadata.json',
  'routeFacts.json': 'src/data/routeFacts.json',
  'holidayEffect.json': 'src/data/holidayEffect.json',
};

/** A problem with the file itself. The message is shown to the admin. */
export class PackageError extends Error {
  constructor(message: string, readonly messageBm: string) { super(message); }
}

const wrongFile = () => new PackageError(
  'This is not a model file. Upload ets_model.zip, made by START_TRAINING.py.',
  'Ini bukan fail model. Muat naik ets_model.zip yang dibuat oleh START_TRAINING.py.',
);
const damaged = () => new PackageError(
  'The model file is damaged. Run START_TRAINING.py again, then upload the new ets_model.zip.',
  'Fail model rosak. Jalankan START_TRAINING.py semula, kemudian muat naik ets_model.zip yang baharu.',
);

/** Reads a normal ZIP file through its table of contents at the end. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (zip.toString('latin1', 0, 2) !== 'PK' || end < 0) throw wrongFile();
  const files = new Map<string, Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const method = zip.readUInt16LE(at + 10);
    const packedSize = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const start = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const packed = zip.subarray(from, from + packedSize);
    if (name in PLACES) files.set(name, method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: MAX_SIZE }));
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

/** The layout is written by ml/START_TRAINING.py. */
function checkForest(packed: Buffer, columns: number): boolean {
  const data = gunzipSync(packed, { maxOutputLength: MAX_SIZE });
  if (data.toString('latin1', 0, 8) !== 'ETSFORST' || data.readUInt32LE(8) !== 1) return false;
  const trees = data.readUInt32LE(12);
  const nodes = data.readUInt32LE(20);
  // One node: feature 2, threshold 8, left 4, right 4, value 4 bytes.
  return trees > 0 && nodes > 0 && data.readUInt32LE(16) === columns && data.length === 24 + trees * 4 + nodes * 22;
}

/** The files to save, and the scores. Throws PackageError when something is wrong. */
export function readModelPackage(zip: Buffer): { files: ProjectFile[]; metrics: any } {
  let files: Map<string, Buffer>;
  try {
    files = unzip(zip);
  } catch (error) {
    throw error instanceof PackageError ? error : damaged();
  }
  if (!files.size) throw wrongFile();
  if (Object.keys(PLACES).some((name) => !files.has(name))) throw damaged();

  let metrics: any;
  let good = false;
  try {
    const json = (name: string) => JSON.parse(files.get(name)!.toString('utf8'));
    const columns = json('model_columns.json');
    metrics = json('model_metadata.json');
    good = Array.isArray(columns)
      && checkForest(files.get('model_forest.bin.gz')!, columns.length)
      && [metrics.mae, metrics.rmse, metrics.r2, metrics.totalRecords].every(Number.isFinite)
      && metrics.totalRecords > 0
      && !isNaN(Date.parse(metrics.trainedAt))
      && json('route_coverage.json').routes.length > 0
      && Object.keys(json('routeFacts.json')).length > 0
      && json('holidayEffect.json').trees.length > 0
      && files.get('predictions_by_date.csv')!.toString('utf8', 0, 5) === 'date,'
      && files.get('cleaning_summary.csv')!.toString('utf8', 0, 5) === 'file,';
  } catch { /* good stays false */ }
  if (!good) throw damaged();

  return { files: [...files].map(([name, content]) => ({ path: PLACES[name], content })), metrics };
}

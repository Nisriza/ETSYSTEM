/** The historical files the model learns from: ml/dataset/ets_YYYY.csv. */
import { currentVersion, listFolder, readFile, saveFiles, type ProjectFile } from './projectFiles.ts';

const FOLDER = 'ml/dataset';
const HEADER = 'date,time,origin,destination,ridership';

export const isDataFile = (name: string) => /^ets_\d{4}\.csv$/.test(name);
const listNames = async () => (await listFolder(FOLDER)).filter(isDataFile).sort();

export interface DataFile {
  name: string;
  /** Rows in the last training. null = not trained yet. */
  rows: number | null;
  /** The current model was trained with this file. */
  used: boolean;
}

export async function getDataFiles(): Promise<DataFile[]> {
  const [names, summary] = await Promise.all([listNames(), readFile('ml/output/cleaning_summary.csv')]);
  // One line per file, made by clean_data.py in the last training.
  const [header = [], ...lines] = (summary?.toString('utf8') ?? '').trim().split(/\r?\n/).map((line) => line.split(','));
  const checked = new Map(lines.map((line) => [line[0], line]));
  return names.map((name) => {
    const line = checked.get(name);
    return {
      name,
      rows: line ? Number(line[header.indexOf('clean_rows')]) : null,
      used: line?.[header.indexOf('used_in_training')] === 'yes',
    };
  });
}

export const readDataFile = (name: string) => readFile(`${FOLDER}/${name}`);

/** The first lines of the newest file. */
export async function getPreviewText(): Promise<string | null> {
  const newest = (await listNames()).pop();
  // About 50 rows.
  return newest ? (await readFile(`${FOLDER}/${newest}`, 8000))?.toString('utf8') ?? null : null;
}

/**
 * Adds checked rows (date,hour,origin,destination,ridership) to the file of
 * their year. Old rows stay. If a row repeats an old date, hour and route, the
 * new number is used.
 */
export async function addRows(rows: string[]): Promise<string[]> {
  const version = await currentVersion();
  const byYear = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const year = row.slice(0, 4);
    if (!byYear.has(year)) byYear.set(year, new Map());
    byYear.get(year)!.set(row.slice(0, row.lastIndexOf(',')), row);
  }

  const files: ProjectFile[] = [];
  for (const [year, added] of [...byYear].sort()) {
    const name = `ets_${year}.csv`;
    const old = await readDataFile(name);
    const [header, ...oldRows] = old ? old.toString('utf8').trimEnd().split(/\r?\n/) : [HEADER];
    const kept = oldRows.filter((row) => !added.has(row.slice(0, row.lastIndexOf(','))));
    const content = [header, ...kept, ...added.values()].join('\n') + '\n';
    files.push({ path: `${FOLDER}/${name}`, content: Buffer.from(content) });
  }
  const names = files.map((f) => f.path.split('/').pop()!);
  await saveFiles(`Add historical data to ${names.join(', ')}`, files, version);
  return names;
}

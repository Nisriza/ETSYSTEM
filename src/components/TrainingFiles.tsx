import React, { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Play, UploadCloud } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { gzipFile } from '../lib/gzipFile.ts';

interface DataFile {
  name: string;
  /** null = not counted yet */
  rows: number | null;
  /** The current model was trained with this file. */
  used: boolean;
  /** Has uploaded rows that are added when training starts. */
  waiting: boolean;
}

interface TrainingFilesProps {
  lang: 'en' | 'bm';
  token: string | null;
  training: boolean;
  onRetrain: (files: string[]) => void;
  notify: (message: string) => void;
}

const TEXT = {
  en: {
    upload: 'Upload Data',
    uploadHint: 'Choose one or more CSV files. The rows are added to the right year (2027 goes to ets_2027.csv). Old rows stay. If a row repeats an old date, hour and route, the new number is used.',
    uploadButton: 'Upload',
    uploading: 'Uploading...',
    files: 'Training Files',
    filesHint: 'Tick the files to train with, then press Retrain. The model learns only from the ticked files, so tick every year for the best result.',
    file: 'File',
    rows: 'Rows',
    status: 'Status',
    all: 'Tick all',
    waiting: 'New data, added when you retrain',
    used: 'Used in the current model',
    unused: 'Not in the current model',
    none: 'No files yet. Upload a CSV file first.',
    notConnected: 'Upload and retraining are off: this website is not connected to GitHub yet. In Vercel, add GITHUB_TRAINING_TOKEN for Production, then redeploy.',
    loading: 'Loading files...',
    loadFailed: 'Could not load the files.',
    uploadFailed: 'Upload failed.',
    retrain: (n: number) => `Retrain with ${n} file${n === 1 ? '' : 's'}`,
    remove: 'Remove new uploads',
    removeAsk: 'Remove the uploads that are not trained yet? Data already in the yearly files stays.',
    removed: 'New uploads removed.',
    added: (rows: number, bad: number) => `Added ${rows.toLocaleString()} rows${bad ? `, skipped ${bad.toLocaleString()} bad or repeated rows` : ''}. Now tick the files and retrain.`,
  },
  bm: {
    upload: 'Muat Naik Data',
    uploadHint: 'Pilih satu atau lebih fail CSV. Baris dimasukkan ke tahun yang betul (2027 ke ets_2027.csv). Data lama kekal. Jika tarikh, jam dan laluan sama dengan data lama, angka baharu digunakan.',
    uploadButton: 'Muat Naik',
    uploading: 'Memuat naik...',
    files: 'Fail Latihan',
    filesHint: 'Tandakan fail untuk latihan, kemudian tekan Latih Semula. Model belajar daripada fail yang ditanda sahaja, jadi tandakan semua tahun untuk hasil terbaik.',
    file: 'Fail',
    rows: 'Baris',
    status: 'Status',
    all: 'Tanda semua',
    waiting: 'Data baharu, ditambah semasa latihan',
    used: 'Digunakan dalam model semasa',
    unused: 'Tiada dalam model semasa',
    none: 'Belum ada fail. Muat naik fail CSV dahulu.',
    notConnected: 'Muat naik dan latihan belum boleh digunakan: laman web ini belum disambung ke GitHub. Di Vercel, tambah GITHUB_TRAINING_TOKEN untuk Production, kemudian redeploy.',
    loading: 'Memuatkan fail...',
    loadFailed: 'Fail tidak dapat dimuatkan.',
    uploadFailed: 'Muat naik gagal.',
    retrain: (n: number) => `Latih semula dengan ${n} fail`,
    remove: 'Buang muat naik baharu',
    removeAsk: 'Buang muat naik yang belum dilatih? Data yang sudah ada dalam fail tahunan kekal.',
    removed: 'Muat naik baharu dibuang.',
    added: (rows: number, bad: number) => `${rows.toLocaleString()} baris ditambah${bad ? `, ${bad.toLocaleString()} baris rosak atau berulang dilangkau` : ''}. Tandakan fail dan latih semula.`,
  },
};

export default function TrainingFiles({ lang, token, training, onRetrain, notify }: TrainingFilesProps) {
  const t = TEXT[lang];
  const [files, setFiles] = useState<DataFile[] | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [chosen, setChosen] = useState<File[]>([]);
  const [connected, setConnected] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  /** Calls the server. Throws with a message that can be shown to the admin. */
  const send = async (path: string, init: RequestInit = {}) => {
    const res = await apiFetch(path, { ...init, headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((lang === 'bm' && data.error_bm) || data.error || t.loadFailed);
    return data;
  };

  const load = async () => {
    try {
      const data = await send('/api/admin/dataset');
      const list: DataFile[] = data.files ?? [];
      setConnected(data.connected !== false);
      setFiles(list);
      setTicked(new Set(list.map((f) => f.name)));
      setError('');
    } catch (e: any) {
      setFiles((old) => old ?? []);
      setError(e.message);
    }
  };

  useEffect(() => { load(); }, []);

  const uploadAll = async () => {
    setBusy(true);
    let rows = 0;
    let bad = 0;
    let failed = '';
    let left = chosen;
    // One at a time: each upload is a commit on GitHub.
    for (const file of chosen) {
      try {
        const form = new FormData();
        form.append('csv', await gzipFile(file), `${file.name}.gz`);
        const saved = await send('/api/admin/dataset/upload', { method: 'POST', body: form });
        rows += saved.validRows;
        bad += saved.rejectedRows;
        left = left.filter((f) => f !== file);
      } catch (e: any) {
        failed = `${file.name}: ${e.message || t.uploadFailed}`;
        break;
      }
    }
    setChosen(left);
    if (!left.length && picker.current) picker.current.value = '';
    if (rows) {
      notify(t.added(rows, bad));
      await load();
    }
    setError(failed);
    setBusy(false);
  };

  const removeUploads = async () => {
    if (!confirm(t.removeAsk)) return;
    setBusy(true);
    try {
      await send('/api/admin/dataset/clear', { method: 'POST' });
      notify(t.removed);
      await load();
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  };

  const toggle = (name: string) => setTicked((old) => {
    const next = new Set(old);
    if (!next.delete(name)) next.add(name);
    return next;
  });

  const allTicked = Boolean(files?.length) && ticked.size === files!.length;

  return (
    <>
      {!connected && (
        <p role="alert" className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-4 text-xs font-semibold leading-relaxed">{t.notConnected}</p>
      )}

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
        <div className="flex items-center gap-2 mb-2">
          <UploadCloud className="w-5 h-5 text-indigo-500" />
          <h3 className="font-display text-lg font-bold text-slate-800">{t.upload}</h3>
        </div>
        <p className="text-xs text-slate-500 mb-4">{t.uploadHint}</p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={picker}
            type="file"
            accept=".csv"
            multiple
            aria-label={t.upload}
            onChange={(e) => setChosen(Array.from(e.target.files ?? []))}
            className="max-w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer"
          />
          <button type="button" onClick={uploadAll} disabled={busy || !connected || !chosen.length} className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50">
            {busy && chosen.length ? t.uploading : t.uploadButton}
          </button>
        </div>
        {chosen.length > 0 && <p className="text-[11px] text-slate-500 font-medium mt-3">{chosen.map((f) => f.name).join(', ')}</p>}
        {error && <p role="alert" className="text-xs text-red-700 font-semibold mt-3">{error}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6" id="training-files">
        <div className="flex items-center gap-2 mb-2">
          <FileSpreadsheet className="w-5 h-5 text-indigo-500" />
          <h3 className="font-display text-lg font-bold text-slate-800">{t.files}</h3>
        </div>
        <p className="text-xs text-slate-500 mb-4">{t.filesHint}</p>

        {!files?.length ? (
          <p className="text-xs text-slate-500 py-4">{error ? t.loadFailed : files ? t.none : t.loading}</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2 w-10">
                    <input type="checkbox" aria-label={t.all} checked={allTicked} onChange={() => setTicked(new Set(allTicked ? [] : files.map((f) => f.name)))} />
                  </th>
                  <th className="px-3 py-2 font-bold">{t.file}</th>
                  <th className="px-3 py-2 font-bold text-right">{t.rows}</th>
                  <th className="px-3 py-2 font-bold">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.name} className="border-t border-slate-100">
                    <td className="px-3 py-2">
                      <input type="checkbox" aria-label={f.name} checked={ticked.has(f.name)} onChange={() => toggle(f.name)} />
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-800">{f.name}</td>
                    <td className="px-3 py-2 font-mono text-slate-600 text-right">{f.rows?.toLocaleString() ?? '-'}</td>
                    <td className={`px-3 py-2 font-semibold ${f.waiting ? 'text-amber-700' : f.used ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {f.waiting ? t.waiting : f.used ? t.used : t.unused}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 mt-4">
          <button
            type="button"
            id="btn-retrain-selected"
            onClick={() => onRetrain(files!.map((f) => f.name).filter((name) => ticked.has(name)))}
            disabled={busy || training || !connected || !ticked.size}
            className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
          >
            <Play className="h-4 w-4 fill-white" />
            {t.retrain(ticked.size)}
          </button>
          {files?.some((f) => f.waiting) && (
            <button type="button" onClick={removeUploads} disabled={busy || training} className="text-red-700 border border-red-200 hover:bg-red-50 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50">
              {t.remove}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

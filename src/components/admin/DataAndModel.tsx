import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Download, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { gzipFile } from '../../lib/gzipFile.ts';

interface DataFile {
  name: string;
  /** Rows in the last training. null = not trained yet. */
  rows: number | null;
  /** The current model was trained with this file. */
  used: boolean;
}

interface Model {
  mae: number;
  rmse: number;
  r2: number;
  trainedAt: string;
  totalRecords: number;
  /** false = saved, but the website is still being updated. */
  live: boolean;
}

interface DataAndModelProps {
  lang: 'en' | 'bm';
  token: string | null;
  notify: (message: string) => void;
  /** Called after new data or a new model is saved. */
  onChanged: () => void;
}

// Vercel accepts at most 4.5 MB in one request.
const PART_SIZE = 3 * 1024 * 1024;

const TEXT = {
  en: {
    data: '1. Historical Data',
    dataHint: 'Past passenger numbers, used for training. Uploading here does not change the predictions.',
    file: 'File',
    rows: 'Rows',
    status: 'Status',
    used: 'Used in the current model',
    unused: 'Not in the current model',
    download: 'Download',
    addData: 'Add new CSV files',
    addHint: 'Rows go to the file of their year, for example 2027 to ets_2027.csv. Old rows stay.',
    upload: 'Upload',
    uploading: 'Uploading...',
    none: 'No files yet.',
    loading: 'Loading...',
    loadFailed: 'Could not load. Please refresh the page.',
    failed: 'Upload failed. Please try again.',
    notConnected: 'Upload is off: add GITHUB_TRAINING_TOKEN for Production in Vercel, then redeploy.',
    added: (rows: number, bad: number) => `Added ${rows.toLocaleString()} rows${bad ? `, skipped ${bad.toLocaleString()} bad or repeated rows` : ''}.`,
    model: '2. Prediction Model',
    modelHint: 'Run START_TRAINING.py on your laptop, then upload ets_model.zip here. The website uses it for new predictions.',
    noModel: 'No model yet, so the website shows no predictions.',
    live: 'In use on the website',
    updating: 'Saved. The website is updating, about 1 to 2 minutes...',
    trained: 'Trained',
    modelFile: 'Model file (ets_model.zip)',
    uploadModel: 'Upload Model',
    replaceAsk: 'Replace the model used by the website?',
    modelSaved: 'Model saved. The website is updating.',
    mae: 'Average mistake (MAE)',
    rmse: 'RMSE',
    r2: 'R²',
    passengers: 'passengers',
  },
  bm: {
    data: '1. Data Historical',
    dataHint: 'Bilangan penumpang lepas, digunakan untuk latihan. Muat naik di sini tidak mengubah ramalan.',
    file: 'Fail',
    rows: 'Baris',
    status: 'Status',
    used: 'Digunakan dalam model semasa',
    unused: 'Tiada dalam model semasa',
    download: 'Muat turun',
    addData: 'Tambah fail CSV baharu',
    addHint: 'Baris dimasukkan ke fail tahunnya, contohnya 2027 ke ets_2027.csv. Data lama kekal.',
    upload: 'Muat Naik',
    uploading: 'Memuat naik...',
    none: 'Belum ada fail.',
    loading: 'Memuatkan...',
    loadFailed: 'Tidak dapat dimuatkan. Sila muat semula halaman.',
    failed: 'Muat naik gagal. Sila cuba lagi.',
    notConnected: 'Muat naik belum boleh digunakan: tambah GITHUB_TRAINING_TOKEN untuk Production di Vercel, kemudian redeploy.',
    added: (rows: number, bad: number) => `${rows.toLocaleString()} baris ditambah${bad ? `, ${bad.toLocaleString()} baris rosak atau berulang dilangkau` : ''}.`,
    model: '2. Model Ramalan',
    modelHint: 'Jalankan START_TRAINING.py di laptop, kemudian muat naik ets_model.zip di sini. Laman web menggunakannya untuk ramalan baharu.',
    noModel: 'Belum ada model, jadi laman web tidak memaparkan ramalan.',
    live: 'Sedang digunakan di laman web',
    updating: 'Disimpan. Laman web sedang dikemas kini, kira-kira 1 hingga 2 minit...',
    trained: 'Dilatih',
    modelFile: 'Fail model (ets_model.zip)',
    uploadModel: 'Muat Naik Model',
    replaceAsk: 'Gantikan model yang digunakan oleh laman web?',
    modelSaved: 'Model disimpan. Laman web sedang dikemas kini.',
    mae: 'Purata kesilapan (MAE)',
    rmse: 'RMSE',
    r2: 'R²',
    passengers: 'penumpang',
  },
};

const card = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-6';
const button = 'bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50';
const picker = 'max-w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer';

export default function DataAndModel({ lang, token, notify, onChanged }: DataAndModelProps) {
  const t = TEXT[lang];
  const [files, setFiles] = useState<DataFile[] | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [connected, setConnected] = useState(true);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [dataError, setDataError] = useState('');
  const [modelError, setModelError] = useState('');
  const [csvFiles, setCsvFiles] = useState<File[]>([]);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const csvPicker = useRef<HTMLInputElement>(null);
  const zipPicker = useRef<HTMLInputElement>(null);

  /** Calls the server. Throws with a message that can be shown to the admin. */
  const send = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const res = await apiFetch(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((lang === 'bm' && data.error_bm) || data.error || t.failed);
    }
    return res;
  };

  const loadFiles = async () => {
    try {
      const data = await (await send('/api/admin/dataset')).json();
      setFiles(data.files);
      setConnected(data.connected);
    } catch {
      setFiles((old) => old ?? []);
      setDataError(t.loadFailed);
    }
  };
  const loadModel = async () => {
    try {
      setModel(await (await send('/api/admin/model')).json());
    } catch {
      setModelError(t.loadFailed);
    }
  };
  useEffect(() => { loadFiles(); loadModel(); }, []);

  // Check until Vercel has deployed the new model.
  const waiting = Boolean(model && !model.live);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(loadModel, 10000);
    return () => clearInterval(timer);
  }, [waiting]);

  const download = async (name: string) => {
    setBusy(name);
    setDataError('');
    try {
      const res = await send(`/api/admin/dataset/file/${name}`);
      const csv = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(csv);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch (e: any) {
      setDataError(e.message);
    }
    setBusy('');
  };

  const uploadData = async () => {
    setBusy('data');
    setDataError('');
    let rows = 0;
    let bad = 0;
    let left = csvFiles;
    // One at a time: each upload is one save on GitHub.
    for (const file of csvFiles) {
      try {
        const form = new FormData();
        form.append('csv', await gzipFile(file), `${file.name}.gz`);
        const saved = await (await send('/api/admin/dataset/upload', { method: 'POST', body: form })).json();
        rows += saved.validRows;
        bad += saved.rejectedRows;
        left = left.filter((f) => f !== file);
      } catch (e: any) {
        setDataError(`${file.name}: ${e.message}`);
        break;
      }
    }
    setCsvFiles(left);
    if (!left.length && csvPicker.current) csvPicker.current.value = '';
    if (rows) {
      notify(t.added(rows, bad));
      await loadFiles();
      onChanged();
    }
    setBusy('');
  };

  const uploadModel = async () => {
    if (!zipFile || (model?.totalRecords && !confirm(t.replaceAsk))) return;
    setBusy('model');
    setModelError('');
    setProgress(0);
    try {
      const parts: string[] = [];
      for (let start = 0; start < zipFile.size; start += PART_SIZE) {
        const form = new FormData();
        form.append('part', zipFile.slice(start, start + PART_SIZE), 'part');
        parts.push((await (await send('/api/admin/model/part', { method: 'POST', body: form })).json()).id);
        setProgress(Math.min(95, Math.round(((start + PART_SIZE) / zipFile.size) * 95)));
      }
      await send('/api/admin/model/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parts }),
      });
      setZipFile(null);
      if (zipPicker.current) zipPicker.current.value = '';
      notify(t.modelSaved);
      await Promise.all([loadModel(), loadFiles()]);
      onChanged();
    } catch (e: any) {
      setModelError(e.message);
    }
    setBusy('');
  };

  return (
    <>
      {!connected && (
        <p role="alert" className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-4 text-xs font-semibold leading-relaxed">{t.notConnected}</p>
      )}

      <section className={card} id="historical-data">
        <div className="flex items-center gap-2 mb-2">
          <FileSpreadsheet className="w-5 h-5 text-indigo-500" />
          <h3 className="font-display text-lg font-bold text-slate-800">{t.data}</h3>
        </div>
        <p className="text-xs text-slate-500 mb-4">{t.dataHint}</p>

        {!files?.length ? (
          <p className="text-xs text-slate-500 py-4">{files ? t.none : t.loading}</p>
        ) : (
          <div className="relative overflow-x-auto border border-slate-200 rounded-xl">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-bold">{t.file}</th>
                  <th className="px-3 py-2 font-bold text-right">{t.rows}</th>
                  <th className="px-3 py-2 font-bold">{t.status}</th>
                  <th className="px-3 py-2"><span className="sr-only">{t.download}</span></th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.name} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-slate-800">{f.name}</td>
                    <td className="px-3 py-2 font-mono text-slate-600 text-right">{f.rows?.toLocaleString() ?? '-'}</td>
                    <td className={`px-3 py-2 font-semibold ${f.used ? 'text-emerald-700' : 'text-slate-500'}`}>{f.used ? t.used : t.unused}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => download(f.name)} disabled={Boolean(busy)} aria-label={`${t.download} ${f.name}`} className="inline-flex items-center gap-1.5 text-indigo-700 font-bold hover:underline cursor-pointer disabled:opacity-50">
                        <Download className="w-3.5 h-3.5" />
                        {busy === f.name ? t.loading : t.download}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h4 className="text-sm font-bold text-slate-800 mt-6">{t.addData}</h4>
        <p className="text-xs text-slate-500 mt-1 mb-3">{t.addHint}</p>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={csvPicker} type="file" accept=".csv" multiple aria-label={t.addData} onChange={(e) => setCsvFiles(Array.from(e.target.files ?? []))} className={picker} />
          <button type="button" id="btn-upload-data" onClick={uploadData} disabled={Boolean(busy) || !connected || !csvFiles.length} className={button}>
            {busy === 'data' ? t.uploading : t.upload}
          </button>
        </div>
        {dataError && <p role="alert" className="text-xs text-red-700 font-semibold mt-3">{dataError}</p>}
      </section>

      <section className={card} id="model-management-panel">
        <div className="flex items-center gap-2 mb-2">
          <Cpu className="w-5 h-5 text-indigo-500" />
          <h3 className="font-display text-lg font-bold text-slate-800">{t.model}</h3>
        </div>
        <p className="text-xs text-slate-500 mb-4">{t.modelHint}</p>

        {model && model.totalRecords > 0 ? (
          <>
            <p role="status" className={`text-xs font-bold ${model.live ? 'text-emerald-700' : 'text-amber-700'}`}>
              {model.live ? t.live : t.updating}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {t.trained}: {new Date(model.trainedAt).toLocaleString('en-GB')} · {model.totalRecords.toLocaleString()} {t.rows.toLowerCase()}
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
              {[[t.mae, `${model.mae} ${t.passengers}`], [t.rmse, `${model.rmse} ${t.passengers}`], [t.r2, model.r2]].map(([label, value]) => (
                <div key={label} className="bg-slate-50 rounded-xl p-3">
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="text-lg font-bold text-slate-800">{value}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="text-xs font-semibold text-amber-700">{model ? t.noModel : t.loading}</p>
        )}

        <h4 className="text-sm font-bold text-slate-800 mt-6 mb-3">{t.modelFile}</h4>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={zipPicker} type="file" accept=".zip" aria-label={t.modelFile} onChange={(e) => setZipFile(e.target.files?.[0] ?? null)} className={picker} />
          <button type="button" id="btn-upload-model" onClick={uploadModel} disabled={Boolean(busy) || !connected || !zipFile} className={button}>
            {busy === 'model' ? `${t.uploading} ${progress}%` : t.uploadModel}
          </button>
        </div>
        {modelError && <p role="alert" className="text-xs text-red-700 font-semibold mt-3">{modelError}</p>}
      </section>
    </>
  );
}

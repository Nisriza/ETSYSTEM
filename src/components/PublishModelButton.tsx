import React, { useState } from 'react';
import { Loader2, UploadCloud } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

const COPY = {
  en: {
    button: 'Update Live Website',
    working: 'Saving... this can take a few minutes',
    hint: 'After training, press this to save the new prediction results in the database. The live website then uses them.',
    confirm: 'Send the new prediction results to the live website?',
    failed: 'Could not update the website. Please try again.',
    messages: {
      published: 'Done. The live website will use the new results in about a minute.',
      no_model: 'No trained model found. Press Retrain Model first.',
      busy: 'Please wait. Training or an update is still running.',
      no_table: 'The database is not ready. Run supabase_model_predictions.sql in the Supabase SQL Editor first.',
      no_database: 'Could not connect to Supabase. Check your internet and the Supabase settings.',
    },
  },
  bm: {
    button: 'Kemas Kini Laman Web',
    working: 'Menyimpan... mungkin ambil beberapa minit',
    hint: 'Selepas latihan, tekan butang ini untuk menyimpan hasil ramalan baharu dalam pangkalan data. Laman web sebenar akan terus menggunakannya.',
    confirm: 'Hantar hasil ramalan baharu ke laman web sebenar?',
    failed: 'Laman web tidak dapat dikemas kini. Sila cuba lagi.',
    messages: {
      published: 'Siap. Laman web sebenar akan menggunakan hasil baharu dalam kira-kira seminit.',
      no_model: 'Tiada model terlatih. Tekan Latih Semula Model dahulu.',
      busy: 'Sila tunggu. Latihan atau kemas kini masih berjalan.',
      no_table: 'Pangkalan data belum sedia. Jalankan supabase_model_predictions.sql di Supabase SQL Editor dahulu.',
      no_database: 'Tidak dapat menyambung ke Supabase. Semak internet dan tetapan Supabase.',
    },
  },
} as const;

interface PublishModelButtonProps {
  lang: 'en' | 'bm';
  token: string;
  /** True while the model is training. */
  disabled: boolean;
}

export default function PublishModelButton({ lang, token, disabled }: PublishModelButtonProps) {
  const c = COPY[lang];
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const publish = async () => {
    if (!window.confirm(c.confirm)) return;
    setWorking(true);
    setResult(null);
    try {
      const res = await apiFetch('/api/admin/model/publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      const text = c.messages[data.code as keyof typeof c.messages]
        ?? (lang === 'bm' ? data.error_bm : undefined) ?? data.error ?? c.failed;
      setResult({ ok: res.ok, text });
    } catch {
      setResult({ ok: false, text: c.failed });
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        id="btn-publish-model"
        onClick={publish}
        disabled={disabled || working}
        className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-xl text-xs font-bold transition shadow-lg cursor-pointer disabled:opacity-50"
      >
        {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
        {working ? c.working : c.button}
      </button>
      <p className="text-[11px] text-slate-300 max-w-sm leading-relaxed">{c.hint}</p>
      <p role="status" className={`text-xs font-semibold max-w-sm ${result?.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
        {result?.text}
      </p>
    </div>
  );
}

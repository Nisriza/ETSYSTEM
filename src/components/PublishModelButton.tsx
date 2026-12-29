import React, { useState } from 'react';
import { Loader2, UploadCloud } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

const COPY = {
  en: {
    button: 'Update Live Website',
    working: 'Sending to GitHub...',
    hint: 'After training, press this to send the new results to GitHub. The live website then updates by itself.',
    confirm: 'Send the new prediction results to the live website?',
    failed: 'Could not update the website. Please try again.',
    messages: {
      published: 'Sent to GitHub. The live website will use the new results in a few minutes.',
      up_to_date: 'The live website already has the latest results.',
      no_model: 'No trained model found. Press Retrain Model first.',
      busy: 'Please wait. Training or an update is still running.',
      not_main: 'This folder is not on the "main" branch. Switch to main first.',
      other_changes: 'There are other code changes not yet on GitHub. Push those first, then try again.',
      behind: 'GitHub has newer changes. Run "git pull" first, then try again.',
      no_connection: 'Could not connect to GitHub. Check your internet and GitHub login.',
      push_failed: 'GitHub did not accept the update. Check your GitHub login, then press the button again.',
    },
  },
  bm: {
    button: 'Kemas Kini Laman Web',
    working: 'Menghantar ke GitHub...',
    hint: 'Selepas latihan, tekan butang ini untuk menghantar hasil baharu ke GitHub. Laman web sebenar akan dikemas kini sendiri.',
    confirm: 'Hantar hasil ramalan baharu ke laman web sebenar?',
    failed: 'Laman web tidak dapat dikemas kini. Sila cuba lagi.',
    messages: {
      published: 'Berjaya dihantar ke GitHub. Laman web sebenar akan menggunakan hasil baharu dalam beberapa minit.',
      up_to_date: 'Laman web sebenar sudah menggunakan hasil terkini.',
      no_model: 'Tiada model terlatih. Tekan Latih Semula Model dahulu.',
      busy: 'Sila tunggu. Latihan atau kemas kini masih berjalan.',
      not_main: 'Folder ini bukan pada cawangan "main". Tukar ke main dahulu.',
      other_changes: 'Ada perubahan kod lain yang belum dihantar ke GitHub. Push perubahan itu dahulu, kemudian cuba lagi.',
      behind: 'GitHub mempunyai perubahan yang lebih baharu. Jalankan "git pull" dahulu, kemudian cuba lagi.',
      no_connection: 'Tidak dapat menyambung ke GitHub. Semak internet dan log masuk GitHub anda.',
      push_failed: 'GitHub tidak menerima kemas kini. Semak log masuk GitHub, kemudian tekan butang sekali lagi.',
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

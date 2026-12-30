import React, { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';

const COPY = {
  en: {
    button: 'Reset password',
    title: (name: string) => `Reset the password of ${name}?`,
    body: 'The system makes a new temporary password. The old password stops working and this person is logged out everywhere.',
    confirm: 'Reset password',
    cancel: 'Cancel',
    doneTitle: 'New temporary password',
    doneBody: (name: string) => `Give this to ${name} in private. It is shown only once. Ask them to change it after logging in.`,
    copy: 'Copy',
    copied: 'Copied',
    close: 'Close',
    failed: 'Could not reset the password. Please try again.',
  },
  bm: {
    button: 'Set semula kata laluan',
    title: (name: string) => `Set semula kata laluan ${name}?`,
    body: 'Sistem akan buat kata laluan sementara. Kata laluan lama tidak boleh digunakan lagi dan orang ini akan dilog keluar di semua peranti.',
    confirm: 'Set semula',
    cancel: 'Batal',
    doneTitle: 'Kata laluan sementara baharu',
    doneBody: (name: string) => `Beri kepada ${name} secara peribadi. Ia ditunjukkan sekali sahaja. Minta dia tukar selepas log masuk.`,
    copy: 'Salin',
    copied: 'Disalin',
    close: 'Tutup',
    failed: 'Gagal menetapkan semula kata laluan. Sila cuba lagi.',
  },
} as const;

interface ResetPasswordButtonProps {
  lang: 'en' | 'bm';
  token: string;
  userId: number;
  username: string;
}

export default function ResetPasswordButton({ lang, token, userId, username }: ResetPasswordButtonProps) {
  const c = COPY[lang];
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [password, setPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const show = () => {
    setPassword('');
    setCopied(false);
    setError('');
    setOpen(true);
  };

  const reset = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/reset-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setPassword(data.password);
      else setError((lang === 'bm' && data.error_bm) || data.error || c.failed);
    } catch {
      setError(c.failed);
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      /* The password can still be selected by hand. */
    }
  };

  const grey = 'flex-1 cursor-pointer rounded-xl bg-slate-100 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-50';
  const blue = 'flex-1 cursor-pointer rounded-xl bg-[#3162a6] py-2.5 text-xs font-bold text-white transition hover:bg-[#27508a] disabled:opacity-50';

  return (
    <>
      <button
        id={`btn-reset-password-${userId}`}
        type="button"
        onClick={show}
        title={c.button}
        aria-label={`${c.button}: ${username}`}
        className="p-1 rounded text-slate-400 transition cursor-pointer hover:bg-slate-100 hover:text-[#3162a6]"
      >
        <KeyRound className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 text-left whitespace-normal" id="reset-password-modal">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="font-display text-base font-extrabold text-[#111827]">{password ? c.doneTitle : c.title(username)}</h3>
            <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">{password ? c.doneBody(username) : c.body}</p>
            {password && (
              <p id="temporary-password" className="mt-4 select-all rounded-xl border border-slate-200 bg-slate-50 p-3 text-center font-mono text-lg font-bold text-slate-900">
                {password}
              </p>
            )}
            {error && <p role="alert" className="mt-3 text-xs font-semibold text-red-700">{error}</p>}
            <div className="mt-5 flex gap-2">
              {password ? (
                <>
                  <button type="button" onClick={copy} className={blue}>{copied ? c.copied : c.copy}</button>
                  <button type="button" onClick={() => setOpen(false)} className={grey}>{c.close}</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={reset} disabled={saving} className={blue}>
                    {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : c.confirm}
                  </button>
                  <button type="button" onClick={() => setOpen(false)} disabled={saving} className={grey}>{c.cancel}</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

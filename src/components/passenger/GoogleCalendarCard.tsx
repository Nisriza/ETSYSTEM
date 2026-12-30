import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { holidayYear } from '../../lib/holidayYear.ts';
import { apiFetch } from '../../lib/api.ts';

interface GoogleCalendarStatus {
  configured: boolean;
  source: string;
  calendarId: string;
  holidayCount: number;
  year: number;
}

interface GoogleCalendarCardProps {
  token: string;
  lang: 'en' | 'bm';
}

const COPY = {
  en: {
    title: 'Google Calendar holidays',
    subtitle:
      'Malaysian public holidays are synced from Google’s public holiday calendar into the prediction model.',
    statusLoading: 'Checking the holiday sync…',
    configured: 'Connected to Google Calendar',
    notConfigured: 'Calendar key not set on the server',
    synced: (n: number, year: number) =>
      `${n} public holiday${n === 1 ? '' : 's'} synced for ${year}`,
    sync: 'Sync holidays now',
    syncing: 'Syncing…',
    readOnlyNote:
      'Read-only: holidays are imported from Google Calendar. Nothing is ever added to your personal calendar, and no Google permissions are requested.',
    missingKey:
      'Add GOOGLE_CALENDAR_API_KEY on the server so the app can read Google’s public Malaysian holiday calendar.',
    error: 'Could not sync holidays from Google Calendar. Please try again.',
    success: (created: number, skipped: number) =>
      `Imported ${created} new holiday${created === 1 ? '' : 's'}${
        skipped ? `, ${skipped} already present` : ''
      }.`,
    fallbackTitle: 'Fallback: subscribe to the holiday feed',
    fallbackBody:
      'Add this URL in Google Calendar → Other calendars → From URL to see the same holidays in your own calendar.',
    copy: 'Copy URL',
    copied: 'Copied',
    openFeed: 'Open feed',
    calendarId: 'Calendar',
  },
  bm: {
    title: 'Cuti Google Calendar',
    subtitle:
      'Cuti umum Malaysia disegerakkan daripada kalendar cuti awam Google ke dalam model ramalan.',
    statusLoading: 'Menyemak penyegerakan cuti…',
    configured: 'Disambungkan ke Google Calendar',
    notConfigured: 'Kunci kalendar belum ditetapkan pada pelayan',
    synced: (n: number, year: number) =>
      `${n} cuti umum disegerakkan untuk ${year}`,
    sync: 'Segerakkan cuti sekarang',
    syncing: 'Menyegerakkan…',
    readOnlyNote:
      'Baca sahaja: cuti diimport daripada Google Calendar. Tiada apa-apa ditambah ke kalendar peribadi anda, dan tiada kebenaran Google diminta.',
    missingKey:
      'Tetapkan GOOGLE_CALENDAR_API_KEY pada pelayan supaya aplikasi boleh membaca kalendar cuti awam Malaysia Google.',
    error: 'Gagal menyegerakkan cuti daripada Google Calendar. Sila cuba lagi.',
    success: (created: number, skipped: number) =>
      `Mengimport ${created} cuti baharu${skipped ? `, ${skipped} sudah ada` : ''}.`,
    fallbackTitle: 'Pilihan lain: langgan suapan cuti',
    fallbackBody:
      'Tambah URL ini dalam Google Calendar → Kalendar lain → Daripada URL untuk melihat cuti yang sama dalam kalendar anda.',
    copy: 'Salin URL',
    copied: 'Disalin',
    openFeed: 'Buka suapan',
    calendarId: 'Kalendar',
  },
} as const;

export default function GoogleCalendarCard({ token, lang }: GoogleCalendarCardProps) {
  const c = COPY[lang];
  const [status, setStatus] = useState<GoogleCalendarStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const feedUrl =
    typeof window === 'undefined' ? '/api/holidays.ics' : `${window.location.origin}/api/holidays.ics`;

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/calendar/google/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setStatus(data as GoogleCalendarStatus);
    } catch {
      /* the card keeps showing the fallback feed */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const syncNow = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/calendar/google/sync-holidays', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ year: status?.year || holidayYear() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || c.error);
      setNotice(c.success(Number(data.created) || 0, Number(data.skipped) || 0));
      await loadStatus();
    } catch (err: any) {
      setError(err?.message || c.error);
    } finally {
      setSyncing(false);
    }
  };

  const copyFeed = async () => {
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard may be blocked */
    }
  };

  return (
    <div className="rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm" id="google-calendar-card">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
          <CalendarCheck className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-800">{c.title}</h4>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{c.subtitle}</p>
        </div>
      </div>

      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {c.statusLoading}
        </p>
      ) : (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                status?.configured
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {status?.configured ? (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              )}
              {status?.configured ? c.configured : c.notConfigured}
            </span>
            {status?.configured && (
              <span className="text-[10px] font-semibold text-slate-400">
                {c.synced(status.holidayCount, status.year)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={syncNow}
            disabled={syncing || !status?.configured}
            className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1.5 text-[10.5px] font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {syncing ? c.syncing : c.sync}
          </button>

          <p className="mt-2 text-[9.5px] leading-relaxed text-slate-400">{c.readOnlyNote}</p>

          {status && !status.configured && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-700">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              {c.missingKey}
            </p>
          )}
        </div>
      )}

      {error && (
        <p className="mt-2 flex items-start gap-1.5 text-[10.5px] font-semibold text-red-600">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-2 flex items-start gap-1.5 text-[10.5px] font-semibold text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {notice}
        </p>
      )}

      <div className="mt-4 border-t border-slate-100 pt-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{c.fallbackTitle}</p>
        <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">{c.fallbackBody}</p>
        <div className="mt-2 flex items-stretch gap-1.5">
          <input
            readOnly
            value={feedUrl}
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[9.5px] text-slate-500"
          />
          <button
            type="button"
            onClick={copyFeed}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[9.5px] font-bold text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
          >
            <Copy className="h-3 w-3" aria-hidden="true" />
            {copied ? c.copied : c.copy}
          </button>
          <a
            href="/api/holidays.ics"
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[9.5px] font-bold text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
          >
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            {c.openFeed}
          </a>
        </div>
      </div>
    </div>
  );
}

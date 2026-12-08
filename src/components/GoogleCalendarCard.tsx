import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
  Unplug,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { connectGoogleCalendar } from '../lib/supabaseClient.ts';
import type { Holiday } from '../types.ts';

interface GoogleCalendarStatus {
  connected: boolean;
  googleEmail: string | null;
  calendarId: string;
  eventsAdded: number;
  serverConfigured: boolean;
}

interface GoogleCalendarCardProps {
  token: string;
  holidays: Holiday[];
  lang: 'en' | 'bm';
}

const COPY = {
  en: {
    title: 'Google Calendar',
    subtitle: 'Add Malaysian public holidays to your own Google Calendar.',
    statusLoading: 'Checking your calendar connection…',
    notConnected: 'Not connected',
    connectedAs: (email: string | null) => (email ? `Connected as ${email}` : 'Connected'),
    connect: 'Connect Google Calendar',
    connecting: 'Opening Google…',
    sync: 'Add upcoming holidays',
    syncing: 'Adding…',
    disconnect: 'Disconnect',
    add: 'Add',
    added: 'Added',
    remove: 'Remove',
    eventsAdded: (n: number) => `${n} holiday event${n === 1 ? '' : 's'} added`,
    serverMissing:
      'Calendar write-back needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server. You can still subscribe to the ICS feed below.',
    scopeNote:
      'Only the calendar.events permission is requested. ETS Rider Predict cannot read your other calendar events.',
    fallbackTitle: 'Fallback: subscribe to the holiday feed',
    fallbackBody:
      'If you prefer not to connect Google, add this URL in Google Calendar → Other calendars → From URL.',
    copy: 'Copy URL',
    copied: 'Copied',
    openFeed: 'Open feed',
    error: 'Could not update Google Calendar. Please try again.',
    noUpcoming: 'No upcoming holidays to add right now.',
    successSync: (created: number, already: number) =>
      `Added ${created} event${created === 1 ? '' : 's'}${already ? `, ${already} already present` : ''}.`,
  },
  bm: {
    title: 'Google Calendar',
    subtitle: 'Tambah cuti umum Malaysia ke Google Calendar anda sendiri.',
    statusLoading: 'Menyemak sambungan kalendar anda…',
    notConnected: 'Belum disambungkan',
    connectedAs: (email: string | null) => (email ? `Disambungkan sebagai ${email}` : 'Disambungkan'),
    connect: 'Sambung Google Calendar',
    connecting: 'Membuka Google…',
    sync: 'Tambah cuti akan datang',
    syncing: 'Menambah…',
    disconnect: 'Putuskan sambungan',
    add: 'Tambah',
    added: 'Ditambah',
    remove: 'Buang',
    eventsAdded: (n: number) => `${n} acara cuti ditambah`,
    serverMissing:
      'Penulisan kalendar memerlukan GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET pada pelayan. Anda masih boleh melanggan suapan ICS di bawah.',
    scopeNote:
      'Hanya kebenaran calendar.events diminta. ETS Rider Predict tidak boleh membaca acara kalendar anda yang lain.',
    fallbackTitle: 'Pilihan lain: langgan suapan cuti',
    fallbackBody:
      'Jika anda tidak mahu menyambungkan Google, tambah URL ini dalam Google Calendar → Kalendar lain → Daripada URL.',
    copy: 'Salin URL',
    copied: 'Disalin',
    openFeed: 'Buka suapan',
    error: 'Gagal mengemas kini Google Calendar. Sila cuba lagi.',
    noUpcoming: 'Tiada cuti akan datang untuk ditambah sekarang.',
    successSync: (created: number, already: number) =>
      `${created} acara ditambah${already ? `, ${already} sudah ada` : ''}.`,
  },
} as const;

export default function GoogleCalendarCard({ token, holidays, lang }: GoogleCalendarCardProps) {
  const c = COPY[lang];
  const [status, setStatus] = useState<GoogleCalendarStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | 'sync' | 'disconnect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);

  const feedUrl =
    typeof window === 'undefined' ? '/api/holidays.ics' : `${window.location.origin}/api/holidays.ics`;

  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return holidays.filter((holiday) => holiday.date >= today).slice(0, 15);
  }, [holidays]);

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

  const startConnect = async () => {
    setError(null);
    setBusyId('sync');
    const result = await connectGoogleCalendar(lang === 'bm' ? '/bm' : '/');
    if (!result.ok) {
      setBusyId(null);
      setError(result.error || c.error);
    }
  };

  const addOne = async (holiday: Holiday) => {
    setBusyId(holiday.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/calendar/google/holidays/${holiday.id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || c.error);
      setAdded((prev) => new Set(prev).add(holiday.id));
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              eventsAdded:
                data.status === 'created' ? prev.eventsAdded + 1 : prev.eventsAdded,
            }
          : prev
      );
    } catch (err: any) {
      setError(err?.message || c.error);
    } finally {
      setBusyId(null);
    }
  };

  const removeOne = async (holiday: Holiday) => {
    setBusyId(holiday.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/calendar/google/holidays/${holiday.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || c.error);
      setAdded((prev) => {
        const next = new Set(prev);
        next.delete(holiday.id);
        return next;
      });
    } catch (err: any) {
      setError(err?.message || c.error);
    } finally {
      setBusyId(null);
    }
  };

  const syncAll = async () => {
    setBusyId('sync');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/calendar/google/sync-holidays', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || c.error);
      setNotice(c.successSync(Number(data.created) || 0, Number(data.already) || 0));
      setStatus((prev) => (prev ? { ...prev, eventsAdded: prev.eventsAdded + (Number(data.created) || 0) } : prev));
      setAdded(new Set(upcoming.map((holiday) => holiday.id)));
    } catch (err: any) {
      setError(err?.message || c.error);
    } finally {
      setBusyId(null);
    }
  };

  const disconnect = async () => {
    setBusyId('disconnect');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/calendar/google/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || c.error);
      }
      setStatus({
        connected: false,
        googleEmail: null,
        calendarId: 'primary',
        eventsAdded: 0,
        serverConfigured: status?.serverConfigured ?? true,
      });
      setAdded(new Set());
    } catch (err: any) {
      setError(err?.message || c.error);
    } finally {
      setBusyId(null);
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
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-800">{c.title}</h4>
          <p className="mt-0.5 text-[11px] text-slate-500">{c.subtitle}</p>
        </div>
      </div>

      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {c.statusLoading}
        </p>
      ) : status?.connected ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {c.connectedAs(status.googleEmail)}
            </span>
            <span className="text-[10px] font-semibold text-slate-400">{c.eventsAdded(status.eventsAdded)}</span>
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={syncAll}
              disabled={busyId !== null}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1.5 text-[10.5px] font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {busyId === 'sync' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {busyId === 'sync' ? c.syncing : c.sync}
            </button>
            <button
              type="button"
              onClick={disconnect}
              disabled={busyId !== null}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-[10.5px] font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-60"
            >
              {busyId === 'disconnect' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {c.disconnect}
            </button>
          </div>

          <p className="mt-2 text-[9.5px] leading-relaxed text-slate-400">{c.scopeNote}</p>

          {upcoming.length === 0 ? (
            <p className="mt-3 text-[10.5px] italic text-slate-400">{c.noUpcoming}</p>
          ) : (
            <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {upcoming.map((holiday) => {
                const isAdded = added.has(holiday.id);
                const isBusy = busyId === holiday.id;
                return (
                  <li
                    key={holiday.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-slate-700">{holiday.name}</p>
                      <p className="font-mono text-[9.5px] text-slate-400">{holiday.date}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => (isAdded ? removeOne(holiday) : addOne(holiday))}
                      disabled={busyId !== null}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[9.5px] font-bold transition disabled:opacity-60 ${
                        isAdded
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-red-50 hover:text-red-600'
                          : 'bg-white text-indigo-600 ring-1 ring-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : isAdded ? (
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <CalendarPlus className="h-3 w-3" aria-hidden="true" />
                      )}
                      {isAdded ? c.remove : c.add}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            onClick={startConnect}
            disabled={busyId !== null}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {busyId === 'sync' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {busyId === 'sync' ? c.connecting : c.connect}
          </button>
          <p className="mt-2 text-[9.5px] leading-relaxed text-slate-400">{c.scopeNote}</p>
          {status && !status.serverConfigured && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-700">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              {c.serverMissing}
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

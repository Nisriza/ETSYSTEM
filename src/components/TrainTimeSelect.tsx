import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';

interface TrainOption {
  value: string;
  exact: boolean;
  arrival?: string;
  nextDay?: boolean;
  service?: string;
}

interface RouteTimes {
  options: TrainOption[];
  nearby: { origin: string; destination: string } | null;
}

interface TrainTimeSelectProps {
  origin: string;
  destination: string;
  value: string;
  /** Receives '' while loading and when the route has no trains to choose. */
  onChange: (time: string) => void;
  lang: 'en' | 'bm';
  id?: string;
  disabled?: boolean;
  className?: string;
  /** Hides the helper text (used by the compact landing page form). */
  compact?: boolean;
}

const COPY = {
  en: {
    loading: 'Loading train times...',
    pickRoute: 'Choose your stations first',
    none: 'No train times found',
    failed: 'Could not load train times',
    retry: 'Try again',
    arrives: 'arrives',
    nextDay: 'next day',
    around: 'Around',
    exactNote: 'Departure times from the KTMB timetable (from 1 June 2026).',
    hourNote: '"Around" times are the hours when trains usually ran in recent records. Check the exact minute with KTMB.',
  },
  bm: {
    loading: 'Memuatkan masa tren...',
    pickRoute: 'Pilih stesen anda dahulu',
    none: 'Tiada masa tren dijumpai',
    failed: 'Gagal memuatkan masa tren',
    retry: 'Cuba lagi',
    arrives: 'tiba',
    nextDay: 'hari berikutnya',
    around: 'Sekitar',
    exactNote: 'Masa bertolak daripada jadual KTMB (mulai 1 Jun 2026).',
    hourNote: 'Masa "Sekitar" ialah jam tren biasanya beroperasi dalam rekod terkini. Semak minit tepat dengan KTMB.',
  },
} as const;

export const NO_DATA_COPY = {
  en: {
    title: 'Not enough past data',
    body: "We don't have enough past data for this route yet, so we can't estimate the crowd.",
    nearby: 'You can try this nearby route instead:',
    ktmb: 'Please check the KTMB timetable for train times.',
    unavailable: 'The prediction service is not available right now. Please try again in a moment.',
    unavailableTitle: 'Prediction not available',
  },
  bm: {
    title: 'Data lepas tidak mencukupi',
    body: 'Kami belum ada data lepas yang mencukupi untuk laluan ini, jadi kami tidak dapat menganggar kesesakan.',
    nearby: 'Anda boleh cuba laluan berdekatan ini:',
    ktmb: 'Sila semak jadual KTMB untuk masa tren.',
    unavailable: 'Perkhidmatan ramalan tidak tersedia buat masa ini. Sila cuba sebentar lagi.',
    unavailableTitle: 'Ramalan tidak tersedia',
  },
} as const;

/** Shown instead of a made-up number when a prediction cannot be given. */
export function NoPredictionNotice({ reason, lang }: { reason?: string; lang: 'en' | 'bm' }) {
  const c = NO_DATA_COPY[lang];
  const unavailable = reason === 'unavailable';
  return (
    <div className="w-full" id="no-prediction-notice">
      <p className="text-sm font-bold text-amber-700">{unavailable ? c.unavailableTitle : c.title}</p>
      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
        {unavailable ? c.unavailable : `${c.body} ${c.ktmb}`}
      </p>
    </div>
  );
}

/** Lets passengers pick a real train instead of typing any time. */
export default function TrainTimeSelect({
  origin, destination, value, onChange, lang, id, disabled, className, compact,
}: TrainTimeSelectProps) {
  const c = COPY[lang];
  const [times, setTimes] = useState<RouteTimes | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ready = Boolean(origin && destination && origin !== destination);

  useEffect(() => {
    setTimes(null);
    setFailed(false);
    onChange('');
    if (!ready) return;
    let cancelled = false;
    const params = new URLSearchParams({ origin, destination });
    apiFetch(`/api/routes/times?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Train times returned ${res.status}`);
        const data: RouteTimes = await res.json();
        if (cancelled) return;
        setTimes(data);
        // Start on a morning train when there is one.
        const first = data.options.find((o) => o.value >= '08:00') ?? data.options[0];
        onChange(first?.value ?? '');
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
    // onChange is a state setter supplied inline by the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, destination, ready, attempt]);

  const options = times?.options ?? [];
  const label = (o: TrainOption) => {
    if (!o.exact) return `${c.around} ${o.value}`;
    const arrival = o.arrival ? ` → ${c.arrives} ${o.arrival}${o.nextDay ? ` (${c.nextDay})` : ''}` : '';
    return `${o.value}${arrival}${o.service ? ` · ${o.service}` : ''}`;
  };
  const placeholder = !ready ? c.pickRoute : failed ? c.failed : !times ? c.loading : c.none;
  const noData = NO_DATA_COPY[lang];

  return (
    <>
      <select
        id={id}
        disabled={disabled || options.length === 0}
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.length === 0
          ? <option value="">{placeholder}</option>
          : options.map((o) => <option key={o.value} value={o.value}>{label(o)}</option>)}
      </select>
      {!compact && options.length > 0 && (
        <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed" id="train-time-note">
          {[options.some((o) => o.exact) && c.exactNote, options.some((o) => !o.exact) && c.hourNote].filter(Boolean).join(' ')}
        </p>
      )}
      {!compact && failed && (
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-[11px] font-bold text-indigo-600 mt-1.5 cursor-pointer">
          {c.retry}
        </button>
      )}
      {!compact && times && options.length === 0 && (
        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-slate-700 leading-relaxed" id="no-data-notice">
          <p className="font-bold text-amber-800">{noData.title}</p>
          <p className="mt-1">{noData.body}</p>
          {times.nearby
            ? <p className="mt-1">{noData.nearby} <span className="font-bold">{times.nearby.origin} → {times.nearby.destination}</span></p>
            : <p className="mt-1">{noData.ktmb}</p>}
        </div>
      )}
    </>
  );
}

import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';

interface PopularRoute {
  origin: string;
  destination: string;
  busiestHour: number;
  busiestPassengers: number;
  fewestHour: number;
  fewestPassengers: number;
  busyDay: number;
  quietDay: number;
}

interface PopularRoutesData {
  /** First and last date of the real passenger data (YYYY-MM-DD). */
  from: string;
  to: string;
  routes: PopularRoute[];
}

/** "2026-09-01" -> "1 September 2026" */
const dateLabel = (iso: string, lang: 'en' | 'bm') =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(lang === 'bm' ? 'ms-MY' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** 14 -> "2 pm" / "2 petang" */
function hourLabel(hour: number, lang: 'en' | 'bm'): string {
  const h = hour % 12 || 12;
  if (lang === 'en') return `${h} ${hour < 12 ? 'am' : 'pm'}`;
  const part = hour < 12 ? 'pagi' : hour < 13 ? 'tengah hari' : hour < 19 ? 'petang' : 'malam';
  return `${h} ${part}`;
}

const COPY = {
  en: {
    title: 'Popular routes',
    intro: 'Where most people travel.',
    source: (from: string, to: string) => `Based on real passengers from ${from} to ${to}, not predictions.`,
    empty: 'Popular routes are not available right now.',
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    busiest: 'Most people',
    fewest: 'Fewest people',
    at: (time: string, n: string) => `${time} (average ${n} a day)`,
    week: (busy: string, quiet: string) => `Busiest day: ${busy}. Quietest day: ${quiet}.`,
  },
  bm: {
    title: 'Laluan popular',
    intro: 'Laluan yang paling ramai penumpang.',
    source: (from: string, to: string) => `Berdasarkan penumpang sebenar dari ${from} hingga ${to}, bukan ramalan.`,
    empty: 'Laluan popular tidak tersedia buat masa ini.',
    days: ['Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu', 'Ahad'],
    busiest: 'Paling ramai',
    fewest: 'Paling kurang',
    at: (time: string, n: string) => `${time} (purata ${n} orang sehari)`,
    week: (busy: string, quiet: string) => `Hari paling sibuk: ${busy}. Hari paling lengang: ${quiet}.`,
  },
} as const;

export default function PopularRoutes({ lang }: { lang: 'en' | 'bm' }) {
  const c = COPY[lang];
  const [data, setData] = useState<PopularRoutesData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/routes/popular')
      .then((res) => res.json())
      .then((result) => {
        if (cancelled) return;
        if (result?.routes?.length) setData(result);
        else setFailed(true);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6" id="popular-routes-card">
      <h4 className="font-display font-semibold text-slate-800 text-sm">{c.title}</h4>
      <p className="text-xs text-slate-500 mt-0.5">{c.intro}</p>
      {data && <p className="text-xs text-slate-500 mt-0.5" id="popular-routes-source">{c.source(dateLabel(data.from, lang), dateLabel(data.to, lang))}</p>}
      {failed && <p className="text-xs text-slate-500 mt-3">{c.empty}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {(data?.routes ?? []).map((r) => {
          const busiest = hourLabel(r.busiestHour, lang);
          return (
            <li key={`${r.origin}-${r.destination}`} className="py-3 text-xs text-slate-600 leading-relaxed">
              <p className="text-sm font-bold text-slate-800">{r.origin} → {r.destination}</p>
              <p className="mt-1.5"><span className="font-bold text-red-700">{c.busiest}:</span> {c.at(busiest, r.busiestPassengers.toLocaleString('en-MY'))}</p>
              {r.fewestHour !== r.busiestHour && (
                <p><span className="font-bold text-emerald-700">{c.fewest}:</span> {c.at(hourLabel(r.fewestHour, lang), r.fewestPassengers.toLocaleString('en-MY'))}</p>
              )}
              <p>{c.week(c.days[r.busyDay], c.days[r.quietDay])}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

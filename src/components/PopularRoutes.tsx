import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';

interface PopularRoute {
  origin: string;
  destination: string;
  perDay: number;
  busiestHour: number;
  busiestPassengers: number;
  fewestHour: number;
  fewestPassengers: number;
  busyDay: number;
  quietDay: number;
}

/** 14 -> "2 pm" / "2 petang" */
function hourLabel(hour: number, lang: 'en' | 'bm'): string {
  const h = hour % 12 || 12;
  if (lang === 'en') return `${h} ${hour < 12 ? 'am' : 'pm'}`;
  const part = hour < 12 ? 'pagi' : hour < 13 ? 'tengah hari' : hour < 19 ? 'petang' : 'malam';
  return `${h} ${part}`;
}

/** 1003 -> "1,000": a rounded number is easier to read and more honest. */
function roughly(n: number): string {
  const step = n >= 100 ? 10 : 1;
  return (Math.round(n / step) * step).toLocaleString('en-MY');
}

const COPY = {
  en: {
    title: 'Popular routes',
    intro: 'Where most people travel, based on recent records.',
    empty: 'Popular routes are not available right now.',
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    perDay: (n: string) => `About ${n} people take this route every day.`,
    busiest: 'Most people',
    fewest: 'Fewest people',
    at: (time: string, n: string) => `around ${time} (about ${n})`,
    week: (busy: string, quiet: string) => `Busiest day: ${busy}. Quietest day: ${quiet}.`,
    tip: (time: string) => `Tip: book early if you want to travel around ${time}.`,
    note: 'These numbers count people on this route only. The same train also carries people going to other stations, so it may still feel full.',
  },
  bm: {
    title: 'Laluan popular',
    intro: 'Laluan yang paling ramai penumpang, berdasarkan rekod terkini.',
    empty: 'Laluan popular tidak tersedia buat masa ini.',
    days: ['Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu', 'Ahad'],
    perDay: (n: string) => `Kira-kira ${n} orang menggunakan laluan ini setiap hari.`,
    busiest: 'Paling ramai',
    fewest: 'Paling kurang',
    at: (time: string, n: string) => `sekitar ${time} (kira-kira ${n} orang)`,
    week: (busy: string, quiet: string) => `Hari paling sibuk: ${busy}. Hari paling lengang: ${quiet}.`,
    tip: (time: string) => `Tip: tempah awal jika mahu bertolak sekitar ${time}.`,
    note: 'Angka ini hanya mengira penumpang di laluan ini. Tren yang sama turut membawa penumpang ke stesen lain, jadi tren mungkin masih penuh.',
  },
} as const;

export default function PopularRoutes({ lang }: { lang: 'en' | 'bm' }) {
  const c = COPY[lang];
  const [routes, setRoutes] = useState<PopularRoute[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/routes/popular')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => { if (!cancelled) setRoutes(Array.isArray(data) ? data : []); })
      .catch(() => { if (!cancelled) setRoutes([]); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6" id="popular-routes-card">
      <h4 className="font-display font-semibold text-slate-800 text-sm">{c.title}</h4>
      <p className="text-xs text-slate-500 mt-0.5">{c.intro}</p>
      {routes && routes.length === 0 && <p className="text-xs text-slate-500 mt-3">{c.empty}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {(routes ?? []).map((r) => {
          const busiest = hourLabel(r.busiestHour, lang);
          return (
            <li key={`${r.origin}-${r.destination}`} className="py-3 text-xs text-slate-600 leading-relaxed">
              <p className="text-sm font-bold text-slate-800">{r.origin} → {r.destination}</p>
              <p className="mt-0.5">{c.perDay(roughly(r.perDay))}</p>
              <p className="mt-1.5"><span className="font-bold text-red-700">{c.busiest}:</span> {c.at(busiest, roughly(r.busiestPassengers))}</p>
              {r.fewestHour !== r.busiestHour && (
                <p><span className="font-bold text-emerald-700">{c.fewest}:</span> {c.at(hourLabel(r.fewestHour, lang), roughly(r.fewestPassengers))}</p>
              )}
              <p>{c.week(c.days[r.busyDay], c.days[r.quietDay])}</p>
              <p className="mt-1.5 font-semibold text-slate-700">{c.tip(busiest)}</p>
            </li>
          );
        })}
      </ul>
      {routes && routes.length > 0 && <p className="text-[11px] text-slate-500 border-t border-slate-100 pt-3">{c.note}</p>}
    </div>
  );
}

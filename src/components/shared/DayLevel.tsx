import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { malaysiaToday } from '../../lib/holidayYear.ts';
import { LEVEL_COLORS, type DemandLevel } from '../passenger/DemandInsight.tsx';

interface Forecast {
  /** How far the daily totals were off in the training test, in percent. */
  percentOff: number | null;
  days: { date: string; passengers: number; level: DemandLevel }[];
}

const COPY = {
  en: {
    locale: 'en-GB',
    title: 'How busy is a date?',
    intro: 'Choose a date to see how busy ETS is expected to be.',
    label: 'Date',
    levels: { Low: 'Low', Medium: 'Medium', High: 'High', 'Very High': 'Very High' },
    meaning: {
      Low: 'Quieter than most days.',
      Medium: 'A little quieter than a normal day.',
      High: 'A little busier than a normal day.',
      'Very High': 'One of the busiest days. Book early.',
    },
    about: (n: string) => `About ${n} passengers on all ETS trains that day.`,
    range: (from: string, to: string) => `Choose a date from ${from} to ${to}.`,
    note: 'This is for all trains on one day. For one route and time, use the planner.',
    accuracy: (n: number) => `In our tests the number was off by about ${n}%. Public holidays are not counted yet.`,
  },
  bm: {
    locale: 'ms-MY',
    title: 'Sesibuk mana tarikh ini?',
    intro: 'Pilih tarikh untuk lihat jangkaan kesibukan ETS.',
    label: 'Tarikh',
    levels: { Low: 'Rendah', Medium: 'Sederhana', High: 'Tinggi', 'Very High': 'Sangat Tinggi' },
    meaning: {
      Low: 'Lebih lengang daripada kebanyakan hari.',
      Medium: 'Lengang sedikit daripada hari biasa.',
      High: 'Sibuk sedikit daripada hari biasa.',
      'Very High': 'Antara hari paling sibuk. Tempah awal.',
    },
    about: (n: string) => `Kira-kira ${n} penumpang di semua tren ETS pada hari itu.`,
    range: (from: string, to: string) => `Pilih tarikh dari ${from} hingga ${to}.`,
    note: 'Ini untuk semua tren dalam satu hari. Untuk satu laluan dan masa, guna perancang.',
    accuracy: (n: number) => `Dalam ujian kami, nombor ini tersasar kira-kira ${n}%. Cuti umum belum diambil kira.`,
  },
} as const;

/** Pick a date, see the expected level of all ETS trains. Hidden when the model has no coming dates. */
export default function DayLevel({ lang }: { lang: 'en' | 'bm' }) {
  const c = COPY[lang];
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [date, setDate] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/forecast/days')
      .then((res) => res.json())
      .then((data: Forecast) => {
        const days = (data.days ?? []).filter((d) => d.date >= malaysiaToday());
        if (cancelled || !days.length) return;
        setForecast({ ...data, days });
        setDate(days[0].date);
      })
      .catch(() => { /* the card stays hidden */ });
    return () => { cancelled = true; };
  }, []);

  if (!forecast) return null;
  const show = (iso: string, weekday?: 'long') =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(c.locale, { weekday, day: 'numeric', month: 'long', year: 'numeric' });
  const first = forecast.days[0].date;
  const last = forecast.days[forecast.days.length - 1].date;
  const day = forecast.days.find((d) => d.date === date);
  const colors = day && LEVEL_COLORS[day.level];

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6" id="day-level-card">
      <h4 className="font-display font-semibold text-slate-800 text-sm">{c.title}</h4>
      <p className="text-xs text-slate-500 mt-0.5">{c.intro}</p>
      <label htmlFor="day-level-date" className="block text-xs font-semibold text-slate-700 mt-3 mb-1">{c.label}</label>
      <input
        id="day-level-date"
        type="date"
        value={date}
        min={first}
        max={last}
        onChange={(e) => setDate(e.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
      <div aria-live="polite">
        {day && colors ? (
          <div className={`mt-3 rounded-xl border p-4 ${colors.bg} ${colors.border}`} id="day-level-result">
            <p className="text-xs text-slate-600">{show(day.date, 'long')}</p>
            <p className={`text-xl font-extrabold ${colors.text}`}>{c.levels[day.level]}</p>
            <p className="text-xs text-slate-700 mt-1">{c.meaning[day.level]} {c.about((Math.round(day.passengers / 100) * 100).toLocaleString('en-MY'))}</p>
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-600">{c.range(show(first), show(last))}</p>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500 leading-relaxed">
        {c.note} {forecast.percentOff != null && c.accuracy(Math.round(forecast.percentOff))}
      </p>
    </div>
  );
}

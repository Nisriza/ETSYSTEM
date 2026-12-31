import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { malaysiaToday } from '../../lib/holidayYear.ts';
import { LEVEL_COLORS, type DemandLevel } from '../passenger/DemandInsight.tsx';

interface Forecast {
  /** How far the daily totals were off in the training test, in percent. */
  percentOff: number | null;
  /** False for a model made before holidays were added. */
  usesHolidays?: boolean;
  /** `holiday` is on the date itself or at most two days away. */
  days: { date: string; passengers: number; level: DemandLevel; holiday?: { date: string; name: string } | null }[];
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
    about: (n: string) => `Predicted: ${n} passengers on all ETS trains that day.`,
    range: (from: string, to: string) => `Choose a date from ${from} to ${to}.`,
    note: 'This is for all trains on one day. For one route and time, use the planner.',
    accuracy: (n: number) => `In our tests the number was off by about ${n}%.`,
    holidays: 'Malaysian public holidays are counted.',
    noHolidays: 'Public holidays are not counted yet.',
    busy: 'Very High dates near holidays',
    onHoliday: (name: string) => `Public holiday: ${name}`,
    nearHoliday: (name: string, day: string) => `Near a public holiday: ${name} (${day})`,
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
    about: (n: string) => `Ramalan: ${n} penumpang di semua tren ETS pada hari itu.`,
    range: (from: string, to: string) => `Pilih tarikh dari ${from} hingga ${to}.`,
    note: 'Ini untuk semua tren dalam satu hari. Untuk satu laluan dan masa, guna perancang.',
    accuracy: (n: number) => `Dalam ujian kami, nombor ini tersasar kira-kira ${n}%.`,
    holidays: 'Cuti umum Malaysia telah diambil kira.',
    noHolidays: 'Cuti umum belum diambil kira.',
    busy: 'Tarikh Sangat Tinggi berhampiran cuti',
    onHoliday: (name: string) => `Cuti umum: ${name}`,
    nearHoliday: (name: string, day: string) => `Berhampiran cuti umum: ${name} (${day})`,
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
  const short = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(c.locale, { day: 'numeric', month: 'short' });
  // Very High days next to each other become one line, named after the first holiday.
  const busy: { from: string; to: string; name: string }[] = [];
  forecast.days.forEach((d, i) => {
    if (d.level !== 'Very High' || !d.holiday) return;
    const last = busy[busy.length - 1];
    if (last && last.to === forecast.days[i - 1]?.date) last.to = d.date;
    else busy.push({ from: d.date, to: d.date, name: d.holiday.name });
  });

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
            <p className="text-xs text-slate-700 mt-1">{c.meaning[day.level]} {c.about(day.passengers.toLocaleString('en-MY'))}</p>
            {day.holiday && (
              <p className="text-xs font-semibold text-slate-700 mt-2" id="day-level-holiday">
                {day.holiday.date === day.date ? c.onHoliday(day.holiday.name) : c.nearHoliday(day.holiday.name, show(day.holiday.date))}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-600">{c.range(show(first), show(last))}</p>
        )}
      </div>
      {busy.length > 0 && (
        <div className="mt-4" id="day-level-busy">
          <p className="text-xs font-semibold text-slate-700">{c.busy}</p>
          <ul className="mt-1.5 space-y-1.5">
            {busy.map((b) => (
              <li key={b.from}>
                <button
                  type="button"
                  onClick={() => setDate(b.from)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-left text-xs hover:bg-red-100 cursor-pointer"
                >
                  <span className="font-semibold text-slate-800">{b.name}</span>
                  <span className="whitespace-nowrap font-bold text-red-700">{b.from === b.to ? short(b.from) : `${short(b.from)} – ${short(b.to)}`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500 leading-relaxed">
        {c.note} {forecast.percentOff != null && c.accuracy(forecast.percentOff)}{' '}
        {forecast.usesHolidays ? c.holidays : c.noHolidays}
      </p>
    </div>
  );
}

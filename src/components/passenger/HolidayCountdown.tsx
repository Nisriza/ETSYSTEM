import React from 'react';

/** Whole calendar days from today to a YYYY-MM-DD date, in the visitor's own time zone. */
function daysUntil(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86_400_000);
}

const COPY = {
  en: { today: 'Today', tomorrow: 'Tomorrow', unit: 'days left' },
  bm: { today: 'Hari ini', tomorrow: 'Esok', unit: 'hari lagi' },
} as const;

/** The most important fact on a holiday card: how long until the holiday. */
export default function HolidayCountdown({ date, lang }: { date: string; lang: 'en' | 'bm' }) {
  const c = COPY[lang];
  const days = daysUntil(date);
  const tone = days <= 7 ? 'text-red-600' : days <= 30 ? 'text-amber-600' : 'text-slate-700';
  return (
    <p className={`mt-3 font-display font-extrabold leading-none ${tone}`}>
      {days > 1
        ? <><span className="text-4xl">{days}</span> <span className="text-lg">{c.unit}</span></>
        : <span className="text-3xl">{days === 1 ? c.tomorrow : c.today}</span>}
    </p>
  );
}

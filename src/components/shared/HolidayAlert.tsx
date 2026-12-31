import React from 'react';
import { CalendarDays } from 'lucide-react';
import type { HolidayAlert as Alert } from '../../lib/holidayEffect.ts';

const COPY = {
  en: {
    locale: 'en-GB',
    on: (name: string) => `Public holiday: ${name}`,
    before: (name: string, day: string) => `Just before a public holiday: ${name} (${day})`,
    after: (name: string, day: string) => `Just after a public holiday: ${name} (${day})`,
    more: (n: number) => `Trains usually carry about ${n}% more people than on a normal day like this. Book early.`,
    fewer: (n: number) => `Trains usually carry about ${n}% fewer people than on a normal day like this.`,
    same: 'Trains are usually about as busy as on a normal day like this.',
    tentative: 'This holiday date may still change.',
  },
  bm: {
    locale: 'ms-MY',
    on: (name: string) => `Cuti umum: ${name}`,
    before: (name: string, day: string) => `Sebelum cuti umum: ${name} (${day})`,
    after: (name: string, day: string) => `Selepas cuti umum: ${name} (${day})`,
    more: (n: number) => `Tren biasanya membawa kira-kira ${n}% lebih ramai orang daripada hari biasa yang sama. Tempah awal.`,
    fewer: (n: number) => `Tren biasanya membawa kira-kira ${n}% kurang orang daripada hari biasa yang sama.`,
    same: 'Tren biasanya sesibuk hari biasa yang sama.',
    tentative: 'Tarikh cuti ini masih boleh berubah.',
  },
} as const;

/** Tells the user that the chosen date is on or near a public holiday. */
export default function HolidayAlert({ holiday, lang }: { holiday?: Alert | null; lang: 'en' | 'bm' }) {
  if (!holiday) return null;
  const c = COPY[lang];
  const day = new Date(`${holiday.date}T00:00:00`).toLocaleDateString(c.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const size = Math.abs(holiday.percent);
  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4" id="holiday-alert">
      <CalendarDays className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" />
      <div>
        <p className="text-sm font-bold text-amber-900">{holiday.when === 'on' ? c.on(holiday.name) : c[holiday.when](holiday.name, day)}</p>
        <p className="mt-0.5 text-xs text-amber-900">
          {size < 5 ? c.same : holiday.percent > 0 ? c.more(size) : c.fewer(size)}
          {holiday.tentative && ` ${c.tentative}`}
        </p>
      </div>
    </div>
  );
}

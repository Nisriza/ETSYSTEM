import React, { useState } from 'react';
import { ArrowRight, Clock, ExternalLink } from 'lucide-react';
import {
  ETS_TIMETABLE_EFFECTIVE,
  ETS_TIMETABLE_ROWS,
  KL_SENTRAL_NORTHBOUND,
  KL_SENTRAL_SOUTHBOUND,
  type EtsDeparture,
} from '../lib/etsTimetable.ts';

interface EtsTimetableProps {
  lang: 'en' | 'bm';
  /** Denser layout for the signed-in passenger dashboard. */
  compact?: boolean;
}

const COPY = {
  en: {
    title: 'How long is the train ride?',
    hours: 'h',
    perDay: (n: number) => `${n} trains a day`,
    firstLast: (first: string, last: string) => `First ${first} · Last ${last}`,
    boardTitle: 'Trains from KL Sentral',
    north: 'Going north',
    south: 'Going to Johor Bahru',
    arrives: 'arrives',
    nextDay: 'next day',
    showAll: (n: number) => `Show all ${n} trains`,
    showLess: 'Show fewer trains',
    note: `Times from KTMB, starting ${ETS_TIMETABLE_EFFECTIVE.en}. Please check with KTMB before you travel.`,
    cta: 'Check KTMB times',
  },
  bm: {
    title: 'Berapa lama perjalanan tren?',
    hours: 'jam',
    perDay: (n: number) => `${n} tren sehari`,
    firstLast: (first: string, last: string) => `Pertama ${first} · Terakhir ${last}`,
    boardTitle: 'Tren dari KL Sentral',
    north: 'Ke utara',
    south: 'Ke Johor Bahru',
    arrives: 'tiba',
    nextDay: 'hari esoknya',
    showAll: (n: number) => `Tunjuk semua ${n} tren`,
    showLess: 'Tunjuk lebih sedikit',
    note: `Masa daripada KTMB, mulai ${ETS_TIMETABLE_EFFECTIVE.bm}. Sila semak dengan KTMB sebelum bertolak.`,
    cta: 'Semak masa KTMB',
  },
} as const;

/** 155 -> "2 h 35 min" */
function rideTime(minutes: number, hours: string): string {
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} ${hours}${rest ? ` ${rest} min` : ''}`;
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function departureMinutes(d: EtsDeparture): number {
  return toMinutes(d.arrival) - toMinutes(d.time) + (d.nextDay ? 1440 : 0);
}

export default function EtsTimetable({ lang, compact = false }: EtsTimetableProps) {
  const c = COPY[lang];
  const [direction, setDirection] = useState<'north' | 'south'>('north');
  const [expanded, setExpanded] = useState(false);

  const departures = direction === 'north' ? KL_SENTRAL_NORTHBOUND : KL_SENTRAL_SOUTHBOUND;
  const visible = expanded ? departures : departures.slice(0, 6);

  return (
    <div id="ets-timetable" className={compact ? 'mt-5' : 'mt-10'}>
      <h2 className="font-display text-xl font-extrabold tracking-tight text-brand-950 md:text-2xl">{c.title}</h2>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ETS_TIMETABLE_ROWS.map((row) => (
          <div key={`${row.from}-${row.to}`} className="rounded-md border border-[#dbe4ee] bg-white p-4">
            <p className="text-[13px] font-bold text-[#334155]">{row.from} → {row.to}</p>
            <p className="mt-1.5 flex items-start gap-2 font-display text-lg font-extrabold leading-snug text-brand-800">
              <Clock className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
              {rideTime(row.minMinutes, c.hours)} – {rideTime(row.maxMinutes, c.hours)}
            </p>
            <p className="mt-1.5 text-[12px] text-[#5b6b7f]">{c.perDay(row.departures)}</p>
            <p className="text-[12px] text-[#5b6b7f]">{c.firstLast(row.first, row.last)}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-md border border-[#dbe4ee] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-extrabold text-brand-950">{c.boardTitle}</h3>
          <div className="flex flex-wrap gap-1.5">
            {(['north', 'south'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={direction === value}
                onClick={() => {
                  setDirection(value);
                  setExpanded(false);
                }}
                className={`cursor-pointer rounded-full border px-3 py-1 text-[11.5px] font-bold transition ${
                  direction === value
                    ? 'border-brand-900 bg-brand-900 text-white'
                    : 'border-[#dbe4ee] bg-white text-[#5b6b7f] hover:bg-brand-50'
                }`}
              >
                {c[value]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {visible.map((d) => (
            <div key={d.train} className="flex items-center gap-2.5 rounded-sm border border-[#e8eef5] bg-[#fbfdff] px-3 py-2">
              <span className="w-12 shrink-0 text-[14px] font-extrabold text-brand-900">{d.time}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-bold text-[#1e293b]">{d.destination}</p>
                <p className="text-[11.5px] text-[#5b6b7f]">
                  {c.arrives} {d.arrival}{d.nextDay ? ` (${c.nextDay})` : ''}
                </p>
              </div>
              <span className="shrink-0 text-[12px] font-bold text-brand-700">{rideTime(departureMinutes(d), c.hours)}</span>
            </div>
          ))}
        </div>

        {departures.length > 6 && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="mt-3 cursor-pointer text-[12px] font-extrabold text-brand-700 transition hover:text-brand-900"
          >
            {expanded ? c.showLess : c.showAll(departures.length)}
          </button>
        )}
      </div>

      <p className="mt-3 text-[11.5px] leading-relaxed text-[#5b6b7f]">
        {c.note}{' '}
        <a
          href="https://www.ktmb.com.my/TrainTime.html"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 font-bold text-brand-700 underline underline-offset-2 hover:text-brand-900"
        >
          {c.cta}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </p>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Clock, ExternalLink } from 'lucide-react';
import { ETS_TIMETABLE_EFFECTIVE, getRides, getRouteSummaries, type Direction } from '../lib/etsTimetable.ts';

interface EtsTimetableProps {
  lang: 'en' | 'bm';
  /** Denser layout for the signed-in passenger dashboard. */
  compact?: boolean;
  /** Station chosen on the map. */
  from: string;
  /** Destination chosen under the map, if any. */
  to?: string;
}

const COPY = {
  en: {
    title: (from: string) => `How long is the train ride from ${from}?`,
    hint: 'Tap another station on the map to change this.',
    hours: 'h',
    perDay: (n: number) => `${n} ${n === 1 ? 'train' : 'trains'} a day`,
    firstLast: (first: string, last: string) => `First ${first} · Last ${last}`,
    boardTitle: (from: string, to?: string) => (to ? `Trains from ${from} to ${to}` : `Trains from ${from}`),
    friSun: 'Fri–Sun only',
    north: 'Going north',
    south: 'Going south',
    arrives: 'arrives',
    nextDay: 'next day',
    showAll: (n: number) => `Show all ${n} trains`,
    showLess: 'Show fewer trains',
    note: `Times from KTMB, starting ${ETS_TIMETABLE_EFFECTIVE.en}. Please check with KTMB before you travel.`,
    cta: 'Check KTMB times',
  },
  bm: {
    title: (from: string) => `Berapa lama perjalanan tren dari ${from}?`,
    hint: 'Tekan stesen lain pada peta untuk menukarnya.',
    hours: 'jam',
    perDay: (n: number) => `${n} tren sehari`,
    firstLast: (first: string, last: string) => `Pertama ${first} · Terakhir ${last}`,
    boardTitle: (from: string, to?: string) => (to ? `Tren dari ${from} ke ${to}` : `Tren dari ${from}`),
    friSun: 'Jumaat–Ahad sahaja',
    north: 'Ke utara',
    south: 'Ke selatan',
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
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} ${hours}${rest ? ` ${rest} min` : ''}`;
}

export default function EtsTimetable({ lang, compact = false, from, to }: EtsTimetableProps) {
  const c = COPY[lang];
  const [chosenDirection, setDirection] = useState<Direction>('north');
  const [expanded, setExpanded] = useState(false);

  const rides = useMemo(() => getRides(from, to), [from, to]);
  const summaries = useMemo(() => getRouteSummaries(from, to), [from, to]);
  useEffect(() => setExpanded(false), [from, to]);

  // Stations at the end of the line have trains one way only.
  const directions = (['north', 'south'] as const).filter((d) => rides.some((r) => r.direction === d));
  const direction = directions.includes(chosenDirection) ? chosenDirection : directions[0];
  const departures = rides.filter((r) => r.direction === direction);
  const visible = expanded ? departures : departures.slice(0, 6);

  return (
    <div id="ets-timetable" className={`scroll-mt-28 ${compact ? 'mt-5' : 'mt-10'}`}>
      <h2 className="font-display text-xl font-extrabold tracking-tight text-brand-950 md:text-2xl">{c.title(from)}</h2>
      <p className="mt-1 text-[12.5px] text-[#5b6b7f]">{c.hint}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {summaries.map((row) => (
          <div key={row.to} className="rounded-md border border-[#dbe4ee] bg-white p-4">
            <p className="text-[13px] font-bold text-[#334155]">{from} → {row.to}</p>
            <p className="mt-1.5 flex items-start gap-2 font-display text-lg font-extrabold leading-snug text-brand-800">
              <Clock className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
              {rideTime(row.minMinutes, c.hours)}
              {row.maxMinutes > row.minMinutes && ` – ${rideTime(row.maxMinutes, c.hours)}`}
            </p>
            <p className="mt-1.5 text-[12px] text-[#5b6b7f]">{row.perDay ? c.perDay(row.perDay) : c.friSun}</p>
            <p className="text-[12px] text-[#5b6b7f]">{c.firstLast(row.first, row.last)}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-md border border-[#dbe4ee] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-extrabold text-brand-950">{c.boardTitle(from, to)}</h3>
          <div className="flex flex-wrap gap-1.5">
            {directions.length > 1 && directions.map((value) => (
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
                  {c.arrives} {d.arrival}{d.nextDay ? ` (${c.nextDay})` : ''}{d.friSunOnly ? ` · ${c.friSun}` : ''}
                </p>
              </div>
              <span className="shrink-0 text-[12px] font-bold text-brand-700">{rideTime(d.minutes, c.hours)}</span>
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

import React, { useState } from 'react';
import { ArrowRight, CalendarDays, Clock, ExternalLink, Info, Train } from 'lucide-react';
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
    eyebrow: 'Reference timetable',
    title: 'ETS services at a glance',
    body: 'A compact view of the daily ETS pattern on the west-coast corridor. Use it to judge how often trains run and how long the journey takes before you check exact seats with KTMB.',
    effective: (date: string) => `Effective ${date} · KTMB ETS timetable`,
    headers: ['Route', 'Direction', 'Per day', 'First', 'Last', 'Journey'],
    north: 'Northbound',
    south: 'Southbound',
    boardTitle: 'Departures from KL Sentral',
    boardNorth: 'Northbound · Ipoh, Butterworth and Padang Besar',
    boardSouth: 'Southbound · JB Sentral',
    departs: 'Departs',
    destination: 'Destination',
    arrives: 'Arrives',
    service: 'Service',
    nextDay: '+1 day',
    showAll: (n: number) => `Show all ${n} departures`,
    showLess: 'Show fewer departures',
    note: 'Summary transcribed from KTMB’s published ETS timetable. Schedules, train numbers and stopping patterns can change — confirm with KTMB before travelling. This page does not sell tickets.',
    cta: 'Open the KTMB timetable',
    trainLabel: (train: string) => `Train ${train}`,
  },
  bm: {
    eyebrow: 'Jadual rujukan',
    title: 'Perkhidmatan ETS secara ringkas',
    body: 'Pandangan ringkas corak harian ETS di koridor pantai barat. Gunakannya untuk menilai kekerapan tren dan tempoh perjalanan sebelum menyemak tempat duduk sebenar dengan KTMB.',
    effective: (date: string) => `Berkuat kuasa ${date} · Jadual ETS KTMB`,
    headers: ['Laluan', 'Arah', 'Sehari', 'Pertama', 'Terakhir', 'Perjalanan'],
    north: 'Ke utara',
    south: 'Ke selatan',
    boardTitle: 'Berlepas dari KL Sentral',
    boardNorth: 'Ke utara · Ipoh, Butterworth dan Padang Besar',
    boardSouth: 'Ke selatan · JB Sentral',
    departs: 'Berlepas',
    destination: 'Destinasi',
    arrives: 'Tiba',
    service: 'Perkhidmatan',
    nextDay: '+1 hari',
    showAll: (n: number) => `Tunjuk semua ${n} perlepasan`,
    showLess: 'Tunjuk lebih sedikit',
    note: 'Ringkasan disalin daripada jadual ETS terbitan KTMB. Jadual, nombor tren dan corak perhentian boleh berubah — sahkan dengan KTMB sebelum berlepas. Halaman ini tidak menjual tiket.',
    cta: 'Buka jadual KTMB',
    trainLabel: (train: string) => `Tren ${train}`,
  },
} as const;

const SERVICE_TONE: Record<string, string> = {
  Platinum: 'bg-brand-900 text-white',
  Gold: 'bg-gold-100 text-[#8a5a0a]',
  Express: 'bg-slate-100 text-slate-600',
};

function DepartureRow({ departure, c }: { departure: EtsDeparture; c: (typeof COPY)['en'] | (typeof COPY)['bm'] }) {
  return (
    <div className="flex items-center gap-2.5 rounded-sm border border-[#e8eef5] bg-[#fbfdff] px-2.5 py-1.5">
      <span className="w-11 shrink-0 font-mono text-[12px] font-bold text-brand-900">{departure.time}</span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11.5px] font-bold text-[#1e293b]">{departure.destination}</p>
        <p className="text-[9.5px] font-semibold text-[#94a3b8]">
          {c.trainLabel(departure.train)} · {c.arrives} {departure.arrival}
          {departure.nextDay ? ` (${c.nextDay})` : ''}
        </p>
      </div>
      <span
        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wide ${
          SERVICE_TONE[departure.service] ?? 'bg-slate-100 text-slate-600'
        }`}
      >
        {departure.service}
      </span>
    </div>
  );
}

export default function EtsTimetable({ lang, compact = false }: EtsTimetableProps) {
  const c = COPY[lang];
  const [direction, setDirection] = useState<'north' | 'south'>('north');
  const [expanded, setExpanded] = useState(false);

  const departures = direction === 'north' ? KL_SENTRAL_NORTHBOUND : KL_SENTRAL_SOUTHBOUND;
  const initialCount = compact ? 6 : 8;
  const visible = expanded ? departures : departures.slice(0, initialCount);

  return (
    <div id="ets-timetable" className={compact ? 'mt-5' : 'mt-10'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-brand-600">
            <span className="h-px w-6 bg-gold-400" aria-hidden="true" />
            {c.eyebrow}
          </p>
          <h2 className="mt-3 font-display text-xl font-extrabold tracking-tight text-brand-950 md:text-2xl">
            {c.title}
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dbe4ee] bg-white px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-[#5b6b7f]">
          <CalendarDays className="h-3 w-3" aria-hidden="true" />
          {c.effective(ETS_TIMETABLE_EFFECTIVE)}
        </span>
      </div>

      <p className="mt-2 max-w-3xl text-[12px] leading-relaxed text-[#5b6b7f]">{c.body}</p>

      <div className="mt-4 overflow-x-auto rounded-md border border-[#dbe4ee] bg-white">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <thead>
            <tr className="border-b border-[#dbe4ee] bg-brand-950 text-white">
              {c.headers.map((header) => (
                <th
                  key={header}
                  scope="col"
                  className="px-3 py-2.5 text-[9.5px] font-extrabold uppercase tracking-[0.12em]"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ETS_TIMETABLE_ROWS.map((row, index) => (
              <tr
                key={`${row.from}-${row.to}`}
                className={`border-b border-[#e8eef5] last:border-b-0 ${
                  index % 2 ? 'bg-[#fbfdff]' : 'bg-white'
                }`}
              >
                <td className="px-3 py-2 text-[11.5px] font-extrabold text-brand-900">
                  {row.from} <span className="font-medium text-[#94a3b8]">→</span> {row.to}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
                      row.direction === 'north'
                        ? 'bg-brand-50 text-brand-700'
                        : 'bg-gold-50 text-[#8a5a0a]'
                    }`}
                  >
                    {row.direction === 'north' ? c.north : c.south}
                  </span>
                </td>
                <td className="px-3 py-2 font-mono text-[11.5px] font-bold text-[#475569]">{row.departures}</td>
                <td className="px-3 py-2 font-mono text-[11.5px] font-semibold text-[#475569]">{row.first}</td>
                <td className="px-3 py-2 font-mono text-[11.5px] font-semibold text-[#475569]">{row.last}</td>
                <td className="px-3 py-2 text-[11px] font-semibold text-[#5b6b7f]">{row.duration}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-md border border-[#dbe4ee] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-display text-sm font-extrabold text-brand-950">
            <Train className="h-4 w-4 text-brand-600" aria-hidden="true" />
            {c.boardTitle}
          </h3>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={c.boardTitle}>
            <button
              type="button"
              role="tab"
              aria-selected={direction === 'north'}
              onClick={() => {
                setDirection('north');
                setExpanded(false);
              }}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-[9.5px] font-extrabold uppercase tracking-wide transition ${
                direction === 'north'
                  ? 'bg-brand-900 text-white'
                  : 'border border-[#dbe4ee] bg-white text-[#5b6b7f] hover:bg-brand-50'
              }`}
            >
              {c.north}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={direction === 'south'}
              onClick={() => {
                setDirection('south');
                setExpanded(false);
              }}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-[9.5px] font-extrabold uppercase tracking-wide transition ${
                direction === 'south'
                  ? 'bg-brand-900 text-white'
                  : 'border border-[#dbe4ee] bg-white text-[#5b6b7f] hover:bg-brand-50'
              }`}
            >
              {c.south}
            </button>
          </div>
        </div>

        <p className="mt-1 flex items-center gap-1.5 text-[10px] font-semibold text-[#94a3b8]">
          <Clock className="h-3 w-3" aria-hidden="true" />
          {direction === 'north' ? c.boardNorth : c.boardSouth}
        </p>

        <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {visible.map((departure) => (
            <React.Fragment key={`${departure.train}-${departure.time}`}>
              <DepartureRow departure={departure} c={c} />
            </React.Fragment>
          ))}
        </div>

        {departures.length > initialCount && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="mt-3 cursor-pointer text-[10.5px] font-extrabold text-brand-700 transition hover:text-brand-900"
          >
            {expanded ? c.showLess : c.showAll(departures.length)}
          </button>
        )}
      </div>

      <p className="mt-3 flex items-start gap-2 text-[10.5px] font-medium leading-relaxed text-[#7c8b9d]">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {c.note}{' '}
          <a
            href="https://www.ktmb.com.my/TrainTime.html"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 font-bold text-brand-700 underline decoration-brand-200 underline-offset-2 hover:text-brand-900"
          >
            {c.cta}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </span>
      </p>
    </div>
  );
}

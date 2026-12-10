import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, MapPin, Train } from 'lucide-react';
import {
  ETS_STATIONS,
  ETS_ONLY_CONNECTIONS,
  ETS_ONLY_SUMMARY,
  type EtsStation,
} from '../lib/etsNetwork.ts';

interface EtsNetworkMapProps {
  lang: 'en' | 'bm';
  /** Denser layout for the signed-in passenger dashboard. */
  compact?: boolean;
}

const COPY = {
  en: {
    etsOnly: 'ETS only',
    shared: 'Shared with Komuter / Intercity',
    hub: 'Interchange hub',
    selected: 'Selected station',
    directTo: 'Direct ETS destinations',
    showAll: (n: number) => `Show all ${n} direct destinations`,
    sharedNote:
      'This stop is also used by KTM Komuter or Intercity services, so it is not ETS-only.',
    hubNote:
      'A major stop on the corridor — a common place to change between ETS services and connecting rail or urban transport.',
    stopOf: (n: number, total: number) => `Stop ${n} of ${total}`,
    previous: 'Previous stop',
    next: 'Next stop',
    mapTitle: 'ETS line map',
    mapSubtitle: 'Padang Besar → JB Sentral · 44 stops',
    continues: 'continues',
    stops: (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`,
    corridorNote:
      'Schematic west-coast corridor · 44 ETS stops, including 5 ETS-only stations in Perak.',
    mapLabel: 'ETS line map with every station marked under its state',
  },
  bm: {
    etsOnly: 'ETS sahaja',
    shared: 'Dikongsi dengan Komuter / Intercity',
    hub: 'Hab pertukaran',
    selected: 'Stesen dipilih',
    directTo: 'Destinasi terus ETS',
    showAll: (n: number) => `Tunjuk semua ${n} destinasi terus`,
    sharedNote:
      'Perhentian ini juga digunakan oleh perkhidmatan KTM Komuter atau Intercity, jadi ia bukan ETS sahaja.',
    hubNote:
      'Perhentian utama di koridor — tempat biasa untuk bertukar antara perkhidmatan ETS dan pengangkutan rel atau bandar yang bersambung.',
    stopOf: (n: number, total: number) => `Perhentian ${n} daripada ${total}`,
    previous: 'Perhentian sebelum',
    next: 'Perhentian selepas',
    mapTitle: 'Peta laluan ETS',
    mapSubtitle: 'Padang Besar → JB Sentral · 44 perhentian',
    continues: 'bersambung',
    stops: (n: number) => `${n} perhentian`,
    corridorNote:
      'Koridor pantai barat skematik · 44 perhentian ETS, termasuk 5 stesen ETS sahaja di Perak.',
    mapLabel: 'Peta laluan ETS dengan setiap stesen ditanda mengikut negeri',
  },
} as const;

const STATE_LABELS: Record<string, { en: string; bm: string }> = {
  Perlis: { en: 'Perlis', bm: 'Perlis' },
  Kedah: { en: 'Kedah', bm: 'Kedah' },
  Penang: { en: 'Penang', bm: 'Pulau Pinang' },
  Perak: { en: 'Perak', bm: 'Perak' },
  Selangor: { en: 'Selangor', bm: 'Selangor' },
  'Kuala Lumpur': { en: 'Kuala Lumpur', bm: 'Kuala Lumpur' },
  'Negeri Sembilan': { en: 'Negeri Sembilan', bm: 'Negeri Sembilan' },
  Melaka: { en: 'Melaka', bm: 'Melaka' },
  Johor: { en: 'Johor', bm: 'Johor' },
};

function stateLabel(state: string, lang: 'en' | 'bm') {
  return STATE_LABELS[state]?.[lang] ?? state;
}

/** Two rows keep all 44 stops readable without a very long horizontal scroll. */
const ROW_SIZE = 22;
const SPACING = 48;
const PAD_LEFT = 40;
const PAD_RIGHT = 150;
const LINE_Y = 120;
const ROW_HEIGHT = 240;
const WIDTH = PAD_LEFT + (ROW_SIZE - 1) * SPACING + PAD_RIGHT;
const HEIGHT = LINE_Y + (Math.ceil(ETS_STATIONS.length / ROW_SIZE) - 1) * ROW_HEIGHT + 130;

interface MapBand {
  state: string;
  count: number;
  x: number;
  width: number;
  /** The same state appeared earlier in this row, after crossing a border. */
  cont: boolean;
}

interface MapRow {
  stations: EtsStation[];
  bands: MapBand[];
  y: number;
}

function stationX(indexInRow: number) {
  return PAD_LEFT + indexInRow * SPACING;
}

export default function EtsNetworkMap({ lang, compact = false }: EtsNetworkMapProps) {
  const c = COPY[lang];
  const [selectedName, setSelectedName] = useState('KL Sentral');

  const rows = useMemo<MapRow[]>(() => {
    const result: MapRow[] = [];
    for (let start = 0; start < ETS_STATIONS.length; start += ROW_SIZE) {
      const stations = ETS_STATIONS.slice(start, start + ROW_SIZE);
      const bands: MapBand[] = [];
      const seenStates = new Set<string>();
      stations.forEach((station, index) => {
        const last = bands[bands.length - 1];
        if (last && last.state === station.state) {
          last.count += 1;
          last.width += SPACING;
        } else {
          bands.push({
            state: station.state,
            count: 1,
            x: stationX(index) - SPACING / 2,
            width: SPACING,
            cont: seenStates.has(station.state),
          });
          seenStates.add(station.state);
        }
      });
      result.push({ stations, bands, y: LINE_Y + result.length * ROW_HEIGHT });
    }
    return result;
  }, []);

  const selected = ETS_STATIONS.find((station) => station.name === selectedName) ?? ETS_STATIONS[0];
  const selectedIndex = ETS_STATIONS.findIndex((station) => station.name === selected.name);
  const previous = selectedIndex > 0 ? ETS_STATIONS[selectedIndex - 1] : undefined;
  const next =
    selectedIndex >= 0 && selectedIndex < ETS_STATIONS.length - 1
      ? ETS_STATIONS[selectedIndex + 1]
      : undefined;
  const selectedConnections = ETS_ONLY_CONNECTIONS[selected.name] ?? [];

  return (
    <div id="ets-network-map" className={compact ? 'mt-5' : 'mt-10'}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10.5px] font-semibold text-[#5b6b7f]">
        <span className="flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-gold-600 bg-gold-300" />
          {c.etsOnly}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-brand-600" />
          {c.shared}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-4 w-4 rounded-full border-2 border-brand-900 bg-white" />
          {c.hub}
        </span>
      </div>

      <div className="mt-4 overflow-x-auto rounded-md border border-[#dbe4ee] bg-white">
        <div className="flex items-end justify-between gap-3 border-b border-[#e8eef5] px-4 py-2">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-brand-800">
            {c.mapTitle}
          </p>
          <p className="text-[9.5px] font-semibold text-[#94a3b8]">{c.mapSubtitle}</p>
        </div>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          width={WIDTH}
          height={HEIGHT}
          className="block"
          role="img"
          aria-label={c.mapLabel}
        >
          <defs>
            <linearGradient id="ets-line-map" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1d4b7a" />
              <stop offset="55%" stopColor="#2f6f9f" />
              <stop offset="100%" stopColor="#e0a92e" />
            </linearGradient>
          </defs>

          {rows.map((row, rowIndex) => {
            const lastIndex = row.stations.length - 1;
            return (
              <g key={`row-${rowIndex}`}>
                {/* State boundaries and rotated state labels above the line. */}
                {row.bands.map((band) => {
                  const cx = band.x + band.width / 2;
                  const label = `${stateLabel(band.state, lang).toUpperCase()}${
                    band.cont ? (lang === 'bm' ? ' (SAMB.)' : ' (CONT.)') : ''
                  } · ${band.count}`;
                  return (
                    <g key={`${rowIndex}-${band.state}-${band.x}`}>
                      <line
                        x1={band.x}
                        y1={row.y - 14}
                        x2={band.x}
                        y2={row.y + 16}
                        stroke="#dbe4ee"
                        strokeWidth="1"
                      />
                      <text
                        x={cx}
                        y={row.y - 14}
                        transform={`rotate(-90 ${cx} ${row.y - 14})`}
                        textAnchor="start"
                        fontSize="8.5"
                        fontWeight="800"
                        letterSpacing="0.06em"
                        fill="#64748b"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                {/* Line shadow + coloured line for this row. */}
                <line
                  x1={stationX(0)}
                  y1={row.y}
                  x2={stationX(lastIndex)}
                  y2={row.y}
                  stroke="#dbe4ee"
                  strokeWidth="12"
                  strokeLinecap="round"
                />
                <line
                  x1={stationX(0)}
                  y1={row.y}
                  x2={stationX(lastIndex)}
                  y2={row.y}
                  stroke="url(#ets-line-map)"
                  strokeWidth="5"
                  strokeLinecap="round"
                />

                {/* Continuation cue between rows. */}
                {rowIndex < rows.length - 1 && (
                  <g>
                    <text
                      x={stationX(lastIndex) + 46}
                      y={row.y - 4}
                      fontSize="9"
                      fontWeight="700"
                      fill="#94a3b8"
                    >
                      {c.continues}
                    </text>
                    <path
                      d={`M ${stationX(lastIndex) + 20} ${row.y} h 18 m -6 -5 l 6 5 l -6 5`}
                      fill="none"
                      stroke="#94a3b8"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}

                {row.stations.map((station, index) => {
                  const x = stationX(index);
                  const isSelected = station.name === selected.name;
                  const radius = station.hub ? 7.5 : station.etsOnly ? 5.5 : 4.5;
                  const fill = station.etsOnly ? '#f4d04a' : station.hub ? '#ffffff' : '#3162a6';
                  const stroke = station.hub ? '#0f1f38' : station.etsOnly ? '#a97c00' : '#ffffff';
                  return (
                    <g
                      key={station.name}
                      role="button"
                      tabIndex={0}
                      aria-label={`${station.name}, ${stateLabel(station.state, lang)}${
                        station.etsOnly ? `, ${c.etsOnly}` : ''
                      }`}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedName(station.name)}
                      onFocus={() => setSelectedName(station.name)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedName(station.name);
                        }
                      }}
                      className="cursor-pointer outline-none"
                    >
                      <title>{station.name}</title>
                      <circle cx={x} cy={row.y} r={16} fill="transparent" />
                      {isSelected && (
                        <circle
                          cx={x}
                          cy={row.y}
                          r={radius + 6}
                          fill="none"
                          stroke="#3162a6"
                          strokeWidth="2"
                          opacity="0.45"
                        />
                      )}
                      <circle
                        cx={x}
                        cy={row.y}
                        r={radius}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={station.hub ? 3 : 2}
                      />
                      <text
                        x={x}
                        y={row.y + 18}
                        transform={`rotate(-90 ${x} ${row.y + 18})`}
                        textAnchor="end"
                        fontSize="10"
                        fontWeight={station.hub || isSelected ? 800 : 600}
                        fill={isSelected ? '#0f1f38' : station.etsOnly ? '#7a5900' : '#475569'}
                        className="select-none"
                      >
                        {station.name}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="mt-2 text-[10px] font-medium text-[#7c8b9d]">{c.corridorNote}</p>

      {/* Selected-stop detail panel. */}
      <div className="mt-4 rounded-md border border-[#dbe4ee] bg-white p-4 shadow-[0_12px_28px_-22px_rgba(15,31,56,0.45)]">
        <div className="flex flex-wrap items-start gap-3">
          <span
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
              selected.etsOnly ? 'bg-gold-100 text-gold-700' : 'bg-brand-50 text-brand-700'
            }`}
          >
            <Train className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-[#94a3b8]">
              {c.selected}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-extrabold text-brand-950">{selected.name}</h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
                  selected.etsOnly ? 'bg-gold-100 text-[#8a5a0a]' : 'bg-brand-50 text-brand-700'
                }`}
              >
                {selected.etsOnly ? c.etsOnly : c.shared}
              </span>
              {selected.hub && (
                <span className="rounded-full bg-brand-900 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
                  {c.hub}
                </span>
              )}
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-semibold text-[#7c8b9d]">
              <span className="flex items-center gap-1">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                {stateLabel(selected.state, lang)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{c.stopOf(selected.order, ETS_STATIONS.length)}</span>
            </p>
          </div>
        </div>

        <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2">
          {previous ? (
            <button
              type="button"
              onClick={() => setSelectedName(previous.name)}
              className="flex cursor-pointer items-center gap-2 rounded-sm border border-[#e8eef5] bg-[#fbfdff] px-2.5 py-1.5 text-left transition hover:border-brand-200 hover:bg-brand-50"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[8.5px] font-bold uppercase tracking-wide text-[#94a3b8]">
                  {c.previous}
                </span>
                <span className="block truncate text-[11px] font-bold text-brand-900">{previous.name}</span>
              </span>
            </button>
          ) : (
            <span className="rounded-sm border border-dashed border-[#e8eef5] px-2.5 py-1.5 text-[10px] font-semibold text-[#94a3b8]">
              {lang === 'bm' ? 'Hujung utara koridor' : 'Northern end of the corridor'}
            </span>
          )}
          {next ? (
            <button
              type="button"
              onClick={() => setSelectedName(next.name)}
              className="flex cursor-pointer items-center justify-end gap-2 rounded-sm border border-[#e8eef5] bg-[#fbfdff] px-2.5 py-1.5 text-right transition hover:border-brand-200 hover:bg-brand-50"
            >
              <span className="min-w-0">
                <span className="block text-[8.5px] font-bold uppercase tracking-wide text-[#94a3b8]">
                  {c.next}
                </span>
                <span className="block truncate text-[11px] font-bold text-brand-900">{next.name}</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
            </button>
          ) : (
            <span className="rounded-sm border border-dashed border-[#e8eef5] px-2.5 py-1.5 text-right text-[10px] font-semibold text-[#94a3b8]">
              {lang === 'bm' ? 'Hujung selatan koridor' : 'Southern end of the corridor'}
            </span>
          )}
        </div>

        {selected.etsOnly ? (
          <div className="mt-3 border-t border-slate-100 pt-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[#94a3b8]">{c.directTo}</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#5b6b7f]">
              {ETS_ONLY_SUMMARY[selected.name]?.[lang]}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {selectedConnections.slice(0, 12).map((name) => (
                <span
                  key={name}
                  className="rounded-full border border-[#dbe4ee] bg-[#f8fafc] px-2 py-0.5 text-[10px] font-semibold text-[#475569]"
                >
                  {name}
                </span>
              ))}
            </div>
            {selectedConnections.length > 12 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-[10.5px] font-bold text-brand-700">
                  {c.showAll(selectedConnections.length)}
                </summary>
                <div className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
                  {selectedConnections.map((name) => (
                    <span
                      key={name}
                      className="rounded-full border border-[#dbe4ee] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#475569]"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </details>
            )}
          </div>
        ) : (
          <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-[#7c8b9d]">
            {selected.hub ? c.hubNote : c.sharedNote}
          </p>
        )}
      </div>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { MapPin, Train, Info } from 'lucide-react';
import {
  ETS_STATIONS,
  ETS_ONLY_CONNECTIONS,
  ETS_ONLY_SUMMARY,
  type EtsStation,
} from '../lib/etsNetwork.ts';

interface EtsNetworkMapProps {
  lang: 'en' | 'bm';
}

const COPY = {
  en: {
    legend: 'Tap a bubble for station details',
    etsOnly: 'ETS only',
    shared: 'Shared with Komuter / Intercity',
    hub: 'Major hub',
    selected: 'Selected station',
    directTo: 'Direct ETS destinations',
    showAll: (n: number) => `Show all ${n} direct destinations`,
    sharedNote:
      'This stop is also used by KTM Komuter or Intercity services, so it is not ETS-only.',
    corridorNote:
      'Schematic west-coast corridor · 44 ETS stops, including 5 ETS-only stations in Perak.',
    state: 'State',
  },
  bm: {
    legend: 'Ketik bulatan untuk butiran stesen',
    etsOnly: 'ETS sahaja',
    shared: 'Dikongsi dengan Komuter / Intercity',
    hub: 'Hab utama',
    selected: 'Stesen dipilih',
    directTo: 'Destinasi terus ETS',
    showAll: (n: number) => `Tunjuk semua ${n} destinasi terus`,
    sharedNote:
      'Perhentian ini juga digunakan oleh perkhidmatan KTM Komuter atau Intercity, jadi ia bukan ETS sahaja.',
    corridorNote:
      'Koridor pantai barat skematik · 44 perhentian ETS, termasuk 5 stesen ETS sahaja di Perak.',
    state: 'Negeri',
  },
} as const;

const WIDTH = 1000;
const HEIGHT = 540;
const PAD_X = 64;
const PAD_Y = 54;

function project(station: EtsStation) {
  const minLng = 100.1;
  const maxLng = 103.9;
  const minLat = 1.35;
  const maxLat = 6.85;
  const x = PAD_X + ((station.longitude - minLng) / (maxLng - minLng)) * (WIDTH - PAD_X * 2);
  const y = PAD_Y + ((maxLat - station.latitude) / (maxLat - minLat)) * (HEIGHT - PAD_Y * 2);
  return { x, y };
}

export default function EtsNetworkMap({ lang }: EtsNetworkMapProps) {
  const c = COPY[lang];
  const [selectedName, setSelectedName] = useState('Batu Gajah');

  const points = useMemo(() => ETS_STATIONS.map((station) => ({ station, ...project(station) })), []);
  const selected = ETS_STATIONS.find((station) => station.name === selectedName) ?? ETS_STATIONS[0];
  const selectedConnections = ETS_ONLY_CONNECTIONS[selected.name] ?? [];

  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');

  return (
    <div id="ets-network-map" className="mt-10">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10.5px] font-semibold text-[#5b6b7f]">
        <span className="flex items-center gap-1.5">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-gold-500 bg-gold-300" />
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
        <span className="ml-auto flex items-center gap-1.5 text-[#7c8b9d]">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          {c.legend}
        </span>
      </div>

      <div className="mt-4 overflow-x-auto rounded-md border border-[#dbe4ee] bg-[#fbfdff]">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-[380px] w-[900px] max-w-none md:h-[440px] md:w-full"
          role="img"
          aria-label={c.corridorNote}
        >
          <defs>
            <linearGradient id="ets-line" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1d4b7a" />
              <stop offset="55%" stopColor="#2f6f9f" />
              <stop offset="100%" stopColor="#e0a92e" />
            </linearGradient>
          </defs>

          <path d={path} fill="none" stroke="#dbe4ee" strokeWidth="12" strokeLinecap="round" />
          <path d={path} fill="none" stroke="url(#ets-line)" strokeWidth="4" strokeLinecap="round" />

          {points.map(({ station, x, y }) => {
            const isSelected = station.name === selected.name;
            const radius = station.hub ? 13 : station.etsOnly ? 9 : 6;
            const fill = station.etsOnly ? '#f2c14e' : station.hub ? '#ffffff' : '#2f6f9f';
            const stroke = station.hub ? '#1d3557' : station.etsOnly ? '#b7791f' : '#ffffff';
            return (
              <g
                key={station.name}
                role="button"
                tabIndex={0}
                aria-label={`${station.name}, ${station.state}${station.etsOnly ? `, ${c.etsOnly}` : ''}`}
                onClick={() => setSelectedName(station.name)}
                onMouseEnter={() => setSelectedName(station.name)}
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
                {isSelected && (
                  <circle cx={x} cy={y} r={radius + 7} fill="none" stroke="#0f2c4c" strokeWidth="2" opacity="0.35" />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={station.hub ? 3 : 2}
                />
                {(station.etsOnly || station.hub) && (
                  <text
                    x={x + radius + 4}
                    y={y + 3.5}
                    fontSize="10"
                    fontWeight="700"
                    fill="#0f2c4c"
                    className="select-none"
                  >
                    {station.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="mt-2 text-[10px] font-medium text-[#7c8b9d]">{c.corridorNote}</p>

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
            </div>
            <p className="mt-0.5 flex items-center gap-1 text-[10.5px] font-semibold text-[#7c8b9d]">
              <MapPin className="h-3 w-3" aria-hidden="true" />
              {c.state}: {selected.state}
            </p>
          </div>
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
            {c.sharedNote}
          </p>
        )}
      </div>
    </div>
  );
}

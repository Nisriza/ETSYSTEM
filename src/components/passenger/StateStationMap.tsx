import React, { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import type { Station } from '../../types.ts';
import { ALL_ETS_STATIONS, ETS_STATIONS, type EtsStation } from '../../lib/etsNetwork.ts';
import { stateLabel } from '../shared/EtsNetworkMap.tsx';

const COPY = {
  en: {
    title: 'ETS Stations by State',
    hint: 'Choose a state, then tap a station. The first tap sets the origin and the second sets the destination.',
    locked: 'To choose other stations, start again below.',
    stations: (n: number) => `${n} ${n === 1 ? 'station' : 'stations'}`,
    from: 'From',
    to: 'To',
    mapLabel: 'Map of ETS stations. The chosen state is highlighted.',
    note: 'Station positions are approximate.',
  },
  bm: {
    title: 'Stesen ETS mengikut Negeri',
    hint: 'Pilih negeri, kemudian tekan stesen. Tekan pertama untuk stesen asal, tekan kedua untuk destinasi.',
    locked: 'Untuk memilih stesen lain, mula semula di bawah.',
    stations: (n: number) => `${n} stesen`,
    from: 'Dari',
    to: 'Ke',
    mapLabel: 'Peta stesen ETS. Negeri yang dipilih diserlahkan.',
    note: 'Kedudukan stesen adalah anggaran.',
  },
} as const;

const WIDTH = 300;
const HEIGHT = 400;
const x = (s: EtsStation) => 30 + ((s.longitude - 100.27) / 3.49) * (WIDTH - 60);
const y = (s: EtsStation) => 15 + ((6.66 - s.latitude) / 5.2) * (HEIGHT - 30);
const LINE = ETS_STATIONS.map((s) => `${x(s)},${y(s)}`).join(' ');

interface StateStationMapProps {
  lang: 'en' | 'bm';
  stations: Station[];
  originId: string;
  destId: string;
  disabled: boolean;
  onPick: (originId: string, destId: string) => void;
}

export default function StateStationMap({ lang, stations, originId, destId, disabled, onPick }: StateStationMapProps) {
  const c = COPY[lang];
  const [state, setState] = useState('Kuala Lumpur');

  // Only stations that also exist in the database can be chosen.
  const list = useMemo(() => {
    const ids = new Map<string, string>(stations.map((s) => [s.name, String(s.id)]));
    return ALL_ETS_STATIONS.flatMap((s) => (ids.has(s.name) ? [{ ...s, id: ids.get(s.name)! }] : []));
  }, [stations]);
  const states = [...new Set<string>(list.map((s) => s.state))];
  if (!list.length) return null;

  const pick = (id: string) => {
    if (disabled) return;
    if (!originId || destId) onPick(id, '');
    else if (id !== originId) onPick(originId, id);
  };
  const role = (id: string) => (id === originId ? c.from : id === destId ? c.to : null);

  return (
    <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-100 shadow-sm p-6 md:p-8" id="state-station-map">
      <h3 className="font-display text-lg font-bold text-slate-800">{c.title}</h3>
      <p className="mt-1 text-xs text-slate-500">{disabled ? c.locked : c.hint}</p>

      <div className="mt-5 grid grid-cols-1 md:grid-cols-[minmax(0,300px)_1fr] gap-6">
        <div>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="mx-auto w-full max-w-[300px] rounded-xl bg-slate-50" role="img" aria-label={c.mapLabel}>
            <polyline points={LINE} fill="none" stroke="#cbd5e1" strokeWidth={3} strokeLinejoin="round" />
            {list.map((s) => {
              const active = s.state === state;
              const chosen = role(s.id);
              return (
                <circle
                  key={s.id}
                  cx={x(s)}
                  cy={y(s)}
                  r={chosen ? 7 : active ? 5 : 3}
                  fill={chosen ? '#f5b82e' : active ? '#3162a6' : '#94a3b8'}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  className="cursor-pointer"
                  onClick={() => setState(s.state)}
                >
                  <title>{`${s.name}, ${stateLabel(s.state, lang)}`}</title>
                </circle>
              );
            })}
            {list.filter((s) => role(s.id)).map((s) => (
              <text
                key={s.id}
                x={x(s) + (x(s) > WIDTH / 2 ? -11 : 11)}
                y={y(s) + 4}
                textAnchor={x(s) > WIDTH / 2 ? 'end' : 'start'}
                fontSize={12}
                fontWeight={700}
                fill="#1e293b"
                stroke="#f8fafc"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {s.name}
              </text>
            ))}
          </svg>
          <p className="mt-1.5 text-center text-[11px] text-slate-500">{c.note}</p>
        </div>

        <div>
          <div className="flex flex-wrap gap-2" id="state-buttons">
            {states.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === state}
                onClick={() => setState(name)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  name === state ? 'border-[#27508a] bg-[#3162a6] text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {stateLabel(name, lang)} ({list.filter((s) => s.state === name).length})
              </button>
            ))}
          </div>

          <p className="mt-5 text-sm font-bold text-slate-800">
            {stateLabel(state, lang)} <span className="font-medium text-slate-500">· {c.stations(list.filter((s) => s.state === state).length)}</span>
          </p>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2" id="state-stations">
            {list.filter((s) => s.state === state).map((s) => {
              const chosen = role(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => pick(s.id)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition enabled:cursor-pointer disabled:opacity-60 ${
                    chosen ? 'border-amber-400 bg-amber-50 text-slate-900' : 'border-slate-200 text-slate-700 enabled:hover:border-[#3162a6]'
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#3162a6]" aria-hidden="true" />
                  <span className="flex-1">{s.name}</span>
                  {chosen && <span className="text-[11px] font-bold text-amber-800">{chosen}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

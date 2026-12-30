import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin } from 'lucide-react';
import type { Station } from '../../types.ts';
import { ALL_ETS_STATIONS, type EtsStation } from '../../lib/etsNetwork.ts';
import { stateLabel } from '../shared/EtsNetworkMap.tsx';

const COPY = {
  en: {
    title: 'ETS Stations by State',
    hint: 'Choose a state to see its stations. Choose a station to see which stations are nearest.',
    all: 'All states',
    stations: (n: number) => `${n} ${n === 1 ? 'station' : 'stations'}`,
    zoom: 'Zoom with + and −, or click the map and then scroll. Drag to move.',
    nearest: 'Nearest stations (straight line)',
    mapLabel: 'Map of ETS stations in Malaysia',
    offline: 'The map background could not load. Check the internet connection.',
  },
  bm: {
    title: 'Stesen ETS mengikut Negeri',
    hint: 'Pilih negeri untuk lihat stesennya. Pilih stesen untuk lihat stesen yang paling dekat.',
    all: 'Semua negeri',
    stations: (n: number) => `${n} stesen`,
    zoom: 'Zum dengan + dan −, atau klik peta kemudian skrol. Seret untuk bergerak.',
    nearest: 'Stesen terdekat (garis lurus)',
    mapLabel: 'Peta stesen ETS di Malaysia',
    offline: 'Latar peta gagal dimuatkan. Semak sambungan internet.',
  },
} as const;

/** From this zoom there is enough space to show every station name. */
const NAMES_FROM_ZOOM = 10;

const position = (s: EtsStation): L.LatLngTuple => [s.latitude, s.longitude];

/** Straight-line distances from one station, nearest first. */
function nearest(from: EtsStation, list: EtsStation[]) {
  return list
    .filter((s) => s.name !== from.name)
    .map((s) => ({ name: s.name, km: L.latLng(position(from)).distanceTo(position(s)) / 1000 }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 5);
}

interface StationMapProps {
  lang: 'en' | 'bm';
  stations: Station[];
}

export default function StationMap({ lang, stations }: StationMapProps) {
  const c = COPY[lang];
  // null = all states.
  const [state, setState] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showNames, setShowNames] = useState(false);
  const [offline, setOffline] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);

  // Only stations that are also in the database are counted.
  const list = useMemo(() => {
    const names = new Set(stations.map((s) => s.name));
    return ALL_ETS_STATIONS.filter((s) => names.has(s.name));
  }, [stations]);
  const states = useMemo(() => [...new Set<string>(list.map((s) => s.state))], [list]);
  const shown = state ? list.filter((s) => s.state === state) : [];
  const station = list.find((s) => s.name === selected);
  const ready = list.length > 0;

  useEffect(() => {
    if (!ready || !box.current) return;
    const m = L.map(box.current, { scrollWheelZoom: false, minZoom: 5, maxZoom: 18 });
    m.fitBounds(L.latLngBounds(list.map(position)), { padding: [20, 20] });
    L.control.scale({ imperial: false }).addTo(m);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    })
      .on('tileerror', () => setOffline(true))
      .on('tileload', () => setOffline(false))
      .addTo(m);
    // The page itself must still scroll when the mouse only passes over the map.
    m.on('click', () => m.scrollWheelZoom.enable());
    m.on('mouseout', () => m.scrollWheelZoom.disable());
    m.on('zoomend', () => setShowNames(m.getZoom() >= NAMES_FROM_ZOOM));
    markers.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      markers.current = null;
    };
  }, [ready]);

  useEffect(() => {
    const group = markers.current;
    if (!group) return;
    group.clearLayers();
    for (const s of list) {
      const chosen = s.name === selected;
      const active = !state || s.state === state;
      const marker = L.circleMarker(position(s), {
        radius: chosen ? 10 : active ? 7 : 5,
        color: '#ffffff',
        weight: 2,
        fillColor: chosen ? '#f5b82e' : active ? '#3162a6' : '#94a3b8',
        fillOpacity: 1,
      });
      marker.bindTooltip(s.name, { permanent: chosen || showNames, direction: 'right', offset: [8, 0] });
      marker.on('click', () => {
        map.current?.scrollWheelZoom.enable();
        setState(s.state);
        setSelected(s.name);
      });
      marker.addTo(group);
      if (chosen) marker.bringToFront();
    }
  }, [list, state, selected, showNames]);

  const chooseState = (name: string | null) => {
    setState(name);
    setSelected(null);
    const area = name ? list.filter((s) => s.state === name) : list;
    map.current?.fitBounds(L.latLngBounds(area.map(position)), { padding: [40, 40], maxZoom: 13 });
  };
  const chooseStation = (s: EtsStation) => {
    setState(s.state);
    setSelected(s.name);
    map.current?.setView(position(s), Math.max(map.current.getZoom(), 12));
  };

  if (!ready) return null;

  const stateButton = (name: string | null, label: string, count: number) => (
    <button
      key={label}
      type="button"
      aria-pressed={state === name}
      onClick={() => chooseState(name)}
      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition cursor-pointer ${
        state === name ? 'border-[#27508a] bg-[#3162a6] text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-[#3162a6]'
      }`}
    >
      <span>{label}</span>
      <span className="text-lg font-extrabold">{count}</span>
    </button>
  );

  return (
    <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-100 shadow-sm p-6 md:p-8" id="station-map">
      <h3 className="font-display text-lg font-bold text-slate-800">{c.title}</h3>
      <p className="mt-1 text-xs text-slate-500">{c.hint}</p>

      <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2" id="state-buttons">
        {stateButton(null, c.all, list.length)}
        {states.map((name) => stateButton(name, stateLabel(name, lang), list.filter((s) => s.state === name).length))}
      </div>

      {/* "isolate" keeps the map's own layers under the page header and pop-ups. */}
      <div className="relative isolate mt-5">
        <div ref={box} role="region" aria-label={c.mapLabel} className="h-[420px] md:h-[520px] w-full rounded-xl border border-slate-200 bg-slate-100" />
      </div>
      <p className="mt-1.5 text-xs text-slate-500">{c.zoom}</p>
      {offline && <p role="alert" className="mt-1 text-xs font-semibold text-amber-800">{c.offline}</p>}

      {state && (
        <div className="mt-5">
          <p className="text-sm font-bold text-slate-800">
            {stateLabel(state, lang)} <span className="font-medium text-slate-500">· {c.stations(shown.length)}</span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2" id="state-stations">
            {shown.map((s) => (
              <button
                key={s.name}
                type="button"
                aria-pressed={s.name === selected}
                onClick={() => chooseStation(s)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold transition cursor-pointer ${
                  s.name === selected ? 'border-amber-400 bg-amber-50 text-slate-900' : 'border-slate-200 text-slate-700 hover:border-[#3162a6]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5 text-[#3162a6]" aria-hidden="true" />
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {station && (
        <div className="mt-5 max-w-md" id="nearest-stations">
          <p className="text-sm font-bold text-slate-800">
            {station.name} <span className="font-medium text-slate-500">· {c.nearest}</span>
          </p>
          <ol className="mt-2 divide-y divide-slate-100 text-sm text-slate-700">
            {nearest(station, list).map((s) => (
              <li key={s.name} className="flex justify-between py-1.5">
                <span>{s.name}</span>
                <span className="font-semibold">{s.km.toFixed(1)} km</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Info, MapPin, Train } from 'lucide-react';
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
    legend: 'Tap a stop for details',
    etsOnly: 'ETS only',
    shared: 'Shared with Komuter / Intercity',
    hub: 'Interchange hub',
    selected: 'Selected stop',
    directTo: 'Direct ETS destinations',
    showAll: (n: number) => `Show all ${n} direct destinations`,
    sharedNote:
      'This stop is also used by KTM Komuter or Intercity services, so it is not ETS-only.',
    hubNote:
      'A major stop on the corridor — a common place to change between ETS services and connecting rail or urban transport.',
    clickHint: 'Choose any stop to see where it sits on the corridor.',
    stopOf: (n: number, total: number) => `Stop ${n} of ${total}`,
    previous: 'Previous stop',
    next: 'Next stop',
    statesLabel: 'States and federal territories',
    stops: (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`,
    anchorNote: 'Six anchor stops shape the west-coast corridor. Tap a stop for details.',
    districtTitle: 'Stops by state, from north to south',
    corridorNote:
      'Schematic west-coast corridor · 44 ETS stops, including 5 ETS-only stations in Perak.',
    mapLabel: 'ETS corridor map grouped by state',
  },
  bm: {
    legend: 'Ketik perhentian untuk butiran',
    etsOnly: 'ETS sahaja',
    shared: 'Dikongsi dengan Komuter / Intercity',
    hub: 'Hab pertukaran',
    selected: 'Perhentian dipilih',
    directTo: 'Destinasi terus ETS',
    showAll: (n: number) => `Tunjuk semua ${n} destinasi terus`,
    sharedNote:
      'Perhentian ini juga digunakan oleh perkhidmatan KTM Komuter atau Intercity, jadi ia bukan ETS sahaja.',
    hubNote:
      'Perhentian utama di koridor — tempat biasa untuk bertukar antara perkhidmatan ETS dan pengangkutan rel atau bandar yang bersambung.',
    clickHint: 'Pilih mana-mana perhentian untuk melihat kedudukannya di koridor.',
    stopOf: (n: number, total: number) => `Perhentian ${n} daripada ${total}`,
    previous: 'Perhentian sebelum',
    next: 'Perhentian selepas',
    statesLabel: 'Negeri dan wilayah persekutuan',
    stops: (n: number) => `${n} perhentian`,
    anchorNote: 'Enam perhentian utama membentuk koridor pantai barat. Ketik perhentian untuk butiran.',
    districtTitle: 'Perhentian mengikut negeri, dari utara ke selatan',
    corridorNote:
      'Koridor pantai barat skematik · 44 perhentian ETS, termasuk 5 stesen ETS sahaja di Perak.',
    mapLabel: 'Peta koridor ETS mengikut negeri',
  },
} as const;

const STATE_ORDER = [
  'Perlis',
  'Kedah',
  'Penang',
  'Perak',
  'Selangor',
  'Kuala Lumpur',
  'Negeri Sembilan',
  'Melaka',
  'Johor',
];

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

const HUB_STATIONS = ETS_STATIONS.filter((station) => station.hub);

function statesBetween(previousOrder: number, nextOrder: number, lang: 'en' | 'bm') {
  const seen = new Set<string>();
  const labels: string[] = [];
  ETS_STATIONS.forEach((station) => {
    if (station.order > previousOrder && station.order < nextOrder && !seen.has(station.state)) {
      seen.add(station.state);
      labels.push(stateLabel(station.state, lang));
    }
  });
  return labels;
}

function StationDot({ station, selected }: { station: EtsStation; selected: boolean }) {
  return (
    <span
      className={`relative z-10 flex shrink-0 items-center justify-center rounded-full transition ${
        station.hub
          ? 'h-[22px] w-[22px] border-[3px] border-brand-900 bg-white'
          : station.etsOnly
            ? 'h-[18px] w-[18px] border-2 border-gold-600 bg-gold-300'
            : 'h-[16px] w-[16px] border-2 border-white bg-brand-600'
      } ${selected ? 'ring-4 ring-brand-400/40' : ''}`}
      aria-hidden="true"
    >
      {station.hub && <span className="h-2 w-2 rounded-full bg-brand-700" />}
    </span>
  );
}

export default function EtsNetworkMap({ lang, compact = false }: EtsNetworkMapProps) {
  const c = COPY[lang];
  const [selectedName, setSelectedName] = useState('KL Sentral');

  const groups = useMemo(
    () =>
      STATE_ORDER.map((state) => ({
        state,
        stations: ETS_STATIONS.filter((station) => station.state === state),
      })).filter((group) => group.stations.length > 0),
    []
  );

  const selected = ETS_STATIONS.find((station) => station.name === selectedName) ?? ETS_STATIONS[0];
  const selectedIndex = ETS_STATIONS.findIndex((station) => station.name === selected.name);
  const previous = selectedIndex > 0 ? ETS_STATIONS[selectedIndex - 1] : undefined;
  const next = selectedIndex >= 0 && selectedIndex < ETS_STATIONS.length - 1 ? ETS_STATIONS[selectedIndex + 1] : undefined;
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
        <span className="ml-auto flex items-center gap-1.5 text-[#7c8b9d]">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          {c.legend}
        </span>
      </div>

      {/* Anchor stops: the six hubs that shape the corridor. */}
      <div className="mt-4 overflow-x-auto rounded-md border border-[#dbe4ee] bg-[#fbfdff] px-4 pb-3 pt-4">
        <div className={`flex items-start ${compact ? 'min-w-[680px]' : 'min-w-[760px]'}`}>
          {HUB_STATIONS.map((station, index) => {
            const isSelected = station.name === selected.name;
            return (
              <React.Fragment key={station.name}>
                {index > 0 && (
                  <div className="flex-1 pt-2.5">
                    <div className="h-[3px] w-full rounded-full bg-gradient-to-r from-brand-600 via-brand-500 to-gold-400" />
                    <p className="mt-2 text-center text-[8.5px] font-bold uppercase tracking-[0.1em] text-[#94a3b8]">
                      {statesBetween(HUB_STATIONS[index - 1].order, station.order, lang).join(' · ')}
                    </p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedName(station.name)}
                  className="w-[96px] shrink-0 cursor-pointer text-center outline-none"
                  aria-pressed={isSelected}
                  aria-label={`${station.name}, ${stateLabel(station.state, lang)}`}
                >
                  <span
                    className={`mx-auto flex h-6 w-6 items-center justify-center rounded-full border-[3px] border-brand-900 bg-white ${
                      isSelected ? 'ring-4 ring-brand-400/40' : ''
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-brand-700" />
                  </span>
                  <span className="mt-1.5 block text-[11px] font-extrabold leading-tight text-brand-950">
                    {station.name}
                  </span>
                  <span className="mt-0.5 block text-[9px] font-semibold text-[#7c8b9d]">
                    {stateLabel(station.state, lang)}
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <p className="mt-3 text-[10px] font-medium text-[#7c8b9d]">{c.anchorNote}</p>
      </div>

      {/* District-first listing: one card per state, stops in corridor order. */}
      <div className="mt-6 flex flex-wrap items-end justify-between gap-2">
        <h3 className="font-display text-sm font-extrabold text-brand-950">{c.districtTitle}</h3>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#94a3b8]">
          {c.statesLabel} · {ETS_STATIONS.length} {lang === 'bm' ? 'perhentian' : 'stops'}
        </p>
      </div>

      <div
        className={`mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          compact ? 'lg:grid-cols-3 xl:grid-cols-4' : 'lg:grid-cols-3'
        }`}
        role="group"
        aria-label={c.mapLabel}
      >
        {groups.map((group) => (
          <div
            key={group.state}
            className="rounded-md border border-[#dbe4ee] bg-white p-3 shadow-[0_10px_24px_-24px_rgba(15,31,56,0.5)]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#e8eef5] pb-2">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-brand-800">
                {stateLabel(group.state, lang)}
              </p>
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[9px] font-bold text-brand-700">
                {c.stops(group.stations.length)}
              </span>
            </div>
            <div className="relative mt-2">
              <span
                className="absolute bottom-2 left-[9px] top-2 w-[2px] rounded-full bg-gradient-to-b from-brand-300 via-brand-500 to-gold-400"
                aria-hidden="true"
              />
              {group.stations.map((station) => {
                const isSelected = station.name === selected.name;
                return (
                  <button
                    key={station.name}
                    type="button"
                    onClick={() => setSelectedName(station.name)}
                    aria-pressed={isSelected}
                    className={`relative flex w-full cursor-pointer items-center gap-2 rounded-sm py-[4px] pr-1 text-left outline-none transition hover:bg-brand-50/70 ${
                      isSelected ? 'bg-brand-50' : ''
                    }`}
                  >
                    <StationDot station={station} selected={isSelected} />
                    <span
                      className={`min-w-0 flex-1 truncate text-[11.5px] ${
                        isSelected ? 'font-extrabold text-brand-900' : 'font-semibold text-[#475569]'
                      }`}
                    >
                      {station.name}
                    </span>
                    {station.hub && (
                      <span className="rounded-full bg-brand-900 px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wide text-white">
                        {lang === 'bm' ? 'Hab' : 'Hub'}
                      </span>
                    )}
                    {station.etsOnly && (
                      <span className="rounded-full bg-gold-100 px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wide text-[#8a5a0a]">
                        ETS
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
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

        <p className="mt-2 text-[10px] font-medium text-[#94a3b8]">{c.clickHint}</p>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import type { Station } from '../../types.ts';
import { apiFetch } from '../../lib/api.ts';
import { ETS_CONNECTIONS } from '../../lib/etsConnections.ts';

interface DestinationSelectProps {
  id: string;
  lang: 'en' | 'bm';
  stations: Station[];
  /** Chosen origin, or undefined while none is chosen. */
  origin?: Station;
  /** Whether `value` holds the station id or the station name. */
  valueField: 'id' | 'name';
  value: string;
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  required?: boolean;
}

const COPY = {
  en: {
    originFirst: 'Choose the origin first',
    loading: 'Loading connected stations...',
    none: 'No connected stations',
    choose: 'Select destination...',
  },
  bm: {
    originFirst: 'Pilih stesen asal dahulu',
    loading: 'Memuatkan stesen bersambung...',
    none: 'Tiada stesen bersambung',
    choose: 'Pilih destinasi...',
  },
} as const;

/** Destination list limited to stations with a direct route from the origin, grouped by state. */
export default function DestinationSelect({
  id,
  lang,
  stations,
  origin,
  valueField,
  value,
  onChange,
  className,
  disabled,
  required,
}: DestinationSelectProps) {
  const c = COPY[lang];
  const originId = origin?.id;
  const originName = origin?.name ?? '';
  const [loaded, setLoaded] = useState<{ originId: number; ids: Set<number> | null } | null>(null);

  useEffect(() => {
    if (originId == null) return;
    let cancelled = false;
    (async () => {
      // `null` means the routes could not be loaded; the timetable is used instead.
      let ids: Set<number> | null = null;
      try {
        const res = await apiFetch(`/api/routes/from/${originId}`);
        if (res.ok) ids = new Set((await res.json()).map((s: { id: number }) => s.id));
      } catch (e) {
        console.error(e);
      }
      if (!cancelled) setLoaded({ originId, ids });
    })();
    return () => {
      cancelled = true;
    };
  }, [originId]);

  const ready = originId != null && loaded?.originId === originId;

  const groups = useMemo(() => {
    const byState = new Map<string, Station[]>();
    if (!ready || !loaded) return byState;
    const timetable = ETS_CONNECTIONS[originName] ?? [];
    for (const station of stations) {
      if (station.id === originId) continue;
      const connected = loaded.ids ? loaded.ids.has(station.id) : timetable.includes(station.name);
      // Keep the current choice visible, e.g. when editing older feedback.
      if (!connected && String(station[valueField]) !== value) continue;
      const state = station.state || 'Other';
      byState.set(state, [...(byState.get(state) ?? []), station]);
    }
    return byState;
  }, [ready, loaded, stations, originId, originName, valueField, value]);

  const placeholder = originId == null ? c.originFirst : !ready ? c.loading : groups.size === 0 ? c.none : c.choose;

  return (
    <select
      id={id}
      required={required}
      disabled={disabled || !ready}
      className={`${className ?? ''} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400`}
      value={ready ? value : ''}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{placeholder}</option>
      {[...groups].map(([state, list]) => (
        <optgroup key={state} label={state} className="font-bold text-slate-800 bg-slate-50 text-xs">
          {list.map((s) => (
            <option key={s.id} value={s[valueField]} className="font-normal text-slate-700 bg-white text-sm">
              {s.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

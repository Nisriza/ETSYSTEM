import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Landmark,
  Loader2,
  Lock,
  MapPin,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Station } from '../types.ts';

interface Place {
  name: string;
  category: string;
  distanceKm: number | null;
  description: string;
  source: 'curated' | 'ai';
}

interface RecommendationsResponse {
  station: { id: number; name: string; state: string };
  category: string;
  attractions: Place[];
  radiusKm: number | null;
  aiConfigured: boolean;
  generatedAt: string | null;
}

interface TravelRecommendationsProps {
  stations: Station[];
  token: string;
  lang: 'en' | 'bm';
  isGuest: boolean;
  onRequestLogin?: () => void;
}

const CATEGORIES = [
  { id: 'all', en: 'All', bm: 'Semua', Icon: Sparkles },
  { id: 'restaurant', en: 'Restaurant', bm: 'Restoran', Icon: UtensilsCrossed },
  { id: 'tourism', en: 'Tourism', bm: 'Pelancongan', Icon: Landmark },
  { id: 'view', en: 'Scenic view', bm: 'Pemandangan', Icon: MapPin },
  { id: 'night_market', en: 'Night market', bm: 'Pasar malam', Icon: Sparkles },
  { id: 'other', en: 'Other', bm: 'Lain-lain', Icon: MapPin },
] as const;

const COPY = {
  en: {
    title: 'Travel recommendations',
    subtitle: 'Places near your station, within 10 km and sorted nearest first.',
    lockedTitle: 'Log in to unlock travel recommendations',
    lockedBody:
      'Restaurants, tourism spots, scenic views and night markets near each ETS station are available to registered users. Guests can still run predictions and view holidays.',
    lockedCta: 'Log in / register',
    station: 'Station',
    category: 'Category',
    loading: 'Finding places near the station…',
    error: 'Could not load recommendations. Please try again.',
    empty: 'No places found for this category within 10 km yet.',
    notConfigured: 'AI suggestions are not configured (GEMINI_API_KEY). On-file places are still shown.',
    radius: 'Within 10 km',
    nearest: 'Nearest first',
    onFile: 'On file',
    aiNote: 'Distances are approximate and some places are AI-generated. Check before you travel.',
    count: (n: number) => `${n} place${n === 1 ? '' : 's'}`,
  },
  bm: {
    title: 'Cadangan perjalanan',
    subtitle: 'Tempat berhampiran stesen anda, dalam 10 km dan disusun dari yang terdekat.',
    lockedTitle: 'Log masuk untuk membuka cadangan perjalanan',
    lockedBody:
      'Restoran, tempat pelancongan, pemandangan dan pasar malam berhampiran setiap stesen ETS tersedia untuk pengguna berdaftar. Tetamu masih boleh membuat ramalan dan melihat cuti umum.',
    lockedCta: 'Log masuk / daftar',
    station: 'Stesen',
    category: 'Kategori',
    loading: 'Mencari tempat berhampiran stesen…',
    error: 'Gagal memuatkan cadangan. Sila cuba lagi.',
    empty: 'Tiada tempat untuk kategori ini dalam 10 km lagi.',
    notConfigured: 'Cadangan AI belum dikonfigurasikan (GEMINI_API_KEY). Tempat dalam rekod masih dipaparkan.',
    radius: 'Dalam 10 km',
    nearest: 'Terdekat dahulu',
    onFile: 'Dalam rekod',
    aiNote: 'Jarak adalah anggaran dan sesetengah tempat dijana AI. Semak sebelum bertolak.',
    count: (n: number) => `${n} tempat`,
  },
} as const;

export default function TravelRecommendations({
  stations,
  token,
  lang,
  isGuest,
  onRequestLogin,
}: TravelRecommendationsProps) {
  const c = COPY[lang];
  const activeStations = useMemo(() => stations.filter((s) => s.active !== false), [stations]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [category, setCategory] = useState<string>('restaurant');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RecommendationsResponse | null>(null);

  useEffect(() => {
    if (selectedId == null && activeStations.length > 0) {
      setSelectedId(activeStations[0].id);
    }
  }, [activeStations, selectedId]);

  useEffect(() => {
    if (isGuest || selectedId == null) return;
    let active = true;
    setLoading(true);
    setError(null);
    setResult(null);

    const params = new URLSearchParams({ category, radius_km: '10' });
    apiFetch(`/api/stations/${selectedId}/recommendations?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.error_bm || c.error);
        if (active) setResult(data as RecommendationsResponse);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : c.error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isGuest, selectedId, category, token, lang]);

  if (isGuest) {
    return (
      <div
        className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-6 shadow-sm"
        id="travel-recommendations-locked"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h4 className="font-display text-sm font-bold uppercase tracking-wider text-amber-900">
              {c.lockedTitle}
            </h4>
            <p className="mt-1 text-[11.5px] leading-relaxed text-amber-800/80">{c.lockedBody}</p>
            {onRequestLogin && (
              <button
                type="button"
                onClick={onRequestLogin}
                className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-amber-600"
              >
                {c.lockedCta}
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm"
      id="travel-recommendations-card"
    >
      <div className="flex items-center gap-2">
        <MapPin className="h-4 w-4 text-emerald-500" aria-hidden="true" />
        <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-800">
          {c.title}
        </h4>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">{c.subtitle}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
            {c.station}
          </span>
          <select
            value={selectedId ?? ''}
            onChange={(event) => setSelectedId(Number(event.target.value) || null)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
          >
            {activeStations.map((station) => (
              <option key={station.id} value={station.id}>
                {station.name}
                {station.state ? ` · ${station.state}` : ''}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
            {c.category}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map(({ id, en, bm, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                  category === id
                    ? 'border-emerald-500 bg-emerald-500 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-300 hover:text-emerald-700'
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {lang === 'bm' ? bm : en}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 text-[10px] font-semibold text-slate-400">
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{c.radius}</span>
        <span>{c.nearest}</span>
      </div>

      {loading && (
        <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-500" aria-hidden="true" />
          {c.loading}
        </div>
      )}

      {error && (
        <div className="mt-4 flex items-start gap-2 text-xs font-semibold text-red-600">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </div>
      )}

      {result && !loading && (
        <div className="mt-4" id="travel-recommendations-list">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-slate-700">
            <span className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              {result.station.name}
            </span>
            <span className="text-slate-400">{c.count(result.attractions.length)}</span>
          </div>

          {!result.aiConfigured && (
            <p className="mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-700">
              {c.notConfigured}
            </p>
          )}

          {result.attractions.length === 0 ? (
            <p className="text-[11px] italic text-slate-400">{c.empty}</p>
          ) : (
            <ul className="space-y-2">
              {result.attractions.map((place, index) => (
                <li
                  key={`${place.name}-${index}`}
                  className="rounded-xl border border-slate-100 bg-slate-50/60 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <Landmark className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                        <span className="truncate">{place.name}</span>
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700">
                          {place.category}
                        </span>
                        {place.source === 'curated' && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-slate-500">
                            {c.onFile}
                          </span>
                        )}
                      </div>
                    </div>
                    {place.distanceKm != null && (
                      <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-extrabold text-slate-500">
                        {place.distanceKm} km
                      </span>
                    )}
                  </div>
                  {place.description && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{place.description}</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {result.attractions.some((place) => place.source === 'ai') && (
            <p className="mt-2 flex items-start gap-1 text-[9px] text-slate-400">
              <ChevronRight className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              {c.aiNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

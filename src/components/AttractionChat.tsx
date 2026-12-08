import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronRight,
  Landmark,
  Loader2,
  Lock,
  MapPin,
  Send,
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

interface ChatResponse {
  station: { id: number; name: string; state: string };
  category: string;
  radiusKm: number;
  attractions: Place[];
  reply: string;
  source: 'gemini' | 'fallback';
  aiConfigured: boolean;
}

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  places?: Place[];
}

interface AttractionChatProps {
  stations: Station[];
  token: string;
  lang: 'en' | 'bm';
  isGuest: boolean;
  onRequestLogin?: () => void;
  /** Pre-select the station the rider just predicted to. */
  defaultStationName?: string;
}

type Stage = 'place' | 'category' | 'chat';

const CATEGORIES = [
  { id: 'restaurant', en: 'Restaurant / food', bm: 'Restoran / makanan', Icon: UtensilsCrossed },
  { id: 'tourism', en: 'Tourism / attraction', bm: 'Pelancongan / tarikan', Icon: Landmark },
  { id: 'view', en: 'Scenic view', bm: 'Pemandangan', Icon: MapPin },
  { id: 'night_market', en: 'Night market', bm: 'Pasar malam', Icon: Sparkles },
  { id: 'historical', en: 'Historical place', bm: 'Tempat bersejarah', Icon: Landmark },
  { id: 'culture', en: 'Culture', bm: 'Budaya', Icon: Sparkles },
  { id: 'shopping', en: 'Shopping', bm: 'Beli-belah', Icon: Sparkles },
  { id: 'other', en: 'Other', bm: 'Lain-lain', Icon: MapPin },
  { id: 'all', en: 'Anything nearby', bm: 'Apa-apa berdekatan', Icon: Sparkles },
] as const;

const COPY = {
  en: {
    title: 'AI nearby explorer',
    subtitle: 'Pick a district, then a station, and chat with Gemini about places within 10 km.',
    radius: 'Within 10 km',
    district: 'District / state',
    districtPlaceholder: 'Choose a district',
    station: 'Station',
    stationPlaceholder: 'Choose a station',
    next: 'Next',
    back: 'Back',
    category: 'What are you looking for?',
    categoryPlaceholder: 'Choose a category',
    start: 'Start AI chat',
    chatTitle: 'Travel chat',
    chatHint: 'Ask a follow-up, e.g. “Any seafood restaurants?”',
    inputPlaceholder: 'Ask about places near this station…',
    send: 'Send',
    change: 'Change station',
    loading: 'Gemini is checking places within 10 km…',
    lockedTitle: 'Log in to use the AI nearby explorer',
    lockedBody:
      'The Gemini travel chat suggests restaurants, attractions and night markets within 10 km of an ETS station. Guests can still run ridership predictions.',
    lockedCta: 'Log in / register',
    error: 'The travel assistant could not answer. Please try again.',
    noPlaces: 'No places found for this category within 10 km.',
    onFile: 'On file',
    aiOffline: 'Gemini is not configured, so these are on-file places only.',
    distanceUnknown: 'On file',
    disclaimer: 'Distances are approximate. Check opening hours before travelling.',
  },
  bm: {
    title: 'Penjelajah AI berdekatan',
    subtitle: 'Pilih daerah, kemudian stesen, dan berbual dengan Gemini tentang tempat dalam 10 km.',
    radius: 'Dalam 10 km',
    district: 'Daerah / negeri',
    districtPlaceholder: 'Pilih daerah',
    station: 'Stesen',
    stationPlaceholder: 'Pilih stesen',
    next: 'Seterusnya',
    back: 'Kembali',
    category: 'Apa yang anda cari?',
    categoryPlaceholder: 'Pilih kategori',
    start: 'Mulakan sembang AI',
    chatTitle: 'Sembang perjalanan',
    chatHint: 'Tanya soalan susulan, cth. “Ada restoran makanan laut?”',
    inputPlaceholder: 'Tanya tentang tempat berhampiran stesen ini…',
    send: 'Hantar',
    change: 'Tukar stesen',
    loading: 'Gemini sedang menyemak tempat dalam 10 km…',
    lockedTitle: 'Log masuk untuk guna penjelajah AI',
    lockedBody:
      'Sembang perjalanan Gemini mencadangkan restoran, tarikan dan pasar malam dalam 10 km dari stesen ETS. Tetamu masih boleh membuat ramalan penumpang.',
    lockedCta: 'Log masuk / daftar',
    error: 'Pembantu perjalanan gagal menjawab. Sila cuba lagi.',
    noPlaces: 'Tiada tempat untuk kategori ini dalam 10 km.',
    onFile: 'Dalam rekod',
    aiOffline: 'Gemini belum dikonfigurasikan, jadi ini hanya tempat dalam rekod.',
    distanceUnknown: 'Dalam rekod',
    disclaimer: 'Jarak adalah anggaran. Semak waktu operasi sebelum bertolak.',
  },
} as const;

const BM_CATEGORY: Record<string, string> = {
  Restaurant: 'Restoran',
  Food: 'Makanan',
  Tourism: 'Pelancongan',
  Nature: 'Alam',
  'Scenic view': 'Pemandangan',
  'Night market': 'Pasar malam',
  Historical: 'Bersejarah',
  Culture: 'Budaya',
  Shopping: 'Beli-belah',
  Other: 'Lain-lain',
  Attraction: 'Tarikan',
};

export default function AttractionChat({
  stations,
  token,
  lang,
  isGuest,
  onRequestLogin,
  defaultStationName,
}: AttractionChatProps) {
  const c = COPY[lang];
  const activeStations = useMemo(() => stations.filter((s) => s.active !== false), [stations]);

  const districts = useMemo(() => {
    const values = new Set<string>();
    for (const station of activeStations) {
      const state = (station.state || '').trim();
      if (state && state !== 'Other') values.add(state);
    }
    return [...values].sort((a, b) => a.localeCompare(b));
  }, [activeStations]);

  const defaultMatch = useMemo(
    () => activeStations.find((station) => station.name === defaultStationName),
    [activeStations, defaultStationName]
  );

  const [stage, setStage] = useState<Stage>('place');
  const [district, setDistrict] = useState(defaultMatch?.state || '');
  const [stationId, setStationId] = useState<number | null>(defaultMatch?.id ?? null);
  const [category, setCategory] = useState<string>('restaurant');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState(true);

  const nextId = useRef(1);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const districtStations = useMemo(
    () =>
      activeStations
        .filter((station) => (station.state || '').trim() === district)
        .sort((a, b) => Number(a.corridor_order ?? 0) - Number(b.corridor_order ?? 0)),
    [activeStations, district]
  );

  useEffect(() => {
    if (!district && defaultMatch?.state) setDistrict(defaultMatch.state);
  }, [defaultMatch, district]);

  useEffect(() => {
    if (stage !== 'chat') return;
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, loading, stage]);

  const ask = async (text: string) => {
    if (stationId == null || loading) return;
    setLoading(true);
    setError(null);

    if (text.trim()) {
      setMessages((prev) => [
        ...prev,
        { id: nextId.current++, role: 'user', text: text.trim() },
      ]);
    }

    const history = messages
      .slice(-8)
      .map((message) => ({ role: message.role, text: message.text }));

    try {
      const res = await apiFetch(`/api/stations/${stationId}/attractions/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: text.trim(),
          category,
          history,
          lang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.error_bm || c.error);

      const payload = data as ChatResponse;
      setAiConfigured(payload.aiConfigured !== false);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId.current++,
          role: 'assistant',
          text: payload.reply || c.noPlaces,
          places: payload.attractions || [],
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : c.error);
    } finally {
      setLoading(false);
    }
  };

  const startChat = () => {
    if (stationId == null) return;
    setMessages([]);
    setError(null);
    setStage('chat');
    void ask('');
  };

  const resetChat = () => {
    setMessages([]);
    setInput('');
    setError(null);
    setStage('place');
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    void ask(text);
  };

  const categoryLabel = (value: string) =>
    lang === 'bm' ? BM_CATEGORY[value] || value : value;

  if (isGuest) {
    return (
      <div
        className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-6 shadow-sm"
        id="attraction-chat-locked"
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
      className="overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-sm"
      id="attraction-chat-card"
    >
      <div className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50/80 via-white to-emerald-50/60 px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white">
          <Bot className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-800">
              {c.title}
            </h4>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700">
              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              Gemini
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold text-indigo-600 ring-1 ring-indigo-100">
              {c.radius}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{c.subtitle}</p>
        </div>
      </div>

      <div className="p-5">
        {stage === 'place' && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                {c.district}
              </span>
              <select
                value={district}
                onChange={(event) => {
                  setDistrict(event.target.value);
                  setStationId(null);
                }}
                className="w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
              >
                <option value="">{c.districtPlaceholder}</option>
                {districts.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                {c.station}
              </span>
              <select
                value={stationId ?? ''}
                onChange={(event) => setStationId(Number(event.target.value) || null)}
                disabled={!district}
                className="w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="">{c.stationPlaceholder}</option>
                {districtStations.map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStage('category')}
                disabled={stationId == null}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {c.next}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {stage === 'category' && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                {c.category}
              </span>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
              >
                {CATEGORIES.map(({ id, en, bm }) => (
                  <option key={id} value={id}>
                    {lang === 'bm' ? bm : en}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setStage('place')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {c.back}
              </button>
              <button
                type="button"
                onClick={startChat}
                disabled={stationId == null}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {c.start}
              </button>
            </div>
          </div>
        )}

        {stage === 'chat' && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                {activeStations.find((station) => station.id === stationId)?.name}
                <span className="font-semibold text-slate-400">
                  · {CATEGORIES.find((item) => item.id === category)?.[lang] || category}
                </span>
              </p>
              <button
                type="button"
                onClick={resetChat}
                className="shrink-0 cursor-pointer text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
              >
                {c.change}
              </button>
            </div>

            <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl bg-slate-50/70 p-3">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-[11.5px] leading-relaxed shadow-sm ${
                      message.role === 'user'
                        ? 'rounded-br-sm bg-indigo-600 text-white'
                        : 'rounded-bl-sm border border-slate-100 bg-white text-slate-700'
                    }`}
                  >
                    <p className="whitespace-pre-line">{message.text}</p>

                    {message.role === 'assistant' && message.places && message.places.length > 0 && (
                      <ul className="mt-2 space-y-1.5">
                        {message.places.map((place, index) => (
                          <li
                            key={`${place.name}-${index}`}
                            className="rounded-xl border border-slate-100 bg-slate-50/80 p-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="flex items-center gap-1 text-[11px] font-bold text-slate-800">
                                  <Landmark className="h-3 w-3 shrink-0 text-indigo-400" aria-hidden="true" />
                                  <span className="truncate">{place.name}</span>
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-wide text-indigo-600">
                                    {categoryLabel(place.category)}
                                  </span>
                                  {place.source === 'curated' && (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-wide text-slate-500">
                                      {c.onFile}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-slate-500">
                                {place.distanceKm != null
                                  ? `${place.distanceKm} km`
                                  : c.distanceUnknown}
                              </span>
                            </div>
                            {place.description && (
                              <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                                {place.description}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-100 bg-white px-3 py-2 text-[11px] font-semibold text-slate-500 shadow-sm">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" aria-hidden="true" />
                    {c.loading}
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {!aiConfigured && (
              <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-700">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                {c.aiOffline}
              </p>
            )}

            {error && (
              <p className="mt-2 flex items-start gap-1.5 text-[10.5px] font-semibold text-red-600">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}

            <form onSubmit={submit} className="mt-3 flex items-stretch gap-2">
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={c.inputPlaceholder}
                disabled={loading}
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500 disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {c.send}
              </button>
            </form>
            <p className="mt-2 text-[9px] text-slate-400">{c.chatHint}</p>
            <p className="mt-1 text-[9px] leading-relaxed text-slate-400">{c.disclaimer}</p>
          </div>
        )}
      </div>
    </div>
  );
}

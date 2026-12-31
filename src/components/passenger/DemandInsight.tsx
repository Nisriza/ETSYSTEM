import React, { useState } from 'react';
import { User as UserIcon, HelpCircle, ChevronDown, ChevronUp } from 'lucide-react';

export type DemandLevel = 'Low' | 'Medium' | 'High' | 'Very High';

const LEVELS: DemandLevel[] = ['Low', 'Medium', 'High', 'Very High'];

export const LEVEL_COLORS: Record<DemandLevel, { text: string; bg: string; border: string; fill: string }> = {
  Low: { text: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', fill: 'bg-emerald-400' },
  Medium: { text: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', fill: 'bg-amber-400' },
  High: { text: 'text-orange-700', bg: 'bg-orange-50', border: 'border-orange-200', fill: 'bg-orange-400' },
  'Very High': { text: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200', fill: 'bg-red-500' },
};

const COPY = {
  en: {
    meterLabel: 'Expected crowd level',
    segments: ['Low', 'Medium', 'High', 'Very High'] as DemandLevel[],
    meaningTitle: 'What this means for your trip',
    meaning: {
      Low: 'Not many people usually take this route at this time. Arrive about 10 minutes before departure.',
      Medium: 'A fair number of people usually take this route at this time. Book a few days ahead if you want to choose your seat.',
      High: 'Many people usually take this route at this time. Book early, because seats can run out, and arrive 15–20 minutes before departure.',
      'Very High': 'This is one of the busiest times for this route. Book as soon as you can, or choose another train or date.',
    } as Record<DemandLevel, string>,
    howTitle: 'How is this predicted?',
    howBody:
      'We looked at past travel records for this route and learned how many people usually travel on this day of the week and in this hour. Around public holidays we adjust the number, using the newest dates from Google Calendar. Low is 50 people or fewer, Medium is 51–100, High is 101–250, and Very High is more than 250.',
    howDisclaimer: 'This counts people on your route only. The same train also carries people going to other stations, and the real crowd can be different on the day.',
  },
  bm: {
    meterLabel: 'Jangkaan tahap kesesakan',
    segments: ['Rendah', 'Sederhana', 'Tinggi', 'Sangat Tinggi'] as unknown as DemandLevel[],
    meaningTitle: 'Maksudnya untuk perjalanan anda',
    meaning: {
      Low: 'Biasanya tidak ramai orang menggunakan laluan ini pada waktu ini. Tiba kira-kira 10 minit sebelum bertolak.',
      Medium: 'Biasanya agak ramai orang menggunakan laluan ini pada waktu ini. Tempah beberapa hari lebih awal jika mahu memilih tempat duduk.',
      High: 'Biasanya ramai orang menggunakan laluan ini pada waktu ini. Tempah awal kerana tiket boleh habis, dan tiba 15–20 minit sebelum bertolak.',
      'Very High': 'Ini antara waktu paling sibuk untuk laluan ini. Tempah secepat mungkin, atau pilih tren atau tarikh lain.',
    } as Record<DemandLevel, string>,
    howTitle: 'Bagaimana ini diramal?',
    howBody:
      'Kami melihat rekod perjalanan lepas bagi laluan ini dan mempelajari berapa ramai orang biasanya bergerak pada hari dan jam ini. Berhampiran cuti umum, angka ini dilaraskan mengikut tarikh terkini dari Google Calendar. Rendah ialah 50 orang atau kurang, Sederhana 51–100, Tinggi 101–250, dan Sangat Tinggi lebih daripada 250.',
    howDisclaimer: 'Angka ini hanya mengira penumpang di laluan anda. Tren yang sama turut membawa penumpang ke stesen lain, dan kesesakan sebenar mungkin berbeza pada hari tersebut.',
  },
} as const;

function levelIndex(level: DemandLevel): number {
  return LEVELS.indexOf(level);
}

interface DemandInsightProps {
  level: DemandLevel;
  predicted?: number;
  lang: 'en' | 'bm';
}

/**
 * Interactive demand-level explainer: animated 4-segment meter, a crowd strip
 * of person icons, a per-level "what this means for your trip" card, and an
 * expandable "how is this predicted?" note. Localised EN/BM.
 */
export default function DemandInsight({ level, predicted, lang }: DemandInsightProps) {
  const c = COPY[lang];
  const safeLevel: DemandLevel = LEVEL_COLORS[level] ? level : 'Low';
  const idx = levelIndex(safeLevel);
  const colors = LEVEL_COLORS[safeLevel];
  const [showHow, setShowHow] = useState(false);

  return (
    <div className={`rounded-2xl border p-4 sm:p-5 ${colors.bg} ${colors.border}`} id="demand-insight">
      {/* Header row: label + level badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">{c.meterLabel}</p>
        <span className={`inline-flex items-center px-3 py-1 border text-xs font-extrabold rounded-full ${colors.bg} ${colors.text} ${colors.border}`}>
          {c.segments[idx]}
        </span>
      </div>

      {/* Animated 4-segment meter */}
      <div className="mt-3 flex gap-1.5" id="demand-meter" role="img" aria-label={c.segments[idx] as string}>
        {LEVELS.map((l, i) => (
          <div key={l} className="flex-1">
            <div
              className={`h-2 rounded-full transition-all duration-700 ${
                i <= idx ? colors.fill : 'bg-slate-200'
              } ${i === idx ? 'animate-pulse' : ''}`}
            />
            <p className={`mt-1 text-center text-[9px] font-extrabold uppercase tracking-wide ${
              i === idx ? colors.text : 'text-slate-400'
            }`}>
              {c.segments[i]}
            </p>
          </div>
        ))}
      </div>

      {/* Crowd strip: 4 person icons fill with the level */}
      <div className="mt-3 flex items-center gap-1.5" id="demand-crowd-strip">
        {LEVELS.map((l, i) => (
          <UserIcon
            key={l}
            className={`h-5 w-5 transition-colors duration-500 ${i <= idx ? colors.text : 'text-slate-300'}`}
            fill={i <= idx ? 'currentColor' : 'none'}
            fillOpacity={i <= idx ? 0.25 : 0}
          />
        ))}
        {typeof predicted === 'number' && (
          <span className="ml-1 text-[11px] font-bold text-slate-600 font-mono">
            ≈ {predicted} {lang === 'bm' ? 'orang di laluan ini' : 'people on this route'}
          </span>
        )}
      </div>

      {/* What this means */}
      <div className="mt-3 rounded-xl bg-white/70 border border-white/80 p-3">
        <p className={`text-[10px] font-extrabold uppercase tracking-widest ${colors.text}`}>{c.meaningTitle}</p>
        <p className="text-xs text-slate-700 mt-1 leading-relaxed">{c.meaning[safeLevel]}</p>
      </div>

      {/* How is this predicted? */}
      <button
        type="button"
        onClick={() => setShowHow(!showHow)}
        className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 hover:text-slate-800 transition cursor-pointer"
        id="demand-how-toggle"
      >
        <HelpCircle className="h-3.5 w-3.5" />
        {c.howTitle}
        {showHow ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>
      {showHow && (
        <div className="mt-2 rounded-xl bg-white/70 border border-white/80 p-3" id="demand-how-panel">
          <p className="text-[11px] text-slate-600 leading-relaxed">{c.howBody}</p>
          <p className="text-[10px] text-slate-400 mt-1.5 italic">{c.howDisclaimer}</p>
        </div>
      )}
    </div>
  );
}

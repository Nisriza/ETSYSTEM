import React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface DailyPredictions {
  /** YYYY-MM-DD, Malaysia time. */
  date: string;
  low: number;
  medium: number;
  high: number;
  veryHigh: number;
  none: number;
}

const COPY = {
  en: {
    title: 'Predictions Made by Users (Last 14 Days)',
    hint: 'How many predictions users ran each day, and how crowded the trains were predicted to be.',
    low: 'Low', medium: 'Medium', high: 'High', veryHigh: 'Very High', none: 'No estimate',
    total: 'predictions in 14 days',
    crowded: 'predicted High or Very High',
    noEstimate: 'without an estimate',
    empty: 'No predictions in the last 14 days.',
    failed: 'Could not load the predictions.',
    loading: 'Loading...',
    locale: 'en-GB',
  },
  bm: {
    title: 'Ramalan oleh Pengguna (14 Hari Lepas)',
    hint: 'Berapa banyak ramalan dibuat pengguna setiap hari, dan tahap kesesakan yang diramal.',
    low: 'Rendah', medium: 'Sederhana', high: 'Tinggi', veryHigh: 'Sangat Tinggi', none: 'Tiada anggaran',
    total: 'ramalan dalam 14 hari',
    crowded: 'diramal Tinggi atau Sangat Tinggi',
    noEstimate: 'tanpa anggaran',
    empty: 'Tiada ramalan dalam 14 hari lepas.',
    failed: 'Gagal memuatkan ramalan.',
    loading: 'Memuatkan...',
    locale: 'ms-MY',
  },
} as const;

// One hue, light to dark: the levels are ordered, so darker means more crowded.
const LEVELS = [
  { key: 'low', fill: '#a9c8ea' },
  { key: 'medium', fill: '#6b9fd6' },
  { key: 'high', fill: '#3162a6' },
  { key: 'veryHigh', fill: '#172f55' },
  { key: 'none', fill: '#e2e8f0' },
] as const;

interface PredictionChartProps {
  lang: 'en' | 'bm';
  loading: boolean;
  /** null or undefined when the numbers could not be read. */
  data?: DailyPredictions[] | null;
}

export default function PredictionChart({ lang, loading, data }: PredictionChartProps) {
  const c = COPY[lang];
  const sum = (pick: (d: DailyPredictions) => number) => (data ?? []).reduce((n, d) => n + pick(d), 0);
  const crowded = sum((d) => d.high + d.veryHigh);
  const none = sum((d) => d.none);
  const total = sum((d) => d.low + d.medium) + crowded + none;
  const day = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(c.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });

  return (
    <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-100 shadow-sm p-6" id="prediction-chart">
      <h4 className="font-display font-extrabold text-sm text-slate-800">{c.title}</h4>
      <p className="mt-1 text-xs text-slate-500">{c.hint}</p>
      {!data || total === 0 ? (
        <div className="text-center py-24 text-slate-500 text-xs">
          {loading ? c.loading : data ? c.empty : c.failed}
        </div>
      ) : (
        <>
          <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600" id="prediction-totals">
            <span><b className="text-slate-900">{total}</b> {c.total}</span>
            <span><b className="text-slate-900">{crowded}</b> {c.crowded}</span>
            {none > 0 && <span><b className="text-slate-900">{none}</b> {c.noEstimate}</span>}
          </p>
          <div className="mt-3 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef2f7" />
                <XAxis dataKey="date" tickFormatter={day} tick={{ fontSize: 10 }} stroke="#64748b" tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} stroke="#64748b" axisLine={false} tickLine={false} />
                <Tooltip
                  labelFormatter={(label) => day(String(label))}
                  cursor={{ fill: '#f1f5f9' }}
                  itemStyle={{ color: '#334155' }}
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend
                  height={40}
                  itemSorter={null}
                  iconType="square"
                  iconSize={10}
                  formatter={(value) => <span className="text-[11px] text-slate-600">{value}</span>}
                />
                {LEVELS.map(({ key, fill }) => (
                  <Bar key={key} dataKey={key} name={c[key]} stackId="level" fill={fill} stroke="#ffffff" strokeWidth={1} maxBarSize={28} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}

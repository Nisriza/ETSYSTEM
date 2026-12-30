import React, { useEffect, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertCircle, BarChart3, Clock, Loader2 } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { stateLabel } from '../shared/EtsNetworkMap.tsx';

interface Analytics {
  /** null when there is no historical data at all. */
  month: number | null;
  year: number | null;
  /** Months that have data, newest first. `days` = how many dates are recorded. */
  available: { month: number; year: number; days: number }[];
  byState: { state: string; ridership: number }[];
  byHour: { hour: number; passengers: number }[];
}

const COPY = {
  en: {
    locale: 'en-GB',
    title: 'Past Ridership',
    hint: 'Choose a year and month. Every chart and table on this page changes with it.',
    year: 'Year',
    month: 'Month',
    period: (label: string, days: number) => `${label} · ${days} ${days === 1 ? 'day' : 'days'} of data`,
    total: 'passengers',
    byState: 'Ridership by State',
    byStateHint: 'Passengers who boarded at stations in each state.',
    byHour: 'Passengers by Time of Day',
    byHourHint: (peak: string) => `Total passengers in each departure hour. Busiest hour: ${peak}.`,
    ranked: 'Ranked Transit by State',
    rank: 'Rank',
    state: 'State',
    ridership: 'Total Ridership',
    share: 'Share',
    other: 'Other',
    loading: 'Loading ridership data...',
    empty: 'There is no past ridership data yet.',
    failed: 'Could not load the ridership data.',
    retry: 'Try again',
  },
  bm: {
    locale: 'ms-MY',
    title: 'Data Penumpang Lepas',
    hint: 'Pilih tahun dan bulan. Semua carta dan jadual di halaman ini akan ikut berubah.',
    year: 'Tahun',
    month: 'Bulan',
    period: (label: string, days: number) => `${label} · data ${days} hari`,
    total: 'penumpang',
    byState: 'Penumpang mengikut Negeri',
    byStateHint: 'Penumpang yang menaiki tren di stesen dalam setiap negeri.',
    byHour: 'Penumpang mengikut Waktu',
    byHourHint: (peak: string) => `Jumlah penumpang bagi setiap jam berlepas. Waktu paling sibuk: ${peak}.`,
    ranked: 'Kedudukan Penumpang mengikut Negeri',
    rank: 'Kedudukan',
    state: 'Negeri',
    ridership: 'Jumlah Penumpang',
    share: 'Peratus',
    other: 'Lain-lain',
    loading: 'Memuatkan data penumpang...',
    empty: 'Belum ada data penumpang lepas.',
    failed: 'Gagal memuatkan data penumpang.',
    retry: 'Cuba lagi',
  },
} as const;

const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

export default function RidershipAnalytics({ lang, token }: { lang: 'en' | 'bm'; token: string }) {
  const c = COPY[lang];
  const [data, setData] = useState<Analytics | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  // Quick clicks can answer out of order; only the last request counts.
  const latest = useRef(0);

  const load = async (month?: number, year?: number) => {
    const request = ++latest.current;
    setLoading(true);
    setFailed(false);
    try {
      const query = month && year ? `?month=${month}&year=${year}` : '';
      const res = await apiFetch(`/api/operator/analytics${query}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`Analytics returned ${res.status}`);
      const next: Analytics = await res.json();
      if (request === latest.current) setData(next);
    } catch (e) {
      console.error(e);
      if (request === latest.current) setFailed(true);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const monthName = (month: number) => new Date(2000, month - 1, 1).toLocaleDateString(c.locale, { month: 'long' });
  const number = (n: number) => n.toLocaleString('en-US');

  if (!data || data.month === null || data.year === null) {
    return (
      <div className="text-center py-20 bg-white border border-slate-100 rounded-2xl shadow-sm text-xs text-slate-500" id="analytics-status">
        {loading ? <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto" /> : <AlertCircle className="w-10 h-10 text-slate-300 mx-auto" />}
        <p className="mt-2 font-semibold">{loading ? c.loading : failed ? c.failed : c.empty}</p>
        {failed && (
          <button type="button" onClick={() => load()} className="mt-3 font-bold text-indigo-600 cursor-pointer">{c.retry}</button>
        )}
      </div>
    );
  }

  const { month, year, available } = data;
  const years = [...new Set(available.map((a) => a.year))];
  const monthsOf = (y: number) => available.filter((a) => a.year === y).map((a) => a.month).sort((a, b) => a - b);
  const days = available.find((a) => a.month === month && a.year === year)?.days ?? 0;
  const total = data.byState.reduce((sum, s) => sum + s.ridership, 0);
  const states = data.byState.map((s) => ({ ...s, label: s.state === 'Other' ? c.other : stateLabel(s.state, lang) }));
  const hours = data.byHour.map((h) => ({ ...h, label: clock(h.hour) }));
  const peak = data.byHour.reduce((a, b) => (b.passengers > a.passengers ? b : a), data.byHour[0]);

  const chooseYear = (y: number) => {
    const months = monthsOf(y);
    load(months.includes(month) ? month : months[months.length - 1], y);
  };
  const selectClass = 'mt-1 block border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 focus:outline-none focus:border-indigo-500';

  return (
    <div className="space-y-8" id="analytics-grid">
      <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex flex-wrap items-end justify-between gap-4" id="analytics-header">
        <div>
          <h3 className="font-display font-extrabold text-slate-800 text-lg">{c.title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{c.hint}</p>
          <p className="mt-3 text-sm text-slate-600" id="analytics-period">
            <b className="text-slate-900">{number(total)}</b> {c.total} · {c.period(`${monthName(month)} ${year}`, days)}
          </p>
          {failed && <p role="alert" className="mt-2 text-xs font-semibold text-red-700">{c.failed}</p>}
        </div>
        <div className="flex items-end gap-3">
          {loading && <Loader2 className="mb-2.5 h-4 w-4 animate-spin text-indigo-600" aria-label={c.loading} />}
          <label className="text-xs font-semibold text-slate-500">
            {c.year}
            <select id="analytics-year" value={year} onChange={(e) => chooseYear(Number(e.target.value))} className={selectClass}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-500">
            {c.month}
            <select id="analytics-month" value={month} onChange={(e) => load(Number(e.target.value), year)} className={selectClass}>
              {monthsOf(year).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className={`space-y-8 transition-opacity ${loading ? 'opacity-50' : ''}`}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8" id="op-charts-row">
          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm" id="chart-routes-wrapper">
            <h4 className="font-display font-extrabold text-slate-800 text-sm flex items-center gap-1.5">
              <BarChart3 className="h-4 w-4 text-indigo-500" /> {c.byState}
            </h4>
            <p className="mt-1 mb-4 text-xs text-slate-500">{c.byStateHint}</p>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={states} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke="#eef2f7" />
                  <XAxis type="number" tickFormatter={number} tick={{ fontSize: 10 }} stroke="#64748b" tickLine={false} />
                  <YAxis type="category" dataKey="label" width={104} interval={0} tick={{ fontSize: 11 }} stroke="#64748b" tickLine={false} />
                  <Tooltip formatter={(v) => number(Number(v))} cursor={{ fill: '#f1f5f9' }} contentStyle={{ fontSize: 12 }} />
                  <Bar dataKey="ridership" name={c.ridership} fill="#3162a6" radius={[0, 4, 4, 0]} maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm" id="chart-hours-wrapper">
            <h4 className="font-display font-extrabold text-slate-800 text-sm flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-indigo-500" /> {c.byHour}
            </h4>
            <p className="mt-1 mb-4 text-xs text-slate-500">{peak ? c.byHourHint(clock(peak.hour)) : ''}</p>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hours} margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#eef2f7" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} stroke="#64748b" tickLine={false} />
                  <YAxis tickFormatter={number} tick={{ fontSize: 10 }} stroke="#64748b" axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => number(Number(v))} cursor={{ fill: '#f1f5f9' }} contentStyle={{ fontSize: 12 }} />
                  <Bar dataKey="passengers" name={c.ridership} fill="#3162a6" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm" id="table-busiest-wrapper">
          <h4 className="font-display font-extrabold text-slate-800 text-sm">{c.ranked}</h4>
          <p className="mt-1 mb-4 text-xs text-slate-500">{monthName(month)} {year}</p>
          <div className="overflow-x-auto rounded-xl">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100">
                  <th className="p-3">{c.rank}</th>
                  <th className="p-3">{c.state}</th>
                  <th className="p-3 text-right">{c.ridership}</th>
                  <th className="p-3 text-right">{c.share}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 font-semibold text-slate-700">
                {states.map((s, i) => (
                  <tr key={s.state}>
                    <td className="p-3 text-slate-500">#{i + 1}</td>
                    <td className="p-3 font-bold text-slate-800">{s.label}</td>
                    <td className="p-3 text-right">{number(s.ridership)}</td>
                    <td className="p-3 text-right">{total ? ((s.ridership / total) * 100).toFixed(1) : '0.0'}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

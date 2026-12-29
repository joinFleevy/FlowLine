import { Fragment, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { ActivityBreakdownPanel } from '../components/ActivityBreakdownPanel';
import { displayTarget, formatDuration, msToHoursNum } from '../lib/format';
import type { ReportData, ReportRange } from '../types/flowline';

type ReportTab = 'trends' | 'categories' | 'activity';

interface ReportsViewProps {
  anchorDay: string;
  refreshTick: number;
}

export function ReportsView({ anchorDay, refreshTick }: ReportsViewProps) {
  const [range, setRange] = useState<ReportRange>('week');
  const [subTab, setSubTab] = useState<ReportTab>('trends');
  const [report, setReport] = useState<ReportData | null>(null);
  const [targetHours, setTargetHours] = useState(8);
  const [search, setSearch] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [expandedApps, setExpandedApps] = useState<Record<string, boolean>>({});

  useEffect(() => {
    window.flowline.getReport(range, anchorDay).then(setReport);
    window.flowline.getSettings().then((s) => setTargetHours(s.daily_target_min / 60));
  }, [range, anchorDay, refreshTick]);

  const handleExport = async (format: 'csv' | 'json') => {
    const res = await window.flowline.exportData(format, range, anchorDay);
    if (res.ok && res.path) {
      setExportMsg(`Saved to ${res.path}`);
      setTimeout(() => setExportMsg(null), 5000);
    }
  };

  const toggleApp = (key: string) =>
    setExpandedApps((prev) => ({ ...prev, [key]: !prev[key] }));

  const dailyChartData =
    report?.daily_series.map((d) => ({
      day: d.day.slice(5),
      productiveHrs: msToHoursNum(d.focus_ms),
      distractingHrs: msToHoursNum(d.distraction_ms),
    })) ?? [];

  const totalActive = (report?.totals.work_ms ?? 0) + (report?.totals.distraction_ms ?? 0);
  const wastedPct = totalActive > 0 ? Math.round(((report?.totals.distraction_ms ?? 0) / totalActive) * 100) : 0;

  const filteredApps = (report?.top_apps ?? []).filter((a) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.app_name.toLowerCase().includes(q) ||
      (a.domain ?? '').toLowerCase().includes(q) ||
      a.category_name.toLowerCase().includes(q)
    );
  });

  const tooltipStyle = {
    backgroundColor: '#0F1316',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 10,
    fontSize: 12,
    color: '#EDF2F4',
  };

  return (
    <div className="max-w-[1040px] mx-auto flex flex-col gap-6">
      {/* Top Range + Sub-View Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-0.5 bg-[#0F1316] border border-white/[0.06] rounded-xl p-1">
            {(['day', 'week', 'month'] as ReportRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1 rounded-lg text-[12px] font-medium capitalize transition-colors cursor-pointer ${
                  range === r ? 'bg-[#10B981] text-[#04150E] font-semibold' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 bg-[#0F1316] border border-white/[0.06] rounded-xl p-1">
            {(
              [
                { id: 'trends', label: 'Trends' },
                { id: 'categories', label: 'Categories' },
                { id: 'activity', label: 'Detailed Activity' },
              ] as Array<{ id: ReportTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                  subTab === t.id ? 'bg-white/[0.08] text-[#EDF2F4]' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {exportMsg && <span className="text-[12px] text-[#34D399] mr-1">{exportMsg}</span>}
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F1316] border border-white/[0.07] hover:border-white/[0.14] text-[12px] text-[#C8D3D6] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F1316] border border-white/[0.07] hover:border-white/[0.14] text-[12px] text-[#C8D3D6] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
        </div>
      </div>

      {/* 4 Clean Summary Numbers */}
      <section className="panel-surface p-5 grid grid-cols-2 sm:grid-cols-4 gap-6">
        <div>
          <div className="text-[12px] text-[#8A99A0]">Avg Focus Score</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#34D399]">
            {report?.totals.avg_focus_score ?? '—'}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[#8A99A0]">Productive Time</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EDF2F4]">
            {formatDuration(report?.totals.focus_ms ?? 0)}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[#8A99A0]">Distracting Time</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold tabular-nums text-[#F87171]">
              {formatDuration(report?.totals.distraction_ms ?? 0)}
            </span>
            <span className="text-[12px] text-[#8A99A0] tabular-nums">{wastedPct}%</span>
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[#8A99A0]">App Switches</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EDF2F4]">
            {report?.totals.context_switches ?? 0}
          </div>
        </div>
      </section>

      {subTab === 'trends' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="panel-surface p-5">
            <h2 className="text-[14px] font-semibold text-[#EDF2F4] mb-4">Productive vs. Distracting Hours</h2>
            <div className="h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData}>
                  <CartesianGrid stroke="rgba(255,255,255,0.045)" vertical={false} />
                  <XAxis dataKey="day" stroke="#5C6B73" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#5C6B73" fontSize={11} tickLine={false} axisLine={false} unit="h" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <ReferenceLine y={targetHours} stroke="#34D399" strokeDasharray="4 4" strokeOpacity={0.45} />
                  <Bar dataKey="productiveHrs" name="Productive (h)" fill="#10B981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="distractingHrs" name="Distracting (h)" fill="#F87171" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="panel-surface p-5">
            <h2 className="text-[14px] font-semibold text-[#EDF2F4] mb-4">Best Hours of the Day</h2>
            <div className="h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report?.peak_hours ?? []}>
                  <CartesianGrid stroke="rgba(255,255,255,0.045)" vertical={false} />
                  <XAxis
                    dataKey="hour"
                    ticks={[0, 3, 6, 9, 12, 15, 18, 21]}
                    tickFormatter={(h: number) => `${h}h`}
                    stroke="#5C6B73"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis stroke="#5C6B73" fontSize={11} tickLine={false} axisLine={false} unit="m" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="focus_min" name="Productive (m)" fill="#10B981" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="distraction_min" name="Distracting (m)" fill="#F87171" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {subTab === 'categories' && (
        <div className="panel-surface p-6">
          <h2 className="text-[14px] font-semibold text-[#EDF2F4] mb-5">Time by Category</h2>
          {(report?.categories.length ?? 0) === 0 ? (
            <p className="py-8 text-center text-[13px] text-[#8A99A0]">No activity recorded in this range.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-8 items-center">
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={report?.categories}
                      dataKey="total_ms"
                      nameKey="name"
                      innerRadius={58}
                      outerRadius={90}
                      paddingAngle={2}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {report?.categories.map((cat) => (
                        <Cell key={cat.category_id} fill={cat.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatDuration(val)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-col divide-y divide-white/[0.055]">
                {report?.categories.map((c) => (
                  <div key={c.category_id} className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="text-[#EDF2F4] font-medium truncate">{c.name}</span>
                    </span>
                    <span className="text-[#C8D3D6] tabular-nums shrink-0">
                      {formatDuration(c.total_ms)} <span className="text-[#8A99A0] ml-1.5">{c.pct}%</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'activity' && (
        <div className="flex flex-col gap-6">
          <ActivityBreakdownPanel items={report?.activity_breakdown ?? []} title="Videos, Messaging & Specific Pages" />

          <div className="panel-surface overflow-hidden">
            <div className="p-4 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[14px] font-semibold text-[#EDF2F4]">All Apps & Websites</h2>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter apps or domains..."
                className="w-60 px-3 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.08] text-[12px] text-[#EDF2F4] placeholder-[#5C6B73]"
              />
            </div>
            <div className="table-wrapper max-h-[380px]" tabIndex={0} role="region" aria-label="Top apps and websites table">
              <table className="data-table responsive-stack">
                <thead>
                  <tr>
                    <th>App / Website</th>
                    <th>Category</th>
                    <th>Impact</th>
                    <th>Visits</th>
                    <th style={{ textAlign: 'right' }}>Total Time</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApps.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center text-[#8A99A0] py-8">
                        No activity recorded in this range.
                      </td>
                    </tr>
                  ) : (
                    filteredApps.map((a) => {
                      const hasDetails = a.details && a.details.length > 0;
                      const isOpen = Boolean(expandedApps[a.key]);
                      const impactLabel = a.mode === 'focus' ? 'Productive' : a.mode === 'distraction' ? 'Distracting' : 'Neutral';
                      return (
                        <Fragment key={a.key}>
                          <tr onClick={() => hasDetails && toggleApp(a.key)} className={hasDetails ? 'cursor-pointer' : undefined}>
                            <td data-label="App / Website" className="font-medium text-[#EDF2F4]">
                              <span className="inline-flex items-center gap-1.5">
                                {hasDetails && (
                                  isOpen
                                    ? <ChevronDown className="w-3.5 h-3.5 text-[#8A99A0] shrink-0" />
                                    : <ChevronRight className="w-3.5 h-3.5 text-[#8A99A0] shrink-0" />
                                )}
                                {displayTarget(a.app_name, a.domain)}
                              </span>
                            </td>
                            <td data-label="Category">
                              <span className="inline-flex items-center gap-1.5 text-[12px]" style={{ color: a.category_color }}>
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: a.category_color }} />
                                {a.category_name}
                              </span>
                            </td>
                            <td data-label="Impact" className="text-[#8A99A0]">{impactLabel}</td>
                            <td data-label="Visits" className="tabular-nums text-[#8A99A0]">{a.sessions_count}</td>
                            <td data-label="Total Time" className="tabular-nums font-medium text-[#EDF2F4]" style={{ textAlign: 'right' }}>
                              {formatDuration(a.total_ms)}
                            </td>
                          </tr>
                          {isOpen && hasDetails && (
                            <tr className="bg-[#0F1316]/70">
                              <td colSpan={5} style={{ padding: '8px 18px 12px 34px' }}>
                                <div className="flex flex-col gap-1.5">
                                  {a.details.map((d) => (
                                    <div key={d.title} className="flex items-center justify-between gap-3 text-[12px]">
                                      <span className="text-[#C8D3D6] truncate" title={d.title}>{d.title}</span>
                                      <span className="text-[#8A99A0] tabular-nums shrink-0">
                                        {d.visits > 1 ? `${d.visits}× · ` : ''}{formatDuration(d.total_ms)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

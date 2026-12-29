import { Fragment, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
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

interface ReportsViewProps {
  anchorDay: string;
  refreshTick: number;
}

export function ReportsView({ anchorDay, refreshTick }: ReportsViewProps) {
  const [range, setRange] = useState<ReportRange>('week');
  const [report, setReport] = useState<ReportData | null>(null);
  const [targetHours, setTargetHours] = useState(8);
  const [search, setSearch] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [expandedApps, setExpandedApps] = useState<Record<string, boolean>>({});

  const toggleApp = (key: string) =>
    setExpandedApps((prev) => ({ ...prev, [key]: !prev[key] }));

  useEffect(() => {
    window.flowline.getReport(range, anchorDay).then(setReport);
    window.flowline.getSettings().then((s) => setTargetHours(s.daily_target_min / 60));
  }, [range, anchorDay, refreshTick]);

  const handleExport = async (format: 'csv' | 'json') => {
    const res = await window.flowline.exportData(format, range, anchorDay);
    if (res.ok && res.path) {
      setExportMsg(`Exported to ${res.path}`);
      setTimeout(() => setExportMsg(null), 5000);
    }
  };

  const dailyChartData =
    report?.daily_series.map((d) => ({
      day: d.day.slice(5),
      score: d.focus_score ?? 0,
      workHrs: msToHoursNum(d.work_ms),
      wastedHrs: msToHoursNum(d.distraction_ms),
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
    backgroundColor: '#0F1315',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 10,
    fontSize: 12,
    color: '#EEF2F3',
  };

  return (
    <div className="max-w-[1260px] mx-auto flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-[#0F1315] border border-white/[0.065] rounded-xl p-1">
          {(['day', 'week', 'month'] as ReportRange[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium capitalize transition-colors cursor-pointer ${
                range === r ? 'bg-[#10B981] text-[#04150E] font-semibold' : 'text-[#8D9A9E] hover:text-[#EEF2F3]'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {exportMsg && <span className="text-[12px] text-[#34D399] mr-2">{exportMsg}</span>}
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F1315] border border-white/[0.08] hover:border-white/[0.15] text-[12px] text-[#D8E1E3] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F1315] border border-white/[0.08] hover:border-white/[0.15] text-[12px] text-[#D8E1E3] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      <div className="panel-surface p-5 grid grid-cols-2 sm:grid-cols-4 gap-5">
        <div>
          <div className="text-[12px] text-[#8D9A9E]">Avg Focus Score</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#34D399]">
            {report?.totals.avg_focus_score ?? '—'}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[#8D9A9E]">Total Work Time</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EEF2F3]">
            {formatDuration(report?.totals.work_ms ?? 0)}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[#8D9A9E]">Total Time Wasted</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold tabular-nums text-[#FB7185]">
              {formatDuration(report?.totals.distraction_ms ?? 0)}
            </span>
            <span className="text-[12px] text-[#8D9A9E] tabular-nums">{wastedPct}%</span>
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[#8D9A9E]">Context Switches</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EEF2F3]">
            {report?.totals.context_switches ?? 0}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="panel-surface p-5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] mb-4">Work vs. Wasted Hours</h2>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyChartData}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="day" stroke="#5F6D72" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#5F6D72" fontSize={11} tickLine={false} axisLine={false} unit="h" />
                <Tooltip contentStyle={tooltipStyle} />
                <ReferenceLine y={targetHours} stroke="#34D399" strokeDasharray="4 4" strokeOpacity={0.5} />
                <Bar dataKey="workHrs" name="Work (h)" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="wastedHrs" name="Wasted (h)" fill="#F43F5E" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel-surface p-5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] mb-4">Focus Score Trend</h2>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyChartData}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="day" stroke="#5F6D72" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} stroke="#5F6D72" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="score" name="Focus Score" stroke="#10B981" fill="#10B981" fillOpacity={0.18} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel-surface p-5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] mb-4">Category Breakdown</h2>
          {(report?.categories.length ?? 0) === 0 ? (
            <div className="h-[210px] flex items-center justify-center text-[13px] text-[#8D9A9E]">
              Not enough activity yet
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={report?.categories}
                      dataKey="total_ms"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {report?.categories.map((cat) => (
                        <Cell key={cat.category_id} fill={cat.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatDuration(val)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-col gap-2 text-[12px]">
                {report?.categories.map((c) => (
                  <div key={c.category_id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="text-[#D8E1E3] truncate">{c.name}</span>
                    </span>
                    <span className="text-[#8D9A9E] tabular-nums shrink-0">
                      {formatDuration(c.total_ms)} ({c.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="panel-surface p-5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] mb-4">Peak Focus Hours</h2>
          <div className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report?.peak_hours ?? []}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="hour" stroke="#5F6D72" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="#5F6D72" fontSize={11} tickLine={false} axisLine={false} unit="m" />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="focus_min" name="Focus (m)" fill="#10B981" radius={[3, 3, 0, 0]} />
                <Bar dataKey="distraction_min" name="Wasted (m)" fill="#F43F5E" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <ActivityBreakdownPanel
        items={report?.activity_breakdown ?? []}
        title="Videos & Messaging Breakdown"
      />

      <div className="panel-surface overflow-hidden">
        <div className="p-4 border-b border-white/[0.065] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">All Apps & Websites</h2>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter apps or domains..."
            className="w-60 px-3 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.08] text-[12px] text-[#EEF2F3] placeholder-[#5F6D72]"
          />
        </div>
        <div className="table-wrapper max-h-[360px]" tabIndex={0} role="region" aria-label="Top apps and websites table">
          <table className="data-table responsive-stack">
            <thead>
              <tr>
                <th>App / Domain</th>
                <th>Category</th>
                <th>Mode</th>
                <th>Slices</th>
                <th style={{ textAlign: 'right' }}>Total Time</th>
              </tr>
            </thead>
            <tbody>
              {filteredApps.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center text-[#8D9A9E] py-8">
                    No activity recorded in this range.
                  </td>
                </tr>
              ) : (
                filteredApps.map((a) => {
                  const hasDetails = a.details && a.details.length > 0;
                  const isOpen = Boolean(expandedApps[a.key]);
                  return (
                    <Fragment key={a.key}>
                      <tr
                        onClick={() => hasDetails && toggleApp(a.key)}
                        className={hasDetails ? 'cursor-pointer' : undefined}
                      >
                        <td data-label="App / Domain" className="font-medium text-[#EEF2F3]">
                          <span className="inline-flex items-center gap-1.5">
                            {hasDetails && (
                              isOpen
                                ? <ChevronDown className="w-3.5 h-3.5 text-[#8D9A9E] shrink-0" />
                                : <ChevronRight className="w-3.5 h-3.5 text-[#8D9A9E] shrink-0" />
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
                        <td data-label="Mode" className="capitalize text-[#8D9A9E]">{a.mode}</td>
                        <td data-label="Slices" className="tabular-nums text-[#8D9A9E]">{a.sessions_count}</td>
                        <td data-label="Total Time" className="tabular-nums font-medium text-[#EEF2F3]" style={{ textAlign: 'right' }}>
                          {formatDuration(a.total_ms)}
                        </td>
                      </tr>
                      {isOpen && hasDetails && (
                        <tr className="bg-[#0F1315]/70">
                          <td colSpan={5} style={{ padding: '8px 18px 12px 34px' }}>
                            <div className="flex flex-col gap-1.5">
                              {a.details.map((d) => (
                                <div key={d.title} className="flex items-center justify-between gap-3 text-[12px]">
                                  <span className="text-[#C8D3D6] truncate" title={d.title}>{d.title}</span>
                                  <span className="text-[#8D9A9E] tabular-nums shrink-0">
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
  );
}

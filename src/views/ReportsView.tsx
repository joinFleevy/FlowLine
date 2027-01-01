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
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Flame,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { ActivityBreakdownPanel } from '../components/ActivityBreakdownPanel';
import { displayTarget, formatDuration, formatShortDate, formatShortHour, msToHoursNum } from '../lib/format';
import type { AppStat, ReportData, ReportRange } from '../types/flowline';

type ReportTab = 'overview' | 'categories' | 'activity';

interface ReportsViewProps {
  anchorDay: string;
  refreshTick: number;
}

function formatHourWindow(hour: number): string {
  const next = (hour + 1) % 24;
  return `${formatShortHour(hour)} – ${formatShortHour(next)}`;
}

function formatSignedDeltaMs(cur: number, prev: number): string | null {
  if (prev <= 0) return null;
  const diff = cur - prev;
  if (Math.abs(diff) < 60_000) return 'Same';
  return `${diff > 0 ? '+' : '-'}${formatDuration(Math.abs(diff))}`;
}

export function ReportsView({ anchorDay, refreshTick }: ReportsViewProps) {
  const [range, setRange] = useState<ReportRange>('week');
  const [subTab, setSubTab] = useState<ReportTab>('overview');
  const [report, setReport] = useState<ReportData | null>(null);
  const [targetHours, setTargetHours] = useState(8);
  const [search, setSearch] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [expandedApps, setExpandedApps] = useState<Record<string, boolean>>({});
  const [localRefresh, setLocalRefresh] = useState(0);

  const slowRefreshBucket = Math.floor(refreshTick / 6);

  useEffect(() => {
    window.flowline.getReport(range, anchorDay).then(setReport);
    window.flowline.getSettings().then((s) => setTargetHours(s.daily_target_min / 60));
  }, [range, anchorDay, slowRefreshBucket, localRefresh]);

  const handleExport = async (format: 'csv' | 'json') => {
    const res = await window.flowline.exportData(format, range, anchorDay);
    if (res.ok && res.path) {
      setExportMsg(`Saved to ${res.path}`);
      setTimeout(() => setExportMsg(null), 5000);
    }
  };

  const toggleApp = (key: string) =>
    setExpandedApps((prev) => ({ ...prev, [key]: !prev[key] }));

  const flipItemMode = async (item: AppStat, title: string, url: string | null, isDist: boolean) => {
    await window.flowline.setContextOverride({
      app_name: item.app_name,
      domain: item.domain,
      title,
      url,
      mode: isDist ? 'focus' : 'distraction',
    });
    setLocalRefresh((n) => n + 1);
  };

  const dailyChartData =
    report?.daily_series.map((d) => ({
      day: d.day.slice(5),
      fullDay: d.day,
      productiveHrs: msToHoursNum(d.focus_ms),
      distractingHrs: msToHoursNum(d.distraction_ms),
      score: d.focus_score,
      switches: d.context_switches,
    })) ?? [];

  const totalActiveMs = (report?.totals.work_ms ?? 0) + (report?.totals.distraction_ms ?? 0);
  const productivePct = totalActiveMs > 0 ? Math.round(((report?.totals.focus_ms ?? 0) / totalActiveMs) * 100) : 0;
  const wastedPct = totalActiveMs > 0 ? Math.round(((report?.totals.distraction_ms ?? 0) / totalActiveMs) * 100) : 0;
  const activeHours = totalActiveMs / 3_600_000;
  const switchesPerHour = activeHours >= 0.25 ? Math.round((report?.totals.context_switches ?? 0) / activeHours) : 0;

  const scoreDelta =
    report?.totals.avg_focus_score !== null &&
    report?.totals.avg_focus_score !== undefined &&
    report?.previous_totals.avg_focus_score !== null &&
    report?.previous_totals.avg_focus_score !== undefined
      ? report.totals.avg_focus_score - report.previous_totals.avg_focus_score
      : null;

  const focusDeltaLabel = report ? formatSignedDeltaMs(report.totals.focus_ms, report.previous_totals.focus_ms) : null;
  const distDeltaLabel = report
    ? formatSignedDeltaMs(report.totals.distraction_ms, report.previous_totals.distraction_ms)
    : null;

  const topWorkTool = report?.top_productive[0] ?? null;
  const topLeakTool = report?.top_wasters[0] ?? null;

  const activeDayRows = (report?.daily_series ?? [])
    .filter((d) => d.work_ms + d.distraction_ms + d.break_ms > 0)
    .slice()
    .reverse();

  const maxDailyHrs = Math.max(
    1,
    ...dailyChartData.map((d) => Math.max(d.productiveHrs, d.distractingHrs)),
  );
  const yAxisMax = Math.ceil(maxDailyHrs * 2) / 2;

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

  const renderRankedList = (items: AppStat[], variant: 'work' | 'leak') => {
    if (items.length === 0) {
      return (
        <p className="py-6 text-center text-[13px] text-[#8A99A0]">
          {variant === 'work' ? 'No productive activity logged in this range.' : 'No distracting activity logged in this range.'}
        </p>
      );
    }
    const maxMs = Math.max(1, items[0].total_ms);
    const accent = variant === 'work' ? '#10B981' : '#F87171';
    const textAccent = variant === 'work' ? '#34D399' : '#F87171';

    return (
      <div className="flex flex-col divide-y divide-white/[0.055]">
        {items.slice(0, 6).map((item) => {
          const pct = Math.round((item.total_ms / maxMs) * 100);
          const hasDetails = item.details && item.details.length > 0;
          const isOpen = Boolean(expandedApps[`${variant}:${item.key}`]);
          return (
            <div key={item.key} className="py-2.5">
              <div
                onClick={() => hasDetails && toggleApp(`${variant}:${item.key}`)}
                className={hasDetails ? 'cursor-pointer' : undefined}
              >
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="flex items-center gap-2 min-w-0">
                    {hasDetails && (
                      isOpen
                        ? <ChevronDown className="w-3.5 h-3.5 text-[#8A99A0] shrink-0" />
                        : <ChevronRight className="w-3.5 h-3.5 text-[#8A99A0] shrink-0" />
                    )}
                    <span className="font-medium text-[#EDF2F4] truncate">
                      {displayTarget(item.app_name, item.domain)}
                    </span>
                    <span className="text-[11px] text-[#8A99A0] shrink-0">{item.category_name}</span>
                  </span>
                  <span className="tabular-nums font-medium shrink-0" style={{ color: textAccent }}>
                    {formatDuration(item.total_ms)}
                  </span>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-white/[0.05] overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, backgroundColor: accent }} />
                </div>
              </div>
              {isOpen && hasDetails && (
                <div className="mt-2 pl-5 flex flex-col gap-1.5 border-l border-white/[0.07]">
                  {item.details.slice(0, 5).map((d) => {
                    const isDist = d.mode === 'distraction';
                    return (
                      <div key={d.title} className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="text-[#C8D3D6] truncate" title={d.title}>{d.title}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void flipItemMode(item, d.title, d.url, isDist);
                            }}
                            className="text-[10px] px-1.5 py-0.5 rounded border border-white/[0.08] text-[#8A99A0] hover:text-[#EDF2F4] cursor-pointer"
                          >
                            {isDist ? 'Mark Work' : 'Mark Leak'}
                          </button>
                          <span className="text-[#8A99A0] tabular-nums">{formatDuration(d.total_ms)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="max-w-[1240px] mx-auto flex flex-col gap-5 pb-8">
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
                { id: 'overview', label: 'Overview' },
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

          {report && (
            <span className="text-[12px] text-[#5C6B73] tabular-nums">
              {report.start_day === report.end_day
                ? formatShortDate(report.end_day)
                : `${formatShortDate(report.start_day)} – ${formatShortDate(report.end_day)}`}
              {report.insights.active_days > 0 && ` · ${report.insights.active_days} active ${report.insights.active_days === 1 ? 'day' : 'days'}`}
            </span>
          )}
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

      {/* 6 Summary KPIs with Period Deltas & Context */}
      <section className="panel-surface p-5 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-5">
        <div>
          <div className="text-[12px] text-[#8A99A0]">Avg Focus Score</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold tabular-nums text-[#34D399]">
              {report?.totals.avg_focus_score ?? '—'}
            </span>
            {scoreDelta !== null && (
              <span className={`text-[11px] tabular-nums font-medium ${scoreDelta >= 0 ? 'text-[#34D399]' : 'text-[#F87171]'}`}>
                {scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6B73]">out of 100</div>
        </div>

        <div>
          <div className="text-[12px] text-[#8A99A0]">Productive Time</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold tabular-nums text-[#EDF2F4]">
              {formatDuration(report?.totals.focus_ms ?? 0)}
            </span>
            <span className="text-[11px] text-[#34D399] tabular-nums">{productivePct}%</span>
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6B73] tabular-nums">
            {focusDeltaLabel
              ? `${focusDeltaLabel} vs prev`
              : report?.insights.avg_daily_focus_ms
                ? `${formatDuration(report.insights.avg_daily_focus_ms)} / active day`
                : 'No productive time'}
          </div>
        </div>

        <div>
          <div className="text-[12px] text-[#8A99A0]">Distracting Time</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold tabular-nums text-[#F87171]">
              {formatDuration(report?.totals.distraction_ms ?? 0)}
            </span>
            <span className="text-[11px] text-[#8A99A0] tabular-nums">{wastedPct}%</span>
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6B73] tabular-nums">
            {distDeltaLabel ? `${distDeltaLabel} vs prev` : `of ${formatDuration(totalActiveMs)} active`}
          </div>
        </div>

        <div>
          <div className="text-[12px] text-[#8A99A0]">Longest Streak</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EDF2F4]">
            {report?.insights.longest_streak_ms ? formatDuration(report.insights.longest_streak_ms) : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6B73] tabular-nums">
            {report?.insights.focus_sessions_count ?? 0} focus {report?.insights.focus_sessions_count === 1 ? 'session' : 'sessions'}
          </div>
        </div>

        <div>
          <div className="text-[12px] text-[#8A99A0]">App Switches</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EDF2F4]">
            {report?.totals.context_switches ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6B73] tabular-nums">
            {switchesPerHour > 0 ? `~${switchesPerHour} / hr active` : 'Low fragmentation'}
          </div>
        </div>

        <div>
          <div className="text-[12px] text-[#8A99A0]">Priorities &amp; Guard</div>
          <div className="mt-1 text-[24px] font-semibold tabular-nums text-[#EDF2F4]">
            {report && report.insights.priorities_total > 0
              ? `${report.insights.priorities_done}/${report.insights.priorities_total}`
              : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6B73] tabular-nums">
            {report?.insights.blocker_saves
              ? `${report.insights.blocker_saves} distractions blocked`
              : `${formatDuration(report?.totals.break_ms ?? 0)} breaks`}
          </div>
        </div>
      </section>

      {/* Auto-Computed Key Findings Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="panel-surface px-4 py-3.5 flex items-start gap-3">
          <Clock className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#8A99A0]">Peak Focus Hour</div>
            <div className="mt-0.5 text-[13px] font-semibold text-[#EDF2F4] tabular-nums">
              {report?.insights.peak_focus_hour
                ? formatHourWindow(report.insights.peak_focus_hour.hour)
                : 'Not enough data'}
            </div>
            <div className="text-[11px] text-[#5C6B73] tabular-nums">
              {report?.insights.peak_focus_hour
                ? `${report.insights.peak_focus_hour.focus_min}m productive in this hour`
                : 'Keep tracking to spot peak hours'}
            </div>
          </div>
        </div>

        <div className="panel-surface px-4 py-3.5 flex items-start gap-3">
          <ShieldAlert className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#8A99A0]">Worst Distraction Hour</div>
            <div className="mt-0.5 text-[13px] font-semibold text-[#EDF2F4] tabular-nums">
              {report?.insights.worst_leak_hour
                ? formatHourWindow(report.insights.worst_leak_hour.hour)
                : 'None logged'}
            </div>
            <div className="text-[11px] text-[#5C6B73] tabular-nums">
              {report?.insights.worst_leak_hour
                ? `${report.insights.worst_leak_hour.distraction_min}m distracted in this hour`
                : 'Clean schedule so far'}
            </div>
          </div>
        </div>

        <div className="panel-surface px-4 py-3.5 flex items-start gap-3">
          <TrendingUp className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#8A99A0]">Top Work Tool</div>
            <div className="mt-0.5 text-[13px] font-semibold text-[#EDF2F4] truncate">
              {topWorkTool ? displayTarget(topWorkTool.app_name, topWorkTool.domain) : 'None yet'}
            </div>
            <div className="text-[11px] text-[#5C6B73] tabular-nums">
              {topWorkTool ? `${formatDuration(topWorkTool.total_ms)} · ${topWorkTool.category_name}` : '—'}
            </div>
          </div>
        </div>

        <div className="panel-surface px-4 py-3.5 flex items-start gap-3">
          <Flame className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#8A99A0]">Biggest Time Leak</div>
            <div className="mt-0.5 text-[13px] font-semibold text-[#EDF2F4] truncate">
              {topLeakTool ? displayTarget(topLeakTool.app_name, topLeakTool.domain) : 'No leaks'}
            </div>
            <div className="text-[11px] text-[#5C6B73] tabular-nums">
              {topLeakTool ? `${formatDuration(topLeakTool.total_ms)} across ${topLeakTool.sessions_count} visits` : '0m wasted'}
            </div>
          </div>
        </div>
      </section>

      {subTab === 'overview' && (
        <>
          {/* Chronotype Energy Map */}
          {report && (
            <section className="panel-surface p-5 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Chronotype Energy Map</h2>
                  <p className="text-[12px] text-[#8A99A0] mt-0.5">{report.chronotype.advice}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  {report.chronotype.peak_window && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#10B981]/14 text-[#34D399] tabular-nums">
                      Peak: {formatShortHour(report.chronotype.peak_window.start_hour)}–{formatShortHour(report.chronotype.peak_window.end_hour)}
                    </span>
                  )}
                  {report.chronotype.cliff_window && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#F87171]/14 text-[#FCA5A5] tabular-nums">
                      Cliff: {formatShortHour(report.chronotype.cliff_window.start_hour)}–{formatShortHour(report.chronotype.cliff_window.end_hour)}
                    </span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-12 sm:grid-cols-24 gap-1">
                {report.peak_hours.map((b) => {
                  const total = b.focus_min + b.distraction_min;
                  const ratio = total > 0 ? b.focus_min / total : 0;
                  const maxAny = Math.max(10, ...report.peak_hours.map((x) => x.focus_min + x.distraction_min));
                  const intensity = Math.min(1, Math.max(0.22, total / maxAny));
                  const bg =
                    total < 2
                      ? 'rgba(255,255,255,0.04)'
                      : ratio >= 0.65
                        ? `rgba(16, 185, 129, ${intensity})`
                        : ratio <= 0.35
                          ? `rgba(248, 113, 113, ${intensity})`
                          : `rgba(251, 191, 36, ${intensity * 0.85})`;
                  return (
                    <div
                      key={b.hour}
                      className="flex flex-col items-center gap-1"
                      title={`${formatShortHour(b.hour)}: ${b.focus_min}m productive · ${b.distraction_min}m distracting`}
                    >
                      <div className="w-full h-7 rounded-md border border-white/[0.05]" style={{ backgroundColor: bg }} />
                      <span className="text-[9px] text-[#5C6B73] tabular-nums">{b.hour % 3 === 0 ? `${b.hour}h` : ''}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Row 1: Productive vs Distracting Hours + Best Hours of the Day */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="panel-surface p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Productive vs. Distracting Hours</h2>
                <div className="flex items-center gap-3 text-[11px] text-[#8A99A0]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                    Productive
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#F87171]" />
                    Distracting
                  </span>
                </div>
              </div>
              <div className="h-[235px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyChartData}>
                    <CartesianGrid stroke="rgba(255,255,255,0.045)" vertical={false} />
                    <XAxis dataKey="day" stroke="#5C6B73" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis
                      domain={[0, yAxisMax]}
                      stroke="#5C6B73"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v: number) => `${v}h`}
                    />
                    <Tooltip contentStyle={tooltipStyle} />
                    {targetHours <= yAxisMax + 1 && (
                      <ReferenceLine y={targetHours} stroke="#34D399" strokeDasharray="4 4" strokeOpacity={0.45} />
                    )}
                    <Bar dataKey="productiveHrs" name="Productive (h)" fill="#10B981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="distractingHrs" name="Distracting (h)" fill="#F87171" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel-surface p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Best &amp; Worst Hours of the Day</h2>
                <span className="text-[11px] text-[#5C6B73]">Minutes by hour</span>
              </div>
              <div className="h-[235px]">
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

          {/* Row 2: Focus Score Trend + Category Share */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-5">
            <div className="panel-surface p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Focus Score Trend</h2>
                <span className="text-[11px] text-[#5C6B73]">Daily score (0–100)</span>
              </div>
              <div className="h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailyChartData}>
                    <defs>
                      <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10B981" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#10B981" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.045)" vertical={false} />
                    <XAxis dataKey="day" stroke="#5C6B73" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="#5C6B73" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <ReferenceLine y={70} stroke="#34D399" strokeDasharray="3 3" strokeOpacity={0.35} />
                    <Area
                      type="monotone"
                      dataKey="score"
                      name="Focus Score"
                      stroke="#10B981"
                      strokeWidth={2}
                      fill="url(#scoreFill)"
                      connectNulls
                      isAnimationActive={false}
                      dot={{ r: 3.5, fill: '#10B981', strokeWidth: 0 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel-surface p-5 flex flex-col">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Time by Category</h2>
                <button
                  type="button"
                  onClick={() => setSubTab('categories')}
                  className="text-[12px] text-[#34D399] hover:underline cursor-pointer"
                >
                  Donut view
                </button>
              </div>
              {(report?.categories.length ?? 0) === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#8A99A0]">No categories tracked yet.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {report?.categories.map((c) => (
                    <div key={c.category_id}>
                      <div className="flex items-center justify-between gap-3 text-[12px] mb-1">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                          <span className="text-[#EDF2F4] font-medium truncate">{c.name}</span>
                        </span>
                        <span className="text-[#C8D3D6] tabular-nums shrink-0">
                          {formatDuration(c.total_ms)} <span className="text-[#8A99A0] ml-1">{c.pct}%</span>
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(2, c.pct)}%`, backgroundColor: c.color }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Row 2.5: Time by Project (when projects are configured) */}
          {report && report.project_breakdown.length > 0 && (
            <section className="panel-surface p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Time by Project</h2>
                <span className="text-[11px] text-[#5C6B73]">Client &amp; repo auto-tagging</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3">
                {report.project_breakdown.map((p) => (
                  <div key={p.project_id}>
                    <div className="flex items-center justify-between gap-3 text-[12px] mb-1">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="text-[#EDF2F4] font-medium truncate">{p.name}</span>
                      </span>
                      <span className="text-[#C8D3D6] tabular-nums shrink-0">
                        {formatDuration(p.total_ms)} <span className="text-[#8A99A0] ml-1">{p.pct}%</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, p.pct)}%`, backgroundColor: p.color }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Row 3: Top Productive Work vs. Top Time Leaks (expandable) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="panel-surface p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Top Productive Work</h2>
                <span className="text-[11px] text-[#5C6B73]">Click to inspect pages</span>
              </div>
              {renderRankedList(report?.top_productive ?? [], 'work')}
            </div>

            <div className="panel-surface p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Top Time Leaks</h2>
                <span className="text-[11px] text-[#5C6B73]">Click to flip Work / Leak</span>
              </div>
              {renderRankedList(report?.top_wasters ?? [], 'leak')}
            </div>
          </div>

          {/* Row 4: Day-by-Day Breakdown Table */}
          <div className="panel-surface overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3">
              <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Day-by-Day Breakdown</h2>
              <span className="text-[12px] text-[#5C6B73] tabular-nums">
                {activeDayRows.length} tracked {activeDayRows.length === 1 ? 'day' : 'days'}
              </span>
            </div>
            <div className="table-wrapper" tabIndex={0} role="region" aria-label="Day by day breakdown">
              <table className="data-table responsive-stack">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Score</th>
                    <th>Productive</th>
                    <th>Neutral</th>
                    <th>Distracting</th>
                    <th>Breaks</th>
                    <th>Switches</th>
                    <th>Longest Streak</th>
                    <th style={{ textAlign: 'right' }}>Priorities</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDayRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="text-center text-[#8A99A0] py-8">
                        No tracked days in this range.
                      </td>
                    </tr>
                  ) : (
                    activeDayRows.map((d) => {
                      const pri = report?.daily_priorities[d.day];
                      const scoreColor =
                        d.focus_score === null
                          ? '#8A99A0'
                          : d.focus_score >= 70
                            ? '#34D399'
                            : d.focus_score >= 45
                              ? '#FBBF24'
                              : '#F87171';
                      return (
                        <tr key={d.day}>
                          <td data-label="Day" className="font-medium text-[#EDF2F4]">
                            {formatShortDate(d.day)}
                          </td>
                          <td data-label="Score" className="tabular-nums font-semibold" style={{ color: scoreColor }}>
                            {d.focus_score ?? '—'}
                          </td>
                          <td data-label="Productive" className="tabular-nums text-[#34D399]">
                            {formatDuration(d.focus_ms)}
                          </td>
                          <td data-label="Neutral" className="tabular-nums text-[#8A99A0]">
                            {formatDuration(d.neutral_ms)}
                          </td>
                          <td data-label="Distracting" className="tabular-nums text-[#F87171]">
                            {formatDuration(d.distraction_ms)}
                          </td>
                          <td data-label="Breaks" className="tabular-nums text-[#8A99A0]">
                            {d.break_ms > 0 ? formatDuration(d.break_ms) : '—'}
                          </td>
                          <td data-label="Switches" className="tabular-nums text-[#C8D3D6]">
                            {d.context_switches}
                          </td>
                          <td data-label="Longest Streak" className="tabular-nums text-[#C8D3D6]">
                            {d.longest_streak_ms > 0 ? formatDuration(d.longest_streak_ms) : '—'}
                          </td>
                          <td data-label="Priorities" className="tabular-nums text-[#C8D3D6]" style={{ textAlign: 'right' }}>
                            {pri && pri.total > 0 ? `${pri.done}/${pri.total}` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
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
              <h2 className="text-[14px] font-semibold text-[#EDF2F4]">All Apps &amp; Websites</h2>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter apps or domains..."
                className="w-60 px-3 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.08] text-[12px] text-[#EDF2F4] placeholder-[#5C6B73]"
              />
            </div>
            <div className="table-wrapper max-h-[420px]" tabIndex={0} role="region" aria-label="Top apps and websites table">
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
                                {a.split_label && (
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                                      a.split_label === 'Distracting'
                                        ? 'bg-[#F87171]/14 text-[#FCA5A5]'
                                        : 'bg-[#10B981]/14 text-[#34D399]'
                                    }`}
                                  >
                                    {a.split_label}
                                  </span>
                                )}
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
                                  {a.details.map((d) => {
                                    const isDist = d.mode === 'distraction';
                                    return (
                                      <div key={d.title} className="flex items-center justify-between gap-3 text-[12px]">
                                        <span className="text-[#C8D3D6] truncate" title={d.title}>{d.title}</span>
                                        <div className="flex items-center gap-2.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void flipItemMode(a, d.title, d.url, isDist);
                                            }}
                                            className="text-[10px] px-1.5 py-0.5 rounded border border-white/[0.08] text-[#8A99A0] hover:text-[#EDF2F4] cursor-pointer"
                                          >
                                            {isDist ? 'Mark Work' : 'Mark Leak'}
                                          </button>
                                          <span className="text-[#8A99A0] tabular-nums">
                                            {d.visits > 1 ? `${d.visits}× · ` : ''}{formatDuration(d.total_ms)}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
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

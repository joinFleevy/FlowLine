import { useEffect, useState } from 'react';
import { AlertTriangle, Calendar, ChevronDown, ChevronRight, Coffee, ExternalLink, Loader2, Play, ShieldBan, Sparkles, Square, Target } from 'lucide-react';
import { ActivityBreakdownPanel } from '../components/ActivityBreakdownPanel';
import { FocusGauge } from '../components/FocusGauge';
import { displayTarget, formatClockTimer, formatDuration, formatTimeOfDay, localDayKey } from '../lib/format';
import type { AiSummary, AppSettings, AppStat, CalendarEvent, Category, DaySummary, LiveState } from '../types/flowline';

interface HomeViewProps {
  day: string;
  live: LiveState | null;
  refreshTick: number;
  onRefresh: () => void;
  onStartFocus: (mins: number) => void;
  onStartBreak: () => void;
  onEndSession: () => void;
  onNavigate: (view: string) => void;
}

const STATUS_COLORS: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#84CC16',
  meeting: '#F59E0B',
  distracted: '#F43F5E',
  idle: '#64748B',
  neutral: '#8D9A9E',
};

export function HomeView({
  day,
  live,
  refreshTick,
  onRefresh,
  onStartFocus,
  onStartBreak,
  onEndSession,
  onNavigate,
}: HomeViewProps) {
  const [summary, setSummary] = useState<DaySummary | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [aiSummary, setAiSummary] = useState<AiSummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([]);
  const [expandedApps, setExpandedApps] = useState<Record<string, boolean>>({});

  const toggleApp = (key: string) =>
    setExpandedApps((prev) => ({ ...prev, [key]: !prev[key] }));

  useEffect(() => {
    window.flowline.getDaySummary(day).then(setSummary);
    window.flowline.getSettings().then(setSettings);
    window.flowline.getCategories().then(setCategories);
    window.flowline.getAiSummary(day).then(setAiSummary);
    window.flowline.getDayCalendarEvents(day).then(setCalEvents);
  }, [day, refreshTick]);

  const handleQuickSummary = async () => {
    setAiLoading(true);
    try {
      setAiSummary(await window.flowline.generateAiSummary(day));
    } finally {
      setAiLoading(false);
    }
  };

  const isToday = day === localDayKey();
  const metrics = isToday && live ? live.today : summary?.metrics;
  const yesterdayScore = isToday && live ? live.yesterday_score : summary?.yesterday_score;
  const targetMs = (settings?.daily_target_min ?? 480) * 60_000;
  const workPct = targetMs > 0 ? Math.min(100, Math.round(((metrics?.work_ms ?? 0) / targetMs) * 100)) : 0;
  const scoreDelta =
    metrics?.focus_score !== null &&
    metrics?.focus_score !== undefined &&
    yesterdayScore !== null &&
    yesterdayScore !== undefined
      ? metrics.focus_score - yesterdayScore
      : null;

  const distractionCatId = categories.find((c) => c.slug === 'distractions')?.id;

  const blockInFocus = async (item: AppStat) => {
    if (!distractionCatId) return;
    await window.flowline.upsertRule({
      match_type: item.domain ? 'domain' : 'app',
      pattern: item.domain ? item.domain : item.app_name,
      category_id: item.category_id ?? distractionCatId,
      mode: 'distraction',
      block_policy: 'focus_only',
    });
    onRefresh();
  };

  const activeSession = live?.active_session;
  const sessionTimerMs = activeSession
    ? activeSession.target_end_ts
      ? Math.max(0, activeSession.target_end_ts - (live?.ts ?? Date.now()))
      : Math.max(0, (live?.ts ?? Date.now()) - activeSession.start_ts)
    : 0;

  return (
    <div className="max-w-[1260px] mx-auto flex flex-col gap-5">
      {isToday && live && (
        <div className="panel-surface px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0 orb-pulse"
              style={{ backgroundColor: STATUS_COLORS[live.status] }}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[14px] font-semibold text-[#EEF2F3] truncate">
                  {displayTarget(live.current_app, live.current_domain)}
                </span>
                <span
                  className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                  style={{
                    backgroundColor: `${live.current_category_color}22`,
                    color: live.current_category_color,
                  }}
                >
                  {live.current_category_name}
                </span>
                <span className="text-[11px] text-[#8D9A9E] capitalize">{live.current_mode}</span>
                {live.blocker_grace_remaining_sec > 0 && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#F43F5E]/15 text-[#FB7185] tabular-nums">
                    Blocker in {live.blocker_grace_remaining_sec}s
                  </span>
                )}
              </div>
              <div className="text-[12px] text-[#8D9A9E] truncate max-w-[540px]">{live.current_title}</div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeSession ? (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.065]">
                <span className="text-[12px] text-[#8D9A9E] capitalize">{activeSession.kind}</span>
                <span className="text-[13px] font-semibold tabular-nums text-[#EEF2F3]">
                  {formatClockTimer(sessionTimerMs)}
                </span>
              </div>
            ) : (
              <span className="text-[12px] text-[#8D9A9E] tabular-nums">
                {formatDuration(live.time_since_break_ms)} since break
              </span>
            )}
            <button
              type="button"
              onClick={onStartBreak}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-[12px] text-[#D8E1E3] transition-colors cursor-pointer"
            >
              <Coffee className="w-3.5 h-3.5 text-[#84CC16]" />
              Break
            </button>
            {activeSession ? (
              <button
                type="button"
                onClick={onEndSession}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 text-[12px] text-[#FB7185] font-medium transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                End
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartFocus(45)}
                className="btn-brand flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Focus 45m
              </button>
            )}
          </div>
        </div>
      )}

      <div className="panel-surface p-5 flex flex-col lg:flex-row items-center gap-6">
        <div className="flex items-center gap-4 shrink-0">
          <FocusGauge score={metrics?.focus_score ?? null} delta={scoreDelta} size={116} />
          <div>
            <div className="text-[14px] font-semibold text-[#EEF2F3]">Focus Score</div>
            <div className="mt-1 text-[12px] text-[#8D9A9E] max-w-[165px] leading-snug">
              Focus ratio, streak depth, context switches, and distraction leakage.
            </div>
          </div>
        </div>

        <div className="hidden lg:block w-px h-20 bg-white/[0.065]" />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 flex-1 w-full">
          <div>
            <div className="text-[12px] text-[#8D9A9E]">Focus Time</div>
            <div className="mt-1 text-[22px] font-semibold tabular-nums text-[#34D399]">
              {formatDuration(metrics?.focus_ms ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5F6D72] tabular-nums">
              Longest {formatDuration(metrics?.longest_streak_ms ?? 0)}
            </div>
          </div>

          <div>
            <div className="text-[12px] text-[#8D9A9E]">Work Hours</div>
            <div className="mt-1 text-[22px] font-semibold tabular-nums text-[#EEF2F3]">
              {formatDuration(metrics?.work_ms ?? 0)}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 rounded-full bg-white/[0.08] overflow-hidden">
                <div className="h-full rounded-full bg-[#10B981]" style={{ width: `${workPct}%` }} />
              </div>
              <span className="text-[11px] text-[#8D9A9E] tabular-nums">{workPct}%</span>
            </div>
          </div>

          <div>
            <div className="text-[12px] text-[#8D9A9E] flex items-center gap-1.5">
              Time Wasted
              {(metrics?.distraction_ms ?? 0) > 15 * 60_000 && (
                <AlertTriangle className="w-3.5 h-3.5 text-[#F43F5E]" />
              )}
            </div>
            <div
              className="mt-1 text-[22px] font-semibold tabular-nums"
              style={{ color: (metrics?.distraction_ms ?? 0) > 0 ? '#FB7185' : '#EEF2F3' }}
            >
              {formatDuration(metrics?.distraction_ms ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5F6D72]">In distracting apps</div>
          </div>

          <div>
            <div className="text-[12px] text-[#8D9A9E]">Switches / Breaks</div>
            <div className="mt-1 text-[22px] font-semibold tabular-nums text-[#EEF2F3]">
              {metrics?.context_switches ?? 0}
              <span className="text-[13px] font-normal text-[#8D9A9E] ml-2">
                / {formatDuration(metrics?.break_ms ?? 0)}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#5F6D72]">Meaningful switches</div>
          </div>
        </div>
      </div>

      <ActivityBreakdownPanel
        items={summary?.activity_breakdown ?? []}
        title="Videos, Messaging & Activity Details"
      />

      {calEvents.length > 0 && (
        <div className="panel-surface p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#F59E0B]" />
              Schedule
            </h2>
            <span className="text-[12px] text-[#8D9A9E] tabular-nums">{calEvents.length} events</span>
          </div>
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {calEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.feed_color || '#F59E0B' }} />
                  <span className="text-[#EEF2F3] font-medium truncate">{ev.title}</span>
                  <span className="text-[12px] text-[#8D9A9E] tabular-nums shrink-0">
                    {ev.is_all_day ? 'All day' : `${formatTimeOfDay(ev.start_ts)} – ${formatTimeOfDay(ev.end_ts)}`}
                  </span>
                </div>
                {ev.join_url && (
                  <button
                    type="button"
                    onClick={() => window.flowline.openExternal(ev.join_url!)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#34D399] text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Join
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel-surface p-5">
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#34D399]" />
            Daily AI Coach
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aiLoading || !settings?.openrouter_api_key?.trim()}
              onClick={handleQuickSummary}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 disabled:opacity-40 text-[#34D399] text-[12px] font-medium cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiSummary ? 'Refresh' : 'Generate Summary'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="text-[12px] text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
            >
              Open chat
            </button>
          </div>
        </div>
        {aiSummary ? (
          <div className="text-[13px] text-[#C8D3D6] leading-relaxed whitespace-pre-line">
            {aiSummary.summary_md.replace(/\*\*/g, '')}
          </div>
        ) : (
          <p className="text-[13px] text-[#8D9A9E]">
            {settings?.openrouter_api_key?.trim()
              ? 'Generate a quick daily review of your wins, leaks, and next focus fix.'
              : 'Configure your OpenRouter key in Settings to unlock AI daily summaries.'}
          </p>
        )}
      </div>

      <div className="panel-surface p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Where your time went</h2>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-[12px] text-[#34D399] hover:underline cursor-pointer"
          >
            Open reports
          </button>
        </div>

        {(summary?.categories.length ?? 0) === 0 ? (
          <div className="py-4 text-[13px] text-[#8D9A9E]">
            Keep working normally and Flowline will fill in your category breakdown automatically.
          </div>
        ) : (
          <>
            <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-white/[0.06] gap-[1px]">
              {summary?.categories.map((cat) => (
                <div
                  key={cat.category_id}
                  title={`${cat.name}: ${formatDuration(cat.total_ms)} (${cat.pct}%)`}
                  style={{ width: `${Math.max(cat.pct, 1)}%`, backgroundColor: cat.color }}
                />
              ))}
            </div>
            <div className="mt-3.5 flex flex-wrap gap-x-5 gap-y-2">
              {summary?.categories.map((cat) => (
                <div key={cat.category_id} className="flex items-center gap-2 text-[12px]">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                  <span className="text-[#D8E1E3]">{cat.name}</span>
                  <span className="text-[#8D9A9E] tabular-nums">{formatDuration(cat.total_ms)}</span>
                  <span className="text-[#5F6D72] tabular-nums">{cat.pct}%</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ActivityBreakdownPanel
        items={summary?.activity_breakdown ?? []}
        title="Videos, Messaging & Activity Details"
      />

      {calEvents.length > 0 && (
        <div className="panel-surface p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#F59E0B]" />
              Schedule
            </h2>
            <span className="text-[12px] text-[#8D9A9E] tabular-nums">{calEvents.length} events</span>
          </div>
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {calEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.feed_color || '#F59E0B' }} />
                  <span className="text-[#EEF2F3] font-medium truncate">{ev.title}</span>
                  <span className="text-[12px] text-[#8D9A9E] tabular-nums shrink-0">
                    {ev.is_all_day ? 'All day' : `${formatTimeOfDay(ev.start_ts)} – ${formatTimeOfDay(ev.end_ts)}`}
                  </span>
                </div>
                {ev.join_url && (
                  <button
                    type="button"
                    onClick={() => window.flowline.openExternal(ev.join_url!)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#34D399] text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Join
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel-surface p-5">
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#34D399]" />
            Daily AI Coach
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aiLoading || !settings?.openrouter_api_key?.trim()}
              onClick={handleQuickSummary}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 disabled:opacity-40 text-[#34D399] text-[12px] font-medium cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiSummary ? 'Refresh' : 'Generate Summary'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="text-[12px] text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
            >
              Open chat
            </button>
          </div>
        </div>
        {aiSummary ? (
          <div className="text-[13px] text-[#C8D3D6] leading-relaxed whitespace-pre-line">
            {aiSummary.summary_md.replace(/\*\*/g, '')}
          </div>
        ) : (
          <p className="text-[13px] text-[#8D9A9E]">
            {settings?.openrouter_api_key?.trim()
              ? 'Generate a quick daily review of your wins, leaks, and next focus fix.'
              : 'Configure your OpenRouter key in Settings to unlock AI daily summaries.'}
          </p>
        )}
      </div>

      <div className="panel-surface p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Top Time Wasters</h2>
            <span className="text-[12px] text-[#FB7185] tabular-nums">
              {formatDuration(metrics?.distraction_ms ?? 0)} total
            </span>
          </div>

          {summary?.top_wasters[0] && summary.top_wasters[0].total_ms >= 5 * 60_000 && (
            <div className="mb-3 px-3 py-2 rounded-xl bg-[#F43F5E]/10 border border-[#F43F5E]/20 text-[12px] text-[#FDA4AF]">
              Biggest leak: <strong className="text-[#EEF2F3] font-medium">{displayTarget(summary.top_wasters[0].app_name, summary.top_wasters[0].domain)}</strong>{' '}
              ({formatDuration(summary.top_wasters[0].total_ms)} ·{' '}
              {Math.min(100, Math.round((summary.top_wasters[0].total_ms / Math.max(1, metrics?.distraction_ms ?? 1)) * 100))}% of distractions)
            </div>
          )}

          {(summary?.top_wasters.length ?? 0) === 0 ? (
            <div className="py-6 text-[13px] text-[#8D9A9E]">No distracting time logged for this day.</div>
          ) : (
            <div className="flex flex-col divide-y divide-white/[0.06]">
              {summary?.top_wasters.map((item) => {
                const pct = Math.round((item.total_ms / Math.max(1, summary.top_wasters[0].total_ms)) * 100);
                const hasDetails = item.details && item.details.length > 0;
                const isOpen = Boolean(expandedApps[item.key]);
                return (
                  <div key={item.key} className="py-2.5">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => hasDetails && toggleApp(item.key)}
                        className={`flex-1 min-w-0 text-left ${hasDetails ? 'cursor-pointer' : 'cursor-default'}`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[13px]">
                          <span className="flex items-center gap-1.5 text-[#EEF2F3] truncate font-medium">
                            {hasDetails && (
                              isOpen
                                ? <ChevronDown className="w-3.5 h-3.5 text-[#8D9A9E] shrink-0" />
                                : <ChevronRight className="w-3.5 h-3.5 text-[#8D9A9E] shrink-0" />
                            )}
                            <span className="truncate">{displayTarget(item.app_name, item.domain)}</span>
                          </span>
                          <span className="text-[#FB7185] tabular-nums shrink-0">
                            {formatDuration(item.total_ms)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                          <div className="h-full rounded-full bg-[#F43F5E]" style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                      {item.block_policy === 'never' ? (
                        <button
                          type="button"
                          onClick={() => blockInFocus(item)}
                          className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F43F5E]/12 hover:bg-[#F43F5E]/22 text-[11px] text-[#FB7185] transition-colors cursor-pointer"
                          title="Block during Focus sessions"
                        >
                          <ShieldBan className="w-3 h-3" />
                          Block
                        </button>
                      ) : (
                        <span className="shrink-0 text-[11px] text-[#8D9A9E] px-2 py-1 rounded-lg bg-white/[0.04]">
                          Blocked
                        </span>
                      )}
                    </div>
                    {isOpen && hasDetails && (
                      <div className="mt-2.5 pl-5 flex flex-col gap-1.5 border-l border-white/[0.08]">
                        {item.details.map((d) => (
                          <div key={d.title} className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="text-[#C8D3D6] truncate" title={d.title}>{d.title}</span>
                            <span className="text-[#8D9A9E] tabular-nums shrink-0">{formatDuration(d.total_ms)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <ActivityBreakdownPanel
        items={summary?.activity_breakdown ?? []}
        title="Videos, Messaging & Activity Details"
      />

      {calEvents.length > 0 && (
        <div className="panel-surface p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#F59E0B]" />
              Schedule
            </h2>
            <span className="text-[12px] text-[#8D9A9E] tabular-nums">{calEvents.length} events</span>
          </div>
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {calEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.feed_color || '#F59E0B' }} />
                  <span className="text-[#EEF2F3] font-medium truncate">{ev.title}</span>
                  <span className="text-[12px] text-[#8D9A9E] tabular-nums shrink-0">
                    {ev.is_all_day ? 'All day' : `${formatTimeOfDay(ev.start_ts)} – ${formatTimeOfDay(ev.end_ts)}`}
                  </span>
                </div>
                {ev.join_url && (
                  <button
                    type="button"
                    onClick={() => window.flowline.openExternal(ev.join_url!)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#34D399] text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Join
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel-surface p-5">
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#34D399]" />
            Daily AI Coach
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aiLoading || !settings?.openrouter_api_key?.trim()}
              onClick={handleQuickSummary}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 disabled:opacity-40 text-[#34D399] text-[12px] font-medium cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiSummary ? 'Refresh' : 'Generate Summary'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="text-[12px] text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
            >
              Open chat
            </button>
          </div>
        </div>
        {aiSummary ? (
          <div className="text-[13px] text-[#C8D3D6] leading-relaxed whitespace-pre-line">
            {aiSummary.summary_md.replace(/\*\*/g, '')}
          </div>
        ) : (
          <p className="text-[13px] text-[#8D9A9E]">
            {settings?.openrouter_api_key?.trim()
              ? 'Generate a quick daily review of your wins, leaks, and next focus fix.'
              : 'Configure your OpenRouter key in Settings to unlock AI daily summaries.'}
          </p>
        )}
      </div>

      <div className="panel-surface p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Top Focus Apps & Sites</h2>
            <span className="text-[12px] text-[#34D399] tabular-nums">
              {formatDuration(metrics?.focus_ms ?? 0)} total
            </span>
          </div>

          {(summary?.top_productive.length ?? 0) === 0 ? (
            <div className="py-6 text-[13px] text-[#8D9A9E]">
              Open your editor, design tool, or docs to start building focus time.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-white/[0.06]">
              {summary?.top_productive.map((item) => {
                const pct = Math.round((item.total_ms / Math.max(1, summary.top_productive[0].total_ms)) * 100);
                const hasDetails = item.details && item.details.length > 0;
                const isOpen = Boolean(expandedApps[item.key]);
                return (
                  <div key={item.key} className="py-2.5">
                    <button
                      type="button"
                      onClick={() => hasDetails && toggleApp(item.key)}
                      className={`w-full text-left ${hasDetails ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="flex items-center gap-1.5 min-w-0">
                          {hasDetails && (
                            isOpen
                              ? <ChevronDown className="w-3.5 h-3.5 text-[#8D9A9E] shrink-0" />
                              : <ChevronRight className="w-3.5 h-3.5 text-[#8D9A9E] shrink-0" />
                          )}
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.category_color }} />
                          <span className="text-[#EEF2F3] truncate font-medium">
                            {displayTarget(item.app_name, item.domain)}
                          </span>
                        </span>
                        <span className="text-[#D8E1E3] tabular-nums shrink-0">
                          {formatDuration(item.total_ms)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: item.category_color }}
                        />
                      </div>
                    </button>
                    {isOpen && hasDetails && (
                      <div className="mt-2.5 pl-5 flex flex-col gap-1.5 border-l border-white/[0.08]">
                        {item.details.map((d) => (
                          <div key={d.title} className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="text-[#C8D3D6] truncate" title={d.title}>{d.title}</span>
                            <span className="text-[#8D9A9E] tabular-nums shrink-0">{formatDuration(d.total_ms)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ActivityBreakdownPanel
        items={summary?.activity_breakdown ?? []}
        title="Videos, Messaging & Activity Details"
      />

      {calEvents.length > 0 && (
        <div className="panel-surface p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#F59E0B]" />
              Schedule
            </h2>
            <span className="text-[12px] text-[#8D9A9E] tabular-nums">{calEvents.length} events</span>
          </div>
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {calEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.feed_color || '#F59E0B' }} />
                  <span className="text-[#EEF2F3] font-medium truncate">{ev.title}</span>
                  <span className="text-[12px] text-[#8D9A9E] tabular-nums shrink-0">
                    {ev.is_all_day ? 'All day' : `${formatTimeOfDay(ev.start_ts)} – ${formatTimeOfDay(ev.end_ts)}`}
                  </span>
                </div>
                {ev.join_url && (
                  <button
                    type="button"
                    onClick={() => window.flowline.openExternal(ev.join_url!)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#34D399] text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Join
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel-surface p-5">
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#34D399]" />
            Daily AI Coach
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aiLoading || !settings?.openrouter_api_key?.trim()}
              onClick={handleQuickSummary}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 disabled:opacity-40 text-[#34D399] text-[12px] font-medium cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiSummary ? 'Refresh' : 'Generate Summary'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="text-[12px] text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
            >
              Open chat
            </button>
          </div>
        </div>
        {aiSummary ? (
          <div className="text-[13px] text-[#C8D3D6] leading-relaxed whitespace-pre-line">
            {aiSummary.summary_md.replace(/\*\*/g, '')}
          </div>
        ) : (
          <p className="text-[13px] text-[#8D9A9E]">
            {settings?.openrouter_api_key?.trim()
              ? 'Generate a quick daily review of your wins, leaks, and next focus fix.'
              : 'Configure your OpenRouter key in Settings to unlock AI daily summaries.'}
          </p>
        )}
      </div>

      <div className="panel-surface p-5">
        <div className="flex items-center justify-between mb-3.5">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Sessions</h2>
          <button
            type="button"
            onClick={() => onNavigate('timeline')}
            className="text-[12px] text-[#34D399] hover:underline cursor-pointer"
          >
            View timeline
          </button>
        </div>

        {(summary?.sessions.length ?? 0) === 0 ? (
          <div className="py-5 text-[13px] text-[#8D9A9E] flex items-center gap-2">
            <Target className="w-4 h-4 text-[#5F6D72]" />
            Sessions appear automatically after 10–15 minutes of deep work, or start one manually above.
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {summary?.sessions
              .slice()
              .reverse()
              .map((s) => {
                const color = s.kind === 'focus' ? '#10B981' : s.kind === 'break' ? '#84CC16' : '#F59E0B';
                return (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                      <span className="font-medium text-[#EEF2F3] capitalize">{s.kind}</span>
                      {s.goal && <span className="text-[#8D9A9E] truncate">{s.goal}</span>}
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-white/[0.05] text-[#8D9A9E] capitalize shrink-0">
                        {s.source}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 tabular-nums">
                      <span className="text-[#8D9A9E] text-[12px]">
                        {formatTimeOfDay(s.start_ts)} – {s.end_ts ? formatTimeOfDay(s.end_ts) : 'Now'}
                      </span>
                      <span className="text-[#EEF2F3] font-medium min-w-[54px] text-right">
                        {formatDuration(s.duration_ms)}
                      </span>
                      {s.kind === 'focus' && (
                        <span className="text-[12px] text-[#34D399] min-w-[34px] text-right">
                          {s.focus_score ?? '—'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Coffee,
  ExternalLink,
  Loader2,
  Plus,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { FocusGauge, focusVerdict } from '../components/FocusGauge';
import { displayTarget, formatDuration, formatShortHour, formatTimeOfDay, localDayKey } from '../lib/format';
import type { AiSummary, AppSettings, AppStat, CalendarEvent, Category, DailyPriority, DaySummary, LiveState } from '../types/flowline';

type ActivityTab = 'apps' | 'distractions' | 'videos' | 'messaging' | 'sessions';

interface HomeViewProps {
  day: string;
  live: LiveState | null;
  refreshTick: number;
  onRefresh: () => void;
  onStartBreak: () => void;
  onOpenMorningPlan: () => void;
  onOpenWrapUp: () => void;
  onNavigate: (view: string) => void;
}

const STATUS_DOT: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#86EFAC',
  meeting: '#FBBF24',
  distracted: '#F87171',
  idle: '#64748B',
  neutral: '#8A99A0',
};

export function HomeView({
  day,
  live,
  refreshTick,
  onRefresh,
  onStartBreak,
  onOpenMorningPlan,
  onOpenWrapUp,
  onNavigate,
}: HomeViewProps) {
  const [summary, setSummary] = useState<DaySummary | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [aiSummary, setAiSummary] = useState<AiSummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiExpanded, setAiExpanded] = useState(false);
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([]);
  const [priorities, setPriorities] = useState<DailyPriority[]>([]);
  const [newPriorityTitle, setNewPriorityTitle] = useState('');
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<number, string>>({});
  const [expandedPriorities, setExpandedPriorities] = useState<Record<number, boolean>>({});
  const [tab, setTab] = useState<ActivityTab>('apps');
  const [expandedApps, setExpandedApps] = useState<Record<string, boolean>>({});

  useEffect(() => {
    window.flowline.getDaySummary(day).then((s) => {
      setSummary(s);
      setPriorities(s.priorities ?? []);
    });
    window.flowline.getSettings().then(setSettings);
    window.flowline.getCategories().then(setCategories);
    window.flowline.getAiSummary(day).then(setAiSummary);
    window.flowline.getDayCalendarEvents(day).then(setCalEvents);
  }, [day, refreshTick]);

  const handleAddPriority = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPriorityTitle.trim() || priorities.length >= 3) return;
    await window.flowline.addDayPriority(day, newPriorityTitle.trim());
    setNewPriorityTitle('');
    setPriorities(await window.flowline.getDayPriorities(day));
    onRefresh();
  };

  const handleTogglePriority = async (id: number) => {
    setPriorities(await window.flowline.togglePriorityDone(id));
    onRefresh();
  };

  const handleSetActivePriority = async (id: number) => {
    setPriorities(await window.flowline.setActivePriority(day, id));
    onRefresh();
  };

  const handleDeletePriority = async (id: number) => {
    setPriorities(await window.flowline.deletePriority(id));
    onRefresh();
  };

  const handleAddSubtask = async (priorityId: number) => {
    const draft = (subtaskDrafts[priorityId] ?? '').trim();
    if (!draft) return;
    setPriorities(await window.flowline.addPrioritySubtask(priorityId, draft));
    setSubtaskDrafts((prev) => ({ ...prev, [priorityId]: '' }));
    onRefresh();
  };

  const handleToggleSubtask = async (subtaskId: number) => {
    setPriorities(await window.flowline.togglePrioritySubtask(subtaskId));
    onRefresh();
  };

  const handleDeleteSubtask = async (subtaskId: number) => {
    setPriorities(await window.flowline.deletePrioritySubtask(subtaskId));
    onRefresh();
  };

  const isToday = day === (live?.current_day || localDayKey());
  const metrics = isToday && live ? live.today : summary?.metrics;
  const yesterdayScore = isToday && live ? live.yesterday_score : summary?.yesterday_score;

  const productiveMs = metrics?.focus_ms ?? 0;
  const neutralMs = metrics?.neutral_ms ?? 0;
  const distractingMs = metrics?.distraction_ms ?? 0;
  const totalActiveMs = productiveMs + neutralMs + distractingMs;

  const targetMs = (settings?.daily_target_min ?? 480) * 60_000;
  const goalPct = targetMs > 0 ? Math.min(100, Math.round((productiveMs / targetMs) * 100)) : 0;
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

  const handleQuickSummary = async () => {
    setAiLoading(true);
    try {
      setAiSummary(await window.flowline.generateAiSummary(day));
      setAiExpanded(true);
    } finally {
      setAiLoading(false);
    }
  };

  const toggleApp = (key: string) =>
    setExpandedApps((prev) => ({ ...prev, [key]: !prev[key] }));

  const breakdown = summary?.activity_breakdown ?? [];
  const videos = breakdown.filter((i) => i.kind === 'video');
  const messaging = breakdown.filter((i) => i.kind === 'messaging');
  const appsList = tab === 'distractions' ? (summary?.top_wasters ?? []) : (summary?.top_apps ?? []);
  const topLeak = summary?.top_wasters[0];

  const prodPct = totalActiveMs > 0 ? Math.round((productiveMs / totalActiveMs) * 100) : 0;
  const neutPct = totalActiveMs > 0 ? Math.round((neutralMs / totalActiveMs) * 100) : 0;
  const distPct = totalActiveMs > 0 ? Math.max(0, 100 - prodPct - neutPct) : 0;

  return (
    <div className="max-w-[980px] mx-auto flex flex-col gap-6">
      {/* Quiet 1-line live status — no extra card border, no duplicate Focus button */}
      {isToday && live && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-fg-secondary px-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: STATUS_DOT[live.status] }} />
            <span>Last tracked:</span>
            <span className="text-fg font-medium truncate">
              {displayTarget(live.current_app, live.current_domain)}
            </span>
            <span className="text-fg-muted">·</span>
            <span>{live.current_category_name}</span>
            {live.current_project && (
              <span className="ml-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-tint-sm text-fg">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: live.current_project.color }} />
                {live.current_project.name}
              </span>
            )}
            {live.is_day_off ? (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-[#FBBF24]/14 text-warn-accent">
                Day Off · Quiet tracking
              </span>
            ) : live.in_wind_down ? (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-[#FBBF24]/14 text-warn-accent">
                Wind-Down active
              </span>
            ) : live.guard_active ? (
              <span className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#10B981]/14 text-emerald-accent">
                <ShieldCheck className="w-3 h-3" />
                {live.active_session?.kind === 'focus'
                  ? 'Focus guard on'
                  : `Work hours guarded until ${formatShortHour(settings?.work_end_hour ?? 18)}`}
              </span>
            ) : null}
            {live.comms_window?.active && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-[#FBBF24]/14 text-warn-accent tabular-nums">
                Comms window open ({Math.max(1, Math.ceil(live.comms_window.remaining_sec / 60))}m left)
              </span>
            )}
            {live.active_work_pass && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-[#60A5FA]/14 text-info-accent tabular-nums">
                Work pass · {live.active_work_pass.target} ({Math.max(1, Math.ceil(live.active_work_pass.remaining_sec / 60))}m left)
              </span>
            )}
            {live.blocker_grace_remaining_sec > 0 && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-[#F87171]/15 text-danger-soft tabular-nums">
                Blocking in {live.blocker_grace_remaining_sec}s
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0 tabular-nums">
            <span>{formatDuration(live.time_since_break_ms)} since break</span>
            <button
              type="button"
              onClick={onStartBreak}
              className="inline-flex items-center gap-1 text-fg-secondary hover:text-fg cursor-pointer"
            >
              <Coffee className="w-3.5 h-3.5 text-[#10B981]" />
              Take break
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Day at a Glance — every number adds up to Total Active */}
      <section className="panel-surface p-6 flex flex-col gap-6">
        <div className="flex flex-col md:flex-row items-center gap-7">
          <div className="flex items-center gap-4 shrink-0">
            <FocusGauge score={metrics?.focus_score ?? null} delta={scoreDelta} size={104} />
            <div>
              <div className="text-[15px] font-semibold text-fg">Focus Score</div>
              <div className="mt-0.5 text-[13px] text-fg-secondary">{focusVerdict(metrics?.focus_score ?? null)}</div>
            </div>
          </div>

          <div className="hidden md:block w-px h-16 bg-line-xs" />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 flex-1 w-full">
            <div>
              <div className="text-[12px] text-fg-secondary">Productive</div>
              <div className="mt-1 text-[24px] font-semibold tabular-nums text-emerald-accent">
                {formatDuration(productiveMs)}
              </div>
              <div className="mt-0.5 text-[11px] text-fg-muted tabular-nums">
                {goalPct}% of {settings ? settings.daily_target_min / 60 : 8}h goal
              </div>
            </div>

            <div>
              <div className="text-[12px] text-fg-secondary">Distracting</div>
              <div
                className="mt-1 text-[24px] font-semibold tabular-nums"
                style={{ color: distractingMs > 0 ? 'var(--accent-danger)' : 'var(--text-primary)' }}
              >
                {formatDuration(distractingMs)}
              </div>
              <div className="mt-0.5 text-[11px] text-fg-muted tabular-nums">
                {totalActiveMs > 0 ? `${distPct}% of active time` : 'None logged'}
              </div>
            </div>

            <div>
              <div className="text-[12px] text-fg-secondary">Total Active</div>
              <div className="mt-1 text-[24px] font-semibold tabular-nums text-fg">
                {formatDuration(totalActiveMs)}
              </div>
              <div className="mt-0.5 text-[11px] text-fg-muted tabular-nums">
                {metrics?.context_switches ?? 0} app switches · {formatDuration(metrics?.break_ms ?? 0)} breaks
              </div>
            </div>
          </div>
        </div>

        {/* Clean 3-part Productive / Neutral / Distracting breakdown bar */}
        <div className="pt-4 border-t border-line-xs">
          {totalActiveMs === 0 ? (
            <p className="text-[13px] text-fg-secondary">
              Keep working normally — your Productive, Neutral, and Distracting breakdown fills in automatically.
            </p>
          ) : (
            <>
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-tint-sm gap-[2px]">
                {productiveMs > 0 && (
                  <div
                    title={`Productive: ${formatDuration(productiveMs)} (${prodPct}%)`}
                    style={{ width: `${Math.max(prodPct, 1)}%`, backgroundColor: '#10B981' }}
                  />
                )}
                {neutralMs > 0 && (
                  <div
                    title={`Neutral: ${formatDuration(neutralMs)} (${neutPct}%)`}
                    style={{ width: `${Math.max(neutPct, 1)}%`, backgroundColor: '#64748B' }}
                  />
                )}
                {distractingMs > 0 && (
                  <div
                    title={`Distracting: ${formatDuration(distractingMs)} (${distPct}%)`}
                    style={{ width: `${Math.max(distPct, 1)}%`, backgroundColor: '#F87171' }}
                  />
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[12px]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                  <span className="inline-flex items-center gap-2 text-fg-body">
                    <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                    Productive <span className="text-fg-secondary tabular-nums">{prodPct}%</span>
                  </span>
                  <span className="inline-flex items-center gap-2 text-fg-body">
                    <span className="w-2 h-2 rounded-full bg-[#64748B]" />
                    Neutral <span className="text-fg-secondary tabular-nums">{formatDuration(neutralMs)} ({neutPct}%)</span>
                  </span>
                  <span className="inline-flex items-center gap-2 text-fg-body">
                    <span className="w-2 h-2 rounded-full bg-[#F87171]" />
                    Distracting <span className="text-fg-secondary tabular-nums">{distPct}%</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="text-[12px] text-emerald-accent hover:underline cursor-pointer"
                >
                  Full reports
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Section 2: Today's Priorities (1–3 outcomes, live tracked time, +15m earned per completion) */}
      <section className="panel-surface px-5 py-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Target className="w-4 h-4 text-[#10B981] shrink-0" />
            <h2 className="text-[14px] font-semibold text-fg">
              {isToday ? "Today's Priorities" : 'Priorities'}
            </h2>
            {priorities.length > 0 && (
              <span className="text-[12px] text-fg-secondary tabular-nums">
                {priorities.filter((p) => p.is_done === 1).length}/{priorities.length} done
                {priorities.some((p) => p.is_done === 1) && (
                  <span className="text-emerald-accent">
                    {' '}· +{priorities.reduce((s, p) => s + (p.is_done ? p.earned_pass_min : 0), 0)}m earned
                  </span>
                )}
              </span>
            )}
          </div>
          {isToday && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenWrapUp}
                className="text-[12px] text-fg-secondary hover:text-fg cursor-pointer"
              >
                Wrap up
              </button>
              <button
                type="button"
                onClick={onOpenMorningPlan}
                className="text-[12px] text-emerald-accent hover:underline cursor-pointer"
              >
                {priorities.length > 0 ? 'Edit plan' : 'Open Morning Plan'}
              </button>
            </div>
          )}
        </div>

        {priorities.length > 0 && (
          <div className="flex flex-col divide-y divide-line-xs">
            {priorities.map((p) => {
              const liveTrackedMs =
                isToday && live?.active_priority?.id === p.id
                  ? Math.max(p.tracked_ms, live.active_priority.tracked_ms)
                  : p.tracked_ms;
              const isActive = p.is_done === 0 && p.is_active === 1;
              const subs = p.subtasks ?? [];
              const subsDone = subs.filter((s) => s.is_done === 1).length;
              const subsOpen = Boolean(expandedPriorities[p.id]) || (isActive && subs.length > 0);
              return (
                <div key={p.id} className="py-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3 group">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => handleTogglePriority(p.id)}
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          p.is_done === 1
                            ? 'bg-[#10B981] border-[#10B981] text-[var(--brand-fg)]'
                            : 'border-[var(--checkbox-border)] hover:border-[#10B981]'
                        }`}
                        aria-label={p.is_done === 1 ? `Mark "${p.title}" undone` : `Mark "${p.title}" done`}
                      >
                        {p.is_done === 1 && <Check className="w-3 h-3 stroke-[3]" />}
                      </button>
                      <button
                        type="button"
                        disabled={p.is_done === 1}
                        onClick={() => handleSetActivePriority(p.id)}
                        className={`text-[13px] truncate text-left ${
                          p.is_done === 1
                            ? 'line-through text-fg-muted cursor-default'
                            : isActive
                              ? 'text-fg font-medium cursor-pointer'
                              : 'text-fg-body hover:text-fg cursor-pointer'
                        }`}
                        title={p.is_done === 1 ? p.title : 'Click to track live productive time on this mission'}
                      >
                        {p.title}
                      </button>
                      {isActive && (
                        <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#10B981]/14 text-emerald-accent">
                          Active
                        </span>
                      )}
                      {subs.length > 0 && (
                        <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-tint-sm text-fg-secondary tabular-nums">
                          {subsDone}/{subs.length} steps
                        </span>
                      )}
                      {p.is_done === 1 && p.earned_pass_min > 0 && (
                        <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-tint-sm text-emerald-accent tabular-nums">
                          +{p.earned_pass_min}m
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedPriorities((prev) => ({ ...prev, [p.id]: !subsOpen }))}
                        className="text-[11px] text-fg-secondary hover:text-fg px-1.5 py-0.5 rounded-md hover:bg-tint-sm cursor-pointer"
                      >
                        {subsOpen ? 'Hide steps' : '+ Steps'}
                      </button>
                      <span className="text-[12px] text-fg-secondary tabular-nums min-w-[38px] text-right">
                        {liveTrackedMs > 0 ? formatDuration(liveTrackedMs) : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeletePriority(p.id)}
                        className="p-1 rounded-md text-fg-muted opacity-0 group-hover:opacity-100 hover:text-danger-accent hover:bg-[#F87171]/10 transition-opacity cursor-pointer"
                        aria-label={`Remove "${p.title}"`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {subsOpen && (
                    <div className="pl-6 flex flex-col gap-1.5 border-l border-line-xs ml-2">
                      {subs.map((sub) => (
                        <div key={sub.id} className="flex items-center justify-between gap-2 text-[12px] group/sub">
                          <button
                            type="button"
                            onClick={() => handleToggleSubtask(sub.id)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 ${
                                sub.is_done === 1
                                  ? 'bg-[#10B981] border-[#10B981] text-[var(--brand-fg)]'
                                  : 'border-[var(--checkbox-border)] hover:border-[#10B981]'
                              }`}
                            >
                              {sub.is_done === 1 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span className={sub.is_done === 1 ? 'line-through text-fg-muted truncate' : 'text-fg-body truncate'}>
                              {sub.title}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSubtask(sub.id)}
                            className="p-0.5 rounded text-fg-muted opacity-0 group-hover/sub:opacity-100 hover:text-danger-accent cursor-pointer"
                            aria-label={`Remove step ${sub.title}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleAddSubtask(p.id);
                        }}
                        className="flex items-center gap-1.5 pt-0.5"
                      >
                        <input
                          type="text"
                          value={subtaskDrafts[p.id] ?? ''}
                          onChange={(e) => setSubtaskDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          placeholder="Add a subtask..."
                          maxLength={100}
                          className="glass-input flex-1 px-2.5 py-1 rounded-lg text-[12px] placeholder:text-fg-muted"
                        />
                        <button
                          type="submit"
                          disabled={!(subtaskDrafts[p.id] ?? '').trim()}
                          className="btn-glass px-2 py-1 rounded-lg disabled:opacity-35 text-[11px] cursor-pointer"
                        >
                          Add
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {priorities.length < 3 && (
          <form onSubmit={handleAddPriority} className="flex items-center gap-2 pt-0.5">
            <input
              type="text"
              value={newPriorityTitle}
              onChange={(e) => setNewPriorityTitle(e.target.value)}
              placeholder={
                priorities.length === 0
                  ? "Add your #1 priority for today (up to 3)..."
                  : `Add priority ${priorities.length + 1} of 3...`
              }
              maxLength={120}
              className="glass-input flex-1 px-3 py-1.5 rounded-xl text-[12px] placeholder:text-fg-muted"
            />
            <button
              type="submit"
              disabled={!newPriorityTitle.trim()}
              className="btn-glass inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[12px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
        )}
      </section>

      {/* Section 3: Single Coaching & Schedule Strip */}
      <section className="panel-surface px-5 py-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-[#10B981] shrink-0" />
            <span className="text-[13px] font-medium text-fg">
              {aiSummary
                ? 'Daily AI Review'
                : topLeak && topLeak.total_ms >= 5 * 60_000
                  ? `Biggest leak today: ${displayTarget(topLeak.app_name, topLeak.domain)} (${formatDuration(topLeak.total_ms)})`
                  : 'Daily AI Review'}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {aiSummary && (
              <button
                type="button"
                onClick={() => setAiExpanded((e) => !e)}
                className="text-[12px] text-fg-secondary hover:text-fg cursor-pointer"
              >
                {aiExpanded ? 'Hide' : 'Read'}
              </button>
            )}
            <button
              type="button"
              disabled={aiLoading || !settings?.openrouter_api_key?.trim()}
              onClick={handleQuickSummary}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-emerald-accent hover:underline disabled:opacity-40 cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiSummary ? 'Refresh' : 'Generate review'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="text-[12px] text-fg-secondary hover:text-fg cursor-pointer"
            >
              Ask AI Coach
            </button>
          </div>
        </div>

        {aiSummary && aiExpanded && (
          <div className="pt-2 border-t border-line-xs text-[13px] text-fg-body leading-relaxed whitespace-pre-line">
            {aiSummary.summary_md.replace(/\*\*/g, '')}
          </div>
        )}

        {calEvents.length > 0 && (
          <div className="pt-3 border-t border-line-xs flex flex-col gap-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-fg-secondary flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-warn-accent" />
              Today&apos;s Schedule
            </div>
            {calEvents.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-3 text-[13px]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-fg-secondary text-[12px] tabular-nums shrink-0">
                    {ev.is_all_day ? 'All day' : `${formatTimeOfDay(ev.start_ts)} – ${formatTimeOfDay(ev.end_ts)}`}
                  </span>
                  <span className="text-fg truncate">{ev.title}</span>
                </div>
                {ev.join_url && (
                  <button
                    type="button"
                    onClick={() => window.flowline.openExternal(ev.join_url!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10B981]/14 hover:bg-[#10B981]/24 text-emerald-accent text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Join
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Unified "What You Did Today" — zero duplicate cards */}
      <section className="panel-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-[15px] font-semibold text-fg">What you did today</h2>
          <div className="glass-segmented flex items-center gap-0.5 flex-wrap">
            {(
              [
                { id: 'apps', label: 'All Apps', count: summary?.top_apps.length ?? 0 },
                { id: 'distractions', label: 'Distractions', count: summary?.top_wasters.length ?? 0 },
                { id: 'videos', label: 'Videos', count: videos.length },
                { id: 'messaging', label: 'Messaging', count: messaging.length },
                { id: 'sessions', label: 'Sessions', count: summary?.sessions.length ?? 0 },
              ] as Array<{ id: ActivityTab; label: string; count: number }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer ${
                  tab === t.id ? 'glass-segment-active' : 'text-fg-secondary hover:text-fg'
                }`}
              >
                {t.label}
                <span className="ml-1.5 text-[11px] opacity-60 tabular-nums">{t.count}</span>
              </button>
            ))}
          </div>
        </div>

        {(tab === 'apps' || tab === 'distractions') && (
          appsList.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-fg-secondary">
              {tab === 'distractions' ? 'No distracting apps or sites logged today.' : 'No apps tracked yet for this day.'}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-line-xs">
              {appsList.map((item) => {
                const maxMs = Math.max(1, appsList[0].total_ms);
                const pct = Math.round((item.total_ms / maxMs) * 100);
                const hasDetails = item.details && item.details.length > 0;
                const isOpen = Boolean(expandedApps[item.key]);
                const barColor =
                  item.mode === 'distraction' ? '#F87171' : item.mode === 'focus' ? '#10B981' : '#64748B';
                return (
                  <div key={item.key} className="py-3">
                    <div
                      onClick={() => hasDetails && toggleApp(item.key)}
                      className={hasDetails ? 'cursor-pointer' : undefined}
                    >
                      <div className="flex items-center justify-between gap-3 text-[13px]">
                        <div className="flex items-center gap-2 min-w-0">
                          {hasDetails && (
                            isOpen
                              ? <ChevronDown className="w-3.5 h-3.5 text-fg-secondary shrink-0" />
                              : <ChevronRight className="w-3.5 h-3.5 text-fg-secondary shrink-0" />
                          )}
                          <span className="font-medium text-fg truncate">
                            {displayTarget(item.app_name, item.domain)}
                          </span>
                          {item.split_label && (
                            <span
                              className={`shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-md ${
                                item.split_label === 'Distracting'
                                  ? 'bg-[#F87171]/14 text-danger-soft'
                                  : 'bg-[#10B981]/14 text-emerald-accent'
                              }`}
                            >
                              {item.split_label}
                            </span>
                          )}
                          <span className="text-[11px] text-fg-secondary shrink-0">{item.category_name}</span>
                          {item.mode === 'distraction' && (
                            item.block_policy === 'never' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void blockInFocus(item);
                                }}
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F87171]/12 hover:bg-[#F87171]/22 text-[11px] text-danger-soft cursor-pointer"
                                title="Block during Focus sessions"
                              >
                                <ShieldBan className="w-3 h-3" />
                                Block
                              </button>
                            ) : (
                              <span className="shrink-0 text-[10px] text-fg-secondary px-1.5 py-0.5 rounded-md bg-tint-sm">
                                Blocked
                              </span>
                            )
                          )}
                        </div>
                        <span
                          className="tabular-nums font-medium shrink-0"
                          style={{
                            color:
                              item.mode === 'distraction'
                                ? 'var(--accent-danger)'
                                : item.mode === 'focus'
                                  ? 'var(--accent-emerald)'
                                  : 'var(--text-body)',
                          }}
                        >
                          {formatDuration(item.total_ms)}
                        </span>
                      </div>
                      <div className="mt-2 h-1 rounded-full bg-tint-sm overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, backgroundColor: barColor }} />
                      </div>
                    </div>

                    {isOpen && hasDetails && (
                      <div className="mt-2.5 pl-6 flex flex-col gap-1.5 border-l border-line-xs">
                        {item.details.map((d) => {
                          const isDist = d.mode === 'distraction';
                          return (
                            <div key={d.title} className="flex items-center justify-between gap-3 text-[12px] group">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-fg-body truncate" title={d.title}>{d.title}</span>
                                {d.override_source && (
                                  <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-tint-sm text-fg-secondary">
                                    {d.override_source === 'ai' ? 'AI' : 'Custom'}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    await window.flowline.setContextOverride({
                                      app_name: item.app_name,
                                      domain: item.domain,
                                      title: d.title,
                                      url: d.url,
                                      mode: isDist ? 'focus' : 'distraction',
                                    });
                                    onRefresh();
                                  }}
                                  className={`text-[11px] px-2 py-0.5 rounded-md border border-line-sm transition-colors cursor-pointer ${
                                    isDist
                                      ? 'text-fg-secondary hover:text-emerald-accent hover:border-[#10B981]/35'
                                      : 'text-fg-secondary hover:text-danger-soft hover:border-[#F87171]/35'
                                  }`}
                                  title={isDist ? 'Always count this item as Work' : 'Always count this item as Distracting'}
                                >
                                  {isDist ? 'Mark Work' : 'Mark Distraction'}
                                </button>
                                <span className="text-fg-secondary tabular-nums min-w-[40px] text-right">
                                  {formatDuration(d.total_ms)}
                                </span>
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
          )
        )}

        {(tab === 'videos' || tab === 'messaging') && (() => {
          const list = tab === 'videos' ? videos : messaging;
          if (list.length === 0) {
            return (
              <p className="py-8 text-center text-[13px] text-fg-secondary">
                {tab === 'videos' ? 'No videos watched today.' : 'No messaging or chat activity logged today.'}
              </p>
            );
          }
          const maxMs = Math.max(1, list[0].total_ms);
          return (
            <div className="flex flex-col divide-y divide-line-xs">
              {list.map((item) => (
                <div key={item.key} className="py-2.5">
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-fg font-medium truncate" title={item.title}>{item.title}</span>
                      <span className="text-[11px] text-fg-secondary shrink-0">{displayTarget(item.app_name, item.domain)}</span>
                    </div>
                    <span className="text-[12px] text-fg-body tabular-nums shrink-0">
                      {item.visits > 1 ? `${item.visits}× · ` : ''}{formatDuration(item.total_ms)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 rounded-full bg-tint-sm overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(2, Math.round((item.total_ms / maxMs) * 100))}%`,
                        backgroundColor: tab === 'videos' ? '#F87171' : '#FBBF24',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {tab === 'sessions' && (
          (summary?.sessions.length ?? 0) === 0 ? (
            <p className="py-8 text-center text-[13px] text-fg-secondary">
              Focus sessions appear automatically after 15 minutes of productive work, or click Start Focus above.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-line-xs">
              {summary?.sessions
                .slice()
                .reverse()
                .map((s) => {
                  const color = s.kind === 'focus' ? '#10B981' : s.kind === 'break' ? '#86EFAC' : '#FBBF24';
                  return (
                    <div key={s.id} className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        <span className="font-medium text-fg capitalize">{s.goal || s.kind}</span>
                        <span className="text-[11px] text-fg-secondary capitalize">{s.source}</span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 tabular-nums text-[12px]">
                        <span className="text-fg-secondary">
                          {formatTimeOfDay(s.start_ts)} – {s.end_ts ? formatTimeOfDay(s.end_ts) : 'Now'}
                        </span>
                        <span className="text-fg font-medium min-w-[48px] text-right">
                          {formatDuration(s.duration_ms)}
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          )
        )}
      </section>
    </div>
  );
}

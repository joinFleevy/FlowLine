import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Plus, Target, X } from 'lucide-react';
import { formatClockTimer, formatDuration, localDayKey } from '../lib/format';
import type { DailyPriority, LiveState } from '../types/flowline';

const STATUS_DOT: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#86EFAC',
  meeting: '#FBBF24',
  distracted: '#F87171',
  idle: '#64748B',
  neutral: '#8A99A0',
};

function computeDropdownHeight(priority: DailyPriority | null, otherCount: number, hasGoalRow: boolean): number {
  const headerH = 50;
  if (!priority) return headerH + 132;
  const subCount = Math.min(6, priority.subtasks?.length ?? 0);
  const baseBody = 128 + (hasGoalRow ? 22 : 0) + (otherCount > 0 ? 34 : 0);
  const subArea = subCount > 0 ? subCount * 30 + 18 : 26;
  return Math.min(410, headerH + baseBody + subArea);
}

export function PillOverlay() {
  const initialExpanded = new URLSearchParams(window.location.search).get('expanded') === '1';
  const [live, setLive] = useState<LiveState | null>(null);
  const [targetMin, setTargetMin] = useState(480);
  const [expanded, setExpanded] = useState(initialExpanded);
  const [direction, setDirection] = useState<'down' | 'up'>('down');
  const [newSubtask, setNewSubtask] = useState('');
  const [newMission, setNewMission] = useState('');

  const dragRef = useRef<{ startX: number; startY: number; winX: number; winY: number; moved: boolean } | null>(null);
  const hoveredRef = useRef(initialExpanded);
  const inputFocusedRef = useRef(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    window.flowline.getLiveState().then(setLive);
    window.flowline.getSettings().then((s) => setTargetMin(s.daily_target_min));
    return window.flowline.onLiveState((state) => setLive(state));
  }, []);

  const activePriority = live?.active_priority ?? null;
  const otherPriorities = (live?.today_priorities ?? []).filter(
    (p) => p.is_done === 0 && p.id !== activePriority?.id,
  );
  const sessionGoal =
    live?.active_session?.goal &&
    live.active_session.goal !== 'Deep Focus' &&
    live.active_session.goal !== 'Auto-detected focus' &&
    live.active_session.goal !== activePriority?.title
      ? live.active_session.goal
      : null;

  const desiredHeight = computeDropdownHeight(activePriority, otherPriorities.length, Boolean(sessionGoal));

  const expandNow = useCallback(async () => {
    const res = await window.flowline.setPillExpanded(true, desiredHeight);
    if (res?.direction) setDirection(res.direction);
    setExpanded(true);
  }, [desiredHeight]);

  const collapseNow = useCallback(async () => {
    setExpanded(false);
    await window.flowline.setPillExpanded(false);
  }, []);

  // Keep expanded window height smoothly sized as subtasks are added/removed
  useEffect(() => {
    if (!expanded) return;
    void window.flowline.setPillExpanded(true, desiredHeight).then((res) => {
      if (res?.direction) setDirection(res.direction);
    });
  }, [expanded, desiredHeight]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  if (!live) return null;

  const dot = STATUS_DOT[live.status];
  const mode = live.pill_mode;
  const session = live.active_session;
  const totalActiveMs = live.today.work_ms + live.today.distraction_ms;
  const workPct = targetMin > 0 ? Math.min(100, Math.round((live.today.focus_ms / (targetMin * 60_000)) * 100)) : 0;

  const sessionTimerMs = session
    ? session.target_end_ts
      ? Math.max(0, session.target_end_ts - live.ts)
      : Math.max(0, live.ts - session.start_ts)
    : 0;

  const primaryLabel = live.is_day_off
    ? 'Day Off'
    : session
      ? session.kind === 'focus'
        ? activePriority?.title || session.goal || 'Focus'
        : session.kind === 'break'
          ? 'Break'
          : 'Meeting'
      : live.status === 'distracted'
        ? 'Distracted'
        : live.status === 'idle'
          ? 'Away'
          : activePriority?.title || 'Today';

  const primaryValue = session
    ? formatClockTimer(sessionTimerMs)
    : live.status === 'distracted'
      ? formatDuration(live.today.distraction_ms)
      : formatDuration(live.today.focus_ms > 0 ? live.today.focus_ms : totalActiveMs);

  const borderColor =
    session?.kind === 'focus'
      ? 'rgba(16, 185, 129, 0.45)'
      : live.status === 'distracted'
        ? 'rgba(248, 113, 113, 0.42)'
        : expanded
          ? 'rgba(16, 185, 129, 0.30)'
          : 'rgba(255, 255, 255, 0.1)';

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    window.flowline.showPillMenu();
  };

  const handleMouseEnter = () => {
    hoveredRef.current = true;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (expanded || dragRef.current) return;
    if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
    openTimerRef.current = window.setTimeout(() => {
      if (hoveredRef.current && !dragRef.current) void expandNow();
    }, 150);
  };

  const handleMouseLeave = () => {
    hoveredRef.current = false;
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (!expanded || dragRef.current || inputFocusedRef.current) return;
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      if (!hoveredRef.current && !inputFocusedRef.current && !dragRef.current) {
        void collapseNow();
      }
    }, 240);
  };

  const onHeaderPointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const bounds = await window.flowline.getPillBounds();
    if (!bounds) return;
    dragRef.current = {
      startX: e.screenX,
      startY: e.screenY,
      winX: bounds.x,
      winY: bounds.y,
      moved: false,
    };
  };

  const onHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.screenX - drag.startX;
    const dy = e.screenY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    window.flowline.setPillPosition(drag.winX + dx, drag.winY + dy);
  };

  const onHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && !drag.moved && !expanded) {
      window.flowline.showDashboard();
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePriority || !newSubtask.trim()) return;
    await window.flowline.addPrioritySubtask(activePriority.id, newSubtask.trim());
    setNewSubtask('');
  };

  const handleAddMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMission.trim()) return;
    await window.flowline.addDayPriority(localDayKey(), newMission.trim());
    setNewMission('');
  };

  const handleInputFocus = () => {
    inputFocusedRef.current = true;
    void window.flowline.focusPill();
  };

  const handleInputBlur = () => {
    inputFocusedRef.current = false;
    if (!hoveredRef.current) {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        if (!hoveredRef.current && !inputFocusedRef.current) void collapseNow();
      }, 180);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.currentTarget.blur();
      inputFocusedRef.current = false;
      void collapseNow();
    }
  };

  if (mode === 'minimal' && !expanded) {
    return (
      <div
        className="w-full h-full flex items-center justify-center select-none cursor-grab active:cursor-grabbing bg-[#111618]"
        style={{ border: `1px solid ${borderColor}`, borderRadius: '10px' }}
        onContextMenu={openMenu}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
      >
        <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: dot }} />
      </div>
    );
  }

  const headerBar = (
    <div
      className="h-[50px] shrink-0 px-3.5 flex items-center gap-2.5 cursor-grab active:cursor-grabbing"
      onPointerDown={onHeaderPointerDown}
      onPointerMove={onHeaderPointerMove}
      onPointerUp={onHeaderPointerUp}
    >
      <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ backgroundColor: dot }} />

      {mode === 'work' && !expanded ? (
        <div className="flex flex-col gap-1 w-full min-w-0">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8A99A0]">Productive</span>
            <span className="font-semibold tabular-nums text-[#EDF2F4]">
              {formatDuration(live.today.focus_ms)} · {workPct}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${workPct}%`, backgroundColor: '#10B981' }} />
          </div>
        </div>
      ) : mode === 'expanded' && !expanded ? (
        <div className="flex flex-col gap-1.5 w-full min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#EDF2F4] truncate">{primaryLabel}</span>
            <span className="text-[13px] font-semibold tabular-nums text-[#EDF2F4]">{primaryValue}</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#8A99A0]">
            <span>
              {live.priorities_total_count > 0
                ? `${live.priorities_done_count}/${live.priorities_total_count} priorities`
                : `Active ${formatDuration(totalActiveMs)}`}
            </span>
            <span className="tabular-nums">{workPct}% goal</span>
          </div>
          <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${workPct}%`, backgroundColor: '#10B981' }} />
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 w-full min-w-0">
          <span className="text-[12px] font-medium text-[#B8C7CE] truncate">{primaryLabel}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[13px] font-semibold tabular-nums text-[#EDF2F4]">{primaryValue}</span>
            {expanded && (
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#5C6B73] transition-transform ${direction === 'up' ? 'rotate-180' : ''}`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );

  const subtasks = activePriority?.subtasks ?? [];
  const subtasksDone = subtasks.filter((s) => s.is_done === 1).length;

  const dropdownBody = (
    <div
      className={`flex-1 min-h-0 px-3.5 py-3 flex flex-col gap-2.5 overflow-hidden ${
        direction === 'down' ? 'border-t border-white/[0.07]' : 'border-b border-white/[0.07]'
      }`}
    >
      {activePriority ? (
        <>
          {/* Mission & Goal Info */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#34D399] font-medium">
                <Target className="w-3 h-3 shrink-0" />
                <span>Active Mission</span>
                {activePriority.tracked_ms > 0 && (
                  <span className="text-[#8A99A0] normal-case tracking-normal tabular-nums">
                    · {formatDuration(activePriority.tracked_ms)} logged
                  </span>
                )}
              </div>
              <div className="mt-1 text-[13px] font-semibold text-[#EDF2F4] leading-snug break-words">
                {activePriority.title}
              </div>
              {sessionGoal && (
                <div className="mt-0.5 text-[11px] text-[#8A99A0] truncate">
                  Goal: <span className="text-[#C8D3D6]">{sessionGoal}</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void window.flowline.togglePriorityDone(activePriority.id)}
                className="px-2 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#34D399] text-[10px] font-semibold cursor-pointer"
                title="Mark mission done (+15m earned)"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => void window.flowline.showDashboard()}
                className="p-1 rounded-lg text-[#8A99A0] hover:text-[#EDF2F4] hover:bg-white/[0.06] cursor-pointer"
                title="Open Flowline"
                aria-label="Open Flowline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Subtasks List */}
          <div className="flex flex-col gap-1 min-h-0 flex-1 overflow-y-auto flow-scroll pr-0.5">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#5C6B73]">
              <span>Subtasks</span>
              {subtasks.length > 0 && (
                <span className="tabular-nums text-[#8A99A0]">
                  {subtasksDone}/{subtasks.length}
                </span>
              )}
            </div>

            {subtasks.length === 0 ? (
              <div className="text-[11px] text-[#5C6B73] py-0.5">
                Break this mission into quick steps below.
              </div>
            ) : (
              subtasks.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-white/[0.04] group"
                >
                  <button
                    type="button"
                    onClick={() => void window.flowline.togglePrioritySubtask(sub.id)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                        sub.is_done === 1
                          ? 'bg-[#10B981] border-[#10B981] text-[#04150E]'
                          : 'border-white/[0.22] group-hover:border-[#10B981]'
                      }`}
                    >
                      {sub.is_done === 1 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className={`text-[12px] truncate ${
                        sub.is_done === 1 ? 'line-through text-[#5C6B73]' : 'text-[#D8E1E3]'
                      }`}
                    >
                      {sub.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.flowline.deletePrioritySubtask(sub.id)}
                    className="p-0.5 rounded text-[#5C6B73] opacity-0 group-hover:opacity-100 hover:text-[#F87171] cursor-pointer shrink-0"
                    aria-label={`Remove subtask ${sub.title}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Inline Add Subtask */}
          <form onSubmit={handleAddSubtask} className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder="Add subtask..."
              maxLength={100}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0E10] border border-white/[0.08] focus:border-[#10B981]/60 text-[12px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
            />
            <button
              type="submit"
              disabled={!newSubtask.trim()}
              className="p-1.5 rounded-lg bg-[#10B981]/18 hover:bg-[#10B981]/28 disabled:opacity-35 text-[#34D399] cursor-pointer shrink-0"
              aria-label="Add subtask"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>

          {/* Switch to another mission if you have 2-3 today */}
          {otherPriorities.length > 0 && (
            <div className="pt-1.5 border-t border-white/[0.06] flex items-center gap-1.5 overflow-x-auto shrink-0">
              <span className="text-[10px] text-[#5C6B73] shrink-0">Switch:</span>
              {otherPriorities.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void window.flowline.setActivePriority(localDayKey(), p.id)}
                  className="px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-[#B8C7CE] truncate max-w-[125px] cursor-pointer shrink-0"
                  title={p.title}
                >
                  {p.title}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#EDF2F4]">
              <Target className="w-3.5 h-3.5 text-[#10B981]" />
              <span>No active mission yet</span>
            </div>
            <button
              type="button"
              onClick={() => void window.flowline.showDashboard()}
              className="text-[11px] text-[#34D399] hover:underline cursor-pointer"
            >
              Open Flowline
            </button>
          </div>
          <div className="text-[11px] text-[#8A99A0]">
            Productive today: <span className="text-[#EDF2F4] tabular-nums">{formatDuration(live.today.focus_ms)}</span> ({workPct}% of goal)
          </div>
          <form onSubmit={handleAddMission} className="flex items-center gap-1.5">
            <input
              type="text"
              value={newMission}
              onChange={(e) => setNewMission(e.target.value)}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder="Set today's main mission..."
              maxLength={120}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0E10] border border-white/[0.08] focus:border-[#10B981]/60 text-[12px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
            />
            <button
              type="submit"
              disabled={!newMission.trim()}
              className="p-1.5 rounded-lg bg-[#10B981]/18 hover:bg-[#10B981]/28 disabled:opacity-35 text-[#34D399] cursor-pointer shrink-0"
              aria-label="Add mission"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );

  return (
    <div
      className="w-full h-full select-none bg-[#111618] border flex flex-col overflow-hidden"
      style={{ borderColor, borderRadius: '10px' }}
      onContextMenu={openMenu}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {expanded && direction === 'up' && dropdownBody}
      {headerBar}
      {expanded && direction === 'down' && dropdownBody}
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Check, ChevronDown, Play, Square, X } from 'lucide-react';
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

function computePillWidth(label: string, expanded: boolean): number {
  const estimated = Math.round(label.length * 7.4 + 132);
  const minW = expanded ? 296 : 248;
  return Math.max(minW, Math.min(392, estimated));
}

function estimateDropdownHeight(
  priority: DailyPriority | null,
  pickerOpen: boolean,
  goalsCount: number,
): number {
  const headerH = 46;
  if (pickerOpen) {
    const rows = Math.min(5, goalsCount);
    return Math.min(404, Math.max(158, headerH + 92 + rows * 34));
  }
  if (!priority) {
    return Math.min(404, Math.max(128, headerH + 68 + Math.min(5, goalsCount) * 34));
  }
  const subCount = Math.min(5, priority.subtasks?.length ?? 0);
  return Math.min(404, Math.max(158, headerH + 98 + (subCount > 0 ? subCount * 32 : 28)));
}

export function PillOverlay() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialExpanded = initialParams.get('expanded') === '1';
  const initialPicker = initialParams.get('picker') === '1';
  const [live, setLive] = useState<LiveState | null>(null);
  const [targetMin, setTargetMin] = useState(480);
  const [expanded, setExpanded] = useState(initialExpanded);
  const [pickerOpen, setPickerOpen] = useState(initialPicker);
  const [direction, setDirection] = useState<'down' | 'up'>('down');
  const [newSubtask, setNewSubtask] = useState('');
  const [newMission, setNewMission] = useState('');

  const contentRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    winX: number | null;
    winY: number | null;
    moved: boolean;
    rafId: number | null;
  } | null>(null);
  const lastMetricsRef = useRef<string>('');

  useEffect(() => {
    window.flowline.getLiveState().then((s) => {
      setLive(s);
      if (s.daily_target_min) setTargetMin(s.daily_target_min);
    });
    const unsubLive = window.flowline.onLiveState((state) => {
      setLive(state);
      if (state.daily_target_min) setTargetMin(state.daily_target_min);
    });
    const unsubPill = window.flowline.onPillState((s) => {
      setExpanded(s.expanded);
      setDirection(s.direction);
      if (!s.expanded) setPickerOpen(false);
    });
    return () => {
      unsubLive();
      unsubPill();
    };
  }, []);

  const activePriority = live?.active_priority ?? null;
  const session = live?.active_session ?? null;
  const allGoals = live?.today_priorities ?? [];
  const sortedGoals = [
    ...allGoals.filter((g) => g.is_done === 0),
    ...allGoals.filter((g) => g.is_done === 1),
  ];

  const primaryLabel = !live
    ? 'Today'
    : live.is_day_off
      ? 'Day Off'
      : session?.kind === 'break'
        ? 'Break'
        : session?.kind === 'meeting'
          ? 'Meeting'
          : activePriority?.title || session?.goal || 'Today';

  const desiredWidth = computePillWidth(primaryLabel, expanded);
  const estimatedHeight = estimateDropdownHeight(
    activePriority,
    pickerOpen,
    sortedGoals.length,
  );

  const reportMetrics = (width: number, height: number) => {
    const w = Math.max(248, Math.min(396, Math.round(width)));
    const h = Math.max(128, Math.min(410, Math.round(height)));
    const key = `${w}:${h}`;
    if (lastMetricsRef.current === key) return;
    lastMetricsRef.current = key;
    void window.flowline.setPillMetrics({ width: w, expandedHeight: h });
  };

  useLayoutEffect(() => {
    if (!live || live.pill_mode === 'minimal') return;
    if (!expanded) {
      reportMetrics(desiredWidth, estimatedHeight);
      return;
    }
    const el = contentRef.current;
    const measured = el ? Math.ceil(el.scrollHeight) + 2 : estimatedHeight;
    reportMetrics(desiredWidth, Math.max(measured, 128));
  }, [
    live?.pill_mode,
    desiredWidth,
    estimatedHeight,
    expanded,
    pickerOpen,
    activePriority?.id,
    activePriority?.subtasks?.length,
    sortedGoals.length,
  ]);

  useEffect(() => {
    if (!expanded || !contentRef.current || !live || live.pill_mode === 'minimal') return;
    const el = contentRef.current;
    const ro = new ResizeObserver(() => {
      const measured = Math.ceil(el.scrollHeight) + 2;
      if (measured >= 128) reportMetrics(desiredWidth, measured);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, desiredWidth, live?.pill_mode]);

  if (!live) return null;

  const dot = STATUS_DOT[live.status];
  const mode = live.pill_mode;
  const totalActiveMs = live.today.work_ms + live.today.distraction_ms;
  const workPct = targetMin > 0 ? Math.min(100, Math.round((live.today.focus_ms / (targetMin * 60_000)) * 100)) : 0;

  const sessionTimerMs = session
    ? session.target_end_ts
      ? Math.max(0, session.target_end_ts - live.ts)
      : Math.max(0, live.ts - session.start_ts)
    : 0;

  const primaryValue = session
    ? formatClockTimer(sessionTimerMs)
    : live.status === 'distracted'
      ? formatDuration(live.today.distraction_ms)
      : formatDuration(live.today.focus_ms > 0 ? live.today.focus_ms : totalActiveMs);

  const subtasks = activePriority?.subtasks ?? [];
  const subtasksDone = subtasks.filter((s) => s.is_done === 1).length;
  const subtaskPct = subtasks.length > 0 ? Math.round((subtasksDone / subtasks.length) * 100) : 0;
  const showSwitchButton = Boolean(activePriority || allGoals.length > 0);
  const isFocusActive = session?.kind === 'focus';

  const trayStateClass =
    isFocusActive
      ? 'glass-tray-focus'
      : live.status === 'distracted'
        ? 'glass-tray-distracted'
        : '';

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    window.flowline.showPillMenu();
  };

  const onHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const drag = {
      startX: e.screenX,
      startY: e.screenY,
      lastX: e.screenX,
      lastY: e.screenY,
      winX: null as number | null,
      winY: null as number | null,
      moved: false,
      rafId: null as number | null,
    };
    dragRef.current = drag;
    void window.flowline.getPillBounds().then((bounds) => {
      if (!bounds || dragRef.current !== drag) return;
      drag.winX = bounds.x;
      drag.winY = bounds.y;
      if (drag.moved) {
        void window.flowline.setPillPosition(
          bounds.x + (drag.lastX - drag.startX),
          bounds.y + (drag.lastY - drag.startY),
        );
      }
    });
  };

  const onHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.lastX = e.screenX;
    drag.lastY = e.screenY;
    const dx = e.screenX - drag.startX;
    const dy = e.screenY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    if (drag.winX !== null && drag.winY !== null && drag.rafId === null) {
      drag.rafId = requestAnimationFrame(() => {
        drag.rafId = null;
        if (dragRef.current !== drag || drag.winX === null || drag.winY === null) return;
        void window.flowline.setPillPosition(
          drag.winX + (drag.lastX - drag.startX),
          drag.winY + (drag.lastY - drag.startY),
        );
      });
    }
  };

  const onHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.rafId !== null && drag?.rafId !== undefined) {
      cancelAnimationFrame(drag.rafId);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && !drag.moved) {
      window.flowline.showDashboard();
    }
  };

  const handleToggleFocus = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (session) {
      await window.flowline.endActiveSession();
    } else {
      await window.flowline.startFocus({
        durationMin: 45,
        goal: activePriority?.title || 'Deep Focus',
        blockerEnabled: true,
      });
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
    const title = newMission.trim();
    if (!title) return;
    const dayKey = live.current_day || localDayKey();
    const created = await window.flowline.addDayPriority(dayKey, title);
    if (created) {
      await window.flowline.setActivePriority(dayKey, created.id);
    }
    setNewMission('');
    setPickerOpen(false);
  };

  const handleSelectGoal = async (goal: DailyPriority) => {
    const dayKey = live.current_day || localDayKey();
    if (goal.is_done === 1) {
      await window.flowline.togglePriorityDone(goal.id);
    }
    await window.flowline.setActivePriority(dayKey, goal.id);
    setPickerOpen(false);
  };

  const handleInputFocus = () => {
    void window.flowline.setPillInputFocused(true);
  };

  const handleInputBlur = () => {
    void window.flowline.setPillInputFocused(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.currentTarget.blur();
      void window.flowline.setPillInputFocused(false);
      if (pickerOpen && activePriority) {
        setPickerOpen(false);
      } else {
        void window.flowline.collapsePill();
      }
    }
  };

  const statusIndicator = (
    <span className="relative flex items-center justify-center shrink-0 w-2.5 h-2.5">
      {isFocusActive && (
        <span
          className="absolute inset-0 rounded-full pill-dot-ring"
          style={{ backgroundColor: dot }}
        />
      )}
      <span
        className="relative w-2.5 h-2.5 rounded-full"
        style={{ backgroundColor: dot, boxShadow: `0 0 10px ${dot}` }}
      />
    </span>
  );

  if (mode === 'minimal' && !expanded) {
    return (
      <div className="w-screen h-screen p-[12px] flex items-center justify-center select-none">
        <div
          className={`w-[44px] h-[44px] glass-tray ${trayStateClass} rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04]`}
          onContextMenu={openMenu}
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={onHeaderPointerUp}
        >
          {statusIndicator}
        </div>
      </div>
    );
  }

  const headerBar = (
    <div
      className="h-[44px] shrink-0 px-3.5 flex items-center justify-between gap-2.5 cursor-grab active:cursor-grabbing relative"
      onPointerDown={onHeaderPointerDown}
      onPointerMove={onHeaderPointerMove}
      onPointerUp={onHeaderPointerUp}
    >
      {mode === 'work' && !expanded ? (
        <div className="flex items-center gap-2.5 w-full min-w-0">
          {statusIndicator}
          <div className="flex flex-col gap-1 w-full min-w-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-fg-secondary font-medium">Productive</span>
              <span className="font-semibold tabular-nums text-fg">
                {formatDuration(live.today.focus_ms)} · {workPct}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-tint-md overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-[width] duration-300 ease-out"
                style={{ width: `${workPct}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {statusIndicator}
            <span className="text-[13px] font-semibold text-fg truncate leading-tight tracking-[-0.01em]">
              {primaryLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[12.5px] font-semibold tabular-nums text-fg">
              {primaryValue}
            </span>
            {expanded && (
              <button
                type="button"
                onClick={(e) => void handleToggleFocus(e)}
                className={`p-1 rounded-full transition-[background-color,color,transform] duration-150 cursor-pointer ${
                  session
                    ? 'bg-[#F87171]/18 text-danger-accent hover:bg-[#F87171]/28'
                    : 'bg-[#10B981]/18 text-emerald-accent hover:bg-[#10B981]/28'
                }`}
                title={session ? `End ${session.kind} session` : 'Start 45m Focus'}
                aria-label={session ? `End ${session.kind} session` : 'Start 45m Focus'}
              >
                {session ? <Square className="w-2.5 h-2.5 fill-current" /> : <Play className="w-2.5 h-2.5 fill-current" />}
              </button>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-fg-secondary transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                expanded ? (direction === 'down' ? 'rotate-180' : '') : (direction === 'up' ? 'rotate-180' : '')
              }`}
            />
          </div>
        </>
      )}

      {subtasks.length > 0 && (
        <div className="absolute left-4 right-4 bottom-0 h-[2px] rounded-full bg-tint-md overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-[width] duration-300 ease-out"
            style={{ width: `${subtaskPct}%` }}
          />
        </div>
      )}
    </div>
  );

  const dropdownBody = (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
      }`}
    >
      <div className="overflow-hidden">
        <div
          className={`px-3.5 pt-2.5 pb-3 flex flex-col gap-2.5 ${
            direction === 'down' ? 'border-t border-line-sm' : 'border-b border-line-sm'
          }`}
        >
          {activePriority && !pickerOpen ? (
            <>
              <div className="flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-medium text-fg-secondary tabular-nums">
                  Subtasks{subtasks.length > 0 ? ` ${subtasksDone}/${subtasks.length}` : ''}
                </span>
                {showSwitchButton && (
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="btn-glass inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium cursor-pointer shrink-0"
                    title="Switch or add a goal"
                  >
                    <span>Switch</span>
                    <ArrowLeftRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-1 max-h-[168px] overflow-y-auto flow-scroll pr-0.5">
                {subtasks.length === 0 ? (
                  <div className="text-[12px] text-fg-secondary py-1 px-0.5">No subtasks yet.</div>
                ) : (
                  subtasks.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-xl hover:bg-tint-sm group transition-colors duration-150"
                    >
                      <button
                        type="button"
                        onClick={() => void window.flowline.togglePrioritySubtask(sub.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-[background-color,border-color] duration-150 ${
                            sub.is_done === 1
                              ? 'bg-gradient-to-b from-[#34D399] to-[#10B981] border-white/25 text-[var(--brand-fg)]'
                              : 'border-[var(--checkbox-border)] bg-tint-xs group-hover:border-[#10B981]'
                          }`}
                        >
                          {sub.is_done === 1 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span
                          className={`text-[12px] truncate ${
                            sub.is_done === 1 ? 'line-through text-fg-muted' : 'text-fg'
                          }`}
                        >
                          {sub.title}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.flowline.deletePrioritySubtask(sub.id)}
                        className="p-0.5 rounded-full text-fg-muted opacity-0 group-hover:opacity-100 hover:text-danger-accent cursor-pointer shrink-0 transition-opacity duration-150"
                        aria-label={`Remove ${sub.title}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>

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
                  className="glass-input flex-1 min-w-0 px-3 py-1.5 rounded-xl text-[12px] placeholder:text-fg-muted"
                />
                <button
                  type="submit"
                  disabled={!newSubtask.trim()}
                  className={`px-3 py-1.5 rounded-xl text-[12px] shrink-0 transition-[filter,transform] duration-150 ${
                    newSubtask.trim() ? 'btn-brand cursor-pointer' : 'btn-glass-disabled'
                  }`}
                >
                  Add
                </button>
              </form>
            </>
          ) : (
            <>
              {pickerOpen && activePriority && (
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[12px] font-medium text-fg-secondary">Switch Goal</span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="inline-flex items-center gap-1 text-[12px] text-emerald-accent hover:underline cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Back</span>
                  </button>
                </div>
              )}

              {sortedGoals.length > 0 && (
                <div className="flex flex-col gap-1 max-h-[168px] overflow-y-auto flow-scroll pr-0.5">
                  {sortedGoals.map((goal) => {
                    const isAct = activePriority?.id === goal.id;
                    const isDone = goal.is_done === 1;
                    const gDone = goal.subtasks?.filter((s) => s.is_done === 1).length ?? 0;
                    const gTotal = goal.subtasks?.length ?? 0;
                    return (
                      <button
                        key={goal.id}
                        type="button"
                        onClick={() => void handleSelectGoal(goal)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition-colors duration-150 cursor-pointer ${
                          isAct
                            ? 'bg-[#10B981]/18 shadow-[inset_0_1px_0_var(--specular-subtle)]'
                            : 'hover:bg-tint-sm'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor: isAct ? '#10B981' : isDone ? 'var(--text-muted)' : 'var(--text-secondary)',
                              boxShadow: isAct ? '0 0 8px #10B981' : 'none',
                            }}
                          />
                          <span
                            className={`text-[12px] truncate ${
                              isAct
                                ? 'text-fg font-medium'
                                : isDone
                                  ? 'line-through text-fg-muted'
                                  : 'text-fg-body'
                            }`}
                          >
                            {goal.title}
                          </span>
                        </span>
                        <span className="text-[11px] tabular-nums text-fg-muted shrink-0">
                          {gTotal > 0 ? `${gDone}/${gTotal}` : isDone ? 'Done' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <form onSubmit={handleAddMission} className="flex items-center gap-1.5 shrink-0">
                <input
                  type="text"
                  value={newMission}
                  onChange={(e) => setNewMission(e.target.value)}
                  onFocus={handleInputFocus}
                  onBlur={handleInputBlur}
                  onKeyDown={handleInputKeyDown}
                  placeholder={activePriority ? 'Add new goal...' : "Set today's goal..."}
                  maxLength={120}
                  className="glass-input flex-1 min-w-0 px-3 py-1.5 rounded-xl text-[12px] placeholder:text-fg-muted"
                />
                <button
                  type="submit"
                  disabled={!newMission.trim()}
                  className={`px-3 py-1.5 rounded-xl text-[12px] shrink-0 transition-[filter,transform] duration-150 ${
                    newMission.trim() ? 'btn-brand cursor-pointer' : 'btn-glass-disabled'
                  }`}
                >
                  Add
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={`w-screen h-screen p-[12px] flex flex-col select-none ${
        direction === 'up' ? 'justify-end' : 'justify-start'
      }`}
      onContextMenu={openMenu}
    >
      <div
        ref={contentRef}
        className={`w-full glass-tray ${trayStateClass} overflow-hidden flex flex-col transition-[border-radius] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          expanded ? 'rounded-[18px]' : 'rounded-[22px]'
        }`}
      >
        {direction === 'up' && dropdownBody}
        {headerBar}
        {direction === 'down' && dropdownBody}
      </div>
    </div>
  );
}

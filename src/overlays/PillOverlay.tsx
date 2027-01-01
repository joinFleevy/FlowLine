import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Check, ChevronDown, X, Zap } from 'lucide-react';
import { formatClockTimer, formatDuration, localDayKey } from '../lib/format';
import type { DailyPriority, LiveState, QuickFiller } from '../types/flowline';

const STATUS_DOT: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#86EFAC',
  meeting: '#FBBF24',
  distracted: '#F87171',
  idle: '#7D8E98',
  neutral: '#9BA8B1',
};

function computePillWidth(label: string, expanded: boolean): number {
  const estimated = Math.round(label.length * 7.6 + 138);
  const minW = expanded ? 296 : 256;
  return Math.max(minW, Math.min(400, estimated));
}

function estimateDropdownHeight(
  priority: DailyPriority | null,
  pickerOpen: boolean,
  goalsCount: number,
  dropdownTab: 'subtasks' | 'fillers',
  fillersCount: number,
): number {
  const headerH = 52;
  if (pickerOpen) {
    const rows = Math.min(5, goalsCount);
    return Math.min(410, Math.max(176, headerH + 108 + rows * 34));
  }
  if (dropdownTab === 'fillers') {
    const rows = Math.min(5, fillersCount);
    return Math.min(410, Math.max(170, headerH + 112 + (rows > 0 ? rows * 32 : 34)));
  }
  if (!priority) {
    return Math.min(410, Math.max(158, headerH + 106 + Math.min(5, goalsCount) * 34));
  }
  const subCount = Math.min(5, priority.subtasks?.length ?? 0);
  return Math.min(410, Math.max(172, headerH + 108 + (subCount > 0 ? subCount * 32 : 28)));
}

export function PillOverlay() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialExpanded = initialParams.get('expanded') === '1';
  const initialPicker = initialParams.get('picker') === '1';
  const initialTab = initialParams.get('tab') === 'fillers' ? 'fillers' : 'subtasks';
  const [live, setLive] = useState<LiveState | null>(null);
  const [targetMin, setTargetMin] = useState(480);
  const [expanded, setExpanded] = useState(initialExpanded);
  const [pickerOpen, setPickerOpen] = useState(initialPicker);
  const [dropdownTab, setDropdownTab] = useState<'subtasks' | 'fillers'>(initialTab);
  const [direction, setDirection] = useState<'down' | 'up'>('down');
  const [newSubtask, setNewSubtask] = useState('');
  const [newMission, setNewMission] = useState('');
  const [newFiller, setNewFiller] = useState('');

  const contentRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    winX: number | null;
    winY: number | null;
    moved: boolean;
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
      if (s.tab) {
        setPickerOpen(false);
        setDropdownTab(s.tab);
      }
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
  const fillers: QuickFiller[] = live?.quick_fillers ?? [];
  const openFillersCount = fillers.filter((f) => f.is_done === 0).length;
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
    dropdownTab,
    fillers.length,
  );

  const reportMetrics = (width: number, height: number) => {
    const w = Math.max(264, Math.min(410, Math.round(width)));
    const h = Math.max(148, Math.min(410, Math.round(height)));
    const key = `${w}:${h}`;
    if (lastMetricsRef.current === key) return;
    lastMetricsRef.current = key;
    void window.flowline.setPillMetrics({ width: w, expandedHeight: h });
  };

  // Report baseline metrics immediately on state change
  useLayoutEffect(() => {
    if (!live || live.pill_mode === 'minimal') return;
    if (!expanded) {
      reportMetrics(desiredWidth, estimatedHeight);
      return;
    }
    const el = contentRef.current;
    const measured = el ? Math.ceil(el.scrollHeight) + 2 : estimatedHeight;
    reportMetrics(desiredWidth, Math.max(measured, 150));
  }, [
    live?.pill_mode,
    desiredWidth,
    estimatedHeight,
    expanded,
    dropdownTab,
    pickerOpen,
    activePriority?.id,
    activePriority?.subtasks?.length,
    fillers.length,
    sortedGoals.length,
  ]);

  // Keep expanded height locked to actual DOM content height so inputs never clip
  useEffect(() => {
    if (!expanded || !contentRef.current || !live || live.pill_mode === 'minimal') return;
    const el = contentRef.current;
    const ro = new ResizeObserver(() => {
      const measured = Math.ceil(el.scrollHeight) + 2;
      if (measured >= 120) reportMetrics(desiredWidth, measured);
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

  const rimTint =
    session?.kind === 'focus'
      ? 'inset 0 1px 0 rgba(167,243,208,0.42), inset 0 0 0 1px rgba(52,211,153,0.34)'
      : live.status === 'distracted'
        ? 'inset 0 1px 0 rgba(254,202,202,0.36), inset 0 0 0 1px rgba(248,113,113,0.36)'
        : undefined;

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
    if (drag.winX !== null && drag.winY !== null) {
      void window.flowline.setPillPosition(drag.winX + dx, drag.winY + dy);
    }
  };

  const onHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && !drag.moved) {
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

  const handleAddFiller = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newFiller.trim();
    if (!title) return;
    await window.flowline.addQuickFiller(title);
    setNewFiller('');
  };

  const handleSelectGoal = async (goal: DailyPriority) => {
    const dayKey = live.current_day || localDayKey();
    if (goal.is_done === 1) {
      await window.flowline.togglePriorityDone(goal.id);
    }
    await window.flowline.setActivePriority(dayKey, goal.id);
    setPickerOpen(false);
    setDropdownTab('subtasks');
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

  if (mode === 'minimal' && !expanded) {
    return (
      <div
        className="w-full h-full glass-tray rounded-[12px] flex items-center justify-center select-none cursor-grab active:cursor-grabbing"
        style={rimTint ? { boxShadow: rimTint } : undefined}
        onContextMenu={openMenu}
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
      >
        <span
          className="w-3.5 h-3.5 rounded-full"
          style={{ backgroundColor: dot, boxShadow: `0 0 12px ${dot}` }}
        />
      </div>
    );
  }

  const headerBar = (
    <div
      className={`${expanded ? 'h-[52px]' : 'h-[64px]'} shrink-0 px-3.5 flex items-center justify-between gap-2.5 cursor-grab active:cursor-grabbing relative`}
      onPointerDown={onHeaderPointerDown}
      onPointerMove={onHeaderPointerMove}
      onPointerUp={onHeaderPointerUp}
    >
      {mode === 'work' && !expanded ? (
        <div className="flex items-center gap-2.5 w-full min-w-0">
          <span
            className="shrink-0 w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: dot, boxShadow: `0 0 10px ${dot}` }}
          />
          <div className="flex flex-col gap-1.5 w-full min-w-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#9BA8B1]">Productive</span>
              <span className="font-semibold tabular-nums text-[#F3F6F8]">
                {formatDuration(live.today.focus_ms)} · {workPct}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.12] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399]"
                style={{ width: `${workPct}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className="shrink-0 w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: dot, boxShadow: `0 0 10px ${dot}` }}
            />
            <span className="text-[13.5px] font-semibold text-[#F3F6F8] truncate leading-tight tracking-[-0.01em]">
              {primaryLabel}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[13px] font-semibold tabular-nums text-[#F3F6F8]/90">
              {primaryValue}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#9BA8B1] transition-transform duration-150 ${
                expanded ? (direction === 'down' ? 'rotate-180' : '') : (direction === 'up' ? 'rotate-180' : '')
              }`}
            />
          </div>
        </>
      )}

      {subtasks.length > 0 && (
        <div className="absolute left-3 right-3 bottom-0 h-[2px] rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#34D399] transition-all duration-200"
            style={{ width: `${subtaskPct}%` }}
          />
        </div>
      )}
    </div>
  );

  const dropdownBody = (
    <div
      className={`px-3.5 pt-2.5 pb-3 flex flex-col gap-2.5 ${
        direction === 'down' ? 'border-t border-white/[0.09]' : 'border-b border-white/[0.09]'
      }`}
    >
      {!pickerOpen && (
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="glass-segmented flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setDropdownTab('subtasks')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer ${
                dropdownTab === 'subtasks' ? 'glass-segment-active' : 'text-[#9BA8B1] hover:text-[#F3F6F8]'
              }`}
            >
              {activePriority ? `Subtasks${subtasks.length > 0 ? ` ${subtasksDone}/${subtasks.length}` : ''}` : 'Goal'}
            </button>
            <button
              type="button"
              onClick={() => setDropdownTab('fillers')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer ${
                dropdownTab === 'fillers'
                  ? 'glass-segment-active text-[#6EE7B7]'
                  : 'text-[#9BA8B1] hover:text-[#F3F6F8]'
              }`}
            >
              <Zap className="w-2.5 h-2.5" />
              Fillers{openFillersCount > 0 ? ` ${openFillersCount}` : ''}
            </button>
          </div>

          {showSwitchButton && (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="btn-glass inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer shrink-0"
              title="Switch or add a goal"
            >
              <span>Switch</span>
              <ArrowLeftRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {!pickerOpen && dropdownTab === 'fillers' ? (
        <>
          <div className="flex flex-col gap-1 max-h-[168px] overflow-y-auto flow-scroll pr-0.5">
            {fillers.length === 0 ? (
              <div className="text-[12px] text-[#9BA8B1]/80 py-1 px-0.5 leading-snug">
                Queue 2-min tasks for AI or build waits.
              </div>
            ) : (
              fillers.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-xl hover:bg-white/[0.06] group transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => void window.flowline.toggleQuickFiller(item.id)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        item.is_done === 1
                          ? 'bg-gradient-to-b from-[#34D399] to-[#10B981] border-white/25 text-[#031A11]'
                          : 'border-white/[0.28] bg-white/[0.04] group-hover:border-[#34D399]'
                      }`}
                    >
                      {item.is_done === 1 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className={`text-[12px] truncate ${
                        item.is_done === 1 ? 'line-through text-[#66757F]' : 'text-[#F3F6F8]'
                      }`}
                    >
                      {item.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.flowline.deleteQuickFiller(item.id)}
                    className="p-0.5 rounded-full text-[#66757F] opacity-0 group-hover:opacity-100 hover:text-[#F87171] cursor-pointer shrink-0"
                    aria-label={`Remove ${item.title}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddFiller} className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              value={newFiller}
              onChange={(e) => setNewFiller(e.target.value)}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder="Add 2m filler..."
              maxLength={120}
              className="glass-input flex-1 min-w-0 px-3 py-1.5 rounded-xl text-[12px] placeholder-[#66757F]"
            />
            {fillers.some((f) => f.is_done === 1) && (
              <button
                type="button"
                onClick={() => void window.flowline.clearDoneFillers()}
                className="btn-glass px-2.5 py-1.5 rounded-xl text-[11px] font-medium cursor-pointer shrink-0"
                title="Clear completed fillers"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={!newFiller.trim()}
              className={`px-3 py-1.5 rounded-xl text-[12px] shrink-0 transition-all ${
                newFiller.trim()
                  ? 'btn-brand cursor-pointer'
                  : 'bg-white/[0.08] border border-white/[0.1] text-[#9BA8B1]/70 cursor-default'
              }`}
            >
              Add
            </button>
          </form>
        </>
      ) : activePriority && !pickerOpen ? (
        <>
          <div className="flex flex-col gap-1 max-h-[168px] overflow-y-auto flow-scroll pr-0.5">
            {subtasks.length === 0 ? (
              <div className="text-[12px] text-[#9BA8B1]/80 py-1 px-0.5">No subtasks yet.</div>
            ) : (
              subtasks.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-xl hover:bg-white/[0.06] group transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => void window.flowline.togglePrioritySubtask(sub.id)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                        sub.is_done === 1
                          ? 'bg-gradient-to-b from-[#34D399] to-[#10B981] border-white/25 text-[#031A11]'
                          : 'border-white/[0.28] bg-white/[0.04] group-hover:border-[#34D399]'
                      }`}
                    >
                      {sub.is_done === 1 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className={`text-[12px] truncate ${
                        sub.is_done === 1 ? 'line-through text-[#66757F]' : 'text-[#F3F6F8]'
                      }`}
                    >
                      {sub.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.flowline.deletePrioritySubtask(sub.id)}
                    className="p-0.5 rounded-full text-[#66757F] opacity-0 group-hover:opacity-100 hover:text-[#F87171] cursor-pointer shrink-0"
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
              className="glass-input flex-1 min-w-0 px-3 py-1.5 rounded-xl text-[12px] placeholder-[#66757F]"
            />
            <button
              type="submit"
              disabled={!newSubtask.trim()}
              className={`px-3 py-1.5 rounded-xl text-[12px] shrink-0 transition-all ${
                newSubtask.trim()
                  ? 'btn-brand cursor-pointer'
                  : 'bg-white/[0.08] border border-white/[0.1] text-[#9BA8B1]/70 cursor-default'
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
              <span className="text-[12px] font-medium text-[#9BA8B1]">Switch Goal</span>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="inline-flex items-center gap-1 text-[12px] text-[#34D399] hover:underline cursor-pointer shrink-0"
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
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition-colors cursor-pointer ${
                      isAct
                        ? 'bg-[#10B981]/18 shadow-[inset_0_1px_0_rgba(167,243,208,0.2)]'
                        : 'hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: isAct ? '#34D399' : isDone ? '#4B5962' : '#9BA8B1',
                          boxShadow: isAct ? '0 0 8px #34D399' : 'none',
                        }}
                      />
                      <span
                        className={`text-[12px] truncate ${
                          isAct
                            ? 'text-[#F3F6F8] font-medium'
                            : isDone
                              ? 'line-through text-[#66757F]'
                              : 'text-[#CBD5DC]'
                        }`}
                      >
                        {goal.title}
                      </span>
                    </span>
                    <span className="text-[11px] tabular-nums text-[#66757F] shrink-0">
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
              placeholder={activePriority ? 'Add new goal...' : "Set today's main goal..."}
              maxLength={120}
              className="glass-input flex-1 min-w-0 px-3 py-1.5 rounded-xl text-[12px] placeholder-[#66757F]"
            />
            <button
              type="submit"
              disabled={!newMission.trim()}
              className={`px-3 py-1.5 rounded-xl text-[12px] shrink-0 transition-all ${
                newMission.trim()
                  ? 'btn-brand cursor-pointer'
                  : 'bg-white/[0.08] border border-white/[0.1] text-[#9BA8B1]/70 cursor-default'
              }`}
            >
              Add
            </button>
          </form>
        </>
      )}
    </div>
  );

  return (
    <div
      className="w-full h-full select-none glass-tray rounded-[12px] overflow-hidden flex flex-col"
      style={rimTint ? { boxShadow: rimTint } : undefined}
      onContextMenu={openMenu}
    >
      <div ref={contentRef} className="flex flex-col w-full">
        {expanded && direction === 'up' && dropdownBody}
        {headerBar}
        {expanded && direction === 'down' && dropdownBody}
      </div>
    </div>
  );
}

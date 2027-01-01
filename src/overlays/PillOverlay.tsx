import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Check, ChevronDown, X, Zap } from 'lucide-react';
import { formatClockTimer, formatDuration, localDayKey } from '../lib/format';
import type { DailyPriority, LiveState, QuickFiller } from '../types/flowline';

const STATUS_DOT: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#86EFAC',
  meeting: '#FBBF24',
  distracted: '#F87171',
  idle: '#64748B',
  neutral: '#8A99A0',
};

function computePillWidth(label: string): number {
  const estimated = Math.round(label.length * 7.6 + 132);
  return Math.max(250, Math.min(390, estimated));
}

function computeDropdownHeight(
  priority: DailyPriority | null,
  pickerOpen: boolean,
  goalsCount: number,
  dropdownTab: 'subtasks' | 'fillers',
  fillersCount: number,
): number {
  const headerH = 50;
  if (pickerOpen) {
    const rows = Math.max(1, Math.min(6, goalsCount));
    return Math.min(350, Math.max(168, headerH + 92 + rows * 32));
  }
  if (dropdownTab === 'fillers') {
    const rows = Math.max(1, Math.min(6, fillersCount));
    return Math.min(350, Math.max(168, headerH + 94 + rows * 28));
  }
  if (!priority) return headerH + 98;
  const subCount = Math.min(6, priority.subtasks?.length ?? 0);
  const subRowsH = subCount > 0 ? subCount * 28 : 22;
  return Math.min(350, headerH + 96 + subRowsH);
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

  const desiredWidth = computePillWidth(primaryLabel);
  const desiredHeight = computeDropdownHeight(activePriority, pickerOpen, sortedGoals.length, dropdownTab, fillers.length);

  // Sync desired pill dimensions to main process ONLY when title, view, or row count actually changes
  useEffect(() => {
    if (!live || live.pill_mode === 'minimal') return;
    const key = `${desiredWidth}:${desiredHeight}`;
    if (lastMetricsRef.current === key) return;
    lastMetricsRef.current = key;
    void window.flowline.setPillMetrics({ width: desiredWidth, expandedHeight: desiredHeight });
  }, [live?.pill_mode, desiredWidth, desiredHeight]);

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

  const borderColor =
    session?.kind === 'focus'
      ? 'rgba(16, 185, 129, 0.45)'
      : live.status === 'distracted'
        ? 'rgba(248, 113, 113, 0.42)'
        : expanded
          ? 'rgba(16, 185, 129, 0.34)'
          : 'rgba(255, 255, 255, 0.1)';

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
        className="w-full h-full flex items-center justify-center select-none cursor-grab active:cursor-grabbing bg-[#111618]"
        style={{ border: `1px solid ${borderColor}`, borderRadius: '10px' }}
        onContextMenu={openMenu}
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
      className="h-[48px] shrink-0 px-3.5 flex items-center justify-between gap-2.5 cursor-grab active:cursor-grabbing relative"
      onPointerDown={onHeaderPointerDown}
      onPointerMove={onHeaderPointerMove}
      onPointerUp={onHeaderPointerUp}
    >
      {mode === 'work' && !expanded ? (
        <div className="flex items-center gap-2.5 w-full min-w-0">
          <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ backgroundColor: dot }} />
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
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ backgroundColor: dot }} />
            <span className="text-[13px] font-medium text-[#EDF2F4] truncate leading-tight">
              {primaryLabel}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[13px] font-semibold tabular-nums text-[#EDF2F4]">
              {primaryValue}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#8A99A0] transition-transform duration-150 ${
                expanded ? (direction === 'down' ? 'rotate-180' : '') : (direction === 'up' ? 'rotate-180' : '')
              }`}
            />
          </div>
        </>
      )}

      {subtasks.length > 0 && (
        <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-white/[0.06]">
          <div
            className="h-full bg-[#10B981] transition-all duration-200"
            style={{ width: `${subtaskPct}%` }}
          />
        </div>
      )}
    </div>
  );

  const dropdownBody = (
    <div
      className={`flex-1 min-h-0 px-3.5 py-2.5 flex flex-col gap-2 overflow-hidden ${
        direction === 'down' ? 'border-t border-white/[0.07]' : 'border-b border-white/[0.07]'
      }`}
    >
      {!pickerOpen && (
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-white/[0.04] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setDropdownTab('subtasks')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                dropdownTab === 'subtasks' ? 'bg-white/[0.1] text-[#EDF2F4]' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
              }`}
            >
              Subtasks{subtasks.length > 0 ? ` ${subtasksDone}/${subtasks.length}` : ''}
            </button>
            <button
              type="button"
              onClick={() => setDropdownTab('fillers')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                dropdownTab === 'fillers' ? 'bg-[#10B981]/20 text-[#34D399]' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
              }`}
            >
              <Zap className="w-2.5 h-2.5" />
              Fillers{openFillersCount > 0 ? ` ${openFillersCount}` : ''}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#B8C7CE] hover:text-[#EDF2F4] transition-colors cursor-pointer shrink-0"
            title="Switch or add a goal"
          >
            <span>Goal</span>
            <ArrowLeftRight className="w-3 h-3" />
          </button>
        </div>
      )}

      {!pickerOpen && dropdownTab === 'fillers' ? (
        <>
          <div className="flex flex-col gap-1 min-h-0 flex-1 overflow-y-auto flow-scroll pr-0.5">
            {fillers.length === 0 ? (
              <div className="text-[12px] text-[#5C6B73] py-1">
                Queue 2-min tasks for when you&apos;re waiting on AI or builds.
              </div>
            ) : (
              fillers.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-white/[0.04] group"
                >
                  <button
                    type="button"
                    onClick={() => void window.flowline.toggleQuickFiller(item.id)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                        item.is_done === 1
                          ? 'bg-[#10B981] border-[#10B981] text-[#04150E]'
                          : 'border-white/[0.24] group-hover:border-[#10B981]'
                      }`}
                    >
                      {item.is_done === 1 && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className={`text-[12px] truncate ${
                        item.is_done === 1 ? 'line-through text-[#5C6B73]' : 'text-[#D8E1E3]'
                      }`}
                    >
                      {item.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.flowline.deleteQuickFiller(item.id)}
                    className="p-0.5 rounded text-[#5C6B73] opacity-0 group-hover:opacity-100 hover:text-[#F87171] cursor-pointer shrink-0"
                    aria-label={`Remove ${item.title}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddFiller} className="flex items-center gap-1.5 pt-0.5 shrink-0">
            <input
              type="text"
              value={newFiller}
              onChange={(e) => setNewFiller(e.target.value)}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder="Add 2m filler..."
              maxLength={120}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0E10] border border-white/[0.09] focus:border-[#10B981]/60 text-[12px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
            />
            {fillers.some((f) => f.is_done === 1) && (
              <button
                type="button"
                onClick={() => void window.flowline.clearDoneFillers()}
                className="px-2 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#8A99A0] hover:text-[#EDF2F4] cursor-pointer shrink-0"
                title="Clear completed fillers"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={!newFiller.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-[#10B981]/18 hover:bg-[#10B981]/28 disabled:opacity-35 text-[#34D399] text-[12px] font-medium cursor-pointer shrink-0"
            >
              Add
            </button>
          </form>
        </>
      ) : activePriority && !pickerOpen ? (
        <>
          <div className="flex flex-col gap-1 min-h-0 flex-1 overflow-y-auto flow-scroll pr-0.5">
            {subtasks.length === 0 ? (
              <div className="text-[12px] text-[#5C6B73] py-0.5">No subtasks yet.</div>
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
                          : 'border-white/[0.24] group-hover:border-[#10B981]'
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
                    aria-label={`Remove ${sub.title}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddSubtask} className="flex items-center gap-1.5 pt-0.5 shrink-0">
            <input
              type="text"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder="Add subtask..."
              maxLength={100}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0E10] border border-white/[0.09] focus:border-[#10B981]/60 text-[12px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
            />
            <button
              type="submit"
              disabled={!newSubtask.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-[#10B981]/18 hover:bg-[#10B981]/28 disabled:opacity-35 text-[#34D399] text-[12px] font-medium cursor-pointer shrink-0"
            >
              Add
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 shrink-0">
            <span className="text-[12px] font-medium text-[#8A99A0]">
              {activePriority ? 'Switch Goal' : 'Main goal'}
            </span>
            {activePriority && (
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="inline-flex items-center gap-1 text-[12px] text-[#34D399] hover:underline cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Back</span>
              </button>
            )}
          </div>

          {sortedGoals.length > 0 && (
            <div className="flex flex-col gap-1 min-h-0 flex-1 overflow-y-auto flow-scroll pr-0.5">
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
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                      isAct
                        ? 'bg-[#10B981]/14'
                        : 'hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: isAct ? '#10B981' : isDone ? '#3F4B51' : '#5C6B73' }}
                      />
                      <span
                        className={`text-[12px] truncate ${
                          isAct
                            ? 'text-[#EDF2F4] font-medium'
                            : isDone
                              ? 'line-through text-[#5C6B73]'
                              : 'text-[#B8C7CE]'
                        }`}
                      >
                        {goal.title}
                      </span>
                    </span>
                    <span className="text-[11px] tabular-nums text-[#5C6B73] shrink-0">
                      {gTotal > 0 ? `${gDone}/${gTotal}` : isDone ? 'Done' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <form onSubmit={handleAddMission} className="flex items-center gap-1.5 pt-0.5 shrink-0">
            <input
              type="text"
              value={newMission}
              onChange={(e) => setNewMission(e.target.value)}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder={activePriority ? 'Add new goal...' : "Set today's main goal..."}
              maxLength={120}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0E10] border border-white/[0.09] focus:border-[#10B981]/60 text-[12px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
            />
            <button
              type="submit"
              disabled={!newMission.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-[#10B981]/18 hover:bg-[#10B981]/28 disabled:opacity-35 text-[#34D399] text-[12px] font-medium cursor-pointer shrink-0"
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
      className="w-full h-full select-none bg-[#111618] border flex flex-col overflow-hidden"
      style={{ borderColor, borderRadius: '10px' }}
      onContextMenu={openMenu}
    >
      {expanded && direction === 'up' && dropdownBody}
      {headerBar}
      {expanded && direction === 'down' && dropdownBody}
    </div>
  );
}

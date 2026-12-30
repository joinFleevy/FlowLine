import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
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

function computePillWidth(label: string): number {
  // Generously fits dot + full title + timer + chevron without ellipsis up to 390px
  const estimated = Math.round(label.length * 7.6 + 132);
  return Math.max(250, Math.min(390, estimated));
}

function computeDropdownHeight(priority: DailyPriority | null): number {
  const headerH = 50;
  if (!priority) return headerH + 92;
  const subCount = Math.min(6, priority.subtasks?.length ?? 0);
  const subRowsH = subCount > 0 ? subCount * 28 : 22;
  return Math.min(350, headerH + 90 + subRowsH);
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
  const lastDimsRef = useRef<string>('');
  const collapsedAtRef = useRef<number>(0);

  useEffect(() => {
    window.flowline.getLiveState().then(setLive);
    window.flowline.getSettings().then((s) => setTargetMin(s.daily_target_min));
    const unsubLive = window.flowline.onLiveState((state) => setLive(state));
    const unsubCollapse = window.flowline.onPillCollapsed(() => {
      hoveredRef.current = false;
      inputFocusedRef.current = false;
      collapsedAtRef.current = Date.now();
      setExpanded(false);
    });
    return () => {
      unsubLive();
      unsubCollapse();
    };
  }, []);

  const activePriority = live?.active_priority ?? null;
  const session = live?.active_session ?? null;

  const primaryLabel = !live
    ? 'Today'
    : live.is_day_off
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

  const desiredWidth = computePillWidth(primaryLabel);
  const desiredHeight = computeDropdownHeight(activePriority);

  const expandNow = useCallback(async () => {
    if (Date.now() - collapsedAtRef.current < 260) return;
    const res = await window.flowline.setPillExpanded(true, desiredHeight, desiredWidth);
    if (res?.direction) setDirection(res.direction);
    lastDimsRef.current = `1:${desiredWidth}:${desiredHeight}`;
    setExpanded(true);
  }, [desiredHeight, desiredWidth]);

  const collapseNow = useCallback(async () => {
    collapsedAtRef.current = Date.now();
    setExpanded(false);
    lastDimsRef.current = `0:${desiredWidth}:0`;
    await window.flowline.setPillExpanded(false, undefined, desiredWidth);
  }, [desiredWidth]);

  // Only resize native window when width or expanded height actually changes
  useEffect(() => {
    if (!live || live.pill_mode === 'minimal') return;
    const dimKey = `${expanded ? 1 : 0}:${desiredWidth}:${expanded ? desiredHeight : 0}`;
    if (lastDimsRef.current === dimKey) return;
    lastDimsRef.current = dimKey;
    if (expanded) {
      void window.flowline.setPillExpanded(true, desiredHeight, desiredWidth).then((res) => {
        if (res?.direction) setDirection(res.direction);
      });
    } else {
      void window.flowline.setPillExpanded(false, undefined, desiredWidth);
    }
  }, [live?.pill_mode, expanded, desiredHeight, desiredWidth]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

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
    }, 140);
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
    }, 220);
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
    if (!newMission.trim()) return;
    await window.flowline.addDayPriority(localDayKey(), newMission.trim());
    setNewMission('');
  };

  const handleInputPointerDown = async (e: React.PointerEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    inputFocusedRef.current = true;
    await window.flowline.focusPill();
    el.focus();
  };

  const handleInputFocus = () => {
    inputFocusedRef.current = true;
    void window.flowline.focusPill();
  };

  const handleInputBlur = () => {
    inputFocusedRef.current = false;
    void window.flowline.blurPill();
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

  // Option C: Clean bar with full title, timer, flipping arrow, and subtle 2px progress edge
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

      {/* Option C: 2px subtask progress edge along bottom of bar */}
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

  // Simple dropdown: ONLY Subtasks + inline Add (never repeats the main title)
  const dropdownBody = (
    <div
      className={`flex-1 min-h-0 px-3.5 py-2.5 flex flex-col gap-2 overflow-hidden ${
        direction === 'down' ? 'border-t border-white/[0.07]' : 'border-b border-white/[0.07]'
      }`}
    >
      {activePriority ? (
        <>
          <div className="flex items-center justify-between shrink-0">
            <span className="text-[12px] font-medium text-[#8A99A0]">Subtasks</span>
            {subtasks.length > 0 && (
              <span className="text-[12px] tabular-nums text-[#5C6B73]">
                {subtasksDone}/{subtasks.length}
              </span>
            )}
          </div>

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
              onPointerDown={handleInputPointerDown}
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
        <form onSubmit={handleAddMission} className="flex flex-col gap-2">
          <span className="text-[12px] font-medium text-[#8A99A0]">Main goal</span>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newMission}
              onChange={(e) => setNewMission(e.target.value)}
              onPointerDown={handleInputPointerDown}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              onKeyDown={handleInputKeyDown}
              placeholder="Set today's main goal..."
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
          </div>
        </form>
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

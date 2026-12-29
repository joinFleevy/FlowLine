import { useEffect, useRef, useState } from 'react';
import { formatClockTimer, formatDuration } from '../lib/format';
import type { LiveState } from '../types/flowline';

const STATUS_DOT: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#86EFAC',
  meeting: '#FBBF24',
  distracted: '#F87171',
  idle: '#64748B',
  neutral: '#8A99A0',
};

export function PillOverlay() {
  const [live, setLive] = useState<LiveState | null>(null);
  const [targetMin, setTargetMin] = useState(480);
  const dragRef = useRef<{ startX: number; startY: number; winX: number; winY: number; moved: boolean } | null>(null);

  useEffect(() => {
    window.flowline.getLiveState().then(setLive);
    window.flowline.getSettings().then((s) => setTargetMin(s.daily_target_min));
    return window.flowline.onLiveState((state) => setLive(state));
  }, []);

  if (!live) return null;

  const dot = STATUS_DOT[live.status];
  const mode = live.pill_mode;
  const session = live.active_session;
  const totalActiveMs = live.today.work_ms + live.today.distraction_ms;
  const workPct = targetMin > 0 ? Math.min(100, Math.round((live.today.work_ms / (targetMin * 60_000)) * 100)) : 0;

  // Only tick a live timer when a Focus, Break, or Meeting session is actually running
  const sessionTimerMs = session
    ? session.target_end_ts
      ? Math.max(0, session.target_end_ts - live.ts)
      : Math.max(0, live.ts - session.start_ts)
    : 0;

  const activePriority = live.active_priority;

  const primaryLabel = live.is_day_off
    ? 'Day Off'
    : session
      ? session.kind === 'focus'
        ? activePriority?.title || 'Focus'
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
        : 'rgba(255, 255, 255, 0.1)';

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    window.flowline.showPillMenu();
  };

  const onPointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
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

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.screenX - drag.startX;
    const dy = e.screenY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    window.flowline.setPillPosition(drag.winX + dx, drag.winY + dy);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && !drag.moved) {
      window.flowline.showDashboard();
    }
  };

  if (mode === 'minimal') {
    return (
      <div
        className="w-screen h-screen flex items-center justify-center select-none cursor-grab active:cursor-grabbing bg-[#111618]"
        style={{ border: `1px solid ${borderColor}`, borderRadius: '10px' }}
        onContextMenu={openMenu}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title="Click to open Flowline · Drag to move · Right-click for menu"
      >
        <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: dot }} />
      </div>
    );
  }

  return (
    <div
      className="w-screen h-screen select-none cursor-grab active:cursor-grabbing bg-[#111618] border px-3.5 flex items-center gap-2.5"
      style={{ borderColor, borderRadius: '10px' }}
      onContextMenu={openMenu}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      title="Click to open Flowline · Drag to move · Right-click for menu"
    >
      <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ backgroundColor: dot }} />

      {mode === 'timer' && (
        <div className="flex items-center justify-between gap-2 w-full min-w-0">
          <span className="text-[12px] font-medium text-[#9DB0B8] truncate">{primaryLabel}</span>
          <span className="text-[13px] font-semibold tabular-nums text-[#EDF2F4] shrink-0">
            {primaryValue}
          </span>
        </div>
      )}

      {mode === 'work' && (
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
      )}

      {mode === 'expanded' && (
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
      )}
    </div>
  );
}

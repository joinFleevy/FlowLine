import { useEffect, useRef, useState } from 'react';
import { formatClockTimer, formatDuration } from '../lib/format';
import type { LiveState } from '../types/flowline';

const STATUS_DOT: Record<LiveState['status'], string> = {
  focus: '#10B981',
  break: '#84CC16',
  meeting: '#F59E0B',
  distracted: '#F43F5E',
  idle: '#64748B',
  neutral: '#8D9A9E',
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
  const sessionLabel = session
    ? session.kind === 'focus'
      ? 'Focus'
      : session.kind === 'break'
        ? 'Break'
        : 'Meeting'
    : live.status === 'distracted'
      ? 'Distracted'
      : live.status === 'idle'
        ? 'Idle'
        : 'Tracking';

  const timerMs = session
    ? session.target_end_ts
      ? Math.max(0, session.target_end_ts - live.ts)
      : Math.max(0, live.ts - session.start_ts)
    : live.time_since_break_ms;

  const workPct = targetMin > 0 ? Math.min(100, Math.round((live.today.work_ms / (targetMin * 60_000)) * 100)) : 0;
  const borderColor =
    live.status === 'focus'
      ? 'rgba(16, 185, 129, 0.5)'
      : live.status === 'distracted'
        ? 'rgba(244, 63, 94, 0.5)'
        : 'rgba(255, 255, 255, 0.14)';

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    window.flowline.showPillMenu();
  };

  const onPointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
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
        <span className="w-4 h-4 rounded-full orb-pulse" style={{ backgroundColor: dot }} />
      </div>
    );
  }

  return (
    <div
      className="w-screen h-screen select-none cursor-grab active:cursor-grabbing bg-[#111618] border px-3.5 flex items-center gap-2.5"
      style={{
        borderColor,
        borderRadius: '10px',
      }}
      onContextMenu={openMenu}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      title="Click to open Flowline · Drag to move · Right-click for menu"
    >
      <span className="shrink-0 w-3 h-3 rounded-full orb-pulse" style={{ backgroundColor: dot }} />

        {mode === 'timer' && (
          <div className="flex items-center justify-between gap-2 w-full min-w-0">
            <span className="text-[12px] font-medium text-[#D8E1E3] truncate">{sessionLabel}</span>
            <span className="text-[13px] font-semibold tabular-nums text-[#EEF2F3] shrink-0">
              {formatClockTimer(timerMs)}
            </span>
          </div>
        )}

        {mode === 'work' && (
          <div className="flex flex-col gap-1 w-full min-w-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8D9A9E]">Work</span>
              <span className="font-semibold tabular-nums text-[#EEF2F3]">
                {formatDuration(live.today.work_ms)} · {workPct}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${workPct}%`, backgroundColor: '#10B981' }}
              />
            </div>
          </div>
        )}

        {mode === 'expanded' && (
          <div className="flex flex-col gap-1.5 w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#EEF2F3] truncate">{sessionLabel}</span>
              <span className="text-[13px] font-semibold tabular-nums text-[#EEF2F3]">
                {formatClockTimer(timerMs)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#8D9A9E]">
              <span>Today {formatDuration(live.today.work_ms)}</span>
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

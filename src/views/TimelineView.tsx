import { useEffect, useRef, useState } from 'react';
import { Calendar, Clock, X } from 'lucide-react';
import { displayTarget, formatDuration, formatShortHour, formatTimeOfDay, localDayKey } from '../lib/format';
import type { ActivityEvent, BlockPolicy, CalendarEvent, Category, Mode, Session } from '../types/flowline';

type ZoomLevel = 'compact' | 'normal' | 'detailed';
const ZOOM_PX: Record<ZoomLevel, number> = { compact: 48, normal: 72, detailed: 112 };

interface TimelineViewProps {
  day: string;
  refreshTick: number;
  onRefresh: () => void;
}

export function TimelineView({ day, refreshTick, onRefresh }: TimelineViewProps) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [zoom, setZoom] = useState<ZoomLevel>('normal');
  const [selectedEvent, setSelectedEvent] = useState<ActivityEvent | null>(null);
  const [ruleMode, setRuleMode] = useState<Mode>('neutral');
  const [ruleCatId, setRuleCatId] = useState<number>(1);
  const [ruleBlock, setRuleBlock] = useState<BlockPolicy>('never');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrolledRef = useRef<string | null>(null);

  const hourHeight = ZOOM_PX[zoom];
  const totalHeight = 24 * hourHeight;

  useEffect(() => {
    window.flowline.getDayTimeline(day).then((res) => {
      setEvents(res.events);
      setSessions(res.sessions);
    });
    window.flowline.getDayCalendarEvents(day).then(setCalEvents);
    window.flowline.getCategories().then(setCategories);
  }, [day, refreshTick]);

  useEffect(() => {
    if (!scrollRef.current || scrolledRef.current === day) return;
    const isToday = day === localDayKey();
    const targetHour = isToday
      ? Math.max(0, new Date().getHours() - 1)
      : events.length > 0
        ? Math.max(0, new Date(events[0].start_ts).getHours() - 1)
        : 8;
    scrollRef.current.scrollTop = targetHour * hourHeight;
    scrolledRef.current = day;
  }, [day, events, hourHeight]);

  const openInspector = (ev: ActivityEvent) => {
    setSelectedEvent(ev);
    setRuleMode(ev.mode === 'idle' ? 'neutral' : ev.mode);
    setRuleCatId(ev.category_id ?? categories[0]?.id ?? 1);
    setRuleBlock(ev.mode === 'distraction' ? 'focus_only' : 'never');
  };

  const saveRule = async () => {
    if (!selectedEvent) return;
    await window.flowline.upsertRule({
      match_type: selectedEvent.domain ? 'domain' : 'app',
      pattern: selectedEvent.domain ? selectedEvent.domain : selectedEvent.app_name,
      category_id: ruleCatId,
      mode: ruleMode,
      block_policy: ruleBlock,
    });
    setSelectedEvent(null);
    onRefresh();
  };

  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const isToday = day === localDayKey();
  const nowMinutes = isToday ? (Date.now() - dayStart) / 60_000 : -1;
  const posFromTs = (ts: number) => Math.max(0, Math.min(totalHeight, ((ts - dayStart) / 3_600_000) * hourHeight));
  const visibleEvents = events.filter((e) => e.duration_ms >= 5_000);

  return (
    <div className="max-w-[1260px] mx-auto h-full flex gap-4 min-h-0">
      <div className="panel-surface flex-1 flex flex-col overflow-hidden min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-[#0F1316] px-4 py-2.5">
          <div className="grid grid-cols-[64px_160px_1fr] gap-2 text-[11px] font-medium uppercase tracking-wider text-[#8A99A0] flex-1">
            <div>Time</div>
            <div>Sessions</div>
            <div>Activity</div>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-[#8A99A0]">
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#10B981]" />Focus</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#FBBF24]" />Calendar</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#F87171]" />Distracting</span>
            </div>
            <div className="flex items-center gap-0.5 bg-[#0B0E10] border border-white/[0.06] rounded-lg p-0.5">
              {(['compact', 'normal', 'detailed'] as ZoomLevel[]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={`px-2 py-0.5 rounded text-[11px] capitalize cursor-pointer transition-colors ${
                    zoom === z ? 'bg-white/[0.08] text-[#EDF2F4]' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleEvents.length === 0 && sessions.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-[#8D9A9E]">
            <Clock className="w-8 h-8 text-[#5F6D72] mb-3" />
            <p className="text-[14px] font-medium text-[#D8E1E3]">No activity recorded for this day yet</p>
            <p className="text-[12px] mt-1">Blocks appear automatically as Flowline tracks your active apps and sites.</p>
          </div>
        ) : (
          <div ref={scrollRef} className="flex-1 flow-scroll relative">
            <div className="relative grid grid-cols-[64px_1fr_1.4fr] px-3" style={{ height: totalHeight }}>
              {Array.from({ length: 24 }, (_, hour) => (
                <div
                  key={hour}
                  className="absolute left-0 right-0 border-t border-white/[0.045] pointer-events-none flex"
                  style={{ top: hour * hourHeight }}
                >
                  <span className="w-16 pl-3 pt-1 text-[11px] text-[#5F6D72] tabular-nums">
                    {formatShortHour(hour)}
                  </span>
                </div>
              ))}

              {isToday && nowMinutes >= 0 && nowMinutes <= 1440 && (
                <div
                  className="absolute left-16 right-3 border-t border-[#10B981] z-20 pointer-events-none"
                  style={{ top: (nowMinutes / 60) * hourHeight }}
                >
                  <span className="absolute -left-1.5 -top-1.5 w-3 h-3 rounded-full bg-[#10B981]" />
                </div>
              )}

              <div />

              <div className="relative pr-3 border-r border-white/[0.045]">
                {calEvents.filter((e) => !e.is_all_day).map((ev) => {
                  const top = posFromTs(ev.start_ts);
                  const height = Math.max(22, posFromTs(ev.end_ts) - top);
                  const color = ev.feed_color || '#F59E0B';
                  return (
                    <div
                      key={`cal-${ev.id}`}
                      className="absolute left-1 right-3 rounded-lg px-2 py-1 overflow-hidden border border-dashed text-left opacity-85"
                      style={{ top, height, backgroundColor: `${color}14`, borderColor: `${color}77` }}
                      title={`Calendar: ${ev.title}`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#EEF2F3]">
                        <Calendar className="w-3 h-3 shrink-0" style={{ color }} />
                        <span className="truncate">{ev.title}</span>
                      </div>
                    </div>
                  );
                })}
                {sessions.map((s) => {
                  const top = posFromTs(s.start_ts);
                  const height = Math.max(22, posFromTs(s.end_ts ?? Date.now()) - top);
                  const color = s.kind === 'focus' ? '#10B981' : s.kind === 'break' ? '#84CC16' : '#F59E0B';
                  return (
                    <div
                      key={s.id}
                      className="absolute left-1 right-3 rounded-lg px-2.5 py-1.5 overflow-hidden border text-left"
                      style={{ top, height, backgroundColor: `${color}22`, borderColor: `${color}55` }}
                      title={`${s.kind} (${s.source}) · ${formatDuration(s.duration_ms)}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#EEF2F3]">
                        <span className="capitalize truncate">{s.goal || s.kind}</span>
                        <span className="tabular-nums opacity-80 shrink-0">{formatDuration(s.duration_ms)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="relative pl-3">
                {visibleEvents.map((ev) => {
                  const top = posFromTs(ev.start_ts);
                  const height = Math.max(12, posFromTs(ev.end_ts) - top);
                  const color = ev.mode === 'idle' ? '#475569' : ev.category_color || '#8D9A9E';
                  const selected = selectedEvent?.id === ev.id;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => openInspector(ev)}
                      className="absolute left-3 right-1 rounded-md px-2 overflow-hidden border text-left transition-opacity hover:opacity-100 cursor-pointer flex items-center justify-between gap-2"
                      style={{
                        top,
                        height,
                        backgroundColor: `${color}${selected ? '40' : '26'}`,
                        borderColor: selected ? color : `${color}55`,
                        opacity: selected ? 1 : 0.92,
                      }}
                      title={`${displayTarget(ev.app_name, ev.domain)} · ${ev.window_title} (${formatDuration(ev.duration_ms)})`}
                    >
                      <span className="text-[11px] text-[#EEF2F3] truncate font-medium">
                        {ev.mode === 'idle' ? 'Idle / Away' : displayTarget(ev.app_name, ev.domain)}
                      </span>
                      {height >= 20 && (
                        <span className="text-[10px] text-[#D8E1E3] tabular-nums shrink-0 opacity-80">
                          {formatDuration(ev.duration_ms)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {selectedEvent && (
        <div className="panel-surface w-[300px] shrink-0 p-5 flex flex-col gap-4 self-start">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-[#EEF2F3] truncate">
                {displayTarget(selectedEvent.app_name, selectedEvent.domain)}
              </h2>
              <div className="text-[12px] text-[#8D9A9E] tabular-nums mt-0.5">
                {formatTimeOfDay(selectedEvent.start_ts)} – {formatTimeOfDay(selectedEvent.end_ts)} · {formatDuration(selectedEvent.duration_ms)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedEvent(null)}
              className="p-1 rounded-lg text-[#8D9A9E] hover:text-[#EEF2F3] hover:bg-white/[0.06] cursor-pointer"
              aria-label="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="text-[12px] text-[#8D9A9E] break-words border-t border-b border-white/[0.065] py-3">
            <div className="text-[#5F6D72] mb-1">Window title</div>
            <div className="text-[#D8E1E3]">{selectedEvent.window_title || '—'}</div>
            {selectedEvent.url && (
              <>
                <div className="text-[#5F6D72] mt-2.5 mb-1">URL</div>
                <div className="text-[#D8E1E3] truncate" title={selectedEvent.url}>
                  {selectedEvent.url}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <label className="text-[12px] text-[#8D9A9E] flex flex-col gap-1">
              Category
              <select
                value={ruleCatId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setRuleCatId(id);
                  const cat = categories.find((c) => c.id === id);
                  if (cat) {
                    setRuleMode(cat.default_mode);
                    if (cat.slug === 'distractions') setRuleBlock('focus_only');
                  }
                }}
                className="px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[#EEF2F3] text-[13px]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>

            <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
              Impact
              <select
                value={ruleMode}
                onChange={(e) => setRuleMode(e.target.value as Mode)}
                className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
              >
                <option value="focus">Productive</option>
                <option value="neutral">Neutral</option>
                <option value="distraction">Distracting</option>
              </select>
            </label>

            <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
              Blocker
              <select
                value={ruleBlock}
                onChange={(e) => setRuleBlock(e.target.value as BlockPolicy)}
                className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
              >
                <option value="never">Never block</option>
                <option value="focus_only">Block during Focus</option>
                <option value="always">Always block</option>
              </select>
            </label>

            <button
              type="button"
              onClick={saveRule}
              className="btn-brand mt-1 w-full py-2 rounded-xl text-[13px] cursor-pointer"
            >
              Save rule & re-tag today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

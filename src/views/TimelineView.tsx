import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, X } from 'lucide-react';
import { displayTarget, formatDuration, formatShortHour, formatTimeOfDay } from '../lib/format';
import { buildTimelineBlocks, ZOOM_PX, type TimelineBlock, type TimelineBlockApp, type ZoomLevel } from '../lib/timeline';
import type { ActivityEvent, BlockPolicy, CalendarEvent, Category, Mode, Session } from '../types/flowline';

interface TimelineViewProps {
  day: string;
  rolloverHour?: number;
  refreshTick: number;
  onRefresh: () => void;
}

export function TimelineView({ day, rolloverHour = 5, refreshTick, onRefresh }: TimelineViewProps) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [zoom, setZoom] = useState<ZoomLevel>('normal');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [editingApp, setEditingApp] = useState<TimelineBlockApp | null>(null);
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

  const blocks = useMemo(() => buildTimelineBlocks(events, zoom), [events, zoom]);

  const selectedBlock: TimelineBlock | null = useMemo(
    () => blocks.find((b) => b.id === selectedBlockId) ?? null,
    [blocks, selectedBlockId],
  );

  const dayStart = useMemo(() => {
    const [y, m, d] = day.split('-').map(Number);
    const h = Math.max(0, Math.min(6, Math.floor(rolloverHour || 0)));
    return new Date(y, (m || 1) - 1, d || 1, h, 0, 0, 0).getTime();
  }, [day, rolloverHour]);

  // Auto-scroll to the active part of the day (relative to day rollover hour)
  useEffect(() => {
    if (!scrollRef.current || scrolledRef.current === day) return;
    if (events.length === 0 && sessions.length === 0) return;
    const now = Date.now();
    const isTodayDay = now >= dayStart && now < dayStart + 86_400_000;
    let targetOffsetHrs = Math.max(0, 9 - rolloverHour);
    if (isTodayDay) {
      const lastTs = events.length > 0 ? events[events.length - 1].end_ts : now;
      targetOffsetHrs = Math.max(0, (lastTs - dayStart) / 3_600_000 - 4.2);
    } else {
      const firstActive = events.find((e) => e.mode !== 'idle') ?? events[0];
      if (firstActive) {
        targetOffsetHrs = Math.max(0, (firstActive.start_ts - dayStart) / 3_600_000 - 0.5);
      }
    }
    scrollRef.current.scrollTop = targetOffsetHrs * hourHeight;
    scrolledRef.current = day;
  }, [day, events, sessions, hourHeight, dayStart, rolloverHour]);

  const selectBlock = (block: TimelineBlock) => {
    setSelectedBlockId(block.id);
    pickAppForRule(block.primary);
  };

  const pickAppForRule = (app: TimelineBlockApp) => {
    setEditingApp(app);
    setRuleMode(app.mode === 'idle' ? 'neutral' : app.mode);
    setRuleCatId(app.category_id ?? categories[0]?.id ?? 1);
    setRuleBlock(app.mode === 'distraction' ? 'focus_only' : 'never');
  };

  const saveRule = async () => {
    if (!editingApp || editingApp.mode === 'idle') return;
    await window.flowline.upsertRule({
      match_type: editingApp.domain ? 'domain' : 'app',
      pattern: editingApp.domain ? editingApp.domain : editingApp.app_name,
      category_id: ruleCatId,
      mode: ruleMode,
      block_policy: ruleBlock,
    });
    setSelectedBlockId(null);
    setEditingApp(null);
    onRefresh();
  };

  const nowTs = Date.now();
  const isToday = nowTs >= dayStart && nowTs < dayStart + 86_400_000;
  const nowMinutes = isToday ? (nowTs - dayStart) / 60_000 : -1;
  const posFromTs = (ts: number) => Math.max(0, Math.min(totalHeight, ((ts - dayStart) / 3_600_000) * hourHeight));

  // Precompute strictly non-overlapping Y coordinates for every activity block
  const laidOutBlocks = useMemo(() => {
    const raw = blocks.map((b) => {
      const top = posFromTs(b.start_ts);
      const bottom = posFromTs(b.end_ts);
      return { block: b, top, naturalHeight: Math.max(4, bottom - top) };
    });
    return raw.map((item, idx) => {
      const nextTop = idx + 1 < raw.length ? raw[idx + 1].top : totalHeight;
      const maxAllowed = Math.max(4, nextTop - item.top - 2);
      const height = Math.min(Math.max(item.naturalHeight, 10), maxAllowed);
      return { ...item, height };
    });
  }, [blocks, dayStart, hourHeight, totalHeight]);

  return (
    <div className="max-w-[1260px] mx-auto h-full flex gap-4 min-h-0">
      <div className="panel-surface flex-1 flex flex-col overflow-hidden min-h-0">
        {/* Column headers share the exact same 3-column grid as the timeline body */}
        <div className="grid grid-cols-[64px_1fr_1.5fr] items-center border-b border-white/[0.06] bg-[#0F1316] px-3 py-2.5 text-[11px] font-medium uppercase tracking-wider text-[#8A99A0]">
          <div className="pl-2">Time</div>
          <div className="pr-3">Sessions &amp; Calendar</div>
          <div className="pl-3 flex flex-wrap items-center justify-between gap-2">
            <span>Activity</span>
            <div className="flex items-center gap-3 normal-case tracking-normal">
              <div className="hidden md:flex items-center gap-3 text-[11px] text-[#8A99A0]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                  Productive
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#FBBF24]" />
                  Meetings
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#F87171]" />
                  Distracting
                </span>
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
        </div>

        {blocks.length === 0 && sessions.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-[#8A99A0]">
            <Clock className="w-8 h-8 text-[#5C6B73] mb-3" />
            <p className="text-[14px] font-medium text-[#EDF2F4]">No activity recorded for this day yet</p>
            <p className="text-[12px] mt-1">Blocks appear automatically as Flowline tracks your active apps and sites.</p>
          </div>
        ) : (
          <div ref={scrollRef} className="flex-1 flow-scroll relative">
            <div className="relative grid grid-cols-[64px_1fr_1.5fr] px-3" style={{ height: totalHeight }}>
              {/* Hour Gridlines (starting at day rollover hour) */}
              {Array.from({ length: 24 }, (_, idx) => {
                const hour = (idx + Math.max(0, Math.min(6, Math.floor(rolloverHour || 0)))) % 24;
                return (
                  <div
                    key={idx}
                    className="absolute left-0 right-0 border-t border-white/[0.045] pointer-events-none flex"
                    style={{ top: idx * hourHeight }}
                  >
                    <span className="w-16 pl-3 pt-1 text-[11px] text-[#5C6B73] tabular-nums">
                      {formatShortHour(hour)}
                    </span>
                  </div>
                );
              })}

              {/* Live Now Line */}
              {isToday && nowMinutes >= 0 && nowMinutes <= 1440 && (
                <div
                  className="absolute left-16 right-3 border-t border-[#10B981] z-20 pointer-events-none"
                  style={{ top: (nowMinutes / 60) * hourHeight }}
                >
                  <span className="absolute -left-1.5 -top-1.5 w-3 h-3 rounded-full bg-[#10B981]" />
                </div>
              )}

              {/* Gutter */}
              <div />

              {/* Sessions & Calendar Column */}
              <div className="relative pr-3 border-r border-white/[0.045]">
                {calEvents.filter((e) => !e.is_all_day).map((ev) => {
                  const top = posFromTs(ev.start_ts);
                  const height = Math.max(20, posFromTs(ev.end_ts) - top - 2);
                  const color = ev.feed_color || '#FBBF24';
                  return (
                    <div
                      key={`cal-${ev.id}`}
                      className="absolute left-1 right-3 rounded-lg px-2 py-1 overflow-hidden border border-dashed text-left opacity-85"
                      style={{ top, height, backgroundColor: `${color}14`, borderColor: `${color}66` }}
                      title={`Calendar: ${ev.title}`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#EDF2F4]">
                        <Calendar className="w-3 h-3 shrink-0" style={{ color }} />
                        <span className="truncate">{ev.title}</span>
                      </div>
                    </div>
                  );
                })}
                {sessions.map((s) => {
                  const top = posFromTs(s.start_ts);
                  const height = Math.max(22, posFromTs(s.end_ts ?? Date.now()) - top - 2);
                  const color = s.kind === 'focus' ? '#10B981' : s.kind === 'break' ? '#86EFAC' : '#FBBF24';
                  return (
                    <div
                      key={s.id}
                      className="absolute left-1 right-3 rounded-lg px-2.5 py-1 overflow-hidden border text-left"
                      style={{ top, height, backgroundColor: `${color}1E`, borderColor: `${color}48` }}
                      title={`${s.kind} (${s.source}) · ${formatDuration(s.duration_ms)}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#EDF2F4]">
                        <span className="capitalize truncate">{s.goal || s.kind}</span>
                        <span className="tabular-nums opacity-80 shrink-0">{formatDuration(s.duration_ms)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Clean Non-Overlapping Coalesced Activity Column */}
              <div className="relative pl-3">
                {laidOutBlocks.map(({ block, top, height }) => {
                  const color = block.primary.category_color;
                  const selected = selectedBlock?.id === block.id;
                  const othersCount = Math.max(0, block.apps.length - 1);
                  const showTitle = height >= 18;
                  const showSubtitle = height >= 36;
                  return (
                    <button
                      key={block.id}
                      type="button"
                      onClick={() => selectBlock(block)}
                      className="absolute left-3 right-1 rounded-lg px-2.5 overflow-hidden border text-left transition-colors cursor-pointer flex flex-col justify-center"
                      style={{
                        top,
                        height,
                        backgroundColor: `${color}${selected ? '33' : '1E'}`,
                        borderColor: selected ? color : `${color}4D`,
                      }}
                      title={`${formatTimeOfDay(block.start_ts)}–${formatTimeOfDay(block.end_ts)} · ${block.primary.label} (${formatDuration(block.active_ms)})`}
                    >
                      {showTitle && (
                        <div className="flex items-center justify-between gap-2 min-w-0 leading-tight">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                            <span className="text-[11px] text-[#EDF2F4] truncate font-medium">
                              {block.primary.label}
                            </span>
                            {othersCount > 0 && (
                              <span className="text-[10px] text-[#8A99A0] shrink-0">+{othersCount}</span>
                            )}
                          </span>
                          <span className="text-[10px] text-[#C8D3D6] tabular-nums shrink-0 opacity-85">
                            {formatDuration(block.active_ms)}
                          </span>
                        </div>
                      )}
                      {showSubtitle && (
                        <div className="mt-0.5 text-[10px] text-[#8A99A0] truncate pl-3">
                          {block.primary.category_name} · {formatTimeOfDay(block.start_ts)} – {formatTimeOfDay(block.end_ts)}
                        </div>
                      )}
                      {block.mix.length > 1 && height >= 16 && (
                        <div className="absolute left-0 right-0 bottom-0 h-[3px] flex overflow-hidden opacity-85">
                          {block.mix.map((seg) => (
                            <div key={seg.color} style={{ width: `${seg.pct}%`, backgroundColor: seg.color }} />
                          ))}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Block Inspector Drawer */}
      {selectedBlock && (
        <div className="panel-surface w-[330px] shrink-0 p-5 flex flex-col gap-4 self-start max-h-full overflow-y-auto flow-scroll">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-[#EDF2F4] truncate">
                {selectedBlock.primary.label}
              </h2>
              <div className="text-[12px] text-[#8A99A0] tabular-nums mt-0.5">
                {formatTimeOfDay(selectedBlock.start_ts)} – {formatTimeOfDay(selectedBlock.end_ts)} · {formatDuration(selectedBlock.active_ms)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedBlockId(null);
                setEditingApp(null);
              }}
              className="p-1 rounded-lg text-[#8A99A0] hover:text-[#EDF2F4] hover:bg-white/[0.06] cursor-pointer"
              aria-label="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* All apps/sites inside this time block */}
          <div className="border-t border-b border-white/[0.06] py-3 flex flex-col gap-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#5C6B73] mb-1">
              Breakdown ({selectedBlock.apps.length} {selectedBlock.apps.length === 1 ? 'app' : 'apps'})
            </div>
            {selectedBlock.apps.map((app) => {
              const isSelectedApp = editingApp?.key === app.key;
              return (
                <button
                  key={app.key}
                  type="button"
                  onClick={() => pickAppForRule(app)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                    isSelectedApp
                      ? 'bg-white/[0.07] border-white/[0.14]'
                      : 'bg-transparent border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: app.category_color }} />
                      <span className="font-medium text-[#EDF2F4] truncate">{app.label}</span>
                    </span>
                    <span className="text-[#8A99A0] tabular-nums shrink-0">{formatDuration(app.duration_ms)}</span>
                  </div>
                  {app.sample_title && (
                    <div className="mt-0.5 pl-4 text-[11px] text-[#8A99A0] truncate" title={app.sample_title}>
                      {app.sample_title}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {editingApp && editingApp.mode !== 'idle' && (
            <div className="flex flex-col gap-3">
              <div className="text-[12px] font-medium text-[#EDF2F4]">
                Edit rule for <span className="text-[#34D399]">{editingApp.label}</span>
              </div>
              <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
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
                  className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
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
                Save rule &amp; re-tag today
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

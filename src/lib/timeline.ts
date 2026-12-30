import { displayTarget } from './format';
import type { ActivityEvent, ActivityMode } from '../types/flowline';

export type ZoomLevel = 'compact' | 'normal' | 'detailed';

export const ZOOM_PX: Record<ZoomLevel, number> = {
  compact: 64,
  normal: 108,
  detailed: 180,
};

export interface TimelineBlockApp {
  key: string;
  app_name: string;
  domain: string | null;
  label: string;
  category_id: number | null;
  category_name: string;
  category_color: string;
  mode: ActivityMode;
  duration_ms: number;
  sample_title: string;
  sample_url: string | null;
  sample_event: ActivityEvent;
}

export interface TimelineBlock {
  id: string;
  start_ts: number;
  end_ts: number;
  duration_ms: number;
  active_ms: number;
  primary: TimelineBlockApp;
  apps: TimelineBlockApp[];
  mix: Array<{ color: string; pct: number }>;
  event_count: number;
}

function eventKey(ev: ActivityEvent): string {
  if (ev.mode === 'idle') return 'idle';
  return ev.domain ? `domain:${ev.domain}` : `app:${ev.app_name.toLowerCase()}`;
}

function summarizeGroup(rawEvents: ActivityEvent[], startTs: number, endTs: number): TimelineBlock {
  const appMap = new Map<string, TimelineBlockApp>();
  let activeMs = 0;

  for (const ev of rawEvents) {
    const key = eventKey(ev);
    const dur = Math.max(0, ev.duration_ms);
    activeMs += dur;
    const existing = appMap.get(key);
    if (existing) {
      existing.duration_ms += dur;
      if (dur > existing.sample_event.duration_ms) {
        existing.sample_title = ev.window_title;
        existing.sample_url = ev.url;
        existing.sample_event = ev;
      }
    } else {
      appMap.set(key, {
        key,
        app_name: ev.app_name,
        domain: ev.domain,
        label: ev.mode === 'idle' ? 'Idle / Away' : displayTarget(ev.app_name, ev.domain),
        category_id: ev.category_id,
        category_name: ev.mode === 'idle' ? 'Idle' : ev.category_name || 'Browsing',
        category_color: ev.mode === 'idle' ? '#475569' : ev.category_color || '#64748B',
        mode: ev.mode,
        duration_ms: dur,
        sample_title: ev.window_title,
        sample_url: ev.url,
        sample_event: ev,
      });
    }
  }

  const apps = [...appMap.values()].sort((a, b) => b.duration_ms - a.duration_ms);
  const primary = apps[0];

  const colorTotals = new Map<string, number>();
  for (const ev of rawEvents) {
    const col = ev.mode === 'idle' ? '#475569' : ev.category_color || '#64748B';
    colorTotals.set(col, (colorTotals.get(col) ?? 0) + Math.max(0, ev.duration_ms));
  }
  const mix = [...colorTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([color, ms]) => ({ color, pct: activeMs > 0 ? Math.round((ms / activeMs) * 100) : 0 }))
    .filter((s) => s.pct >= 4);

  return {
    id: `${startTs}-${endTs}-${primary.key}`,
    start_ts: startTs,
    end_ts: endTs,
    duration_ms: Math.max(activeMs, endTs - startTs),
    active_ms: activeMs,
    primary,
    apps,
    mix,
    event_count: rawEvents.length,
  };
}

/**
 * Coalesces raw 1-second activity events into clean, non-overlapping visual blocks
 * scaled to the active zoom level (compact = 15m buckets, normal = ~6m blocks, detailed = ~3m blocks).
 */
export function buildTimelineBlocks(events: ActivityEvent[], zoom: ZoomLevel): TimelineBlock[] {
  const valid = events
    .filter((e) => e.duration_ms > 0 && e.end_ts > e.start_ts)
    .slice()
    .sort((a, b) => a.start_ts - b.start_ts);

  if (valid.length === 0) return [];

  // Compact = 20m buckets, Normal = 15m buckets (Rize-style rhythm), Detailed = ~5m non-overlapping runs
  if (zoom === 'compact' || zoom === 'normal') {
    const bucketMs = zoom === 'compact' ? 20 * 60_000 : 15 * 60_000;
    const buckets = new Map<number, ActivityEvent[]>();
    for (const ev of valid) {
      const bStart = Math.floor(ev.start_ts / bucketMs) * bucketMs;
      const list = buckets.get(bStart);
      if (list) list.push(ev);
      else buckets.set(bStart, [ev]);
    }
    return [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, list]) => {
        const s = list[0].start_ts;
        const e = Math.max(...list.map((x) => x.end_ts));
        return summarizeGroup(list, s, e);
      });
  }

  // Detailed: merge consecutive identical app runs, then fold micro-switches under 3m (capped at 10m per block)
  const maxGapMs = 45_000;
  const minBlockMs = 3 * 60_000;
  const maxBlockMs = 10 * 60_000;

  const runs: Array<{ events: ActivityEvent[]; start_ts: number; end_ts: number; key: string }> = [];
  for (const ev of valid) {
    const key = eventKey(ev);
    const last = runs[runs.length - 1];
    if (last && last.key === key && ev.start_ts - last.end_ts <= maxGapMs) {
      last.events.push(ev);
      last.end_ts = Math.max(last.end_ts, ev.end_ts);
    } else {
      runs.push({ events: [ev], start_ts: ev.start_ts, end_ts: ev.end_ts, key });
    }
  }

  const merged: Array<{ events: ActivityEvent[]; start_ts: number; end_ts: number }> = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    const runSpan = run.end_ts - run.start_ts;
    const prevSpan = prev ? prev.end_ts - prev.start_ts : Infinity;
    const combinedSpan = prev ? Math.max(prev.end_ts, run.end_ts) - prev.start_ts : Infinity;
    const gap = prev ? run.start_ts - prev.end_ts : Infinity;

    if (prev && gap <= maxGapMs && combinedSpan <= maxBlockMs && (runSpan < minBlockMs || prevSpan < minBlockMs)) {
      prev.events.push(...run.events);
      prev.end_ts = Math.max(prev.end_ts, run.end_ts);
    } else {
      merged.push({ events: [...run.events], start_ts: run.start_ts, end_ts: run.end_ts });
    }
  }

  return merged.map((g) => summarizeGroup(g.events, g.start_ts, g.end_ts));
}

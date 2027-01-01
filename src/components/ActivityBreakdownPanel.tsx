import { useState } from 'react';
import { Code2, Film, MessageSquare, Layers } from 'lucide-react';
import { displayTarget, formatDuration } from '../lib/format';
import type { ActivityBreakdownItem, ActivityKind } from '../types/flowline';

type FilterTab = 'all' | 'video' | 'messaging' | 'work';

interface ActivityBreakdownPanelProps {
  items: ActivityBreakdownItem[];
  title?: string;
}

const KIND_META: Record<ActivityKind, { label: string; color: string }> = {
  video: { label: 'Video', color: '#F43F5E' },
  messaging: { label: 'Messaging', color: '#F59E0B' },
  work: { label: 'Work', color: '#38BDF8' },
  other: { label: 'Activity', color: '#8D9A9E' },
};

export function ActivityBreakdownPanel({ items, title = 'Activity Breakdown' }: ActivityBreakdownPanelProps) {
  const [tab, setTab] = useState<FilterTab>('all');

  const counts = {
    all: items.length,
    video: items.filter((i) => i.kind === 'video').length,
    messaging: items.filter((i) => i.kind === 'messaging').length,
    work: items.filter((i) => i.kind === 'work').length,
  };

  const filtered = tab === 'all' ? items : items.filter((i) => i.kind === tab);
  const totalMs = filtered.reduce((sum, i) => sum + i.total_ms, 0);
  const maxMs = Math.max(1, filtered[0]?.total_ms ?? 1);

  const tabs: Array<{ id: FilterTab; label: string; icon: typeof Layers }> = [
    { id: 'all', label: 'All', icon: Layers },
    { id: 'video', label: 'Videos', icon: Film },
    { id: 'messaging', label: 'Messaging', icon: MessageSquare },
    { id: 'work', label: 'Work', icon: Code2 },
  ];

  return (
    <div className="panel-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <h2 className="text-[14px] font-semibold text-fg">{title}</h2>
          {totalMs > 0 && (
            <span className="text-[12px] text-fg-secondary tabular-nums">{formatDuration(totalMs)}</span>
          )}
        </div>

        <div className="glass-segmented flex items-center gap-0.5">
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer ${
                  active ? 'glass-segment-active text-emerald-bright' : 'text-fg-secondary hover:text-fg'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{label}</span>
                <span className="tabular-nums opacity-70">{counts[id]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-6 text-[13px] text-fg-secondary">
          {tab === 'video'
            ? 'No videos watched in this period yet.'
            : tab === 'messaging'
              ? 'No messaging or chat apps tracked in this period yet.'
              : tab === 'work'
                ? 'No coding, design, or writing activity recorded yet.'
                : 'Detailed window titles, videos, and chats will appear here automatically.'}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-line-xs max-h-[380px] flow-scroll pr-1">
          {filtered.map((item) => {
            const pct = Math.round((item.total_ms / maxMs) * 100);
            const meta = KIND_META[item.kind];
            return (
              <div key={item.key} className="py-2.5">
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: item.category_color || meta.color }}
                    />
                    <span className="text-fg font-medium truncate" title={item.title}>
                      {item.title}
                    </span>
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-tint-sm text-fg-secondary shrink-0">
                      {displayTarget(item.app_name, item.domain)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    {item.visits > 1 && (
                      <span className="text-[11px] text-fg-muted">{item.visits}×</span>
                    )}
                    <span
                      className="text-[12px] font-medium min-w-[46px] text-right"
                      style={{
                        color:
                          item.mode === 'distraction'
                            ? 'var(--accent-danger)'
                            : item.mode === 'focus'
                              ? 'var(--accent-emerald)'
                              : 'var(--text-body)',
                      }}
                    >
                      {formatDuration(item.total_ms)}
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-tint-sm overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(pct, 2)}%`, backgroundColor: item.category_color || meta.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

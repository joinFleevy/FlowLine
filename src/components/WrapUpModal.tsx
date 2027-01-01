import { useEffect, useRef, useState } from 'react';
import { Loader2, Moon, Plus, Sparkles } from 'lucide-react';
import { displayTarget, formatDuration, shiftDayKey } from '../lib/format';
import type { DaySummary } from '../types/flowline';

interface WrapUpModalProps {
  open: boolean;
  day: string;
  onClose: () => void;
  onCompleted: () => void;
}

export function WrapUpModal({ open, day, onClose, onCompleted }: WrapUpModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [summary, setSummary] = useState<DaySummary | null>(null);
  const [tomorrowTitles, setTomorrowTitles] = useState<[string, string, string]>(['', '', '']);
  const [aiTip, setAiTip] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [hasAiKey, setHasAiKey] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const tomorrow = shiftDayKey(day, 1);
    Promise.all([
      window.flowline.getDaySummary(day),
      window.flowline.getDayPriorities(tomorrow),
      window.flowline.getWrapUp(day),
      window.flowline.getSettings(),
    ]).then(([sum, tomList, existingWrap, settings]) => {
      setSummary(sum);
      setTomorrowTitles([
        tomList[0]?.title ?? '',
        tomList[1]?.title ?? '',
        tomList[2]?.title ?? '',
      ]);
      setAiTip(existingWrap?.ai_suggestion ?? null);
      setHasAiKey(Boolean(settings.openrouter_api_key?.trim()));
    });
  }, [open, day]);

  const setSlot = (idx: 0 | 1 | 2, val: string) => {
    setTomorrowTitles((prev) => {
      const next: [string, string, string] = [...prev] as [string, string, string];
      next[idx] = val;
      return next;
    });
  };

  const addCarryOver = (title: string) => {
    if (tomorrowTitles.some((t) => t.trim().toLowerCase() === title.trim().toLowerCase())) return;
    const emptyIdx = tomorrowTitles.findIndex((t) => !t.trim());
    if (emptyIdx === -1) return;
    setSlot(emptyIdx as 0 | 1 | 2, title);
  };

  const handleGetAiTip = async () => {
    setAiLoading(true);
    try {
      const tip = await window.flowline.generateWrapUpSuggestion(day);
      setAiTip(tip);
    } catch (err) {
      setAiTip(err instanceof Error ? err.message : 'Could not fetch suggestion.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleDismiss = async () => {
    await window.flowline.dismissWrapUp(day);
    onClose();
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await window.flowline.completeWrapUp({
        day,
        tomorrow_titles: tomorrowTitles.map((t) => t.trim()).filter(Boolean),
        ai_suggestion: aiTip,
      });
      onCompleted();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const doneCount = summary?.priorities.filter((p) => p.is_done === 1).length ?? 0;
  const totalCount = summary?.priorities.length ?? 0;
  const topLeak = summary?.top_wasters[0] ?? null;
  const unfinishedToday = (summary?.priorities ?? []).filter(
    (p) => p.is_done === 0 && !tomorrowTitles.some((t) => t.trim().toLowerCase() === p.title.trim().toLowerCase()),
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="wrapup-title"
      onCancel={(e) => {
        e.preventDefault();
        void handleDismiss();
      }}
      className="max-w-[540px] w-[calc(100%-32px)]"
    >
      <form
        onSubmit={handleComplete}
        className="panel-surface p-6 flex flex-col gap-5 shadow-2xl"
        style={{ borderColor: 'rgba(16, 185, 129, 0.28)' }}
      >
        <div>
          <div className="flex items-center gap-2 text-[#10B981] text-[12px] font-medium mb-1">
            <Moon className="w-3.5 h-3.5" />
            <span>60-Second End-of-Day Wrap-Up</span>
          </div>
          <h2 id="wrapup-title" className="text-[18px] font-semibold text-[#EDF2F4]">
            Close out today &amp; lock in tomorrow
          </h2>
        </div>

        {/* 3-line daily receipt */}
        <div className="grid grid-cols-3 gap-3 rounded-xl bg-[#0D1114] border border-white/[0.06] p-3.5">
          <div>
            <div className="text-[11px] text-[#8A99A0]">Priorities</div>
            <div className="mt-0.5 text-[17px] font-semibold tabular-nums text-[#EDF2F4]">
              {totalCount > 0 ? `${doneCount}/${totalCount}` : '—'}
            </div>
            <div className="text-[11px] text-[#5C6B73]">finished</div>
          </div>
          <div>
            <div className="text-[11px] text-[#8A99A0]">Biggest Leak</div>
            <div className="mt-0.5 text-[14px] font-semibold text-[#F87171] truncate">
              {topLeak ? displayTarget(topLeak.app_name, topLeak.domain) : 'Clean'}
            </div>
            <div className="text-[11px] text-[#5C6B73] tabular-nums">
              {topLeak ? formatDuration(topLeak.total_ms) : '0m wasted'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#8A99A0]">Focus Score</div>
            <div className="mt-0.5 text-[17px] font-semibold tabular-nums text-[#34D399]">
              {summary?.metrics.focus_score ?? '—'}
            </div>
            <div className="text-[11px] text-[#5C6B73] tabular-nums">
              {formatDuration(summary?.metrics.focus_ms ?? 0)} prod
            </div>
          </div>
        </div>

        {/* 1 AI Suggestion */}
        <div className="rounded-xl bg-[#0F1316] border border-white/[0.06] p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#EDF2F4]">
              <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
              1 suggestion for tomorrow
            </span>
            <button
              type="button"
              disabled={aiLoading || !hasAiKey}
              onClick={handleGetAiTip}
              className="inline-flex items-center gap-1 text-[11px] text-[#34D399] hover:underline disabled:opacity-40 cursor-pointer"
            >
              {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiTip ? 'Refresh' : hasAiKey ? 'Get 1-line tweak' : 'Add API key in Settings'}
            </button>
          </div>
          {aiTip && (
            <p className="text-[12px] text-[#C8D3D6] leading-relaxed">{aiTip}</p>
          )}
        </div>

        {/* Tomorrow's Top 3 Priorities */}
        <div className="flex flex-col gap-2.5">
          <span className="text-[12px] font-medium text-[#EDF2F4]">Tomorrow&apos;s top 3 priorities</span>
          {([0, 1, 2] as const).map((idx) => (
            <div key={idx} className="flex items-center gap-2.5">
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-semibold shrink-0 tabular-nums ${
                  idx === 0
                    ? 'bg-[#10B981]/18 text-[#34D399] border border-[#10B981]/30'
                    : 'bg-white/[0.04] text-[#8A99A0] border border-white/[0.07]'
                }`}
              >
                {idx + 1}
              </span>
              <input
                type="text"
                value={tomorrowTitles[idx]}
                onChange={(e) => setSlot(idx, e.target.value)}
                placeholder={
                  idx === 0
                    ? "Tomorrow's #1 priority"
                    : `Priority ${idx + 1} (optional)`
                }
                maxLength={120}
                className="flex-1 px-3 py-2 rounded-xl bg-[#0D1114] border border-white/[0.09] focus:border-[#10B981]/60 text-[13px] text-[#EDF2F4] placeholder-[#5C6B73]"
              />
            </div>
          ))}
        </div>

        {unfinishedToday.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-[#8A99A0]">Unfinished today — click to carry over:</span>
            <div className="flex flex-wrap gap-1.5">
              {unfinishedToday.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addCarryOver(p.title)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[12px] text-[#C8D3D6] cursor-pointer"
                >
                  <Plus className="w-3 h-3 text-[#10B981]" />
                  <span className="truncate max-w-[220px]">{p.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-white/[0.06] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleDismiss}
            className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-[12px] text-[#C8D3D6] cursor-pointer"
          >
            Not now
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-brand px-4 py-2 rounded-xl text-[12px] disabled:opacity-40 cursor-pointer"
          >
            Lock in tomorrow &amp; finish
          </button>
        </div>
      </form>
    </dialog>
  );
}

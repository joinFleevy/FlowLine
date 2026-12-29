import { useEffect, useRef, useState } from 'react';
import { Coffee, Plus, Target } from 'lucide-react';
import { formatShortHour } from '../lib/format';
import type { AppSettings, DailyPriority } from '../types/flowline';

interface MorningPlanModalProps {
  open: boolean;
  day: string;
  onClose: () => void;
  onSaved: () => void;
  onDayOff: () => void;
}

export function MorningPlanModal({ open, day, onClose, onSaved, onDayOff }: MorningPlanModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [inputs, setInputs] = useState<[string, string, string]>(['', '', '']);
  const [carryOver, setCarryOver] = useState<DailyPriority[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      window.flowline.getDayPriorities(day),
      window.flowline.getCarryOverPriorities(day),
      window.flowline.getSettings(),
    ]).then(([existing, prev, s]) => {
      setInputs([existing[0]?.title ?? '', existing[1]?.title ?? '', existing[2]?.title ?? '']);
      setCarryOver(prev);
      setSettings(s);
    });
  }, [open, day]);

  const setSlot = (idx: 0 | 1 | 2, val: string) => {
    setInputs((prev) => {
      const next: [string, string, string] = [...prev] as [string, string, string];
      next[idx] = val;
      return next;
    });
  };

  const addCarryOver = (title: string) => {
    if (inputs.some((v) => v.trim().toLowerCase() === title.trim().toLowerCase())) return;
    const emptyIdx = inputs.findIndex((v) => !v.trim());
    if (emptyIdx === -1) return;
    setSlot(emptyIdx as 0 | 1 | 2, title);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputs.map((s) => s.trim()).filter(Boolean);
    setSaving(true);
    try {
      if (cleaned.length > 0) {
        await window.flowline.saveMorningPlan(day, cleaned);
      } else {
        await window.flowline.dismissMorningPlan(day);
      }
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDismiss = async () => {
    await window.flowline.dismissMorningPlan(day);
    onClose();
  };

  const handleTakeDayOff = async () => {
    await window.flowline.toggleDayOff(day);
    onDayOff();
    onClose();
  };

  const hasAnyTitle = inputs.some((s) => s.trim().length > 0);
  const availableCarryOver = carryOver.filter(
    (c) => !inputs.some((v) => v.trim().toLowerCase() === c.title.trim().toLowerCase()),
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="morning-plan-title"
      onCancel={(e) => {
        e.preventDefault();
        void handleDismiss();
      }}
      className="max-w-[500px] w-[calc(100%-32px)]"
    >
      <form
        onSubmit={handleSubmit}
        className="panel-surface p-6 flex flex-col gap-5 shadow-2xl"
        style={{ borderColor: 'rgba(16, 185, 129, 0.28)' }}
      >
        <div>
          <div className="flex items-center gap-2 text-[#10B981] text-[12px] font-medium mb-1">
            <Target className="w-3.5 h-3.5" />
            <span>Morning Plan</span>
          </div>
          <h2 id="morning-plan-title" className="text-[18px] font-semibold text-[#EDF2F4]">
            What matters most today?
          </h2>
          <p className="mt-1 text-[13px] text-[#8A99A0]">
            Pick 1 to 3 priorities before diving in.
            {settings?.auto_guard_work_hours
              ? ` Work-hour protection runs automatically until ${formatShortHour(settings.work_end_hour)}.`
              : ''}
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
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
                autoFocus={idx === 0}
                type="text"
                value={inputs[idx]}
                onChange={(e) => setSlot(idx, e.target.value)}
                placeholder={
                  idx === 0
                    ? 'Main priority (pinned to Today & floating pill)'
                    : idx === 1
                      ? 'Second priority (optional)'
                      : 'Third priority (optional)'
                }
                maxLength={120}
                className="flex-1 px-3 py-2 rounded-xl bg-[#0D1114] border border-white/[0.09] focus:border-[#10B981]/60 text-[13px] text-[#EDF2F4] placeholder-[#5C6B73]"
              />
            </div>
          ))}
        </div>

        {availableCarryOver.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-[#8A99A0]">Unfinished from last time — click to carry over:</span>
            <div className="flex flex-wrap gap-1.5">
              {availableCarryOver.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => addCarryOver(c.title)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[12px] text-[#C8D3D6] cursor-pointer"
                >
                  <Plus className="w-3 h-3 text-[#10B981]" />
                  <span className="truncate max-w-[220px]">{c.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleTakeDayOff}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] text-[#8A99A0] hover:text-[#FBBF24] hover:bg-[#FBBF24]/10 transition-colors cursor-pointer"
            title="Pause blocking and nudges for the rest of today"
          >
            <Coffee className="w-3.5 h-3.5" />
            Take a Day Off
          </button>

          <div className="flex items-center gap-2">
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
              {hasAnyTitle ? 'Start Day' : 'Continue'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

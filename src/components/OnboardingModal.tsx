import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Switch } from './Switch';
import { formatShortHour } from '../lib/format';

interface OnboardingModalProps {
  open: boolean;
  onComplete: () => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function OnboardingModal({ open, onComplete }: OnboardingModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [workStart, setWorkStart] = useState(9);
  const [workEnd, setWorkEnd] = useState(18);
  const [rolloverHour, setRolloverHour] = useState(5);
  const [autoStart, setAutoStart] = useState(true);
  const [autoGames, setAutoGames] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await window.flowline.updateSettings({
        work_start_hour: workStart,
        work_end_hour: workEnd,
        day_rollover_hour: rolloverHour,
        start_with_windows: autoStart,
        auto_detect_games: autoGames,
        ...(apiKey.trim() ? { openrouter_api_key: apiKey.trim() } : {}),
        onboarding_completed: true,
      });
      onComplete();
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="onboarding-title"
      onCancel={(e) => e.preventDefault()}
      className="max-w-[490px] w-[calc(100%-32px)]"
    >
      <form
        onSubmit={handleFinish}
        className="panel-surface p-6 flex flex-col gap-5 shadow-2xl"
        style={{ borderColor: 'rgba(16, 185, 129, 0.3)' }}
      >
        <div>
          <div className="flex items-center gap-2 text-[#10B981] text-[12px] font-medium mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>Welcome to Flowline</span>
          </div>
          <h2 id="onboarding-title" className="text-[19px] font-semibold text-[#EDF2F4]">
            Quick setup (30 seconds)
          </h2>
          <p className="mt-1 text-[13px] text-[#8A99A0]">
            100% local tracking — your data and keys stay encrypted on this device.
          </p>
        </div>

        <div className="flex flex-col divide-y divide-white/[0.06]">
          <div className="py-3 first:pt-0 flex items-center justify-between gap-4">
            <span className="text-[13px] text-[#EDF2F4]">Work hours</span>
            <div className="flex items-center gap-2">
              <select
                value={workStart}
                onChange={(e) => setWorkStart(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
              >
                {HOURS.map((h) => <option key={h} value={h}>{formatShortHour(h)}</option>)}
              </select>
              <span className="text-[12px] text-[#5C6B73]">to</span>
              <select
                value={workEnd}
                onChange={(e) => setWorkEnd(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
              >
                {[...HOURS.slice(1), 24].map((h) => <option key={h} value={h}>{h === 24 ? '24:00' : formatShortHour(h)}</option>)}
              </select>
            </div>
          </div>

          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] text-[#EDF2F4]">Day starts at</div>
              <div className="text-[11px] text-[#8A99A0]">Late-night sessions before this stay on yesterday</div>
            </div>
            <select
              value={rolloverHour}
              onChange={(e) => setRolloverHour(Number(e.target.value))}
              className="px-2 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
            >
              {[0, 3, 4, 5, 6].map((h) => <option key={h} value={h}>{formatShortHour(h)}</option>)}
            </select>
          </div>

          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-[13px] text-[#EDF2F4]">Launch on Windows startup</span>
            <Switch checked={autoStart} onChange={setAutoStart} label="Launch on Windows startup" />
          </div>

          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-[13px] text-[#EDF2F4]">Auto-detect installed &amp; fullscreen games</span>
            <Switch checked={autoGames} onChange={setAutoGames} label="Auto-detect games" />
          </div>

          <div className="pt-3 flex flex-col gap-1.5">
            <label className="text-[12px] text-[#8A99A0]">
              OpenRouter API key <span className="text-[#5C6B73]">(optional — for AI Coach &amp; dual-use classifier)</span>
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-or-v1-..."
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="btn-brand w-full py-2.5 rounded-xl text-[13px] font-semibold cursor-pointer"
        >
          Start tracking
        </button>
      </form>
    </dialog>
  );
}

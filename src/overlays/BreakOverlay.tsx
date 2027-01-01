import { useEffect, useState } from 'react';
import { Coffee } from 'lucide-react';
import { formatClockTimer } from '../lib/format';
import type { BreakPrompt } from '../types/flowline';

export function BreakOverlay() {
  const [prompt, setPrompt] = useState<BreakPrompt | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    window.flowline.getBreakPrompt().then(setPrompt);
    const unsub = window.flowline.onBreakPrompt(setPrompt);
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => {
      unsub();
      clearInterval(t);
    };
  }, []);

  if (!prompt) return null;

  const endTs = prompt.started_ts + prompt.duration_min * 60_000;
  const remainingMs = Math.max(0, endTs - now);

  return (
    <div
      className="w-screen h-screen flex flex-col items-center justify-center p-8 select-none text-center"
      style={{ background: 'var(--overlay-scrim)' }}
    >
      <div className="glass-modal px-12 py-10 max-w-[520px] w-full flex flex-col items-center">
        <div className="relative w-36 h-36 flex items-center justify-center mb-6">
          <div
            className="absolute inset-0 rounded-full breathe-ring"
            style={{ background: 'radial-gradient(circle, rgba(16,185,129,0.28) 0%, rgba(16,185,129,0.03) 72%)' }}
          />
          <div className="relative w-22 h-22 rounded-full bg-[#10B981]/18 border border-[#34D399]/40 flex items-center justify-center shadow-[inset_0_1px_0_var(--specular-subtle),0_0_24px_rgba(16,185,129,0.24)]">
            <Coffee className="w-9 h-9 text-emerald-bright" />
          </div>
        </div>

        <h1 className="text-[30px] font-semibold tracking-tight text-fg">Step away for a moment</h1>
        <p className="mt-2 text-[14px] text-fg-secondary max-w-[380px] leading-relaxed">
          {prompt.continuous_work_min > 0
            ? `You worked ${prompt.continuous_work_min} minutes straight. Look at something far away, stand up, and breathe.`
            : 'Rest your eyes and reset before the next focus block.'}
        </p>

        <div className="mt-7 text-[54px] font-semibold tabular-nums tracking-tight text-emerald-accent drop-shadow-[0_0_16px_rgba(16,185,129,0.24)]">
          {formatClockTimer(remainingMs)}
        </div>

        <div className="mt-7 flex items-center gap-3">
          <button
            type="button"
            onClick={() => window.flowline.respondBreak('extend')}
            className="btn-glass px-5 py-2.5 rounded-xl text-[14px] font-medium cursor-pointer"
          >
            +5 min
          </button>
          <button
            type="button"
            onClick={() => window.flowline.respondBreak('skip')}
            className="btn-brand px-5 py-2.5 rounded-xl text-[14px] cursor-pointer"
          >
            Back to work
          </button>
        </div>
      </div>
    </div>
  );
}

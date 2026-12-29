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
      style={{ background: 'rgba(8, 12, 11, 0.94)', backdropFilter: 'blur(16px)' }}
    >
      <div className="relative w-40 h-40 flex items-center justify-center mb-8">
        <div
          className="absolute inset-0 rounded-full breathe-ring"
          style={{ background: 'radial-gradient(circle, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0.02) 70%)' }}
        />
        <div className="relative w-24 h-24 rounded-full bg-[#10B981]/15 border border-[#10B981]/40 flex items-center justify-center">
          <Coffee className="w-9 h-9 text-[#34D399]" />
        </div>
      </div>

      <h1 className="text-[32px] font-semibold tracking-tight text-[#EEF2F3]">Step away for a moment</h1>
      <p className="mt-2 text-[15px] text-[#8D9A9E]">
        {prompt.continuous_work_min > 0
          ? `You worked ${prompt.continuous_work_min} minutes straight. Look at something far away, stand up, and breathe.`
          : 'Rest your eyes and reset before the next focus block.'}
      </p>

      <div className="mt-8 text-[56px] font-semibold tabular-nums tracking-tight text-[#34D399]">
        {formatClockTimer(remainingMs)}
      </div>

      <div className="mt-8 flex items-center gap-3">
        <button
          type="button"
          onClick={() => window.flowline.respondBreak('extend')}
          className="px-5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] text-[#EEF2F3] text-[14px] font-medium transition-colors cursor-pointer"
        >
          +5 min
        </button>
        <button
          type="button"
          onClick={() => window.flowline.respondBreak('skip')}
          className="px-5 py-2.5 rounded-xl border border-white/[0.1] hover:bg-white/[0.06] text-[#8D9A9E] hover:text-[#EEF2F3] text-[14px] transition-colors cursor-pointer"
        >
          Back to work
        </button>
      </div>
    </div>
  );
}

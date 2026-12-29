import { useEffect, useState } from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { displayTarget, formatDuration } from '../lib/format';
import type { BlockerPrompt } from '../types/flowline';

export function BlockerOverlay() {
  const [prompt, setPrompt] = useState<BlockerPrompt | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    window.flowline.getBlockerPrompt().then((p) => {
      setPrompt(p);
      setRemaining(p?.urge_surfing_sec ?? 0);
      setElapsed(0);
    });
    return window.flowline.onBlockerPrompt((p) => {
      setPrompt(p);
      setRemaining(p?.urge_surfing_sec ?? 0);
      setElapsed(0);
    });
  }, []);

  useEffect(() => {
    if (!prompt || remaining <= 0) return;
    const t = setTimeout(() => {
      setRemaining((r) => Math.max(0, r - 1));
      setElapsed((e) => e + 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [prompt, remaining]);

  if (!prompt) return null;

  const target = displayTarget(prompt.app_name, prompt.domain);
  const locked = remaining > 0;
  const totalUrge = Math.max(1, prompt.urge_surfing_sec);
  const ringPct = prompt.urge_surfing_sec > 0 ? ((totalUrge - remaining) / totalUrge) * 100 : 100;
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ - (ringPct / 100) * circ;

  return (
    <div
      className="w-screen h-screen flex items-center justify-center p-6 select-none"
      style={{ background: 'rgba(8, 11, 12, 0.90)', backdropFilter: 'blur(14px)' }}
    >
      <div className="panel-surface w-full max-w-[460px] p-7 text-center shadow-2xl" style={{ borderColor: 'rgba(244, 63, 94, 0.35)' }}>
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F43F5E]/15 flex items-center justify-center mb-4">
          <ShieldAlert className="w-6 h-6 text-[#FB7185]" />
        </div>

        <h1 className="text-[22px] font-semibold tracking-tight text-[#EEF2F3]">
          Pause — {target} is blocked
        </h1>
        <p className="mt-2 text-[14px] text-[#8D9A9E] leading-relaxed">
          {prompt.goal ? (
            <>You are in a Focus session for <span className="text-[#EEF2F3] font-medium">{prompt.goal}</span>.</>
          ) : (
            <>This site is marked as a distraction during deep work.</>
          )}{' '}
          You have spent <span className="text-[#FB7185] font-medium tabular-nums">{formatDuration(prompt.wasted_today_ms)}</span> here today.
        </p>

        {prompt.urge_surfing_sec > 0 && (
          <div className="my-5 flex flex-col items-center gap-2">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <svg width={64} height={64} className="-rotate-90">
                <circle cx={32} cy={32} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={5} />
                <circle
                  cx={32}
                  cy={32}
                  r={r}
                  fill="none"
                  stroke={locked ? '#F59E0B' : '#10B981'}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={offset}
                  style={{ transition: 'stroke-dashoffset 900ms linear' }}
                />
              </svg>
              <span className="absolute text-[16px] font-semibold tabular-nums text-[#EEF2F3]">
                {locked ? remaining : 'OK'}
              </span>
            </div>
            <span className="text-[12px] text-[#8D9A9E]">
              {locked ? 'Urge surfing — overrides unlock shortly' : 'Overrides unlocked'}
            </span>
          </div>
        )}

        <div className="flex flex-col gap-2.5 mt-4">
          <button
            type="button"
            onClick={() => window.flowline.respondBlocker('back_to_work', elapsed)}
            className="btn-brand w-full py-3 px-4 rounded-xl text-[14px] flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to work
          </button>

          <button
            type="button"
            disabled={locked}
            onClick={() => window.flowline.respondBlocker('allowlist', elapsed)}
            className="w-full py-2.5 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] disabled:opacity-40 disabled:cursor-not-allowed text-[#EEF2F3] text-[13px] transition-colors cursor-pointer"
          >
            This is not a distraction (allow this session)
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={locked}
              onClick={() => window.flowline.respondBlocker('disable_blocker', elapsed)}
              className="py-2.5 px-3 rounded-xl border border-white/[0.08] hover:bg-white/[0.05] disabled:opacity-40 disabled:cursor-not-allowed text-[#8D9A9E] hover:text-[#EEF2F3] text-[12px] transition-colors cursor-pointer"
            >
              Mute blocker
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => window.flowline.respondBlocker('end_session', elapsed)}
              className="py-2.5 px-3 rounded-xl border border-white/[0.08] hover:bg-[#F43F5E]/15 disabled:opacity-40 disabled:cursor-not-allowed text-[#8D9A9E] hover:text-[#FB7185] text-[12px] transition-colors cursor-pointer"
            >
              End focus session
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ArrowLeft, Briefcase, ShieldAlert, Zap } from 'lucide-react';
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
  const totalPause = Math.max(1, prompt.urge_surfing_sec);
  const ringPct = prompt.urge_surfing_sec > 0 ? ((totalPause - remaining) / totalPause) * 100 : 100;
  const r = 26;
  const circ = 2 * Math.PI * r;
  const offset = circ - (ringPct / 100) * circ;

  return (
    <div
      className="w-screen h-screen flex items-center justify-center p-6 select-none"
      style={{ background: 'var(--overlay-scrim)' }}
    >
      <div className="glass-modal w-full max-w-[470px] p-7 text-center" style={{ borderColor: 'rgba(248, 113, 113, 0.32)' }}>
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F87171]/16 border border-[#F87171]/25 flex items-center justify-center mb-4 shadow-[0_0_24px_rgba(248,113,113,0.2)]">
          <ShieldAlert className="w-6 h-6 text-danger-accent" />
        </div>

        {prompt.reason_banner && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FBBF24]/14 text-warn-accent text-[11px] font-medium mb-3">
            {prompt.reason_banner}
          </div>
        )}

        <h1 className="text-[21px] font-semibold tracking-tight text-fg">
          Pause — {target} is guarded
        </h1>
        <p className="mt-2 text-[13px] text-fg-secondary leading-relaxed">
          {prompt.goal ? (
            <>Current priority: <span className="text-fg font-medium">{prompt.goal}</span>.</>
          ) : (
            <>This app is guarded during focus and work hours.</>
          )}{' '}
          You&apos;ve spent <span className="text-danger-accent font-medium tabular-nums">{formatDuration(prompt.wasted_today_ms)}</span> here today.
          {prompt.comms_next_window_min ? (
            <> Next comms window in <span className="text-warn-accent font-medium tabular-nums">{prompt.comms_next_window_min}m</span>.</>
          ) : null}
        </p>

        {prompt.urge_surfing_sec > 0 && (
          <div className="my-5 flex flex-col items-center gap-2">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <svg width={64} height={64} className="-rotate-90">
                <circle cx={32} cy={32} r={r} fill="none" stroke="var(--tint-track)" strokeWidth={5} />
                <circle
                  cx={32}
                  cy={32}
                  r={r}
                  fill="none"
                  stroke={locked ? '#FBBF24' : '#10B981'}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={offset}
                  style={{ transition: 'stroke-dashoffset 900ms linear' }}
                />
              </svg>
              <span className="absolute text-[15px] font-semibold tabular-nums text-fg">
                {locked ? remaining : 'OK'}
              </span>
            </div>
            <span className="text-[12px] text-fg-secondary">
              {locked ? `Take a breath — overrides unlock in ${remaining}s` : 'Overrides unlocked'}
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

          {prompt.next_filler && (
            <button
              type="button"
              onClick={() => window.flowline.respondBlocker('do_filler', elapsed)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#10B981]/12 hover:bg-[#10B981]/22 border border-[#10B981]/30 text-emerald-accent text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Do 2m filler instead: {prompt.next_filler.title}</span>
            </button>
          )}

          {prompt.is_dual_use && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={locked}
                onClick={() => window.flowline.respondBlocker('work_pass_5', elapsed)}
                className="btn-glass py-2.5 px-3 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5 text-emerald-accent" />
                5m Work Pass
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => window.flowline.respondBlocker('work_pass_10', elapsed)}
                className="btn-glass py-2.5 px-3 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5 text-emerald-accent" />
                10m Work Pass
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={locked}
              onClick={() => window.flowline.respondBlocker('allowlist', elapsed)}
              className="btn-glass py-2.5 px-3 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed text-fg-body text-[12px] cursor-pointer"
            >
              Allow for session
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => window.flowline.respondBlocker(prompt.session_id ? 'end_session' : 'disable_blocker', elapsed)}
              className="py-2.5 px-3 rounded-xl bg-tint-sm border border-line-sm hover:bg-[#F87171]/16 hover:border-[#F87171]/30 disabled:opacity-40 disabled:cursor-not-allowed text-fg-secondary hover:text-danger-soft text-[12px] transition-colors cursor-pointer"
            >
              {prompt.session_id ? 'End Focus session' : 'Mute guard today'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

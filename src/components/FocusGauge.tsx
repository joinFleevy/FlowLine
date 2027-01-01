interface FocusGaugeProps {
  score: number | null;
  delta?: number | null;
  size?: number;
}

export function focusVerdict(score: number | null): string {
  if (score === null) return 'Warming up (needs 5m)';
  if (score >= 80) return 'Deep focus day';
  if (score >= 60) return 'Solid focus';
  if (score >= 40) return 'Mixed focus';
  return 'High distractions';
}

export function FocusGauge({ score, delta = null, size = 104 }: FocusGaugeProps) {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  const offset = c - (pct / 100) * c;

  const ringColor =
    score === null
      ? 'var(--tint-lg)'
      : score >= 75
        ? '#10B981'
        : score >= 55
          ? '#34D399'
          : score >= 35
            ? '#FBBF24'
            : '#F87171';

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" style={{ overflow: 'visible' }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--tint-track)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{
            filter: score !== null ? `drop-shadow(0 0 8px ${ringColor}66)` : 'none',
            transition: 'stroke-dashoffset 350ms cubic-bezier(0.22, 1, 0.36, 1), stroke 250ms ease',
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[26px] font-semibold tracking-tight tabular-nums leading-none text-fg">
          {score === null ? '—' : score}
        </span>
        {delta !== null && score !== null ? (
          <span
            className="mt-1 text-[10px] font-medium tabular-nums"
            style={{ color: delta >= 0 ? 'var(--accent-emerald)' : 'var(--accent-danger)' }}
          >
            {delta >= 0 ? `+${delta}` : delta} vs yday
          </span>
        ) : (
          <span className="mt-1 text-[10px] text-fg-secondary">
            {score === null ? '5m min' : 'of 100'}
          </span>
        )}
      </div>
    </div>
  );
}

interface FocusGaugeProps {
  score: number | null;
  delta?: number | null;
  size?: number;
}

export function FocusGauge({ score, delta = null, size = 116 }: FocusGaugeProps) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  const offset = c - (pct / 100) * c;

  const ringColor =
    score === null
      ? '#243035'
      : score >= 80
        ? '#10B981'
        : score >= 60
          ? '#34D399'
          : score >= 40
            ? '#F59E0B'
            : '#F43F5E';

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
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
          style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(0.22, 1, 0.36, 1), stroke 250ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[28px] font-semibold tracking-tight tabular-nums leading-none text-[#EEF2F3]">
          {score === null ? '—' : score}
        </span>
        {delta !== null && score !== null ? (
          <span
            className="mt-1 text-[11px] font-medium tabular-nums"
            style={{ color: delta >= 0 ? '#34D399' : '#FB7185' }}
          >
            {delta >= 0 ? `+${delta}` : delta} vs yday
          </span>
        ) : (
          <span className="mt-1 text-[10px] text-[#8D9A9E]">
            {score === null ? 'Needs 5m' : 'of 100'}
          </span>
        )}
      </div>
    </div>
  );
}

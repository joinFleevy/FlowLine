export interface FocusScoreInput {
  focusMs: number;
  workMs: number; // focus + neutral + meetings (excludes idle and breaks)
  distractionMs: number;
  activeMs: number; // workMs + distractionMs
  contextSwitches: number;
  avgFocusStreakMin: number;
}

export interface FocusScoreBreakdown {
  score: number | null;
  focusRatio: number;
  streakDepth: number;
  switchStability: number;
  distractionResistance: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeFocusScoreBreakdown(input: FocusScoreInput): FocusScoreBreakdown {
  const activeSec = Math.max(0, input.activeMs / 1000);
  const workSec = Math.max(0, input.workMs / 1000);
  const focusSec = Math.max(0, input.focusMs / 1000);
  const distractionSec = Math.max(0, input.distractionMs / 1000);

  // R: Focus Ratio (40%) against total active time (including distractions)
  const R = clamp((focusSec / Math.max(activeSec, 1)) * 100, 0, 100);

  // S: Streak Depth (25%) relative to 45 min deep-work target
  const S = clamp((Math.max(0, input.avgFocusStreakMin) / 45) * 100, 0, 100);

  // C: Context-Switch Stability (20%)
  const workHours = Math.max(workSec / 3600, 0.25);
  const switchesPerHr = Math.max(0, input.contextSwitches) / workHours;
  const C = clamp(100 - Math.max(0, switchesPerHr - 6) * 2.5, 0, 100);

  // D: Distraction Resistance (15%)
  const D = clamp(100 - (distractionSec / Math.max(activeSec, 1)) * 200, 0, 100);

  if (activeSec < 300) {
    return {
      score: null,
      focusRatio: Math.round(R),
      streakDepth: Math.round(S),
      switchStability: Math.round(C),
      distractionResistance: Math.round(D),
    };
  }

  const raw = 0.4 * R + 0.25 * S + 0.2 * C + 0.15 * D;
  return {
    score: Math.round(clamp(raw, 0, 100)),
    focusRatio: Math.round(R),
    streakDepth: Math.round(S),
    switchStability: Math.round(C),
    distractionResistance: Math.round(D),
  };
}

export function computeFocusScore(input: FocusScoreInput): number | null {
  return computeFocusScoreBreakdown(input).score;
}

export interface StreakEvent {
  start_ts: number;
  end_ts: number;
  duration_ms: number;
  mode: 'focus' | 'neutral' | 'distraction' | 'idle';
}

export interface FocusStreakStats {
  longestStreakMs: number;
  avgStreakMin: number;
  streakCount: number;
}

export function computeFocusStreaks(
  events: StreakEvent[],
  opts: { forgiveNeutralMs?: number; maxGapMs?: number; minStreakMs?: number } = {},
): FocusStreakStats {
  const forgiveNeutralMs = opts.forgiveNeutralMs ?? 45_000;
  const maxGapMs = opts.maxGapMs ?? 30_000;
  const minStreakMs = opts.minStreakMs ?? 180_000;

  let currentFocusMs = 0;
  let pendingNeutralMs = 0;
  let lastEndTs: number | null = null;
  const completed: number[] = [];

  const flush = () => {
    if (currentFocusMs >= minStreakMs) {
      completed.push(currentFocusMs);
    }
    currentFocusMs = 0;
    pendingNeutralMs = 0;
  };

  for (const ev of events) {
    const dur = Math.max(0, ev.duration_ms);
    if (dur <= 0) continue;

    if (lastEndTs !== null && ev.start_ts - lastEndTs > maxGapMs) {
      flush();
    }
    lastEndTs = lastEndTs === null ? ev.end_ts : Math.max(lastEndTs, ev.end_ts);

    if (ev.mode === 'focus') {
      currentFocusMs += dur;
      pendingNeutralMs = 0;
    } else if (ev.mode === 'neutral' && currentFocusMs > 0) {
      pendingNeutralMs += dur;
      if (pendingNeutralMs > forgiveNeutralMs) {
        flush();
      }
    } else {
      // Distraction or idle immediately ends the active streak
      flush();
    }
  }
  flush();

  if (completed.length === 0) {
    return { longestStreakMs: 0, avgStreakMin: 0, streakCount: 0 };
  }
  const longestStreakMs = completed.reduce((max, ms) => Math.max(max, ms), 0);
  const avgStreakMin = completed.reduce((sum, ms) => sum + ms, 0) / completed.length / 60_000;
  return { longestStreakMs, avgStreakMin, streakCount: completed.length };
}

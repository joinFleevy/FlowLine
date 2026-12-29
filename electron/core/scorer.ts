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

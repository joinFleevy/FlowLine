import type { ChronotypeSummary } from '../types';
import { localDayKey } from './sessions';

export interface WorkScheduleConfig {
  workdays: number[];
  work_start_hour: number;
  work_end_hour: number;
  day_rollover_hour?: number;
  auto_guard_work_hours: boolean;
  day_off_date: string | null;
  wind_down_enabled?: boolean;
  wind_down_hour?: number;
  wind_down_block_distractions?: boolean;
}

export interface WorkScheduleState {
  dayKey: string;
  isWorkday: boolean;
  isDayOff: boolean;
  inWorkHours: boolean;
  autoGuardActive: boolean;
  inWindDown: boolean;
  windDownGuardActive: boolean;
  afterWorkEnd: boolean;
}

function isHourInRange(hour: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  if (endHour > startHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function evaluateWorkSchedule(nowTs: number, cfg: WorkScheduleConfig): WorkScheduleState {
  const rollover = Math.max(0, Math.min(12, Math.floor(Number(cfg.day_rollover_hour ?? 0) || 0)));
  const dt = new Date(nowTs);
  const dayKey = localDayKey(nowTs, rollover);
  // Use logical day-of-week so 02:00 AM before rollover belongs to yesterday's shift
  const logicalDt = new Date(nowTs - rollover * 3_600_000);
  const dow = logicalDt.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const hour = dt.getHours() + dt.getMinutes() / 60;

  const isDayOff = cfg.day_off_date === dayKey;
  const isWorkday = Array.isArray(cfg.workdays) && cfg.workdays.includes(dow);

  const start = Math.max(0, Math.min(23, Number(cfg.work_start_hour) || 0));
  const end = Math.max(1, Math.min(24, Number(cfg.work_end_hour) || 18));

  const withinHours = isHourInRange(hour, start, end % 24 === 0 && end === 24 ? 24 : end);
  const inWorkHours = !isDayOff && isWorkday && withinHours;
  const autoGuardActive = inWorkHours && Boolean(cfg.auto_guard_work_hours);

  const windDownEnabled = Boolean(cfg.wind_down_enabled);
  const windDownHour = Math.max(0, Math.min(23, Math.floor(Number(cfg.wind_down_hour ?? 23) || 23)));
  const windDownEnd = rollover > 0 ? rollover : 5;
  const inWindDown = !isDayOff && windDownEnabled && isHourInRange(hour, windDownHour, windDownEnd);
  const windDownGuardActive = inWindDown && cfg.wind_down_block_distractions !== false;

  const afterWorkEnd =
    !isDayOff &&
    isWorkday &&
    !withinHours &&
    (end >= 24 ? hour < rollover : hour >= end || (rollover > 0 && hour < rollover));

  return {
    dayKey,
    isWorkday,
    isDayOff,
    inWorkHours,
    autoGuardActive,
    inWindDown,
    windDownGuardActive,
    afterWorkEnd,
  };
}

function fmtHour(h: number): string {
  return `${String(((h % 24) + 24) % 24).padStart(2, '0')}:00`;
}

export function computeChronotype(
  peakHours: Array<{ hour: number; focus_min: number; work_min: number; distraction_min: number }>,
): ChronotypeSummary {
  if (!peakHours || peakHours.length < 24) {
    return {
      peak_window: null,
      cliff_window: null,
      advice: 'Keep tracking for a few days to map your strongest focus window and distraction cliff.',
    };
  }

  let bestPeakStart = -1;
  let bestPeakMin = 0;
  for (let h = 0; h < 24; h++) {
    const total =
      (peakHours[h]?.focus_min ?? 0) +
      (peakHours[(h + 1) % 24]?.focus_min ?? 0) +
      (peakHours[(h + 2) % 24]?.focus_min ?? 0);
    if (total > bestPeakMin) {
      bestPeakMin = total;
      bestPeakStart = h;
    }
  }

  let bestCliffStart = -1;
  let bestCliffMin = 0;
  for (let h = 0; h < 24; h++) {
    const total =
      (peakHours[h]?.distraction_min ?? 0) +
      (peakHours[(h + 1) % 24]?.distraction_min ?? 0);
    if (total > bestCliffMin) {
      bestCliffMin = total;
      bestCliffStart = h;
    }
  }

  const peakWindow =
    bestPeakStart >= 0 && bestPeakMin >= 20
      ? { start_hour: bestPeakStart, end_hour: (bestPeakStart + 3) % 24, focus_min: bestPeakMin }
      : null;

  const cliffWindow =
    bestCliffStart >= 0 && bestCliffMin >= 15
      ? { start_hour: bestCliffStart, end_hour: (bestCliffStart + 2) % 24, distraction_min: bestCliffMin }
      : null;

  let advice = 'Keep tracking for a few days to map your strongest focus window and distraction cliff.';
  if (peakWindow && cliffWindow) {
    advice = `Protect ${fmtHour(peakWindow.start_hour)}–${fmtHour(peakWindow.end_hour)} for your #1 priority and keep distractions guarded around ${fmtHour(cliffWindow.start_hour)}–${fmtHour(cliffWindow.end_hour)}.`;
  } else if (peakWindow) {
    advice = `Your sharpest stretch is ${fmtHour(peakWindow.start_hour)}–${fmtHour(peakWindow.end_hour)} (${peakWindow.focus_min}m productive). Schedule hard work there.`;
  } else if (cliffWindow) {
    advice = `Most leaks cluster between ${fmtHour(cliffWindow.start_hour)}–${fmtHour(cliffWindow.end_hour)} (${cliffWindow.distraction_min}m). Consider enabling Wind-Down or stricter guarding then.`;
  }

  return { peak_window: peakWindow, cliff_window: cliffWindow, advice };
}

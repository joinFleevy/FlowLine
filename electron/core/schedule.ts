import { localDayKey } from './sessions';

export interface WorkScheduleConfig {
  workdays: number[];
  work_start_hour: number;
  work_end_hour: number;
  auto_guard_work_hours: boolean;
  day_off_date: string | null;
}

export interface WorkScheduleState {
  dayKey: string;
  isWorkday: boolean;
  isDayOff: boolean;
  inWorkHours: boolean;
  autoGuardActive: boolean;
}

export function evaluateWorkSchedule(nowTs: number, cfg: WorkScheduleConfig): WorkScheduleState {
  const dt = new Date(nowTs);
  const dayKey = localDayKey(nowTs);
  const dow = dt.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const hour = dt.getHours() + dt.getMinutes() / 60;

  const isDayOff = cfg.day_off_date === dayKey;
  const isWorkday = Array.isArray(cfg.workdays) && cfg.workdays.includes(dow);

  const start = Math.max(0, Math.min(23, Number(cfg.work_start_hour) || 0));
  const end = Math.max(1, Math.min(24, Number(cfg.work_end_hour) || 18));

  let withinHours = false;
  if (end > start) {
    withinHours = hour >= start && hour < end;
  } else if (end < start) {
    // Supports late-night shifts that cross midnight (e.g., 20:00 -> 04:00)
    withinHours = hour >= start || hour < end;
  }

  const inWorkHours = !isDayOff && isWorkday && withinHours;
  const autoGuardActive = inWorkHours && Boolean(cfg.auto_guard_work_hours);

  return { dayKey, isWorkday, isDayOff, inWorkHours, autoGuardActive };
}

import { normalizeDomain } from './rules';

const COMMS_APPS = new Set([
  'ayugram.exe',
  'telegram.exe',
  'whatsapp.exe',
  'discord.exe',
  'slack.exe',
  'signal.exe',
  'viber.exe',
  'messenger.exe',
]);

const COMMS_DOMAINS = new Set([
  'web.telegram.org',
  'web.whatsapp.com',
  'discord.com',
  'slack.com',
  'messenger.com',
  'mail.google.com',
  'outlook.live.com',
]);

export function isCommsTarget(appName: string, domain: string | null | undefined): boolean {
  const d = normalizeDomain(domain);
  if (d) {
    for (const candidate of COMMS_DOMAINS) {
      if (d === candidate || d.endsWith(`.${candidate}`)) return true;
    }
    return false;
  }
  return COMMS_APPS.has((appName || '').trim().toLowerCase());
}

export interface CommsWindowState {
  active: boolean;
  remaining_sec: number;
  next_in_min: number;
}

export function evaluateCommsWindow(
  nowTs: number,
  cfg: {
    enabled: boolean;
    work_start_hour: number;
    every_min: number;
    duration_min: number;
  },
): CommsWindowState | null {
  if (!cfg.enabled) return null;
  const everyMin = Math.max(15, Math.min(360, Math.round(cfg.every_min || 90)));
  const durMin = Math.max(2, Math.min(everyMin - 1, Math.round(cfg.duration_min || 10)));

  const dt = new Date(nowTs);
  const startOfDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, 0, 0, 0).getTime();
  const anchorTs = startOfDay + Math.max(0, Math.min(23, cfg.work_start_hour || 0)) * 3_600_000;
  const periodMs = everyMin * 60_000;
  const durMs = durMin * 60_000;

  let elapsed = (nowTs - anchorTs) % periodMs;
  if (elapsed < 0) elapsed += periodMs;

  if (elapsed < durMs) {
    return {
      active: true,
      remaining_sec: Math.max(1, Math.ceil((durMs - elapsed) / 1000)),
      next_in_min: 0,
    };
  }

  const remainingMs = periodMs - elapsed;
  return {
    active: false,
    remaining_sec: 0,
    next_in_min: Math.max(1, Math.ceil(remainingMs / 60_000)),
  };
}

export function countCommsVisitsInWindow(
  visitTimestamps: number[],
  nowTs: number,
  windowMs = 900_000,
): number {
  const cutoff = nowTs - windowMs;
  let count = 0;
  for (const ts of visitTimestamps) {
    if (ts >= cutoff && ts <= nowTs) count += 1;
  }
  return count;
}

import type { ActivityMode } from '../types';

export const MAX_TICK_GAP_MS = 20_000;

export const IGNORED_SHELL_APPS = new Set([
  'explorer.exe',
  'searchhost.exe',
  'shellexperiencehost.exe',
  'startmenuexperiencehost.exe',
  'lockapp.exe',
  'textinputhost.exe',
  'dwm.exe',
  'applicationframehost.exe',
  'flowline.exe',
  'unknown',
]);

export function capDeltaMs(rawDeltaMs: number): number {
  if (!Number.isFinite(rawDeltaMs) || rawDeltaMs <= 0) return 0;
  return Math.min(rawDeltaMs, MAX_TICK_GAP_MS);
}

export function isIgnoredShellApp(appName: string): boolean {
  return IGNORED_SHELL_APPS.has((appName || '').trim().toLowerCase());
}

export function isInternalFlowlineWindow(
  appName: string,
  windowTitle: string,
  opts?: { pid?: number; ownPid?: number; hwnd?: number; ownHwnds?: Set<number> },
): boolean {
  if (opts?.ownPid && opts.pid && opts.pid === opts.ownPid) return true;
  if (opts?.ownHwnds && opts.hwnd && opts.ownHwnds.has(opts.hwnd)) return true;
  const app = (appName || '').trim().toLowerCase();
  if (app === 'flowline.exe') return true;
  if (app === 'electron.exe') {
    const t = (windowTitle || '').trim().toLowerCase();
    if (t === 'flowline' || t.startsWith('flowline —') || t.startsWith('flowline -')) return true;
  }
  return false;
}

export interface SwitchCandidate {
  app_name: string;
  domain: string | null;
  category_slug: string;
  dwell_ms: number;
}

export function isMeaningfulContextSwitch(
  prev: SwitchCandidate | null,
  next: Omit<SwitchCandidate, 'dwell_ms'>,
): boolean {
  if (!prev) return false;
  if (prev.dwell_ms < 3000) return false;
  if (isIgnoredShellApp(prev.app_name) || isIgnoredShellApp(next.app_name)) return false;

  const prevKey = `${prev.app_name.toLowerCase()}|${(prev.domain || '').toLowerCase()}`;
  const nextKey = `${next.app_name.toLowerCase()}|${(next.domain || '').toLowerCase()}`;
  if (prevKey === nextKey) return false;

  // Count switch if category changed OR top-level app changed
  if (prev.category_slug !== next.category_slug) return true;
  if (prev.app_name.toLowerCase() !== next.app_name.toLowerCase()) return true;
  return false;
}

export interface RollingSample {
  ts: number;
  deltaMs: number;
  mode: ActivityMode;
  categorySlug: string;
}

export interface AutoFocusEvaluation {
  shouldOpen: boolean;
  shouldExtend: boolean;
  activeSec: number;
  focusSec: number;
  focusRatio: number;
  trailingNonFocusMs: number;
}

export function evaluateAutoFocus(
  samples: RollingSample[],
  nowTs: number,
  opts: { windowMs?: number; minRatio?: number; extendRatio?: number; minActiveSec?: number } = {},
): AutoFocusEvaluation {
  const windowMs = opts.windowMs ?? 900_000; // 15 min
  const minRatio = opts.minRatio ?? 0.75;
  const extendRatio = opts.extendRatio ?? 0.7;
  const minActiveSec = opts.minActiveSec ?? 600; // 10 min

  const cutoff = nowTs - windowMs;
  let activeMs = 0;
  let focusMs = 0;

  for (const s of samples) {
    if (s.ts < cutoff) continue;
    if (s.mode !== 'idle') {
      activeMs += s.deltaMs;
      if (s.mode === 'focus') focusMs += s.deltaMs;
    }
  }

  let trailingNonFocusMs = 0;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    if (s.mode === 'focus') break;
    trailingNonFocusMs += s.deltaMs;
  }

  const activeSec = activeMs / 1000;
  const focusSec = focusMs / 1000;
  const focusRatio = activeSec > 0 ? focusSec / activeSec : 0;

  return {
    shouldOpen: activeSec >= minActiveSec && focusRatio >= minRatio,
    shouldExtend: focusRatio >= extendRatio && trailingNonFocusMs < 180_000,
    activeSec,
    focusSec,
    focusRatio,
    trailingNonFocusMs,
  };
}

export function countSwitchesInWindow(switchTimestamps: number[], nowTs: number, windowMs = 300_000): number {
  const cutoff = nowTs - windowMs;
  let count = 0;
  for (const ts of switchTimestamps) {
    if (ts >= cutoff && ts <= nowTs) count++;
  }
  return count;
}

export function localDayKey(ts: number, rolloverHour = 0): string {
  const h = Math.max(0, Math.min(12, Math.floor(rolloverHour || 0)));
  const d = new Date(ts - h * 3_600_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dayRangeBounds(dayKey: string, rolloverHour = 0): { startTs: number; endTs: number } {
  const h = Math.max(0, Math.min(12, Math.floor(rolloverHour || 0)));
  const [y, m, d] = dayKey.split('-').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1, h, 0, 0, 0);
  const nextStart = new Date(y, (m || 1) - 1, (d || 1) + 1, h, 0, 0, 0);
  return { startTs: start.getTime(), endTs: nextStart.getTime() - 1 };
}

export function shiftDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0, 0);
  return localDayKey(date.getTime());
}

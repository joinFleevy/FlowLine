const APP_LABELS: Record<string, string> = {
  'code.exe': 'VS Code',
  'cursor.exe': 'Cursor',
  'antigravity.exe': 'Antigravity',
  'windsurf.exe': 'Windsurf',
  'devenv.exe': 'Visual Studio',
  'chrome.exe': 'Chrome',
  'msedge.exe': 'Edge',
  'brave.exe': 'Brave',
  'firefox.exe': 'Firefox',
  'opera.exe': 'Opera',
  'vivaldi.exe': 'Vivaldi',
  'windowsterminal.exe': 'Terminal',
  'pwsh.exe': 'PowerShell',
  'powershell.exe': 'PowerShell',
  'cmd.exe': 'Command Prompt',
  'explorer.exe': 'File Explorer',
  'winword.exe': 'Word',
  'excel.exe': 'Excel',
  'powerpnt.exe': 'PowerPoint',
  'outlook.exe': 'Outlook',
  'ms-teams.exe': 'Teams',
  'teams.exe': 'Teams',
  'ayugram.exe': 'AyuGram',
  'steamwebhelper.exe': 'Steam',
  'notepad.exe': 'Notepad',
};

export function prettyAppName(appName: string): string {
  const key = appName.trim().toLowerCase();
  return APP_LABELS[key] ?? appName.replace(/\.exe$/i, '');
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

export function formatClockTimer(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeOfDay(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function localDayKey(ts: number = Date.now(), rolloverHour = 0): string {
  const shift = Math.max(0, Math.min(12, Math.floor(rolloverHour || 0)));
  const d = new Date(ts - shift * 3_600_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shiftDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0, 0);
  return localDayKey(dt.getTime());
}

export function formatShortDate(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatDayLabel(dayKey: string, todayKey?: string): string {
  const today = todayKey || localDayKey();
  if (dayKey === today) return 'Today';
  if (dayKey === shiftDayKey(today, -1)) return 'Yesterday';
  return formatShortDate(dayKey);
}

export function displayTarget(appName: string, domain: string | null): string {
  return domain || prettyAppName(appName);
}

export function formatShortHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function msToHoursNum(ms: number): number {
  return Math.round((ms / 3_600_000) * 100) / 100;
}

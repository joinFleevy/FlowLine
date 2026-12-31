import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell, Tray } from 'electron';

import { generateDailySummary, sendAiChat } from './ai-service';
import { CalendarService } from './calendar-service';
import { FlowlineDB } from './db';
import { localDayKey } from './core/sessions';
import { TrackerService } from './tracker-service';
import { createStatusTrayIcon, statusColor } from './tray';
import type { AppSettings, BlockerPrompt, BreakPrompt, CalendarProvider, LiveState, Mode, PillMode, ReportRange, UpsertNoteInput, UpsertRuleInput } from './types';

const APP_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(APP_ROOT, 'data');
const USER_DATA_DIR = path.join(DATA_DIR, 'electron-userdata');
const DB_PATH = path.join(DATA_DIR, 'flowline.db');

fs.mkdirSync(USER_DATA_DIR, { recursive: true });
app.setPath('userData', USER_DATA_DIR);
app.setAppUserModelId('com.flowline.desktop');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let isQuitting = false;
let mainWindow: BrowserWindow | null = null;
let pillWindow: BrowserWindow | null = null;
let blockerWindow: BrowserWindow | null = null;
let breakWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: FlowlineDB;
let tracker: TrackerService;
let calendar: CalendarService;
let lastTrayStatus: LiveState['status'] = 'neutral';

const getPreloadPath = () => path.join(__dirname, 'preload.js');

function getWin32Hwnd(win: BrowserWindow): number {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}

function getRendererUrl(hashRoute = ''): string {
  const indexHtml = path.join(APP_ROOT, 'dist', 'index.html');
  return `file://${indexHtml.replace(/\\/g, '/')}${hashRoute ? `#${hashRoute}` : ''}`;
}

function pillSizeForMode(mode: PillMode): { width: number; height: number } {
  if (mode === 'minimal') return { width: 52, height: 52 };
  if (mode === 'expanded') return { width: 280, height: 88 };
  if (mode === 'work') return { width: 248, height: 54 };
  return { width: 320, height: 50 };
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0A0D0E',
    title: 'Flowline',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0A0D0E', symbolColor: '#8D9A9E', height: 56 },
    show: false,
    autoHideMenuBar: true,
    icon: createStatusTrayIcon('#10B981'),
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadURL(getRendererUrl(''));
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
  return win;
}

function clampToWorkArea(x: number, y: number, width: number, height: number): { x: number; y: number } {
  const { workArea } = screen.getPrimaryDisplay();
  const minX = workArea.x + 8;
  const minY = workArea.y + 8;
  const maxX = Math.max(minX, workArea.x + workArea.width - width - 12);
  const maxY = Math.max(minY, workArea.y + workArea.height - height - 16);
  return {
    x: Math.min(maxX, Math.max(minX, Math.round(x))),
    y: Math.min(maxY, Math.max(minY, Math.round(y))),
  };
}

function createPillWindow(): BrowserWindow {
  const settings = db.getSettings();
  const { width, height } = pillSizeForMode(settings.pill_mode);
  const { workArea } = screen.getPrimaryDisplay();
  const rawPos = settings.pill_position ?? {
    x: workArea.x + workArea.width - width - 20,
    y: workArea.y + workArea.height - height - 20,
  };
  const pos = clampToWorkArea(rawPos.x, rawPos.y, width, height);

  const win = new BrowserWindow({
    width,
    height,
    x: pos.x,
    y: pos.y,
    title: ' ',
    frame: false,
    transparent: false,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    thickFrame: false,
    roundedCorners: true,
    autoHideMenuBar: true,
    skipTaskbar: true,
    focusable: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#111618',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.setMenu(null);
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  const hwnd = getWin32Hwnd(win);
  tracker?.registerFramelessWindow(hwnd);
  win.on('blur', () => {
    pillInputFocused = false;
    if (!win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver');
  });
  win.on('closed', () => tracker?.unregisterFramelessWindow(hwnd));
  win.loadURL(getRendererUrl('/pill'));

  win.once('ready-to-show', () => {
    tracker?.registerFramelessWindow(hwnd);
    setTimeout(() => {
      if (!win.isDestroyed() && db.getSettings().pill_visible) {
        win.showInactive();
        win.setAlwaysOnTop(true, 'screen-saver');
        startPillHoverLoop();
      }
    }, 80);
  });
  return win;
}

let pillSaveTimer: NodeJS.Timeout | null = null;
let pillExpanded = false;
let pillCollapsedBounds: { x: number; y: number; width: number; height: number } | null = null;
let pillExpandDirection: 'down' | 'up' = 'down';
let pillDynamicWidth: number | null = null;
let pillDesiredExpandedH = 220;
let pillInputFocused = false;
let pillHoverLoopTimer: NodeJS.Timeout | null = null;
let pillInsideTicks = 0;
let pillOutsideTicks = 0;
let pillLastDragTs = 0;

function stopPillHoverLoop(): void {
  if (pillHoverLoopTimer) {
    clearInterval(pillHoverLoopTimer);
    pillHoverLoopTimer = null;
  }
  pillInsideTicks = 0;
  pillOutsideTicks = 0;
}

function setPillBoundsIfChanged(next: { x: number; y: number; width: number; height: number }): void {
  if (!pillWindow || pillWindow.isDestroyed()) return;
  const cur = pillWindow.getBounds();
  if (
    Math.abs(cur.x - next.x) <= 1 &&
    Math.abs(cur.y - next.y) <= 1 &&
    Math.abs(cur.width - next.width) <= 1 &&
    Math.abs(cur.height - next.height) <= 1
  ) {
    return;
  }
  pillWindow.setBounds(next, false);
  pillWindow.setAlwaysOnTop(true, 'screen-saver');
}

function emitPillState(): void {
  if (pillWindow && !pillWindow.isDestroyed()) {
    pillWindow.webContents.send('flowline:pill-state', {
      expanded: pillExpanded,
      direction: pillExpandDirection,
    });
  }
}

function setPillExpandedState(expanded: boolean): void {
  if (!pillWindow || pillWindow.isDestroyed()) return;
  const settings = db.getSettings();
  const baseSize = pillSizeForMode(settings.pill_mode);
  const targetCollapsedW = settings.pill_mode === 'minimal' ? baseSize.width : (pillDynamicWidth ?? baseSize.width);

  if (expanded) {
    if (!pillExpanded) {
      const cur = pillWindow.getBounds();
      pillCollapsedBounds = { x: cur.x, y: cur.y, width: targetCollapsedW, height: baseSize.height };
    }
    const anchor = pillCollapsedBounds ?? pillWindow.getBounds();
    const { workArea } = screen.getDisplayMatching(anchor);
    const expandedW = Math.max(280, targetCollapsedW);
    const expandedH = Math.max(138, Math.min(360, Math.round(pillDesiredExpandedH)));

    const fitsBelow = anchor.y + expandedH <= workArea.y + workArea.height - 8;
    const direction: 'down' | 'up' = fitsBelow ? 'down' : 'up';
    const rawY = direction === 'down' ? anchor.y : anchor.y + anchor.height - expandedH;
    const clamped = clampToWorkArea(anchor.x, rawY, expandedW, expandedH);

    const changed = !pillExpanded || pillExpandDirection !== direction;
    pillExpanded = true;
    pillExpandDirection = direction;
    setPillBoundsIfChanged({ x: clamped.x, y: clamped.y, width: expandedW, height: expandedH });
    if (changed) emitPillState();
    return;
  }

  const wasExpanded = pillExpanded;
  pillExpanded = false;
  pillInputFocused = false;
  const restore = pillCollapsedBounds ?? pillWindow.getBounds();
  const clamped = clampToWorkArea(restore.x, restore.y, targetCollapsedW, baseSize.height);
  setPillBoundsIfChanged({ x: clamped.x, y: clamped.y, width: targetCollapsedW, height: baseSize.height });
  pillCollapsedBounds = null;
  if (wasExpanded) emitPillState();
}

function startPillHoverLoop(): void {
  stopPillHoverLoop();
  pillHoverLoopTimer = setInterval(() => {
    if (!pillWindow || pillWindow.isDestroyed() || !pillWindow.isVisible()) return;
    if (Date.now() - pillLastDragTs < 400) {
      pillInsideTicks = 0;
      pillOutsideTicks = 0;
      return;
    }

    const pt = screen.getCursorScreenPoint();
    const b = pillWindow.getBounds();

    if (!pillExpanded) {
      const inside = pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
      if (inside) {
        pillInsideTicks += 1;
        pillOutsideTicks = 0;
        if (pillInsideTicks >= 2) {
          pillInsideTicks = 0;
          setPillExpandedState(true);
        }
      } else {
        pillInsideTicks = 0;
      }
      return;
    }

    // Expanded: stay open while typing in input or while cursor is anywhere inside expanded box (+8px cushion)
    if (pillInputFocused) {
      pillOutsideTicks = 0;
      return;
    }
    const pad = 8;
    const insideExpanded =
      pt.x >= b.x - pad &&
      pt.x <= b.x + b.width + pad &&
      pt.y >= b.y - pad &&
      pt.y <= b.y + b.height + pad;

    if (insideExpanded) {
      pillOutsideTicks = 0;
    } else {
      pillOutsideTicks += 1;
      if (pillOutsideTicks >= 3) {
        pillOutsideTicks = 0;
        setPillExpandedState(false);
      }
    }
  }, 80);
}

function createOverlayWindow(route: '/blocker' | '/break'): BrowserWindow {
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    title: ' ',
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    thickFrame: false,
    roundedCorners: false,
    autoHideMenuBar: true,
    skipTaskbar: true,
    movable: false,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.setMenu(null);
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  const hwnd = getWin32Hwnd(win);
  tracker?.registerFramelessWindow(hwnd);
  win.on('closed', () => tracker?.unregisterFramelessWindow(hwnd));
  win.loadURL(getRendererUrl(route));
  return win;
}

function broadcast(channel: string, payload: unknown): void {
  for (const w of [mainWindow, pillWindow, blockerWindow, breakWindow]) {
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

function openView(view: string): void {
  showDashboard();
  mainWindow?.webContents.send('flowline:navigate', view);
}

function buildContextMenu(): Menu {
  const settings = db.getSettings();
  const active = tracker?.getLiveState().active_session;
  return Menu.buildFromTemplate([
    { label: 'Open Flowline', click: () => showDashboard() },
    { label: 'Reports', click: () => openView('reports') },
    { label: 'Apps & Rules', click: () => openView('rules') },
    { type: 'separator' },
    active
      ? { label: `End ${active.kind} session`, click: () => tracker.endActiveSession() }
      : { label: 'Start 45m Focus', click: () => tracker.startFocus({ durationMin: 45, goal: 'Deep Focus' }) },
    { label: 'Take 10m Break', click: () => tracker.startBreak(10, settings.fullscreen_break) },
    {
      label: 'Day Off (Quiet Tracking)',
      type: 'checkbox',
      checked: settings.day_off_date === localDayKey(Date.now()),
      click: () => {
        const today = localDayKey(Date.now());
        const nextDate = settings.day_off_date === today ? null : today;
        db.updateSettings({ day_off_date: nextDate });
        tracker.emitLiveState();
        updateTrayMenu();
      },
    },
    {
      label: 'Silent Mode',
      type: 'checkbox',
      checked: settings.silent_mode,
      click: () => {
        db.updateSettings({ silent_mode: !settings.silent_mode });
        tracker.emitLiveState();
        updateTrayMenu();
      },
    },
    { type: 'separator' },
    {
      label: 'Show Floating Pill',
      type: 'checkbox',
      checked: settings.pill_visible,
      click: () => {
        setPillVisible(!db.getSettings().pill_visible);
        updateTrayMenu();
      },
    },
    {
      label: 'Pill Mode',
      submenu: (['timer', 'work', 'expanded', 'minimal'] as PillMode[]).map((m) => ({
        label: m === 'timer' ? 'Focus Timer' : m === 'work' ? 'Work Hours' : m === 'expanded' ? 'Expanded' : 'Minimal Orb',
        type: 'radio' as const,
        checked: settings.pill_mode === m,
        click: () => setPillMode(m),
      })),
    },
    { type: 'separator' },
    {
      label: 'Quit Flowline',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function updateTrayMenu(): void {
  if (tray) tray.setContextMenu(buildContextMenu());
}

function showDashboard(): void {
  if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (pillWindow && !pillWindow.isDestroyed() && pillWindow.isVisible()) {
    pillWindow.setAlwaysOnTop(true, 'screen-saver');
  }
}

function setPillMode(mode: PillMode): void {
  db.updateSettings({ pill_mode: mode });
  pillExpanded = false;
  pillInputFocused = false;
  pillCollapsedBounds = null;
  if (pillWindow && !pillWindow.isDestroyed()) {
    const { width, height } = pillSizeForMode(mode);
    pillWindow.setSize(width, height, true);
    emitPillState();
  }
  tracker.emitLiveState();
  updateTrayMenu();
}

function setPillVisible(visible: boolean): void {
  db.updateSettings({ pill_visible: visible });
  if (!pillWindow || pillWindow.isDestroyed()) {
    if (visible) pillWindow = createPillWindow();
    return;
  }
  if (visible) {
    pillWindow.showInactive();
    startPillHoverLoop();
  } else {
    stopPillHoverLoop();
    pillWindow.hide();
  }
}

function applyStartWithWindows(enabled: boolean): void {
  const vbsPath = path.join(APP_ROOT, 'launch-flowline.vbs');
  if (fs.existsSync(vbsPath)) {
    app.setLoginItemSettings({ openAtLogin: enabled, path: 'wscript.exe', args: [vbsPath] });
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled });
  }
}

function registerIpc(): void {
  ipcMain.handle('flowline:get-live-state', () => tracker.getLiveState());
  ipcMain.handle('flowline:get-day-summary', (_e, day: string) => db.getDaySummary(day || localDayKey(Date.now())));
  ipcMain.handle('flowline:get-day-timeline', (_e, day: string) => {
    const key = day || localDayKey(Date.now());
    return { events: db.getDayEvents(key), sessions: db.getDaySessions(key) };
  });
  ipcMain.handle('flowline:get-report', (_e, range: ReportRange, anchorDay: string) =>
    db.getReport(range, anchorDay || localDayKey(Date.now())),
  );
  ipcMain.handle('flowline:get-categories', () => db.getCategories());
  ipcMain.handle('flowline:get-rules', () => db.getRules());
  ipcMain.handle('flowline:get-observed-apps', () => db.getObservedApps());
  ipcMain.handle('flowline:upsert-rule', (_e, input: UpsertRuleInput) => {
    const rule = db.upsertRule(input);
    tracker.emitLiveState();
    return rule;
  });
  ipcMain.handle('flowline:delete-rule', (_e, id: number) => {
    db.deleteRule(id);
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:get-blocker-events', (_e, limit = 50) => db.getBlockerEvents(limit));
  ipcMain.handle('flowline:get-settings', () => db.getSettings());
  ipcMain.handle('flowline:update-settings', (_e, patch: Partial<AppSettings>) => {
    const next = db.updateSettings(patch);
    if (patch.pill_mode) setPillMode(patch.pill_mode);
    if (typeof patch.pill_visible === 'boolean') setPillVisible(patch.pill_visible);
    if (typeof patch.start_with_windows === 'boolean') applyStartWithWindows(patch.start_with_windows);
    updateTrayMenu();
    tracker.emitLiveState();
    return next;
  });
  ipcMain.handle('flowline:start-focus', (_e, opts: { durationMin: number; goal?: string; blockerEnabled?: boolean }) => {
    const s = tracker.startFocus(opts);
    updateTrayMenu();
    return s;
  });
  ipcMain.handle('flowline:start-break', (_e, durationMin?: number, fullscreen?: boolean) => {
    const s = tracker.startBreak(durationMin, fullscreen);
    updateTrayMenu();
    return s;
  });
  ipcMain.handle('flowline:end-active-session', () => {
    tracker.endActiveSession();
    updateTrayMenu();
  });
  ipcMain.handle('flowline:toggle-silent-mode', () => {
    const next = !db.getSettings().silent_mode;
    db.updateSettings({ silent_mode: next });
    tracker.emitLiveState();
    updateTrayMenu();
    return next;
  });
  ipcMain.handle('flowline:set-pill-mode', (_e, mode: PillMode) => setPillMode(mode));
  ipcMain.handle('flowline:set-pill-visible', (_e, visible: boolean) => setPillVisible(visible));
  ipcMain.handle('flowline:get-pill-bounds', () => {
    if (!pillWindow || pillWindow.isDestroyed()) return null;
    return pillWindow.getBounds();
  });
  ipcMain.handle('flowline:set-pill-bounds', (_e, x: number, y: number) => {
    if (!pillWindow || pillWindow.isDestroyed()) return;
    pillLastDragTs = Date.now();
    const cur = pillWindow.getBounds();
    const { width, height } = { width: cur.width, height: cur.height };
    const { x: nx, y: ny } = clampToWorkArea(x, y, width, height);
    pillWindow.setBounds({ x: nx, y: ny, width, height }, false);
    pillWindow.setAlwaysOnTop(true, 'screen-saver');
    if (pillExpanded && pillCollapsedBounds) {
      const baseSize = pillSizeForMode(db.getSettings().pill_mode);
      const anchorY = pillExpandDirection === 'down' ? ny : ny + height - baseSize.height;
      pillCollapsedBounds = { x: nx, y: anchorY, width: pillCollapsedBounds.width, height: baseSize.height };
    }
    if (pillSaveTimer) clearTimeout(pillSaveTimer);
    pillSaveTimer = setTimeout(() => {
      const savePos = pillExpanded && pillCollapsedBounds ? { x: pillCollapsedBounds.x, y: pillCollapsedBounds.y } : { x: nx, y: ny };
      db.updateSettings({ pill_position: savePos });
    }, 250);
  });
  ipcMain.handle('flowline:set-pill-metrics', (_e, metrics: { width: number; expandedHeight: number }) => {
    const nextW = Math.max(240, Math.min(390, Math.round(metrics.width)));
    const nextH = Math.max(138, Math.min(360, Math.round(metrics.expandedHeight)));
    const changed = pillDynamicWidth !== nextW || pillDesiredExpandedH !== nextH;
    pillDynamicWidth = nextW;
    pillDesiredExpandedH = nextH;
    if (changed) setPillExpandedState(pillExpanded);
  });
  ipcMain.handle('flowline:set-pill-input-focused', (_e, focused: boolean) => {
    pillInputFocused = Boolean(focused);
  });
  ipcMain.handle('flowline:collapse-pill', () => {
    setPillExpandedState(false);
  });
  ipcMain.handle('flowline:show-dashboard', () => showDashboard());
  ipcMain.handle('flowline:show-pill-menu', () => {
    if (pillWindow && !pillWindow.isDestroyed()) {
      buildContextMenu().popup({ window: pillWindow });
    }
  });
  ipcMain.handle('flowline:get-blocker-prompt', () => tracker.getBlockerPrompt());
  ipcMain.handle(
    'flowline:respond-blocker',
    (
      _e,
      choice: 'back_to_work' | 'allowlist' | 'work_pass_5' | 'work_pass_10' | 'end_session' | 'disable_blocker',
      waitedSec: number,
    ) => {
      tracker.respondBlocker(choice, waitedSec);
    },
  );
  ipcMain.handle(
    'flowline:set-context-override',
    (_e, input: { app_name: string; domain: string | null; title: string; url?: string | null; mode: Mode }) => {
      db.upsertContextClassification({
        app_name: input.app_name,
        domain: input.domain,
        title: input.title,
        url: input.url ?? null,
        mode: input.mode,
        source: 'manual',
      });
      tracker.emitLiveState();
    },
  );
  ipcMain.handle('flowline:get-context-classifications', () => db.getContextClassifications());
  ipcMain.handle('flowline:delete-context-classification', (_e, id: number) => {
    db.deleteContextClassification(id);
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:get-break-prompt', () => tracker.getBreakPrompt());
  ipcMain.handle('flowline:respond-break', (_e, choice: 'extend' | 'skip' | 'done') => tracker.respondBreak(choice));
  ipcMain.handle('flowline:export-data', async (_e, format: 'csv' | 'json', range: ReportRange, anchorDay: string) => {
    const report = db.getReport(range, anchorDay || localDayKey(Date.now()));
    const events = db.getExportEvents(report.start_day, report.end_day);
    const defaultName = `flowline-${report.start_day}-to-${report.end_day}.${format}`;
    const options = {
      defaultPath: defaultName,
      filters:
        format === 'csv'
          ? [{ name: 'CSV Spreadsheet', extensions: ['csv'] }]
          : [{ name: 'JSON Data', extensions: ['json'] }],
    };
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return { ok: false, cancelled: true };

    if (format === 'json') {
      fs.writeFileSync(res.filePath, JSON.stringify({ report, events }, null, 2), 'utf8');
    } else {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['start_iso', 'end_iso', 'duration_sec', 'app_name', 'domain', 'window_title', 'category', 'mode', 'context_switch'].join(',');
      const lines = events.map((ev) =>
        [
          new Date(ev.start_ts).toISOString(),
          new Date(ev.end_ts).toISOString(),
          Math.round(ev.duration_ms / 1000),
          ev.app_name,
          ev.domain ?? '',
          ev.window_title,
          ev.category_name ?? 'Idle',
          ev.mode,
          ev.is_context_switch,
        ]
          .map(esc)
          .join(','),
      );
      fs.writeFileSync(res.filePath, [header, ...lines].join('\r\n'), 'utf8');
    }
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle('flowline:reset-all-data', () => {
    db.resetAllData();
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:open-external', (_e, url: string) => {
    if (url && /^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  ipcMain.handle('flowline:get-ai-summary', (_e, day: string) => db.getAiSummary(day || localDayKey(Date.now())));
  ipcMain.handle('flowline:generate-ai-summary', (_e, day: string) => generateDailySummary(db, day || localDayKey(Date.now())));
  ipcMain.handle('flowline:get-ai-messages', () => db.getAiMessages(60));
  ipcMain.handle('flowline:send-ai-chat', (_e, message: string, anchorDay: string) =>
    sendAiChat(db, message, anchorDay || localDayKey(Date.now())),
  );
  ipcMain.handle('flowline:clear-ai-chat', () => db.clearAiMessages());
  ipcMain.handle('flowline:get-calendar-feeds', () => db.getCalendarFeeds());
  ipcMain.handle(
    'flowline:add-calendar-feed',
    async (_e, input: { name: string; provider: CalendarProvider; ics_url: string; color?: string }) => {
      const feed = db.addCalendarFeed(input);
      await calendar.syncAllFeeds();
      return db.getCalendarFeeds().find((f) => f.id === feed.id) ?? feed;
    },
  );
  ipcMain.handle('flowline:toggle-calendar-feed', (_e, id: number, enabled: boolean) => {
    db.toggleCalendarFeed(id, enabled);
    if (enabled) void calendar.syncAllFeeds();
  });
  ipcMain.handle('flowline:delete-calendar-feed', (_e, id: number) => db.deleteCalendarFeed(id));
  ipcMain.handle('flowline:sync-calendar-feeds', () => calendar.syncAllFeeds());
  ipcMain.handle('flowline:get-day-calendar-events', (_e, day: string) =>
    db.getDayCalendarEvents(day || localDayKey(Date.now())),
  );
  ipcMain.handle('flowline:get-priorities', (_e, day: string) => db.getDayPriorities(day || localDayKey(Date.now())));
  ipcMain.handle('flowline:get-carryover-priorities', (_e, day: string) =>
    db.getCarryOverPriorities(day || localDayKey(Date.now())),
  );
  ipcMain.handle('flowline:save-morning-plan', (_e, day: string, titles: string[]) => {
    const list = db.saveMorningPlan(day || localDayKey(Date.now()), titles);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:dismiss-morning-plan', (_e, day: string) => {
    db.updateSettings({ morning_plan_dismissed_day: day || localDayKey(Date.now()) });
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:add-priority', (_e, day: string, title: string) => {
    const item = db.addDayPriority(day || localDayKey(Date.now()), title);
    tracker.emitLiveState();
    return item;
  });
  ipcMain.handle('flowline:set-active-priority', (_e, day: string, id: number) => {
    const list = db.setActivePriority(day || localDayKey(Date.now()), id);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:toggle-priority-done', (_e, id: number) => {
    const list = db.togglePriorityDone(id);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:delete-priority', (_e, id: number) => {
    const list = db.deletePriority(id);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:add-priority-subtask', (_e, priorityId: number, title: string) => {
    const list = db.addPrioritySubtask(priorityId, title);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:toggle-priority-subtask', (_e, subtaskId: number) => {
    const list = db.togglePrioritySubtask(subtaskId);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:delete-priority-subtask', (_e, subtaskId: number) => {
    const list = db.deletePrioritySubtask(subtaskId);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:get-notes', () => db.getNotes());
  ipcMain.handle('flowline:create-note', (_e, input?: Partial<UpsertNoteInput>) => db.createNote(input));
  ipcMain.handle('flowline:update-note', (_e, id: number, patch: Partial<UpsertNoteInput>) => db.updateNote(id, patch));
  ipcMain.handle('flowline:delete-note', (_e, id: number) => db.deleteNote(id));
  ipcMain.handle('flowline:send-note-to-mission', (_e, noteId: number, day?: string) => {
    const p = db.sendNoteToMission(noteId, day || localDayKey(Date.now()));
    tracker.emitLiveState();
    return p;
  });
  ipcMain.handle('flowline:toggle-day-off', (_e, day?: string) => {
    const targetDay = day || localDayKey(Date.now());
    const current = db.getSettings().day_off_date;
    const isOff = current !== targetDay;
    db.updateSettings({ day_off_date: isOff ? targetDay : null });
    tracker.emitLiveState();
    updateTrayMenu();
    return isOff;
  });
}

app.on('second-instance', () => showDashboard());

app.whenReady().then(() => {
  db = new FlowlineDB(DB_PATH);
  calendar = new CalendarService(db);

  tracker = new TrackerService(
    db,
    APP_ROOT,
    {
      onLiveState: (state) => {
        broadcast('flowline:live-state', state);
        if (tray) {
          tray.setToolTip(`Flowline · ${state.status} · ${(state.today.work_ms / 3_600_000).toFixed(1)}h today`);
        }
      },
      onStatusChange: (status) => {
        if (status === lastTrayStatus || !tray) return;
        lastTrayStatus = status;
        tray.setImage(createStatusTrayIcon(statusColor(status)));
      },
      onBlockerPrompt: (prompt: BlockerPrompt | null) => {
        if (!prompt) {
          if (blockerWindow && !blockerWindow.isDestroyed()) {
            blockerWindow.webContents.send('flowline:blocker-prompt', null);
            blockerWindow.hide();
          }
          return;
        }
        if (!blockerWindow || blockerWindow.isDestroyed()) {
          blockerWindow = createOverlayWindow('/blocker');
          blockerWindow.on('closed', () => (blockerWindow = null));
        }
        blockerWindow.show();
        blockerWindow.focus();
        blockerWindow.webContents.once('did-finish-load', () => {
          blockerWindow?.webContents.send('flowline:blocker-prompt', prompt);
        });
        blockerWindow.webContents.send('flowline:blocker-prompt', prompt);
      },
      onBreakPrompt: (prompt: BreakPrompt | null) => {
        if (!prompt) {
          if (breakWindow && !breakWindow.isDestroyed()) {
            breakWindow.webContents.send('flowline:break-prompt', null);
            breakWindow.hide();
          }
          return;
        }
        if (!breakWindow || breakWindow.isDestroyed()) {
          breakWindow = createOverlayWindow('/break');
          breakWindow.on('closed', () => (breakWindow = null));
        }
        breakWindow.show();
        breakWindow.focus();
        breakWindow.webContents.once('did-finish-load', () => {
          breakWindow?.webContents.send('flowline:break-prompt', prompt);
        });
        breakWindow.webContents.send('flowline:break-prompt', prompt);
      },
    },
    (nowTs) => calendar.getActiveCalendarMeeting(nowTs),
  );

  registerIpc();

  tray = new Tray(createStatusTrayIcon(statusColor('neutral')));
  tray.setToolTip('Flowline · starting...');
  tray.on('click', () => showDashboard());
  updateTrayMenu();

  mainWindow = createMainWindow();
  pillWindow = createPillWindow();

  calendar.start();
  tracker.start();
  if (pillWindow && !pillWindow.isDestroyed()) {
    tracker.registerFramelessWindow(getWin32Hwnd(pillWindow));
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopPillHoverLoop();
  calendar?.stop();
  tracker?.stop();
  db?.close();
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});

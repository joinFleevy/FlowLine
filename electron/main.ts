import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeTheme, screen, shell, Tray } from 'electron';

import { generateDailySummary, generateWrapUpSuggestion, sendAiChat } from './ai-service';
import { CalendarService } from './calendar-service';
import { FlowlineDB } from './db';
import { localDayKey, shiftDayKey } from './core/sessions';
import { sendDailyIntegrations } from './integrations';
import { TrackerService } from './tracker-service';
import { createStatusTrayIcon, statusColor } from './tray';
import type {
  AppSettings,
  BlockerPrompt,
  BreakPrompt,
  CalendarProvider,
  LiveState,
  Mode,
  PillMode,
  ReportRange,
  ThemeMode,
  UpsertNoteInput,
  UpsertProjectInput,
  UpsertRuleInput,
} from './types';

const APP_ROOT = path.resolve(__dirname, '..');
const IS_PACKAGED = app.isPackaged;
const START_HIDDEN = process.argv.includes('--hidden');
const DATA_DIR = IS_PACKAGED ? path.join(app.getPath('userData'), 'data') : path.join(APP_ROOT, 'data');
if (!IS_PACKAGED) {
  const devUserData = path.join(DATA_DIR, 'electron-userdata');
  fs.mkdirSync(devUserData, { recursive: true });
  app.setPath('userData', devUserData);
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = path.join(DATA_DIR, 'flowline.db');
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
let captureWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: FlowlineDB;
let tracker: TrackerService;
let calendar: CalendarService;
let lastTrayStatus: LiveState['status'] = 'neutral';
let lastTrayTooltip = '';
let registeredShortcut: string | null = null;
let mainIdleTimer: NodeJS.Timeout | null = null;
let captureIdleTimer: NodeJS.Timeout | null = null;
let blockerIdleTimer: NodeJS.Timeout | null = null;
let breakIdleTimer: NodeJS.Timeout | null = null;

const MAIN_IDLE_DESTROY_MS = 120_000;
const OVERLAY_IDLE_DESTROY_MS = 60_000;

function clearIdleTimer(timer: NodeJS.Timeout | null): null {
  if (timer) clearTimeout(timer);
  return null;
}

function hasVisibleUi(): boolean {
  for (const w of [mainWindow, pillWindow, blockerWindow, breakWindow, captureWindow]) {
    if (w && !w.isDestroyed() && w.isVisible()) return true;
  }
  return false;
}

function todayKey(): string {
  return localDayKey(Date.now(), db ? db.getRolloverHour() : 5);
}

const getPreloadPath = () => path.join(__dirname, 'preload.js');

function getWin32Hwnd(win: BrowserWindow): number {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}

function resolveTheme(theme: ThemeMode): 'dark' | 'light' {
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}

function getCurrentResolvedTheme(): 'dark' | 'light' {
  return resolveTheme(db ? db.getSettings().theme : 'dark');
}

function applyTheme(theme: ThemeMode): void {
  nativeTheme.themeSource = theme;
  const isDark = resolveTheme(theme) === 'dark';
  tracker?.setGlassTheme(isDark);
  updateTrayMenu();
  tracker?.emitLiveState();
}

function getRendererUrl(hashRoute = ''): string {
  const indexHtml = path.join(APP_ROOT, 'dist', 'index.html');
  const resolved = getCurrentResolvedTheme();
  return `file://${indexHtml.replace(/\\/g, '/')}?theme=${resolved}${hashRoute ? `#${hashRoute}` : ''}`;
}

const PILL_PAD = 12;
const PILL_COLLAPSED_H = 42;

function pillSizeForMode(mode: PillMode): { width: number; height: number } {
  if (mode === 'minimal') return { width: 44 + PILL_PAD * 2, height: PILL_COLLAPSED_H + PILL_PAD * 2 };
  if (mode === 'work') return { width: 256 + PILL_PAD * 2, height: PILL_COLLAPSED_H + PILL_PAD * 2 };
  return { width: 272 + PILL_PAD * 2, height: PILL_COLLAPSED_H + PILL_PAD * 2 };
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    title: 'Flowline',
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
  const hwnd = getWin32Hwnd(win);
  tracker?.registerFramelessWindow(hwnd, true);
  win.once('ready-to-show', () => {
    tracker?.stripWindowFrame(hwnd, true);
    win.show();
    win.focus();
  });
  win.on('focus', () => tracker?.stripWindowFrame(hwnd, true));
  win.on('blur', () => tracker?.stripWindowFrame(hwnd, true));
  win.on('maximize', () => {
    if (!win.isDestroyed()) win.webContents.send('flowline:window-maximized', true);
  });
  win.on('unmaximize', () => {
    if (!win.isDestroyed()) win.webContents.send('flowline:window-maximized', false);
  });
  win.on('show', () => {
    mainIdleTimer = clearIdleTimer(mainIdleTimer);
    if (tracker && !win.isDestroyed()) {
      tracker.flushPendingWrites(true);
      win.webContents.send('flowline:live-state', tracker.getLiveState());
      win.webContents.send('flowline:window-maximized', win.isMaximized());
    }
  });
  win.on('closed', () => {
    mainIdleTimer = clearIdleTimer(mainIdleTimer);
    tracker?.unregisterOwnWindow(hwnd);
    if (mainWindow === win) mainWindow = null;
  });
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
      mainIdleTimer = clearIdleTimer(mainIdleTimer);
      mainIdleTimer = setTimeout(() => {
        mainIdleTimer = null;
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
          mainWindow.destroy();
          mainWindow = null;
        }
      }, MAIN_IDLE_DESTROY_MS);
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
    title: '',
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
    focusable: true,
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
  win.on('page-title-updated', (e) => e.preventDefault());
  const hwnd = getWin32Hwnd(win);
  tracker?.registerFramelessWindow(hwnd, false);
  win.on('focus', () => tracker?.stripWindowFrame(hwnd, false));
  win.on('blur', () => {
    pillInputFocused = false;
    if (!win.isDestroyed()) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setBackgroundColor('#00000000');
      tracker?.stripWindowFrame(hwnd, false);
    }
  });
  win.on('closed', () => tracker?.unregisterOwnWindow(hwnd));
  win.loadURL(getRendererUrl('/pill'));

  win.once('ready-to-show', () => {
    tracker?.stripWindowFrame(hwnd, false);
    setTimeout(() => {
      if (!win.isDestroyed() && db.getSettings().pill_visible) {
        tracker?.stripWindowFrame(hwnd, false);
        win.showInactive();
        win.setAlwaysOnTop(true, 'screen-saver');
        startPillHoverLoop();
      }
    }, 60);
  });
  return win;
}

let pillSaveTimer: NodeJS.Timeout | null = null;
let pillCollapseTimer: NodeJS.Timeout | null = null;
let pillExpanded = false;
let pillCollapsedBounds: { x: number; y: number; width: number; height: number } | null = null;
let pillExpandDirection: 'down' | 'up' = 'down';
let pillDynamicWidth: number | null = null;
let pillDesiredExpandedH = 210;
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
  if (pillCollapseTimer) {
    clearTimeout(pillCollapseTimer);
    pillCollapseTimer = null;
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
  pillWindow.setBackgroundColor('#00000000');
  pillWindow.setAlwaysOnTop(true, 'screen-saver');
  tracker?.stripWindowFrame(getWin32Hwnd(pillWindow), false);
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
  const targetCollapsedW =
    settings.pill_mode === 'minimal'
      ? baseSize.width
      : pillDynamicWidth !== null
        ? pillDynamicWidth + PILL_PAD * 2
        : baseSize.width;

  if (expanded) {
    if (pillCollapseTimer) {
      clearTimeout(pillCollapseTimer);
      pillCollapseTimer = null;
    }
    if (!pillExpanded && !pillCollapsedBounds) {
      const cur = pillWindow.getBounds();
      pillCollapsedBounds = { x: cur.x, y: cur.y, width: targetCollapsedW, height: baseSize.height };
    }
    const anchor = pillCollapsedBounds ?? pillWindow.getBounds();
    const { workArea } = screen.getDisplayMatching(anchor);
    const expandedInnerW = Math.max(296, targetCollapsedW - PILL_PAD * 2);
    const expandedInnerH = Math.max(128, Math.min(410, Math.round(pillDesiredExpandedH)));
    const expandedW = expandedInnerW + PILL_PAD * 2;
    const expandedH = expandedInnerH + PILL_PAD * 2;

    const fitsBelow = anchor.y + expandedH <= workArea.y + workArea.height - 4;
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
  if (wasExpanded) {
    emitPillState();
    if (pillCollapseTimer) clearTimeout(pillCollapseTimer);
    pillCollapseTimer = setTimeout(() => {
      pillCollapseTimer = null;
      if (!pillExpanded && pillWindow && !pillWindow.isDestroyed()) {
        setPillBoundsIfChanged({ x: clamped.x, y: clamped.y, width: targetCollapsedW, height: baseSize.height });
        pillCollapsedBounds = null;
      }
    }, 300);
  } else if (!pillCollapseTimer) {
    setPillBoundsIfChanged({ x: clamped.x, y: clamped.y, width: targetCollapsedW, height: baseSize.height });
    pillCollapsedBounds = null;
  }
}

function startPillHoverLoop(): void {
  stopPillHoverLoop();
  pillHoverLoopTimer = setInterval(() => {
    if (!pillWindow || pillWindow.isDestroyed() || !pillWindow.isVisible()) return;
    if (Date.now() - pillLastDragTs < 360) {
      pillInsideTicks = 0;
      pillOutsideTicks = 0;
      return;
    }

    const pt = screen.getCursorScreenPoint();
    const b = pillWindow.getBounds();

    if (!pillExpanded) {
      // Hit-test the actual capsule inside the transparent shadow gutter
      const inset = PILL_PAD - 2;
      const inside =
        pt.x >= b.x + inset &&
        pt.x <= b.x + b.width - inset &&
        pt.y >= b.y + inset &&
        pt.y <= b.y + b.height - inset;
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

    // Expanded: stay open while typing in input or while cursor is inside expanded card
    if (pillInputFocused) {
      pillOutsideTicks = 0;
      return;
    }
    const insideExpanded =
      pt.x >= b.x &&
      pt.x <= b.x + b.width &&
      pt.y >= b.y &&
      pt.y <= b.y + b.height;

    if (insideExpanded) {
      pillOutsideTicks = 0;
    } else {
      pillOutsideTicks += 1;
      if (pillOutsideTicks >= 3) {
        pillOutsideTicks = 0;
        setPillExpandedState(false);
      }
    }
  }, 75);
}

function createOverlayWindow(route: '/blocker' | '/break'): BrowserWindow {
  const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    title: route === '/blocker' ? 'Flowline — Blocker' : 'Flowline — Break',
    frame: false,
    transparent: false,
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
    backgroundMaterial: 'acrylic',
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
  tracker?.registerGlassWindow(hwnd, { rounded: false, backdrop: 3, dark: getCurrentResolvedTheme() === 'dark' });
  win.on('closed', () => tracker?.unregisterGlassWindow(hwnd));
  win.loadURL(getRendererUrl(route));
  return win;
}

function showQuickCaptureWindow(): void {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const width = 564;
  const height = 202;
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = Math.round(workArea.y + Math.min(180, Math.max(48, workArea.height * 0.16)));

  if (!captureWindow || captureWindow.isDestroyed()) {
    captureWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      title: 'Flowline — Quick Capture',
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
    captureWindow.setMenu(null);
    captureWindow.setMenuBarVisibility(false);
    captureWindow.setAlwaysOnTop(true, 'screen-saver');
    captureWindow.on('page-title-updated', (e) => e.preventDefault());
    const hwnd = getWin32Hwnd(captureWindow);
    tracker?.registerFramelessWindow(hwnd, false);
    captureWindow.on('blur', () => {
      if (captureWindow && !captureWindow.isDestroyed()) {
        captureWindow.hide();
        captureIdleTimer = clearIdleTimer(captureIdleTimer);
        captureIdleTimer = setTimeout(() => {
          captureIdleTimer = null;
          if (captureWindow && !captureWindow.isDestroyed() && !captureWindow.isVisible()) {
            captureWindow.destroy();
            captureWindow = null;
          }
        }, OVERLAY_IDLE_DESTROY_MS);
      }
    });
    captureWindow.on('closed', () => {
      captureIdleTimer = clearIdleTimer(captureIdleTimer);
      tracker?.unregisterOwnWindow(hwnd);
      captureWindow = null;
    });
    captureWindow.loadURL(getRendererUrl('/capture'));
    captureWindow.once('ready-to-show', () => {
      captureWindow?.setBounds({ x, y, width, height });
      captureWindow?.show();
      captureWindow?.focus();
    });
    return;
  }

  captureIdleTimer = clearIdleTimer(captureIdleTimer);
  captureWindow.setBounds({ x, y, width, height });
  captureWindow.show();
  captureWindow.focus();
  captureWindow.webContents.send('flowline:navigate', 'capture-reset');
}

function registerQuickCaptureShortcut(shortcut: string): void {
  const clean = (shortcut || '').trim() || 'Alt+Shift+N';
  if (registeredShortcut === clean) return;
  if (registeredShortcut) {
    try {
      globalShortcut.unregister(registeredShortcut);
    } catch {
      // Ignore unregister failure
    }
    registeredShortcut = null;
  }
  try {
    const ok = globalShortcut.register(clean, () => showQuickCaptureWindow());
    if (ok) registeredShortcut = clean;
  } catch {
    // Invalid accelerator string — leave unregistered
  }
}

function broadcast(channel: string, payload: unknown): void {
  const visibleOnly = channel === 'flowline:live-state';
  for (const w of [mainWindow, pillWindow, blockerWindow, breakWindow, captureWindow]) {
    if (w && !w.isDestroyed() && (!visibleOnly || w.isVisible())) {
      w.webContents.send(channel, payload);
    }
  }
}

function sendToMainWhenReady(channel: string, ...args: unknown[]): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.webContents.isLoading()) {
    mainWindow.webContents.once('did-finish-load', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, ...args);
      }
    });
  } else {
    mainWindow.webContents.send(channel, ...args);
  }
}

function openView(view: string): void {
  showDashboard();
  sendToMainWhenReady('flowline:navigate', view);
}

function buildContextMenu(): Menu {
  const settings = db.getSettings();
  const active = tracker?.getLiveState().active_session;
  return Menu.buildFromTemplate([
    { label: 'Open Flowline', click: () => showDashboard() },
    { label: `Quick Capture (${settings.quick_capture_shortcut || 'Alt+Shift+N'})`, click: () => showQuickCaptureWindow() },
    {
      label: 'End-of-Day Wrap-Up',
      click: () => {
        showDashboard();
        sendToMainWhenReady('flowline:open-wrapup');
      },
    },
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
      checked: settings.day_off_date === todayKey(),
      click: () => {
        const today = todayKey();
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
      submenu: (['timer', 'work', 'minimal'] as PillMode[]).map((m) => ({
        label: m === 'timer' ? 'Focus Timer' : m === 'work' ? 'Work Progress' : 'Minimal Dot',
        type: 'radio' as const,
        checked: settings.pill_mode === m,
        click: () => setPillMode(m),
      })),
    },
    {
      label: 'Theme',
      submenu: (['dark', 'light', 'system'] as ThemeMode[]).map((t) => ({
        label: t === 'dark' ? 'Dark Glass' : t === 'light' ? 'Light Glass' : 'System',
        type: 'radio' as const,
        checked: settings.theme === t,
        click: () => {
          db.updateSettings({ theme: t });
          applyTheme(t);
        },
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
  if (!db || !tracker) return;
  mainIdleTimer = clearIdleTimer(mainIdleTimer);
  tracker?.flushPendingWrites(true);
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    return;
  }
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
  if (!visible) {
    stopPillHoverLoop();
    pillExpanded = false;
    pillInputFocused = false;
    pillCollapsedBounds = null;
    if (pillWindow && !pillWindow.isDestroyed()) {
      pillWindow.destroy();
    }
    pillWindow = null;
    return;
  }
  if (!pillWindow || pillWindow.isDestroyed()) {
    pillWindow = createPillWindow();
    return;
  }
  pillWindow.showInactive();
  pillWindow.webContents.send('flowline:live-state', tracker.getLiveState());
  startPillHoverLoop();
}

function applyStartWithWindows(enabled: boolean): void {
  if (IS_PACKAGED) {
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--hidden'] });
    return;
  }
  const vbsPath = path.join(APP_ROOT, 'launch-flowline.vbs');
  const electronExe = path.join(APP_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  const vbsContent = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.CurrentDirectory = "${APP_ROOT}"`,
    `WshShell.Run """${electronExe}"" ""${APP_ROOT}"" --hidden", 0, False`,
  ].join('\r\n');
  try {
    fs.writeFileSync(vbsPath, vbsContent, 'utf8');
  } catch {
    // Continue registering even if read-only
  }
  if (fs.existsSync(vbsPath)) {
    app.setLoginItemSettings({ openAtLogin: enabled, path: 'wscript.exe', args: [vbsPath] });
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled });
  }
}

function registerIpc(): void {
  ipcMain.handle('flowline:get-live-state', () => tracker.getLiveState());
  ipcMain.handle('flowline:get-day-summary', (_e, day: string) => {
    tracker.flushPendingWrites(true);
    return db.getDaySummary(day || todayKey());
  });
  ipcMain.handle('flowline:get-day-timeline', (_e, day: string) => {
    tracker.flushPendingWrites(true);
    const key = day || todayKey();
    return { events: db.getDayEvents(key), sessions: db.getDaySessions(key) };
  });
  ipcMain.handle('flowline:get-report', (_e, range: ReportRange, anchorDay: string) => {
    tracker.flushPendingWrites(true);
    return db.getReport(range, anchorDay || todayKey());
  });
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
    if (typeof patch.quick_capture_shortcut === 'string') registerQuickCaptureShortcut(patch.quick_capture_shortcut);
    if (patch.theme) {
      applyTheme(next.theme);
    } else {
      updateTrayMenu();
      tracker.emitLiveState();
    }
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
    const nextW = Math.max(248, Math.min(396, Math.round(metrics.width)));
    const nextH = Math.max(128, Math.min(410, Math.round(metrics.expandedHeight)));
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
    const report = db.getReport(range, anchorDay || todayKey());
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
  ipcMain.handle('flowline:get-ai-summary', (_e, day: string) => db.getAiSummary(day || todayKey()));
  ipcMain.handle('flowline:generate-ai-summary', (_e, day: string) => generateDailySummary(db, day || todayKey()));
  ipcMain.handle('flowline:get-ai-messages', () => db.getAiMessages(60));
  ipcMain.handle('flowline:send-ai-chat', (_e, message: string, anchorDay: string) =>
    sendAiChat(db, message, anchorDay || todayKey()),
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
    db.getDayCalendarEvents(day || todayKey()),
  );
  ipcMain.handle('flowline:get-priorities', (_e, day: string) => db.getDayPriorities(day || todayKey()));
  ipcMain.handle('flowline:get-carryover-priorities', (_e, day: string) =>
    db.getCarryOverPriorities(day || todayKey()),
  );
  ipcMain.handle('flowline:save-morning-plan', (_e, day: string, titles: string[]) => {
    const list = db.saveMorningPlan(day || todayKey(), titles);
    tracker.emitLiveState();
    return list;
  });
  ipcMain.handle('flowline:dismiss-morning-plan', (_e, day: string) => {
    db.updateSettings({ morning_plan_dismissed_day: day || todayKey() });
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:add-priority', (_e, day: string, title: string) => {
    const item = db.addDayPriority(day || todayKey(), title);
    tracker.emitLiveState();
    return item;
  });
  ipcMain.handle('flowline:set-active-priority', (_e, day: string, id: number) => {
    const list = db.setActivePriority(day || todayKey(), id);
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
    const p = db.sendNoteToMission(noteId, day || todayKey());
    tracker.emitLiveState();
    return p;
  });
  ipcMain.handle('flowline:toggle-day-off', (_e, day?: string) => {
    const targetDay = day || todayKey();
    const current = db.getSettings().day_off_date;
    const isOff = current !== targetDay;
    db.updateSettings({ day_off_date: isOff ? targetDay : null });
    tracker.emitLiveState();
    updateTrayMenu();
    return isOff;
  });
  ipcMain.handle('flowline:get-projects', () => db.getProjects());
  ipcMain.handle('flowline:upsert-project', (_e, input: UpsertProjectInput) => {
    const proj = db.upsertProject(input);
    tracker.emitLiveState();
    return proj;
  });
  ipcMain.handle('flowline:delete-project', (_e, id: number) => {
    db.deleteProject(id);
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:get-wrap-up', (_e, day: string) => db.getWrapUp(day || todayKey()));
  ipcMain.handle(
    'flowline:complete-wrap-up',
    (_e, input: { day: string; tomorrow_titles: string[]; ai_suggestion?: string | null }) => {
      const day = input.day || todayKey();
      const summary = db.getDaySummary(day);
      const tomorrow = shiftDayKey(day, 1);
      const titles = input.tomorrow_titles.map((t) => t.trim()).filter(Boolean).slice(0, 3);
      if (titles.length > 0) {
        db.saveMorningPlan(tomorrow, titles);
      }
      const topLeak = summary.top_wasters[0];
      const record = db.saveWrapUp({
        day,
        focus_score: summary.metrics.focus_score,
        priorities_done: summary.priorities.filter((p) => p.is_done === 1).length,
        priorities_total: summary.priorities.length,
        biggest_leak: topLeak ? `${topLeak.domain || topLeak.app_name}` : null,
        ai_suggestion: input.ai_suggestion ?? null,
        tomorrow_planned: titles.length,
        completed_at: Date.now(),
      });
      db.updateSettings({ eod_wrapup_dismissed_day: day });
      tracker.emitLiveState();
      return record;
    },
  );
  ipcMain.handle('flowline:dismiss-wrap-up', (_e, day: string) => {
    db.updateSettings({ eod_wrapup_dismissed_day: day || todayKey() });
    tracker.emitLiveState();
  });
  ipcMain.handle('flowline:generate-wrap-up-suggestion', (_e, day: string) =>
    generateWrapUpSuggestion(db, day || todayKey()),
  );
  ipcMain.handle('flowline:submit-quick-capture', (_e, dest: 'goal' | 'note', text: string) => {
    const clean = (text || '').trim();
    if (!clean) return { ok: false, error: 'Enter something to capture.' };
    if (dest === 'goal') {
      db.addDayPriority(todayKey(), clean);
    } else {
      db.appendQuickCaptureNote(clean);
    }
    tracker.emitLiveState();
    return { ok: true };
  });
  ipcMain.handle('flowline:close-quick-capture', () => {
    if (captureWindow && !captureWindow.isDestroyed()) {
      captureWindow.hide();
      captureIdleTimer = clearIdleTimer(captureIdleTimer);
      captureIdleTimer = setTimeout(() => {
        captureIdleTimer = null;
        if (captureWindow && !captureWindow.isDestroyed() && !captureWindow.isVisible()) {
          captureWindow.destroy();
          captureWindow = null;
        }
      }, OVERLAY_IDLE_DESTROY_MS);
    }
  });
  ipcMain.handle('flowline:send-test-scorecard', (_e, day?: string) => {
    tracker.flushPendingWrites(true);
    return sendDailyIntegrations(db, day || todayKey());
  });
  ipcMain.handle('flowline:get-data-info', () => ({
    db_path: DB_PATH,
    data_dir: DATA_DIR,
    is_packaged: IS_PACKAGED,
  }));
  ipcMain.handle('flowline:open-data-folder', () => {
    void shell.openPath(DATA_DIR);
  });
  ipcMain.handle('flowline:window-minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
  ipcMain.handle('flowline:window-toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('flowline:window-close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });
  ipcMain.handle('flowline:get-window-maximized', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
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
      hasVisibleUi,
      onLiveState: (state) => {
        broadcast('flowline:live-state', state);
        if (tray) {
          const nextTip = `Flowline · ${state.status} · ${(state.today.work_ms / 3_600_000).toFixed(1)}h today`;
          if (nextTip !== lastTrayTooltip) {
            lastTrayTooltip = nextTip;
            tray.setToolTip(nextTip);
          }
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
            blockerIdleTimer = clearIdleTimer(blockerIdleTimer);
            blockerIdleTimer = setTimeout(() => {
              blockerIdleTimer = null;
              if (blockerWindow && !blockerWindow.isDestroyed() && !blockerWindow.isVisible()) {
                blockerWindow.destroy();
                blockerWindow = null;
              }
            }, OVERLAY_IDLE_DESTROY_MS);
          }
          return;
        }
        blockerIdleTimer = clearIdleTimer(blockerIdleTimer);
        if (!blockerWindow || blockerWindow.isDestroyed()) {
          blockerWindow = createOverlayWindow('/blocker');
          blockerWindow.on('closed', () => {
            blockerIdleTimer = clearIdleTimer(blockerIdleTimer);
            blockerWindow = null;
          });
        } else {
          blockerWindow.setBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds);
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
            breakIdleTimer = clearIdleTimer(breakIdleTimer);
            breakIdleTimer = setTimeout(() => {
              breakIdleTimer = null;
              if (breakWindow && !breakWindow.isDestroyed() && !breakWindow.isVisible()) {
                breakWindow.destroy();
                breakWindow = null;
              }
            }, OVERLAY_IDLE_DESTROY_MS);
          }
          return;
        }
        breakIdleTimer = clearIdleTimer(breakIdleTimer);
        if (!breakWindow || breakWindow.isDestroyed()) {
          breakWindow = createOverlayWindow('/break');
          breakWindow.on('closed', () => {
            breakIdleTimer = clearIdleTimer(breakIdleTimer);
            breakWindow = null;
          });
        } else {
          breakWindow.setBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds);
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

  const initSettings = db.getSettings();
  nativeTheme.themeSource = initSettings.theme;
  nativeTheme.on('updated', () => {
    if (db && db.getSettings().theme === 'system') {
      applyTheme('system');
    }
  });

  if (!START_HIDDEN) {
    mainWindow = createMainWindow();
  }
  if (initSettings.pill_visible) {
    pillWindow = createPillWindow();
  }

  if (initSettings.start_with_windows) applyStartWithWindows(true);
  registerQuickCaptureShortcut(initSettings.quick_capture_shortcut);

  calendar.start();
  tracker.start();
  const isDarkInit = resolveTheme(initSettings.theme) === 'dark';
  if (mainWindow && !mainWindow.isDestroyed()) {
    tracker.registerFramelessWindow(getWin32Hwnd(mainWindow), true);
  }
  if (pillWindow && !pillWindow.isDestroyed()) {
    tracker.registerFramelessWindow(getWin32Hwnd(pillWindow), false);
  }
}).catch((err) => {
  console.error('[Flowline] Fatal startup error:', err);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  isQuitting = true;
  mainIdleTimer = clearIdleTimer(mainIdleTimer);
  captureIdleTimer = clearIdleTimer(captureIdleTimer);
  blockerIdleTimer = clearIdleTimer(blockerIdleTimer);
  breakIdleTimer = clearIdleTimer(breakIdleTimer);
  stopPillHoverLoop();
  calendar?.stop();
  tracker?.stop();
  db?.close();
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});

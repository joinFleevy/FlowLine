import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { nativeTheme, Notification } from 'electron';

import { classifyContextItemWithAi } from './ai-service';
import { countCommsVisitsInWindow, evaluateCommsWindow, isCommsTarget } from './core/comms';
import { matchProject } from './core/projects';
import { buildTargetKey, isDualUseTarget, matchActivityRule } from './core/rules';
import { evaluateWorkSchedule, type WorkScheduleState } from './core/schedule';
import { computeFocusScore } from './core/scorer';
import { cleanWindowTitle } from './core/titles';
import {
  capDeltaMs,
  countSwitchesInWindow,
  evaluateAutoFocus,
  isIgnoredShellApp,
  isInternalFlowlineWindow,
  isMeaningfulContextSwitch,
  localDayKey,
  shiftDayKey,
  type RollingSample,
} from './core/sessions';
import type { FlowlineDB } from './db';
import { sendDailyIntegrations } from './integrations';
import type {
  ActivityMode,
  AppSettings,
  BlockerPrompt,
  BreakPrompt,
  LiveState,
  Session,
  WatcherEvent,
} from './types';

export interface TrackerCallbacks {
  onLiveState: (state: LiveState) => void;
  onBlockerPrompt: (prompt: BlockerPrompt | null) => void;
  onBreakPrompt: (prompt: BreakPrompt | null) => void;
  onStatusChange: (status: LiveState['status']) => void;
  hasVisibleUi?: () => boolean;
}

export class TrackerService {
  private db: FlowlineDB;
  private rootDir: string;
  private cb: TrackerCallbacks;
  private getActiveMeeting: ((nowTs: number) => { title: string; start_ts: number; end_ts: number } | null) | null = null;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuf = '';
  private stopping = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private restartAttempts = 0;
  private tickTimer: NodeJS.Timeout | null = null;
  private watcherConnected = false;
  private watcherSpawnTs = 0;
  private lastWatcherRxTs = 0;
  private lastRestartTs = 0;

  private lastTickTs = Date.now();
  private lastMetricsTs = 0;
  private lastEvent: WatcherEvent | null = null;
  private lastExternalEvent: WatcherEvent | null = null;
  private lastExternalCatName = 'Browsing';
  private lastExternalCatColor = '#8D9A9E';
  private lastExternalMode: ActivityMode = 'neutral';
  private currentProject: { id: number; name: string; color: string } | null = null;
  private lastForegroundDwellMs = 0;
  private lastSwitchTarget: { app_name: string; domain: string | null; category_slug: string } | null = null;
  private lastFocusHwnd = 0;
  private switchTimestamps: number[] = [];
  private commsVisitTimestamps: number[] = [];
  private lastCommsTargetKey: string | null = null;
  private lastCommsVisitTs = 0;
  private lastCommsRadarAlertTs = 0;
  private rollingSamples: RollingSample[] = [];
  private meetingAccumMs = 0;
  private idleAccumMs = 0;
  private continuousWorkMs = 0;
  private continuousDistractionMs = 0;
  private lastBreakEndedTs = Date.now();
  private currentStatus: LiveState['status'] = 'neutral';
  private glassHwnds = new Map<number, { rounded: boolean; backdrop: number; dark: boolean }>();
  private framelessHwnds = new Map<number, boolean>();
  private ownHwnds = new Set<number>();
  private pendingPriorityMs = new Map<number, number>();
  private pendingSlice: {
    dayKey: string;
    start_ts: number;
    end_ts: number;
    duration_ms: number;
    app_name: string;
    window_title: string;
    url: string | null;
    domain: string | null;
    category_id: number | null;
    mode: ActivityMode;
    is_context_switch: boolean;
    is_incognito: boolean;
    session_id: number | null;
  } | null = null;
  private metricsDirty = false;
  private lastIdleEmitTs = 0;

  private blockedKey: string | null = null;
  private blockedDwellMs = 0;
  private activeBlockerPrompt: BlockerPrompt | null = null;
  private sessionAllowlist = new Set<string>();
  private timedPasses = new Map<string, number>();
  private blockerMutedDay: string | null = null;
  private blockerDisabledForActiveSession = false;

  private contextDwellKey: string | null = null;
  private contextDwellMs = 0;
  private aiClassifyingKeys = new Set<string>();
  private aiSkippedKeys = new Set<string>();
  private aiCallsDay = '';
  private aiCallsToday = 0;

  private activeBreakPrompt: BreakPrompt | null = null;

  private lastBreakNudgeTs = 0;
  private lastDistractionNudgeTs = 0;
  private lastSwitchAlertTs = 0;
  private targetAlertDay: string | null = null;
  private overworkAlertDay: string | null = null;
  private windDownAlertDay: string | null = null;
  private integrationsAttemptDay: string | null = null;

  private currentCatName = 'Browsing';
  private currentCatColor = '#8D9A9E';
  private currentMode: ActivityMode = 'neutral';

  constructor(
    db: FlowlineDB,
    rootDir: string,
    cb: TrackerCallbacks,
    getActiveMeeting?: (nowTs: number) => { title: string; start_ts: number; end_ts: number } | null,
  ) {
    this.db = db;
    this.rootDir = rootDir;
    this.cb = cb;
    this.getActiveMeeting = getActiveMeeting ?? null;
  }

  public start(): void {
    this.stopping = false;
    this.lastTickTs = Date.now();
    this.lastBreakEndedTs = Date.now();
    this.db.closeStaleActiveSessions(Date.now());
    this.spawnWatcher();
    this.tickTimer = setInterval(() => this.onTick(), 1000);
    this.emitLiveState();
  }

  public stop(): void {
    this.stopping = true;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const active = this.db.getActiveSession();
    if (active) this.finalizeSession(active, Date.now(), 'completed');
    this.flushPendingWrites(true);
    this.killWatcherProcess();
  }

  private killWatcherProcess(): void {
    if (!this.proc) return;
    const pid = this.proc.pid;
    const oldProc = this.proc;
    this.proc = null;
    try {
      if (process.platform === 'win32' && pid) {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
      } else {
        oldProc.kill();
      }
    } catch {
      // Process already exited
    }
  }

  private resolveWatcherCommand(): { exe: string; args: string[] } {
    const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
    const candidates = [
      resPath ? path.join(resPath, 'watcher', 'flowline-watcher.exe') : '',
      path.join(this.rootDir, 'watcher', 'flowline-watcher.exe'),
    ].filter(Boolean);
    for (const exe of candidates) {
      if (fs.existsSync(exe)) {
        return { exe, args: ['--idle-sec', '3600', '--poll-ms', '1000'] };
      }
    }
    const venvPython = path.join(this.rootDir, 'watcher', '.venv', 'Scripts', 'python.exe');
    const py = fs.existsSync(venvPython) ? venvPython : 'python';
    const script = path.join(this.rootDir, 'watcher', 'tracker.py');
    return { exe: py, args: [script, '--idle-sec', '3600', '--poll-ms', '1000'] };
  }

  private spawnWatcher(): void {
    if (this.stopping) return;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const { exe, args } = this.resolveWatcherCommand();

    // Electron owns the live idle threshold so Settings updates apply instantly without restart
    const child = spawn(exe, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = child;
    this.stdoutBuf = '';
    this.watcherConnected = false;
    this.watcherSpawnTs = Date.now();
    this.lastWatcherRxTs = 0;
    this.lastRestartTs = Date.now();
    for (const [hwnd, opts] of this.glassHwnds.entries()) {
      this.sendCommand({ cmd: 'style_glass', hwnd, rounded: opts.rounded, backdrop: opts.backdrop, dark: opts.dark });
    }
    for (const [hwnd, keepResizable] of this.framelessHwnds.entries()) {
      this.sendCommand({ cmd: 'strip_frame', hwnd, keep_resizable: keepResizable });
    }

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (this.proc !== child) return;
      this.stdoutBuf += chunk;
      const lines = this.stdoutBuf.split(/\r?\n/);
      this.stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          this.handleWatcherEvent(JSON.parse(trimmed) as WatcherEvent);
        } catch {
          // Ignore malformed stdout line
        }
      }
    });

    child.on('exit', () => {
      if (this.proc !== child) return;
      this.watcherConnected = false;
      this.proc = null;
      if (this.stopping) return;
      this.scheduleWatcherRestart();
    });

    child.on('error', () => {
      if (this.proc !== child) return;
      this.watcherConnected = false;
    });
  }

  private scheduleWatcherRestart(): void {
    if (this.stopping || this.restartTimer) return;
    const delay = Math.min(30_000, 1500 * Math.pow(2, this.restartAttempts));
    this.restartAttempts += 1;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.spawnWatcher();
    }, delay);
  }

  public registerOwnWindow(hwnd: number): void {
    if (!hwnd) return;
    this.ownHwnds.add(hwnd);
  }

  public unregisterOwnWindow(hwnd: number): void {
    this.ownHwnds.delete(hwnd);
    this.framelessHwnds.delete(hwnd);
  }

  public registerFramelessWindow(hwnd: number, keepResizable = false): void {
    if (!hwnd) return;
    this.ownHwnds.add(hwnd);
    this.framelessHwnds.set(hwnd, keepResizable);
    this.sendCommand({ cmd: 'strip_frame', hwnd, keep_resizable: keepResizable });
  }

  public stripWindowFrame(hwnd: number, keepResizable = false): void {
    if (!hwnd) return;
    this.sendCommand({ cmd: 'strip_frame', hwnd, keep_resizable: keepResizable });
  }

  public registerGlassWindow(hwnd: number, opts: { rounded?: boolean; backdrop?: number; dark?: boolean } = {}): void {
    if (!hwnd) return;
    const cfg = { rounded: opts.rounded !== false, backdrop: opts.backdrop ?? 3, dark: opts.dark !== false };
    this.ownHwnds.add(hwnd);
    this.glassHwnds.set(hwnd, cfg);
    this.sendCommand({ cmd: 'style_glass', hwnd, rounded: cfg.rounded, backdrop: cfg.backdrop, dark: cfg.dark });
  }

  public setGlassTheme(dark: boolean): void {
    for (const [hwnd, cfg] of this.glassHwnds.entries()) {
      cfg.dark = dark;
      this.sendCommand({ cmd: 'style_glass', hwnd, rounded: cfg.rounded, backdrop: cfg.backdrop, dark });
    }
  }

  public unregisterGlassWindow(hwnd: number): void {
    this.glassHwnds.delete(hwnd);
    this.ownHwnds.delete(hwnd);
  }

  public sendCommand(cmd: {
    cmd: 'minimize' | 'focus' | 'style_glass' | 'strip_frame';
    hwnd: number;
    rounded?: boolean;
    backdrop?: number;
    dark?: boolean;
    keep_resizable?: boolean;
  }): void {
    if (!this.proc || !cmd.hwnd) return;
    try {
      this.proc.stdin.write(`${JSON.stringify(cmd)}\n`);
    } catch {
      // Watcher exited before command flush
    }
  }

  private handleWatcherEvent(ev: WatcherEvent): void {
    const now = Date.now();
    this.lastWatcherRxTs = now;
    if (!this.watcherConnected) {
      this.watcherConnected = true;
    }
    if (this.watcherSpawnTs > 0 && now - this.watcherSpawnTs >= 60_000) {
      this.restartAttempts = 0;
    }
    if (ev.type === 'error' || ev.type === 'pong') return;
    this.lastEvent = ev;
  }

  private evaluateContextSwitch(
    now: number,
    deltaMs: number,
    appName: string,
    domain: string | null,
    categorySlug: string,
    skip: boolean,
  ): boolean {
    if (skip) return false;
    const nextCand = { app_name: appName, domain, category_slug: categorySlug };
    let switched = false;

    if (this.lastSwitchTarget) {
      if (isMeaningfulContextSwitch({ ...this.lastSwitchTarget, dwell_ms: this.lastForegroundDwellMs }, nextCand)) {
        switched = true;
        this.switchTimestamps.push(now);
        const cutoff = now - 600_000;
        this.switchTimestamps = this.switchTimestamps.filter((t) => t >= cutoff);
        this.lastSwitchTarget = nextCand;
        this.lastForegroundDwellMs = 0;
      } else if (
        this.lastSwitchTarget.app_name.toLowerCase() !== appName.toLowerCase() ||
        (this.lastSwitchTarget.domain ?? '') !== (domain ?? '')
      ) {
        this.lastSwitchTarget = nextCand;
        this.lastForegroundDwellMs = 0;
      }
    } else {
      this.lastSwitchTarget = nextCand;
    }

    this.lastForegroundDwellMs += deltaMs;
    return switched;
  }

  private advanceSessionState(
    now: number,
    deltaMs: number,
    appName: string,
    categorySlug: string,
    effectiveMode: ActivityMode,
    isIdle: boolean,
    isContextSwitch: boolean,
    settings: AppSettings,
  ): Session | null {
    if (isIdle) {
      this.idleAccumMs += deltaMs;
      this.meetingAccumMs = 0;
    } else {
      this.idleAccumMs = 0;
      this.meetingAccumMs = categorySlug === 'meetings' ? this.meetingAccumMs + deltaMs : 0;
    }

    const active = this.db.getActiveSession();
    if (!active) {
      const calMeeting = !isIdle ? this.getActiveMeeting?.(now) : null;
      if (calMeeting) {
        return this.db.createSession({
          kind: 'meeting',
          source: 'auto',
          goal: calMeeting.title,
          start_ts: Math.max(now - 60_000, calMeeting.start_ts),
          target_end_ts: calMeeting.end_ts,
          blocker_enabled: false,
        });
      }
      if (this.idleAccumMs >= settings.idle_threshold_sec * 1000 && this.idleAccumMs <= 45 * 60_000) {
        return this.db.createSession({ kind: 'break', source: 'auto', start_ts: now - this.idleAccumMs, blocker_enabled: false });
      }
      if (this.meetingAccumMs >= 120_000) {
        return this.db.createSession({ kind: 'meeting', source: 'auto', goal: appName, start_ts: now - this.meetingAccumMs, blocker_enabled: false });
      }
      const auto = evaluateAutoFocus(this.rollingSamples, now, {
        minRatio: settings.auto_focus_ratio,
        minActiveSec: settings.auto_focus_min_sec,
      });
      if (auto.shouldOpen) {
        return this.db.createSession({
          kind: 'focus',
          source: 'auto',
          goal: 'Auto-detected focus',
          start_ts: Math.max(now - 900_000, now - Math.round(auto.activeSec * 1000)),
          blocker_enabled: true,
        });
      }
      return null;
    }

    const nextDur = Math.max(active.duration_ms + deltaMs, now - active.start_ts);
    const updated = this.db.updateSessionStats(active.id, {
      duration_ms: nextDur,
      context_switches: active.context_switches + (isContextSwitch ? 1 : 0),
      distraction_ms: active.distraction_ms + (effectiveMode === 'distraction' ? deltaMs : 0),
    });
    if (!updated) return null;

    if (updated.source === 'manual' && updated.target_end_ts && now >= updated.target_end_ts) {
      this.finalizeSession(updated, now, 'completed');
      if (updated.kind === 'focus') {
        this.notify('Focus session complete', `${Math.round(nextDur / 60_000)}m session finished. Consider a short break.`, settings);
        this.clearBlockerPrompt();
      } else if (updated.kind === 'break') {
        this.lastBreakEndedTs = now;
        this.continuousWorkMs = 0;
        this.clearBreakPrompt();
        this.notify('Break complete', 'Ready to dive back into deep work.', settings);
      }
      return null;
    }

    if (updated.source === 'auto') {
      if (updated.kind === 'focus') {
        const evalRes = evaluateAutoFocus(this.rollingSamples, now, {
          minRatio: settings.auto_focus_ratio,
          extendRatio: Math.max(0.5, settings.auto_focus_ratio - 0.05),
          minActiveSec: settings.auto_focus_min_sec,
        });
        if (!evalRes.shouldExtend) {
          this.finalizeSession(updated, Math.max(updated.start_ts, now - evalRes.trailingNonFocusMs), 'completed');
          return null;
        }
      } else if (updated.kind === 'meeting' && categorySlug !== 'meetings' && (this.lastForegroundDwellMs >= 120_000 || isIdle)) {
        this.finalizeSession(updated, now, 'completed');
        return null;
      } else if (updated.kind === 'break' && (!isIdle || now - updated.start_ts >= 45 * 60_000)) {
        this.finalizeSession(updated, now, 'completed');
        if (!isIdle) {
          this.lastBreakEndedTs = now;
          this.continuousWorkMs = 0;
        }
        return null;
      }
    }

    return updated;
  }

  private flushPendingPriorityMs(): void {
    if (this.pendingPriorityMs.size === 0) return;
    for (const [id, ms] of this.pendingPriorityMs.entries()) {
      this.db.addPriorityTrackedMs(id, ms);
    }
    this.pendingPriorityMs.clear();
  }

  private flushPendingSlice(): void {
    const slice = this.pendingSlice;
    if (!slice) return;
    this.pendingSlice = null;
    this.db.recordActivitySlice({
      start_ts: slice.start_ts,
      end_ts: slice.end_ts,
      duration_ms: slice.duration_ms,
      app_name: slice.app_name,
      window_title: slice.window_title,
      url: slice.url,
      domain: slice.domain,
      category_id: slice.category_id,
      mode: slice.mode,
      is_context_switch: slice.is_context_switch,
      is_incognito: slice.is_incognito,
      session_id: slice.session_id,
    });
    this.metricsDirty = true;
  }

  public flushPendingWrites(recompute = false): void {
    this.flushPendingSlice();
    this.flushPendingPriorityMs();
    if (recompute && this.metricsDirty) {
      this.db.recomputeDailyMetrics(localDayKey(Date.now(), this.db.getRolloverHour()));
      this.metricsDirty = false;
      this.lastMetricsTs = Date.now();
    }
  }

  private onTick(): void {
    const now = Date.now();
    const deltaMs = capDeltaMs(now - this.lastTickTs);
    this.lastTickTs = now;
    if (deltaMs <= 0) return;

    // Heartbeat watchdog: restart watcher if hung or silent
    if (this.proc && !this.stopping) {
      const silentAfterRx = this.lastWatcherRxTs > 0 && now - this.lastWatcherRxTs > 35_000;
      const silentAfterSpawn = this.lastWatcherRxTs === 0 && this.watcherSpawnTs > 0 && now - this.watcherSpawnTs > 15_000;
      if (silentAfterRx || silentAfterSpawn) {
        this.watcherConnected = false;
        this.lastEvent = null;
        this.killWatcherProcess();
        this.scheduleWatcherRestart();
      }
    }

    const ev = this.lastEvent;
    if (!this.watcherConnected || !ev || !ev.app_name) {
      this.emitLiveState();
      return;
    }

    const settings = this.db.getSettings();
    const schedule = evaluateWorkSchedule(now, settings);
    const todayKey = schedule.dayKey;
    const appName = ev.app_name;
    const domain = ev.domain ?? null;
    const windowTitle = ev.window_title || '';
    const isIncognito = Boolean(ev.is_incognito);
    const isInternal = isInternalFlowlineWindow(appName, windowTitle, {
      pid: ev.pid,
      ownPid: process.pid,
      hwnd: ev.hwnd,
      ownHwnds: this.ownHwnds,
    });
    const isShell = isIgnoredShellApp(appName);
    const isIdle = (ev.idle_ms ?? 0) >= settings.idle_threshold_sec * 1000;

    const cats = this.db.getCategories();
    const matchedRaw = matchActivityRule(
      {
        app_name: appName,
        domain,
        url: isIncognito ? null : ev.url ?? null,
        window_title: windowTitle,
        exe_path: ev.exe_path ?? null,
        is_fullscreen: ev.is_fullscreen,
      },
      this.db.getRules(),
      cats,
      this.db.getContextClassificationMap(),
      { autoDetectGames: settings.auto_detect_games },
    );

    const activeProject =
      !isIdle && !isInternal && !isShell
        ? matchProject(
            {
              app_name: appName,
              domain,
              url: isIncognito ? null : ev.url ?? null,
              window_title: windowTitle,
              exe_path: ev.exe_path ?? null,
            },
            this.db.getProjects(),
          )
        : null;

    let matched = matchedRaw;
    if (matched.matched_by === 'fallback' && activeProject && activeProject.is_work === 1) {
      const codingCat = cats.find((c) => c.slug === 'coding') ?? cats[0];
      if (codingCat) {
        matched = {
          ...matched,
          category_id: codingCat.id,
          category_slug: codingCat.slug,
          category_name: codingCat.name,
          category_color: codingCat.color,
          mode: 'focus',
          block_policy: 'never',
        };
      }
    }

    const effectiveMode: ActivityMode = isIdle ? 'idle' : matched.mode;
    this.currentCatName = isIdle ? 'Idle' : matched.category_name;
    this.currentCatColor = isIdle ? '#64748B' : matched.category_color;
    this.currentMode = effectiveMode;
    this.currentProject = activeProject
      ? { id: activeProject.id, name: activeProject.name, color: activeProject.color }
      : null;

    if (!isIdle && !isInternal && !isShell && !isIncognito) {
      this.maybeTriggerAiClassification(deltaMs, appName, domain, ev.url ?? null, windowTitle, matched.matched_by, settings);
      this.trackCommsVisit(now, appName, domain, schedule, settings);
    }

    if (!isInternal && !isShell) {
      this.lastExternalEvent = ev;
      this.lastExternalCatName = this.currentCatName;
      this.lastExternalCatColor = this.currentCatColor;
      this.lastExternalMode = effectiveMode;
    }

    if (!isIdle && !isInternal && !isShell && matched.mode === 'focus' && ev.hwnd) {
      this.lastFocusHwnd = ev.hwnd;
    }

    const isContextSwitch = this.evaluateContextSwitch(
      now,
      deltaMs,
      appName,
      domain,
      matched.category_slug,
      isIdle || isInternal || isShell,
    );

    if (!isInternal && !isShell) {
      this.rollingSamples.push({ ts: now, deltaMs, mode: effectiveMode, categorySlug: isIdle ? 'idle' : matched.category_slug });
      const sampleCutoff = now - 1_200_000;
      while (this.rollingSamples.length > 0 && this.rollingSamples[0].ts < sampleCutoff) {
        this.rollingSamples.shift();
      }
    }

    const activeSession = this.advanceSessionState(
      now,
      deltaMs,
      appName,
      matched.category_slug,
      effectiveMode,
      isIdle,
      isContextSwitch,
      settings,
    );

    if (!isInternal && !isShell) {
      const nextSlice = {
        dayKey: todayKey,
        start_ts: now - deltaMs,
        end_ts: now,
        duration_ms: deltaMs,
        app_name: appName,
        window_title: isIncognito ? '[Private Window]' : windowTitle,
        url: isIncognito ? null : ev.url ?? null,
        domain: isIncognito ? null : domain,
        category_id: isIdle ? null : matched.category_id,
        mode: effectiveMode,
        is_context_switch: isContextSwitch,
        is_incognito: isIncognito,
        session_id: activeSession?.id ?? null,
      };
      const cur = this.pendingSlice;
      const canBuffer =
        cur &&
        !isContextSwitch &&
        cur.dayKey === nextSlice.dayKey &&
        cur.app_name === nextSlice.app_name &&
        cur.domain === nextSlice.domain &&
        cur.window_title === nextSlice.window_title &&
        cur.category_id === nextSlice.category_id &&
        cur.mode === nextSlice.mode &&
        cur.is_incognito === nextSlice.is_incognito &&
        cur.session_id === nextSlice.session_id &&
        nextSlice.start_ts - cur.end_ts <= 5_000;

      if (canBuffer && cur) {
        cur.end_ts = Math.max(cur.end_ts, nextSlice.end_ts);
        cur.duration_ms += nextSlice.duration_ms;
        if (cur.duration_ms >= 15_000) {
          this.flushPendingSlice();
        }
      } else {
        this.flushPendingSlice();
        this.pendingSlice = nextSlice;
        if (isContextSwitch) {
          this.flushPendingSlice();
        }
      }

      if (!isIdle && (effectiveMode === 'focus' || activeSession?.kind === 'focus')) {
        const activePriority = this.db.getActivePriority(todayKey);
        if (activePriority) {
          this.pendingPriorityMs.set(
            activePriority.id,
            (this.pendingPriorityMs.get(activePriority.id) ?? 0) + deltaMs,
          );
        }
      }
    }

    if (!isIdle && activeSession?.kind !== 'break') {
      this.continuousWorkMs += deltaMs;
    }

    if (!isInternal && !isShell) {
      if (!isIdle && effectiveMode === 'distraction') {
        this.continuousDistractionMs += deltaMs;
      } else {
        this.continuousDistractionMs = 0;
      }
    }

    const nextStatus = this.computeStatus(activeSession, isIdle, matched.category_slug, matched.mode);
    if (nextStatus !== this.currentStatus) {
      this.currentStatus = nextStatus;
      this.cb.onStatusChange(nextStatus);
    }

    this.evaluateBlocker({
      now,
      deltaMs,
      hwnd: ev.hwnd ?? 0,
      appName,
      domain,
      windowTitle,
      skip: isIdle || isInternal || isIgnoredShellApp(appName),
      blockPolicy: matched.block_policy,
      activeSession,
      schedule,
      settings,
    });

    const uiVisible = this.cb.hasVisibleUi ? this.cb.hasVisibleUi() : true;
    const metricsIntervalMs = uiVisible ? 5_000 : 30_000;
    if (now - this.lastMetricsTs >= metricsIntervalMs) {
      this.flushPendingSlice();
      this.flushPendingPriorityMs();
      if (this.metricsDirty) {
        this.db.recomputeDailyMetrics(todayKey);
        this.metricsDirty = false;
      }
      this.lastMetricsTs = now;
    }

    this.evaluateCoachingAlerts(now, todayKey, activeSession, schedule, settings);
    if (uiVisible || now - this.lastIdleEmitTs >= 15_000) {
      this.lastIdleEmitTs = now;
      this.emitLiveState();
    }
  }

  private computeStatus(
    session: Session | null,
    isIdle: boolean,
    categorySlug: string,
    mode: ActivityMode,
  ): LiveState['status'] {
    if (session?.kind === 'break') return 'break';
    if (isIdle) return 'idle';
    if (mode === 'distraction') return 'distracted';
    if (session?.kind === 'meeting' || categorySlug === 'meetings') return 'meeting';
    if (session?.kind === 'focus' || mode === 'focus') return 'focus';
    return 'neutral';
  }

  private maybeTriggerAiClassification(
    deltaMs: number,
    appName: string,
    domain: string | null,
    url: string | null,
    windowTitle: string,
    matchedBy: string,
    settings: AppSettings,
  ): void {
    if (!settings.ai_context_classifier || !settings.openrouter_api_key?.trim()) return;
    if (!isDualUseTarget(appName, domain)) return;
    // Only ask AI when neither manual override, url_path, title_keyword, nor cached AI already decided
    if (matchedBy === 'manual_override' || matchedBy === 'url_path' || matchedBy === 'title_keyword' || matchedBy === 'ai_override') {
      return;
    }

    const cleaned = cleanWindowTitle(windowTitle, appName, domain).trim();
    const genericTitles = new Set(['instagram', 'youtube', 'x', 'twitter', 'reddit', 'facebook', 'linkedin', 'tiktok', 'home', 'new tab']);
    if (!cleaned || cleaned.length < 4 || genericTitles.has(cleaned.toLowerCase())) return;

    const targetKey = buildTargetKey(appName, domain);
    const cacheKey = `${targetKey}|${cleaned.toLowerCase()}`;
    if (this.aiClassifyingKeys.has(cacheKey) || this.aiSkippedKeys.has(cacheKey)) return;

    const today = localDayKey(Date.now(), settings.day_rollover_hour);
    if (this.aiCallsDay !== today) {
      this.aiCallsDay = today;
      this.aiCallsToday = 0;
    }
    if (this.aiCallsToday >= 25) return;

    this.contextDwellMs = this.contextDwellKey === cacheKey ? this.contextDwellMs + deltaMs : deltaMs;
    this.contextDwellKey = cacheKey;
    if (this.contextDwellMs < 6_000) return;

    this.aiCallsToday += 1;
    this.aiClassifyingKeys.add(cacheKey);
    void classifyContextItemWithAi(this.db, { app_name: appName, domain, url, window_title: windowTitle })
      .then((saved) => {
        if (!saved) this.aiSkippedKeys.add(cacheKey);
        this.emitLiveState();
      })
      .catch(() => {
        this.aiSkippedKeys.add(cacheKey);
      })
      .finally(() => {
        this.aiClassifyingKeys.delete(cacheKey);
      });
  }

  private trackCommsVisit(
    now: number,
    appName: string,
    domain: string | null,
    schedule: WorkScheduleState,
    settings: AppSettings,
  ): void {
    const commsCutoff = now - 900_000;
    if (this.commsVisitTimestamps.length > 0 && this.commsVisitTimestamps[0] < commsCutoff) {
      this.commsVisitTimestamps = this.commsVisitTimestamps.filter((t) => t >= commsCutoff);
    }
    if (!isCommsTarget(appName, domain)) {
      this.lastCommsTargetKey = null;
      return;
    }
    const targetKey = buildTargetKey(appName, domain);
    const isNewVisit = this.lastCommsTargetKey !== targetKey && now - this.lastCommsVisitTs >= 20_000;
    this.lastCommsTargetKey = targetKey;
    if (!isNewVisit) return;

    this.lastCommsVisitTs = now;
    this.commsVisitTimestamps.push(now);

    if (
      settings.comms_microcheck_enabled &&
      !settings.silent_mode &&
      !schedule.isDayOff &&
      (schedule.inWorkHours || this.db.getActiveSession()?.kind === 'focus')
    ) {
      const visits = countCommsVisitsInWindow(this.commsVisitTimestamps, now, 900_000);
      if (visits >= Math.max(2, settings.comms_microcheck_threshold) && now - this.lastCommsRadarAlertTs >= 20 * 60_000) {
        this.lastCommsRadarAlertTs = now;
        const label = domain || appName.replace(/\.exe$/i, '');
        this.notify(
          `Checked ${label} ${visits}× in 15m`,
          'Try batching messages into your next break window to protect your focus streak.',
          settings,
        );
      }
    }
  }

  private evaluateBlocker(ctx: {
    now: number;
    deltaMs: number;
    hwnd: number;
    appName: string;
    domain: string | null;
    windowTitle: string;
    skip: boolean;
    blockPolicy: 'never' | 'focus_only' | 'always';
    activeSession: Session | null;
    schedule: WorkScheduleState;
    settings: AppSettings;
  }): void {
    const { now, deltaMs, hwnd, appName, domain, windowTitle, skip, blockPolicy, activeSession, schedule, settings } = ctx;
    if (skip || schedule.isDayOff) {
      this.blockedKey = null;
      this.blockedDwellMs = 0;
      return;
    }

    const focusSessionActive = activeSession?.kind === 'focus' && activeSession.blocker_enabled === 1;
    const guardActive =
      focusSessionActive ||
      ((schedule.autoGuardActive || schedule.windDownGuardActive) && activeSession?.kind !== 'break');
    const isMuted = this.blockerMutedDay === schedule.dayKey || this.blockerDisabledForActiveSession;
    const shouldEnforce =
      !isMuted &&
      (blockPolicy === 'always' || (blockPolicy === 'focus_only' && guardActive));
    const targetKey = buildTargetKey(appName, domain);

    // Clean expired work passes
    for (const [k, exp] of this.timedPasses.entries()) {
      if (exp <= now) this.timedPasses.delete(k);
    }
    const hasWorkPass = (this.timedPasses.get(targetKey) ?? 0) > now;

    // Comms batching: allow messaging apps during scheduled open windows
    const isComms = isCommsTarget(appName, domain);
    const commsWindow = isComms
      ? evaluateCommsWindow(now, {
          enabled: settings.comms_batching_enabled,
          work_start_hour: settings.work_start_hour,
          every_min: settings.comms_window_every_min,
          duration_min: settings.comms_window_duration_min,
        })
      : null;
    const inOpenCommsWindow = Boolean(commsWindow?.active);

    if (!shouldEnforce || this.sessionAllowlist.has(targetKey) || hasWorkPass || inOpenCommsWindow) {
      this.blockedKey = null;
      this.blockedDwellMs = 0;
      return;
    }
    if (this.activeBlockerPrompt) return;

    this.blockedDwellMs = this.blockedKey === targetKey ? this.blockedDwellMs + deltaMs : deltaMs;
    this.blockedKey = targetKey;

    if (this.blockedDwellMs < Math.max(3, settings.blocker_grace_sec) * 1000) return;

    const activePriority = this.db.getActivePriority(schedule.dayKey);
    const prompt: BlockerPrompt = {
      app_name: appName,
      domain,
      window_title: windowTitle,
      hwnd,
      goal: activeSession?.goal ?? activePriority?.title ?? (schedule.inWindDown ? 'Late-night Wind-Down' : 'Guarded work hours'),
      wasted_today_ms: this.db.getWastedTodayForTarget(appName, domain),
      urge_surfing_sec: settings.urge_surfing_enabled ? Math.max(1, settings.urge_surfing_sec) : 0,
      hard_mode: settings.hard_mode_minimize,
      is_dual_use: isDualUseTarget(appName, domain),
      session_id: activeSession?.id ?? null,
      comms_next_window_min: commsWindow && !commsWindow.active ? commsWindow.next_in_min : null,
      reason_banner: schedule.windDownGuardActive ? 'Wind-Down Guard active' : null,
    };
    this.activeBlockerPrompt = prompt;
    this.db.recordBlockerEvent({ ts: now, session_id: prompt.session_id, app_name: appName, domain, action: 'triggered' });

    if (settings.hard_mode_minimize && hwnd) {
      this.sendCommand({ cmd: 'minimize', hwnd });
      this.db.recordBlockerEvent({ ts: now, session_id: prompt.session_id, app_name: appName, domain, action: 'auto_minimized' });
    }
    this.cb.onBlockerPrompt(prompt);
  }

  private evaluateCoachingAlerts(
    now: number,
    todayKey: string,
    activeSession: Session | null,
    schedule: WorkScheduleState,
    settings: AppSettings,
  ): void {
    // Auto-send daily scorecard (Telegram / Webhook) once per logical day when scheduled
    const hasTg = Boolean(settings.telegram_daily_enabled && settings.telegram_bot_token?.trim() && settings.telegram_chat_id?.trim());
    const hasWh = Boolean(settings.webhook_url?.trim());
    if ((hasTg || hasWh) && settings.telegram_last_sent_day !== todayKey && this.integrationsAttemptDay !== todayKey) {
      const localHour = new Date(now).getHours();
      const todayForPush = this.db.getDailyMetrics(todayKey);
      if (localHour >= settings.telegram_daily_hour && todayForPush.work_ms + todayForPush.distraction_ms >= 15 * 60_000) {
        this.integrationsAttemptDay = todayKey;
        this.db.updateSettings({ telegram_last_sent_day: todayKey });
        void sendDailyIntegrations(this.db, todayKey);
      }
    }

    if (settings.silent_mode || activeSession?.kind === 'break' || schedule.isDayOff) return;

    if (schedule.inWindDown && this.windDownAlertDay !== todayKey) {
      this.windDownAlertDay = todayKey;
      this.notify(
        'Wind-Down started',
        'Time to wrap up for the night. Guarding distractions so tomorrow starts sharp.',
        settings,
      );
    }

    if (!schedule.inWorkHours && !activeSession) return;

    const switches5m = countSwitchesInWindow(this.switchTimestamps, now, 300_000);
    if (switches5m >= settings.context_switch_threshold && now - this.lastSwitchAlertTs >= 15 * 60_000) {
      this.lastSwitchAlertTs = now;
      this.notify('Frequent context switching', `${switches5m} switches in 5 minutes. Try locking onto one task or starting Focus.`, settings);
    }

    const breakThresholdMs = Math.max(15, settings.smart_break_min) * 60_000;
    if (this.continuousWorkMs >= breakThresholdMs && now - this.lastBreakNudgeTs >= 20 * 60_000) {
      this.lastBreakNudgeTs = now;
      this.notify(
        'Time for a quick break',
        `${Math.round(this.continuousWorkMs / 60_000)}m straight. Step away for ${settings.break_duration_min}m to reset.`,
        settings,
      );
      if (settings.fullscreen_break) this.startBreak(settings.break_duration_min, true);
    }

    // Passive autopilot-spiral nudge even without a manual Focus Session
    if (this.continuousDistractionMs >= 15 * 60_000 && now - this.lastDistractionNudgeTs >= 20 * 60_000) {
      this.lastDistractionNudgeTs = now;
      const target = this.lastExternalEvent?.domain || this.lastExternalEvent?.app_name || 'distractions';
      const mins = Math.round(this.continuousDistractionMs / 60_000);
      this.notify(
        `Heads up: ${mins}m on ${target}`,
        'Want to jump back into work or start a Focus session?',
        settings,
      );
    }

    const today = this.db.getDailyMetrics(todayKey);
    const targetMs = settings.daily_target_min * 60_000;
    if (targetMs > 0 && today.work_ms >= targetMs && this.targetAlertDay !== todayKey) {
      this.targetAlertDay = todayKey;
      this.notify('Daily target reached', `You hit your ${settings.daily_target_min / 60}h target for today.`, settings);
    }
    if (settings.overwork_alert && targetMs > 0 && today.work_ms >= targetMs + 3_600_000 && this.overworkAlertDay !== todayKey) {
      this.overworkAlertDay = todayKey;
      this.notify('Overwork heads-up', 'Over an hour past your daily target. Consider wrapping up.', settings);
    }
  }

  private notify(title: string, body: string, settings: AppSettings): void {
    if (settings.silent_mode || !Notification.isSupported()) return;
    new Notification({ title, body, silent: false }).show();
  }

  private finalizeSession(session: Session, endTs: number, status: 'completed' | 'cancelled'): void {
    const durationMs = Math.max(0, endTs - session.start_ts);
    const workMs = Math.max(0, durationMs - session.distraction_ms);
    const focusScore =
      session.kind === 'focus'
        ? computeFocusScore({
            focusMs: workMs,
            workMs: Math.max(workMs, 1),
            distractionMs: session.distraction_ms,
            activeMs: Math.max(durationMs, 1),
            contextSwitches: session.context_switches,
            avgFocusStreakMin: durationMs / 60_000,
          })
        : null;
    this.db.updateSessionStats(session.id, { end_ts: endTs, duration_ms: durationMs, focus_score: focusScore, status });
  }

  public startFocus(opts: { durationMin: number; goal?: string; blockerEnabled?: boolean }): Session {
    const now = Date.now();
    const existing = this.db.getActiveSession();
    if (existing) this.finalizeSession(existing, now, 'completed');
    this.sessionAllowlist.clear();
    this.blockerDisabledForActiveSession = false;
    this.clearBlockerPrompt();
    this.clearBreakPrompt();

    const session = this.db.createSession({
      kind: 'focus',
      source: 'manual',
      goal: opts.goal?.trim() || 'Deep Focus',
      start_ts: now,
      target_end_ts: now + Math.max(1, opts.durationMin) * 60_000,
      blocker_enabled: opts.blockerEnabled !== false,
    });
    this.db.recomputeDailyMetrics(localDayKey(now, this.db.getRolloverHour()));
    this.emitLiveState();
    return session;
  }

  public startBreak(durationMin?: number, fullscreen = false): Session {
    const now = Date.now();
    const settings = this.db.getSettings();
    const dur = Math.max(1, durationMin ?? settings.break_duration_min);
    const existing = this.db.getActiveSession();
    if (existing) this.finalizeSession(existing, now, 'completed');
    this.clearBlockerPrompt();

    const session = this.db.createSession({
      kind: 'break',
      source: 'manual',
      goal: 'Break',
      start_ts: now,
      target_end_ts: now + dur * 60_000,
      blocker_enabled: false,
    });
    if (fullscreen || settings.fullscreen_break) {
      this.activeBreakPrompt = { duration_min: dur, started_ts: now, continuous_work_min: Math.round(this.continuousWorkMs / 60_000) };
      this.cb.onBreakPrompt(this.activeBreakPrompt);
    }
    this.continuousWorkMs = 0;
    this.emitLiveState();
    return session;
  }

  public endActiveSession(): void {
    const now = Date.now();
    const active = this.db.getActiveSession();
    if (active) {
      this.finalizeSession(active, now, 'completed');
      if (active.kind === 'break') {
        this.lastBreakEndedTs = now;
        this.continuousWorkMs = 0;
      }
    }
    this.clearBlockerPrompt();
    this.clearBreakPrompt();
    this.sessionAllowlist.clear();
    this.blockerDisabledForActiveSession = false;
    this.db.recomputeDailyMetrics(localDayKey(now, this.db.getRolloverHour()));
    this.emitLiveState();
  }

  public getBlockerPrompt(): BlockerPrompt | null {
    return this.activeBlockerPrompt;
  }

  public getBreakPrompt(): BreakPrompt | null {
    return this.activeBreakPrompt;
  }

  public respondBlocker(
    choice: 'back_to_work' | 'allowlist' | 'work_pass_5' | 'work_pass_10' | 'end_session' | 'disable_blocker',
    waitedSec: number,
  ): void {
    const prompt = this.activeBlockerPrompt;
    const now = Date.now();
    const todayKey = localDayKey(now, this.db.getRolloverHour());
    if (prompt) {
      const key = buildTargetKey(prompt.app_name, prompt.domain);
      const actionMap = {
        back_to_work: 'back_to_work',
        allowlist: 'allowlisted',
        work_pass_5: 'work_pass',
        work_pass_10: 'work_pass',
        end_session: 'session_ended',
        disable_blocker: 'blocker_disabled',
      } as const;
      this.db.recordBlockerEvent({
        ts: now,
        session_id: prompt.session_id,
        app_name: prompt.app_name,
        domain: prompt.domain,
        action: actionMap[choice],
        waited_urge_sec: waitedSec,
      });

      if (choice === 'back_to_work' && this.lastFocusHwnd) {
        this.sendCommand({ cmd: 'focus', hwnd: this.lastFocusHwnd });
      } else if (choice === 'allowlist') {
        this.sessionAllowlist.add(key);
      } else if (choice === 'work_pass_5') {
        this.timedPasses.set(key, now + 5 * 60_000);
      } else if (choice === 'work_pass_10') {
        this.timedPasses.set(key, now + 10 * 60_000);
      } else if (choice === 'end_session') {
        this.endActiveSession();
      } else if (choice === 'disable_blocker') {
        if (prompt.session_id) this.blockerDisabledForActiveSession = true;
        else this.blockerMutedDay = todayKey;
      }
    }
    this.blockedKey = null;
    this.blockedDwellMs = 0;
    this.clearBlockerPrompt();
    this.emitLiveState();
  }

  public respondBreak(choice: 'extend' | 'skip' | 'done'): void {
    const active = this.db.getActiveSession();
    const now = Date.now();
    if (choice === 'extend' && active?.kind === 'break') {
      this.db.updateSessionStats(active.id, { target_end_ts: (active.target_end_ts ?? now) + 300_000 });
      if (this.activeBreakPrompt) {
        this.activeBreakPrompt = { ...this.activeBreakPrompt, duration_min: this.activeBreakPrompt.duration_min + 5 };
        this.cb.onBreakPrompt(this.activeBreakPrompt);
      }
    } else {
      if (active?.kind === 'break') this.finalizeSession(active, now, 'completed');
      this.lastBreakEndedTs = now;
      this.continuousWorkMs = 0;
      this.clearBreakPrompt();
    }
    this.emitLiveState();
  }

  private clearBlockerPrompt(): void {
    if (this.activeBlockerPrompt === null) return;
    this.activeBlockerPrompt = null;
    this.cb.onBlockerPrompt(null);
  }

  private clearBreakPrompt(): void {
    if (this.activeBreakPrompt === null) return;
    this.activeBreakPrompt = null;
    this.cb.onBreakPrompt(null);
  }

  public getLiveState(): LiveState {
    const now = Date.now();
    const settings = this.db.getSettings();
    const schedule = evaluateWorkSchedule(now, settings);
    const todayKey = schedule.dayKey;
    const today = this.db.getDailyMetrics(todayKey);
    const yMetrics = this.db.getDailyMetrics(shiftDayKey(todayKey, -1));
    const activeSession = this.db.getActiveSession();
    const priorities = this.db.getDayPriorities(todayKey);
    const activePriority = priorities.find((p) => p.is_done === 0 && p.is_active === 1) ?? priorities.find((p) => p.is_done === 0) ?? null;
    const prioritiesWithPending = priorities.map((p) => {
      const pending = this.pendingPriorityMs.get(p.id) ?? 0;
      return pending > 0 ? { ...p, tracked_ms: p.tracked_ms + pending } : p;
    });
    const activePriorityWithPending = activePriority
      ? prioritiesWithPending.find((p) => p.id === activePriority.id) ?? activePriority
      : null;

    const isMuted = this.blockerMutedDay === todayKey || this.blockerDisabledForActiveSession;
    const focusSessionActive = activeSession?.kind === 'focus' && activeSession.blocker_enabled === 1;
    const guardActive =
      !schedule.isDayOff &&
      !isMuted &&
      (focusSessionActive || ((schedule.autoGuardActive || schedule.windDownGuardActive) && activeSession?.kind !== 'break'));

    const morningPlanDue =
      settings.morning_plan_enabled &&
      schedule.inWorkHours &&
      !schedule.isDayOff &&
      settings.morning_plan_dismissed_day !== todayKey &&
      priorities.length === 0;

    const wrapUpDue =
      settings.eod_wrapup_enabled &&
      schedule.afterWorkEnd &&
      !schedule.isDayOff &&
      today.work_ms + today.distraction_ms >= 15 * 60_000 &&
      !this.db.getWrapUp(todayKey) &&
      settings.eod_wrapup_dismissed_day !== todayKey;

    const onboardingDue = !settings.onboarding_completed && !this.db.hasAnyActivity();

    const graceRemaining =
      this.blockedKey && !this.activeBlockerPrompt
        ? Math.max(0, Math.ceil((settings.blocker_grace_sec * 1000 - this.blockedDwellMs) / 1000))
        : 0;

    const displayEvent = this.lastExternalEvent ?? this.lastEvent;
    const useExternal = Boolean(this.lastExternalEvent);

    let activeWorkPass: { target: string; remaining_sec: number } | null = null;
    for (const [k, exp] of this.timedPasses.entries()) {
      if (exp > now) {
        activeWorkPass = { target: k.replace(/^(domain|app):/, ''), remaining_sec: Math.ceil((exp - now) / 1000) };
        break;
      }
    }

    const commsWindow = evaluateCommsWindow(now, {
      enabled: settings.comms_batching_enabled,
      work_start_hour: settings.work_start_hour,
      every_min: settings.comms_window_every_min,
      duration_min: settings.comms_window_duration_min,
    });

    return {
      ts: now,
      current_day: todayKey,
      day_rollover_hour: this.db.getRolloverHour(),
      daily_target_min: settings.daily_target_min,
      status: this.currentStatus,
      current_app: displayEvent?.app_name || 'Waiting',
      current_domain: displayEvent?.domain ?? null,
      current_title: displayEvent?.window_title || 'Listening for foreground activity...',
      current_category_name: useExternal ? this.lastExternalCatName : this.currentCatName,
      current_category_color: useExternal ? this.lastExternalCatColor : this.currentCatColor,
      current_mode: useExternal ? this.lastExternalMode : this.currentMode,
      current_project: this.currentProject,
      active_session: activeSession,
      time_since_break_ms: Math.max(0, now - this.lastBreakEndedTs),
      switches_5m: countSwitchesInWindow(this.switchTimestamps, now, 300_000),
      today,
      yesterday_score: yMetrics.focus_score,
      silent_mode: settings.silent_mode,
      pill_mode: settings.pill_mode,
      theme: settings.theme,
      resolved_theme:
        settings.theme === 'light'
          ? 'light'
          : settings.theme === 'dark'
            ? 'dark'
            : nativeTheme.shouldUseDarkColors
              ? 'dark'
              : 'light',
      blocker_grace_remaining_sec: graceRemaining,
      blocker_disabled_for_session: isMuted,
      watcher_connected: this.watcherConnected,
      in_work_hours: schedule.inWorkHours,
      in_wind_down: schedule.inWindDown,
      guard_active: guardActive,
      is_day_off: schedule.isDayOff,
      active_priority: activePriorityWithPending,
      today_priorities: prioritiesWithPending,
      priorities_done_count: priorities.filter((p) => p.is_done === 1).length,
      priorities_total_count: priorities.length,
      earned_pass_min: priorities.reduce((sum, p) => sum + (p.is_done ? p.earned_pass_min : 0), 0),
      morning_plan_due: morningPlanDue,
      wrap_up_due: wrapUpDue,
      onboarding_due: onboardingDue,
      active_work_pass: activeWorkPass,
      comms_window: commsWindow,
      comms_radar_count_15m: countCommsVisitsInWindow(this.commsVisitTimestamps, now, 900_000),
    };
  }

  public emitLiveState(): void {
    this.cb.onLiveState(this.getLiveState());
  }
}

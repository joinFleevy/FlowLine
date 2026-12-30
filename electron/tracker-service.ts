import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Notification } from 'electron';

import { classifyContextItemWithAi } from './ai-service';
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
  type RollingSample,
} from './core/sessions';
import type { FlowlineDB } from './db';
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

  private lastTickTs = Date.now();
  private lastMetricsTs = 0;
  private lastEvent: WatcherEvent | null = null;
  private lastExternalEvent: WatcherEvent | null = null;
  private lastExternalCatName = 'Browsing';
  private lastExternalCatColor = '#8D9A9E';
  private lastExternalMode: ActivityMode = 'neutral';
  private lastForegroundDwellMs = 0;
  private lastSwitchTarget: { app_name: string; domain: string | null; category_slug: string } | null = null;
  private lastFocusHwnd = 0;
  private switchTimestamps: number[] = [];
  private rollingSamples: RollingSample[] = [];
  private meetingAccumMs = 0;
  private idleAccumMs = 0;
  private continuousWorkMs = 0;
  private continuousDistractionMs = 0;
  private lastBreakEndedTs = Date.now();
  private currentStatus: LiveState['status'] = 'neutral';
  private framelessHwnds = new Set<number>();
  private pendingPriorityMs = new Map<number, number>();

  private blockedKey: string | null = null;
  private blockedDwellMs = 0;
  private activeBlockerPrompt: BlockerPrompt | null = null;
  private sessionAllowlist = new Set<string>();
  private timedPasses = new Map<string, number>();
  private blockerDisabledForSession = false;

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
    this.flushPendingPriorityMs();
    this.db.recomputeDailyMetrics(localDayKey(Date.now()));
    if (!this.proc) return;
    const pid = this.proc.pid;
    try {
      if (process.platform === 'win32' && pid) {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
      } else {
        this.proc.kill();
      }
    } catch {
      // Process already exited
    }
    this.proc = null;
  }

  private getPythonExecutable(): string {
    const venvPython = path.join(this.rootDir, 'watcher', '.venv', 'Scripts', 'python.exe');
    return fs.existsSync(venvPython) ? venvPython : 'python';
  }

  private spawnWatcher(): void {
    if (this.stopping) return;
    const py = this.getPythonExecutable();
    const script = path.join(this.rootDir, 'watcher', 'tracker.py');

    // Electron owns the live idle threshold so Settings updates apply instantly without restart
    const child = spawn(py, [script, '--idle-sec', '3600', '--poll-ms', '1000'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = child;
    this.watcherConnected = true;
    this.restartAttempts = 0;
    for (const hwnd of this.framelessHwnds) {
      this.sendCommand({ cmd: 'strip_frame', hwnd });
    }

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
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
      this.watcherConnected = false;
      this.proc = null;
      if (this.stopping) return;
      const delay = Math.min(30_000, 1500 * Math.pow(2, this.restartAttempts));
      this.restartAttempts += 1;
      this.restartTimer = setTimeout(() => this.spawnWatcher(), delay);
    });

    child.on('error', () => {
      this.watcherConnected = false;
    });
  }

  public registerFramelessWindow(hwnd: number): void {
    if (!hwnd) return;
    this.framelessHwnds.add(hwnd);
    this.sendCommand({ cmd: 'strip_frame', hwnd });
  }

  public unregisterFramelessWindow(hwnd: number): void {
    this.framelessHwnds.delete(hwnd);
  }

  public sendCommand(cmd: { cmd: 'minimize' | 'focus' | 'strip_frame'; hwnd: number }): void {
    if (!this.proc || !cmd.hwnd) return;
    try {
      this.proc.stdin.write(`${JSON.stringify(cmd)}\n`);
    } catch {
      // Watcher exited before command flush
    }
  }

  private handleWatcherEvent(ev: WatcherEvent): void {
    if (ev.type === 'error' || ev.type === 'pong') return;
    this.watcherConnected = true;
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

  private onTick(): void {
    const now = Date.now();
    const deltaMs = capDeltaMs(now - this.lastTickTs);
    this.lastTickTs = now;
    if (deltaMs <= 0) return;

    const ev = this.lastEvent;
    if (!ev || !ev.app_name) {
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
    const isInternal = isInternalFlowlineWindow(appName, windowTitle);
    const isShell = isIgnoredShellApp(appName);
    const isIdle = (ev.idle_ms ?? 0) >= settings.idle_threshold_sec * 1000;

    const matched = matchActivityRule(
      { app_name: appName, domain, url: isIncognito ? null : ev.url ?? null, window_title: windowTitle },
      this.db.getRules(),
      this.db.getCategories(),
      this.db.getContextClassificationMap(),
    );
    const effectiveMode: ActivityMode = isIdle ? 'idle' : matched.mode;
    this.currentCatName = isIdle ? 'Idle' : matched.category_name;
    this.currentCatColor = isIdle ? '#64748B' : matched.category_color;
    this.currentMode = effectiveMode;

    if (!isIdle && !isInternal && !isShell && !isIncognito) {
      this.maybeTriggerAiClassification(deltaMs, appName, domain, ev.url ?? null, windowTitle, matched.matched_by, settings);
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
      this.db.recordActivitySlice({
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
      });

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

    if (now - this.lastMetricsTs >= 3_000) {
      this.flushPendingPriorityMs();
      this.db.recomputeDailyMetrics(todayKey);
      this.lastMetricsTs = now;
    }

    this.evaluateCoachingAlerts(now, todayKey, activeSession, schedule, settings);
    this.emitLiveState();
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

    const today = localDayKey(Date.now());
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
    const guardActive = focusSessionActive || (schedule.autoGuardActive && activeSession?.kind !== 'break');
    const shouldEnforce =
      !this.blockerDisabledForSession &&
      (blockPolicy === 'always' || (blockPolicy === 'focus_only' && guardActive));
    const targetKey = buildTargetKey(appName, domain);

    // Clean expired work passes
    for (const [k, exp] of this.timedPasses.entries()) {
      if (exp <= now) this.timedPasses.delete(k);
    }
    const hasWorkPass = (this.timedPasses.get(targetKey) ?? 0) > now;

    if (!shouldEnforce || this.sessionAllowlist.has(targetKey) || hasWorkPass) {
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
      goal: activeSession?.goal ?? activePriority?.title ?? 'Guarded work hours',
      wasted_today_ms: this.db.getWastedTodayForTarget(appName, domain),
      urge_surfing_sec: settings.urge_surfing_enabled ? Math.max(1, settings.urge_surfing_sec) : 0,
      hard_mode: settings.hard_mode_minimize,
      is_dual_use: isDualUseTarget(appName, domain),
      session_id: activeSession?.id ?? null,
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
    if (settings.silent_mode || activeSession?.kind === 'break' || schedule.isDayOff) return;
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
    this.blockerDisabledForSession = false;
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
    this.db.recomputeDailyMetrics(localDayKey(now));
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
    this.blockerDisabledForSession = false;
    this.db.recomputeDailyMetrics(localDayKey(now));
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
        this.blockerDisabledForSession = true;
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
    const yMetrics = this.db.getDailyMetrics(localDayKey(now - 86_400_000));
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

    const focusSessionActive = activeSession?.kind === 'focus' && activeSession.blocker_enabled === 1;
    const guardActive =
      !schedule.isDayOff &&
      !this.blockerDisabledForSession &&
      (focusSessionActive || (schedule.autoGuardActive && activeSession?.kind !== 'break'));

    const morningPlanDue =
      settings.morning_plan_enabled &&
      schedule.inWorkHours &&
      !schedule.isDayOff &&
      settings.morning_plan_dismissed_day !== todayKey &&
      priorities.length === 0;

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

    return {
      ts: now,
      status: this.currentStatus,
      current_app: displayEvent?.app_name || 'Waiting',
      current_domain: displayEvent?.domain ?? null,
      current_title: displayEvent?.window_title || 'Listening for foreground activity...',
      current_category_name: useExternal ? this.lastExternalCatName : this.currentCatName,
      current_category_color: useExternal ? this.lastExternalCatColor : this.currentCatColor,
      current_mode: useExternal ? this.lastExternalMode : this.currentMode,
      active_session: activeSession,
      time_since_break_ms: Math.max(0, now - this.lastBreakEndedTs),
      switches_5m: countSwitchesInWindow(this.switchTimestamps, now, 300_000),
      today,
      yesterday_score: yMetrics.focus_score,
      silent_mode: settings.silent_mode,
      pill_mode: settings.pill_mode,
      blocker_grace_remaining_sec: graceRemaining,
      blocker_disabled_for_session: this.blockerDisabledForSession,
      watcher_connected: this.watcherConnected,
      in_work_hours: schedule.inWorkHours,
      guard_active: guardActive,
      is_day_off: schedule.isDayOff,
      active_priority: activePriorityWithPending,
      today_priorities: prioritiesWithPending,
      priorities_done_count: priorities.filter((p) => p.is_done === 1).length,
      priorities_total_count: priorities.length,
      earned_pass_min: priorities.reduce((sum, p) => sum + (p.is_done ? p.earned_pass_min : 0), 0),
      morning_plan_due: morningPlanDue,
      active_work_pass: activeWorkPass,
    };
  }

  public emitLiveState(): void {
    this.cb.onLiveState(this.getLiveState());
  }
}

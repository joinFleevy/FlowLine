import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Home,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Search,
  Settings,
  Shield,
  Sparkles,
  Square,
  Sun,
  Target,
  X,
} from 'lucide-react';
import { CommandPalette } from './CommandPalette';
import { MorningPlanModal } from './MorningPlanModal';
import { OnboardingModal } from './OnboardingModal';
import { WrapUpModal } from './WrapUpModal';
import { HomeView } from '../views/HomeView';
import { TimelineView } from '../views/TimelineView';
import { FocusView } from '../views/FocusView';
import { AssistantView } from '../views/AssistantView';
import { RulesView } from '../views/RulesView';
import { SettingsView } from '../views/SettingsView';
import { formatClockTimer, formatDayLabel, formatShortDate, localDayKey, shiftDayKey } from '../lib/format';
import type { LiveState, PillMode } from '../types/flowline';

const NotesView = lazy(() => import('../views/NotesView').then((m) => ({ default: m.NotesView })));
const ReportsView = lazy(() => import('../views/ReportsView').then((m) => ({ default: m.ReportsView })));

type ViewId = 'home' | 'timeline' | 'focus' | 'notes' | 'reports' | 'assistant' | 'rules' | 'settings';

const PRIMARY_NAV: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Today', icon: Home },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'focus', label: 'Focus', icon: Target },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
];

const REVIEW_NAV: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'assistant', label: 'AI Coach', icon: Sparkles },
];

const SYSTEM_NAV: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'rules', label: 'Apps & Rules', icon: Shield },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const ALL_NAV = [...PRIMARY_NAV, ...REVIEW_NAV, ...SYSTEM_NAV];

function initialViewFromUrl(): ViewId {
  const param = new URLSearchParams(window.location.search).get('view');
  if (param && ALL_NAV.some((n) => n.id === param)) return param as ViewId;
  return 'home';
}

export function AppShell() {
  const [view, setView] = useState<ViewId>(initialViewFromUrl);
  const [selectedDay, setSelectedDay] = useState<string>(() => localDayKey());
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [morningPlanOpen, setMorningPlanOpen] = useState(false);
  const [morningAutoShownDay, setMorningAutoShownDay] = useState<string | null>(null);
  const [wrapUpOpen, setWrapUpOpen] = useState(false);
  const [wrapUpAutoShownDay, setWrapUpAutoShownDay] = useState<string | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [live, setLive] = useState<LiveState | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [maximized, setMaximized] = useState(false);

  const bumpRefresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  useEffect(() => {
    window.flowline.getLiveState().then((s) => {
      setLive(s);
      if (s.current_day) setSelectedDay(s.current_day);
    });
    window.flowline.getWindowMaximized().then(setMaximized);
    const unsubLive = window.flowline.onLiveState((s) => setLive(s));
    const unsubNav = window.flowline.onNavigate((v) => {
      if (ALL_NAV.some((n) => n.id === v)) setView(v as ViewId);
    });
    const unsubWrap = window.flowline.onOpenWrapUp(() => setWrapUpOpen(true));
    const unsubMax = window.flowline.onWindowMaximized((m) => setMaximized(m));
    return () => {
      unsubLive();
      unsubNav();
      unsubWrap();
      unsubMax();
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setRefreshTick((t) => t + 1), 5_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleStartFocus = useCallback(
    async (mins = 45, goal?: string, blockerEnabled = true) => {
      await window.flowline.startFocus({ durationMin: mins, goal, blockerEnabled });
      bumpRefresh();
    },
    [bumpRefresh],
  );

  const handleStartBreak = useCallback(async () => {
    await window.flowline.startBreak(10);
    bumpRefresh();
  }, [bumpRefresh]);

  const handleEndSession = useCallback(async () => {
    await window.flowline.endActiveSession();
    bumpRefresh();
  }, [bumpRefresh]);

  const handleToggleSilent = useCallback(async () => {
    await window.flowline.toggleSilentMode();
  }, []);

  const handleToggleTheme = useCallback(async () => {
    const next = live?.resolved_theme === 'light' ? 'dark' : 'light';
    await window.flowline.updateSettings({ theme: next });
  }, [live?.resolved_theme]);

  const todayKey = live?.current_day || localDayKey();
  const prevTodayRef = useRef<string>(todayKey);
  useEffect(() => {
    const prev = prevTodayRef.current;
    if (prev !== todayKey) {
      if (selectedDay === prev) setSelectedDay(todayKey);
      prevTodayRef.current = todayKey;
    }
  }, [todayKey, selectedDay]);

  const handleToggleDayOff = useCallback(async () => {
    await window.flowline.toggleDayOff(todayKey);
    bumpRefresh();
  }, [bumpRefresh, todayKey]);

  useEffect(() => {
    if (live?.morning_plan_due && morningAutoShownDay !== todayKey) {
      setMorningAutoShownDay(todayKey);
      setMorningPlanOpen(true);
    }
  }, [live?.morning_plan_due, morningAutoShownDay, todayKey]);

  useEffect(() => {
    if (live?.wrap_up_due && wrapUpAutoShownDay !== todayKey && !morningPlanOpen) {
      setWrapUpAutoShownDay(todayKey);
      setWrapUpOpen(true);
    }
  }, [live?.wrap_up_due, wrapUpAutoShownDay, todayKey, morningPlanOpen]);

  const handleSetPillMode = useCallback(async (mode: PillMode) => {
    await window.flowline.setPillMode(mode);
  }, []);

  const isToday = selectedDay === todayKey;
  const activeSession = live?.active_session;
  const activeTimerMs = activeSession
    ? activeSession.target_end_ts
      ? Math.max(0, activeSession.target_end_ts - (live?.ts ?? Date.now()))
      : Math.max(0, (live?.ts ?? Date.now()) - activeSession.start_ts)
    : 0;

  const renderNavGroup = (items: typeof PRIMARY_NAV) =>
    items.map(({ id, label, icon: Icon }) => {
      const active = view === id;
      return (
        <button
          key={id}
          type="button"
          onClick={() => setView(id)}
          className={`flex items-center gap-3 px-3 py-2 rounded-[10px] text-[13px] font-medium transition-[background-color,color,box-shadow,transform] duration-200 ease-[var(--ease-apple-spring)] active:scale-[0.97] cursor-pointer ${
            active
              ? 'glass-nav-active'
              : 'text-fg-secondary hover:text-fg hover:bg-tint-sm'
          }`}
          title={collapsed ? label : undefined}
        >
          <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#10B981]' : ''}`} />
          {!collapsed && <span className="truncate">{label}</span>}
        </button>
      );
    });

  return (
    <div
      data-maximized={maximized ? 'true' : 'false'}
      className="flex h-screen w-screen overflow-hidden glass-app-shell glass-window-frame text-fg"
    >
      <aside
        className="shrink-0 m-2.5 mr-0 rounded-[16px] flex flex-col glass-sidebar transition-[width] duration-300 ease-[var(--ease-apple-fluid)] overflow-hidden"
        style={{ width: collapsed ? 64 : 216 }}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-line-xs pill-drag">
          <button
            type="button"
            onClick={() => setView('home')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer pill-no-drag"
          >
            <svg width="24" height="24" viewBox="0 0 28 28" className="shrink-0 drop-shadow-[0_2px_8px_rgba(16,185,129,0.45)]">
              <defs>
                <linearGradient id="flBrand" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#34D399" />
                  <stop offset="100%" stopColor="#059669" />
                </linearGradient>
              </defs>
              <rect width="28" height="28" rx="8" fill="url(#flBrand)" />
              <path
                d="M7 17.5C9.5 17.5 10 10.5 14 10.5C18 10.5 18.5 17.5 21 17.5"
                stroke="#031A11"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
            </svg>
            {!collapsed && <span className="font-semibold text-[15px] tracking-tight truncate">Flowline</span>}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-fg-secondary hover:text-fg hover:bg-tint-sm cursor-pointer pill-no-drag"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-2.5 flex flex-col gap-5" aria-label="Main navigation">
          <div className="flex flex-col gap-0.5">{renderNavGroup(PRIMARY_NAV)}</div>
          <div className="flex flex-col gap-0.5 pt-3 border-t border-line-xs">
            {renderNavGroup(REVIEW_NAV)}
          </div>
          <div className="mt-auto flex flex-col gap-0.5 pt-3 border-t border-line-xs">
            {renderNavGroup(SYSTEM_NAV)}
          </div>
        </nav>

        <div className="px-3.5 py-3 border-t border-line-xs">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: live?.watcher_connected ? '#10B981' : '#F87171' }}
              title={live?.watcher_connected ? 'Local tracking active' : 'Reconnecting'}
            />
            {!collapsed && (
              <span className="text-[11px] text-fg-secondary truncate">
                {live?.watcher_connected ? 'Local tracking active' : 'Reconnecting...'}
              </span>
            )}
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 pl-6 pr-4 flex items-center justify-between gap-4 glass-header pill-drag">
          <div className="flex items-center gap-3 min-w-0 pill-no-drag">
            <h1 className="text-[16px] font-semibold tracking-tight text-fg truncate">
              {ALL_NAV.find((n) => n.id === view)?.label}
            </h1>

            {(view === 'home' || view === 'timeline' || view === 'reports' || view === 'assistant') && (
              <div className="glass-segmented flex items-center gap-0.5 ml-1">
                <button
                  type="button"
                  onClick={() => setSelectedDay((d) => shiftDayKey(d, -1))}
                  className="p-1.5 rounded-full text-fg-secondary hover:text-fg hover:bg-tint-md cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDay(todayKey)}
                  className="px-2.5 py-1 text-[12px] font-medium text-fg hover:bg-tint-md rounded-full tabular-nums cursor-pointer"
                >
                  {view === 'home' && isToday ? formatShortDate(selectedDay) : formatDayLabel(selectedDay, todayKey)}
                </button>
                <button
                  type="button"
                  disabled={isToday}
                  onClick={() => setSelectedDay((d) => shiftDayKey(d, 1))}
                  className="p-1.5 rounded-full text-fg-secondary hover:text-fg hover:bg-tint-md disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 pill-no-drag">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="btn-glass flex items-center gap-2 px-3 py-1.5 rounded-full text-[12px] text-fg-secondary hover:text-fg cursor-pointer"
              title="Open command palette (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <kbd className="text-[10px] text-fg-secondary">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              onClick={handleToggleDayOff}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[12px] font-medium transition-all cursor-pointer ${
                live?.is_day_off
                  ? 'bg-[#FBBF24]/18 border-[#FBBF24]/35 text-warn-soft shadow-[inset_0_1px_0_var(--specular-subtle)]'
                  : 'btn-glass text-fg-secondary hover:text-fg'
              }`}
              title={
                live?.is_day_off
                  ? 'Day Off active — blocking and nudges are paused today. Click to resume work mode.'
                  : 'Take a Day Off (pauses blocking and nudges for today)'
              }
            >
              <Coffee className="w-3.5 h-3.5" />
              <span>Day Off</span>
            </button>

            <button
              type="button"
              onClick={handleToggleSilent}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[12px] font-medium transition-all cursor-pointer ${
                live?.silent_mode
                  ? 'bg-[#FBBF24]/18 border-[#FBBF24]/35 text-warn-soft shadow-[inset_0_1px_0_var(--specular-subtle)]'
                  : 'btn-glass text-fg-secondary hover:text-fg'
              }`}
              title={live?.silent_mode ? 'Silent Mode is on — click to enable nudges' : 'Mute coaching notifications'}
              aria-label={live?.silent_mode ? 'Disable Silent Mode' : 'Enable Silent Mode'}
            >
              {live?.silent_mode ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
              {live?.silent_mode && <span>Silent</span>}
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              className="btn-glass flex items-center justify-center p-1.5 rounded-full text-fg-secondary hover:text-fg cursor-pointer"
              title={live?.resolved_theme === 'light' ? 'Switch to Dark Glass theme' : 'Switch to Light Glass theme'}
              aria-label={live?.resolved_theme === 'light' ? 'Switch to Dark Glass theme' : 'Switch to Light Glass theme'}
            >
              {live?.resolved_theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>

            {activeSession ? (
              <button
                type="button"
                onClick={handleEndSession}
                className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F87171]/18 border border-[#F87171]/35 hover:bg-[#F87171]/26 text-danger-soft text-[12px] font-medium shadow-[inset_0_1px_0_var(--specular-subtle)] transition-all cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span className="capitalize">{activeSession.kind}</span>
                <span className="tabular-nums font-semibold">{formatClockTimer(activeTimerMs)}</span>
              </button>
            ) : view !== 'focus' ? (
              <button
                type="button"
                onClick={() => handleStartFocus(45)}
                className="btn-brand flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Focus</span>
              </button>
            ) : null}

            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-line-xs">
              <button
                type="button"
                onClick={() => void window.flowline.windowMinimize()}
                className="w-7 h-7 rounded-full flex items-center justify-center text-fg-secondary hover:text-fg hover:bg-tint-md transition-[background-color,color,transform] duration-150 active:scale-95 cursor-pointer"
                title="Minimize"
                aria-label="Minimize"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void window.flowline.windowToggleMaximize().then(setMaximized)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-fg-secondary hover:text-fg hover:bg-tint-md transition-[background-color,color,transform] duration-150 active:scale-95 cursor-pointer"
                title={maximized ? 'Restore' : 'Maximize'}
                aria-label={maximized ? 'Restore' : 'Maximize'}
              >
                {maximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => void window.flowline.windowClose()}
                className="w-7 h-7 rounded-full flex items-center justify-center text-fg-secondary hover:text-danger-accent hover:bg-[#F87171]/16 transition-[background-color,color,transform] duration-150 active:scale-95 cursor-pointer"
                title="Close to tray"
                aria-label="Close to tray"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        <main className={view === 'notes' ? 'flex-1 overflow-hidden min-h-0' : 'flex-1 flow-scroll px-7 py-6'}>
          <div key={view} className={view === 'notes' ? 'h-full view-enter' : 'view-enter'}>
            {view === 'home' && (
              <HomeView
                day={selectedDay}
                live={live}
                refreshTick={refreshTick}
                onRefresh={bumpRefresh}
                onStartBreak={handleStartBreak}
                onOpenMorningPlan={() => setMorningPlanOpen(true)}
                onOpenWrapUp={() => setWrapUpOpen(true)}
                onNavigate={(v) => setView(v as ViewId)}
              />
            )}
            {view === 'timeline' && (
              <TimelineView
                day={selectedDay}
                rolloverHour={live?.day_rollover_hour ?? 5}
                refreshTick={refreshTick}
                onRefresh={bumpRefresh}
              />
            )}
            {view === 'focus' && (
              <FocusView
                live={live}
                refreshTick={refreshTick}
                onRefresh={bumpRefresh}
                onStartFocus={handleStartFocus}
                onStartBreak={handleStartBreak}
                onEndSession={handleEndSession}
              />
            )}
            {view === 'notes' && (
              <Suspense fallback={null}>
                <NotesView onRefresh={bumpRefresh} />
              </Suspense>
            )}
            {view === 'reports' && (
              <Suspense fallback={null}>
                <ReportsView anchorDay={selectedDay} refreshTick={refreshTick} />
              </Suspense>
            )}
            {view === 'assistant' && (
              <AssistantView day={selectedDay} todayKey={todayKey} onNavigate={(v) => setView(v as ViewId)} />
            )}
            {view === 'rules' && <RulesView refreshTick={refreshTick} onRefresh={bumpRefresh} />}
            {view === 'settings' && <SettingsView onRefresh={bumpRefresh} />}
          </div>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        live={live}
        onNavigate={(v) => setView(v as ViewId)}
        onStartFocus={(m) => handleStartFocus(m)}
        onStartBreak={handleStartBreak}
        onEndSession={handleEndSession}
        onToggleSilent={handleToggleSilent}
        onToggleTheme={handleToggleTheme}
        onSetPillMode={handleSetPillMode}
        onOpenWrapUp={() => setWrapUpOpen(true)}
      />

      <MorningPlanModal
        open={morningPlanOpen}
        day={todayKey}
        onClose={() => setMorningPlanOpen(false)}
        onSaved={bumpRefresh}
        onDayOff={bumpRefresh}
      />

      <WrapUpModal
        open={wrapUpOpen}
        day={todayKey}
        onClose={() => setWrapUpOpen(false)}
        onCompleted={bumpRefresh}
      />

      <OnboardingModal
        open={Boolean(live?.onboarding_due && !onboardingDismissed)}
        onComplete={() => {
          setOnboardingDismissed(true);
          bumpRefresh();
        }}
      />
    </div>
  );
}

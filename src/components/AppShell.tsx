import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Search,
  Settings,
  Shield,
  Sparkles,
  Square,
  Target,
} from 'lucide-react';
import { CommandPalette } from './CommandPalette';
import { HomeView } from '../views/HomeView';
import { TimelineView } from '../views/TimelineView';
import { FocusView } from '../views/FocusView';
import { ReportsView } from '../views/ReportsView';
import { AssistantView } from '../views/AssistantView';
import { RulesView } from '../views/RulesView';
import { SettingsView } from '../views/SettingsView';
import { formatClockTimer, formatDayLabel, localDayKey, shiftDayKey } from '../lib/format';
import type { LiveState, PillMode } from '../types/flowline';

type ViewId = 'home' | 'timeline' | 'focus' | 'reports' | 'assistant' | 'rules' | 'settings';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'focus', label: 'Focus', icon: Target },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'assistant', label: 'AI Coach', icon: Sparkles },
  { id: 'rules', label: 'Apps & Rules', icon: Shield },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell() {
  const [view, setView] = useState<ViewId>('home');
  const [selectedDay, setSelectedDay] = useState<string>(() => localDayKey());
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [live, setLive] = useState<LiveState | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const bumpRefresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  useEffect(() => {
    window.flowline.getLiveState().then(setLive);
    const unsubLive = window.flowline.onLiveState((s) => setLive(s));
    const unsubNav = window.flowline.onNavigate((v) => {
      if (['home', 'timeline', 'focus', 'reports', 'assistant', 'rules', 'settings'].includes(v)) {
        setView(v as ViewId);
      }
    });
    return () => {
      unsubLive();
      unsubNav();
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

  const handleSetPillMode = useCallback(async (mode: PillMode) => {
    await window.flowline.setPillMode(mode);
  }, []);

  const todayKey = localDayKey();
  const isToday = selectedDay === todayKey;
  const activeSession = live?.active_session;
  const activeTimerMs = activeSession
    ? activeSession.target_end_ts
      ? Math.max(0, activeSession.target_end_ts - (live?.ts ?? Date.now()))
      : Math.max(0, (live?.ts ?? Date.now()) - activeSession.start_ts)
    : 0;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0A0D0E] text-[#EEF2F3]">
      <aside
        className="shrink-0 flex flex-col border-r border-white/[0.065] bg-[#0F1315] transition-[width] duration-200"
        style={{ width: collapsed ? 64 : 220 }}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-white/[0.065] pill-drag">
          <button
            type="button"
            onClick={() => setView('home')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer pill-no-drag"
          >
            <svg width="26" height="26" viewBox="0 0 28 28" className="shrink-0">
              <rect width="28" height="28" rx="8" fill="#10B981" />
              <path
                d="M7 17.5C9.5 17.5 10 10.5 14 10.5C18 10.5 18.5 17.5 21 17.5"
                stroke="#04150E"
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
            className="p-1.5 rounded-lg text-[#8D9A9E] hover:text-[#EEF2F3] hover:bg-white/[0.06] cursor-pointer pill-no-drag"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-2.5 flex flex-col gap-1" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#10B981]/14 text-[#34D399]'
                    : 'text-[#8D9A9E] hover:text-[#EEF2F3] hover:bg-white/[0.04]'
                }`}
                title={collapsed ? label : undefined}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.065]">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: live?.watcher_connected ? '#10B981' : '#F43F5E' }}
              title={live?.watcher_connected ? 'Native watcher active' : 'Watcher reconnecting'}
            />
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#C8D3D6] truncate">
                  {live?.watcher_connected ? 'Tracking locally' : 'Reconnecting...'}
                </div>
                <div className="text-[11px] text-[#5F6D72] truncate">SQLite on D:</div>
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 pl-6 pr-[148px] flex items-center justify-between gap-4 border-b border-white/[0.065] bg-[#0A0D0E] pill-drag">
          <div className="flex items-center gap-3 min-w-0 pill-no-drag">
            <h1 className="text-[16px] font-semibold tracking-tight text-[#EEF2F3] truncate">
              {NAV_ITEMS.find((n) => n.id === view)?.label}
            </h1>

            {(view === 'home' || view === 'timeline' || view === 'reports' || view === 'assistant') && (
              <div className="flex items-center gap-1 ml-2 bg-[#0F1315] border border-white/[0.065] rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedDay((d) => shiftDayKey(d, -1))}
                  className="p-1.5 rounded-lg text-[#8D9A9E] hover:text-[#EEF2F3] hover:bg-white/[0.06] cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDay(todayKey)}
                  className="px-2.5 py-1 text-[12px] font-medium text-[#D8E1E3] hover:bg-white/[0.06] rounded-lg tabular-nums cursor-pointer"
                >
                  {formatDayLabel(selectedDay)}
                </button>
                <button
                  type="button"
                  disabled={isToday}
                  onClick={() => setSelectedDay((d) => shiftDayKey(d, 1))}
                  className="p-1.5 rounded-lg text-[#8D9A9E] hover:text-[#EEF2F3] hover:bg-white/[0.06] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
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
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0F1315] border border-white/[0.065] text-[12px] text-[#8D9A9E] hover:text-[#EEF2F3] hover:border-white/[0.12] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Commands</span>
              <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#8D9A9E]">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              onClick={handleToggleSilent}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[12px] font-medium transition-colors cursor-pointer ${
                live?.silent_mode
                  ? 'bg-[#F59E0B]/14 border-[#F59E0B]/35 text-[#FBBF24]'
                  : 'bg-[#0F1315] border-white/[0.065] text-[#8D9A9E] hover:text-[#EEF2F3]'
              }`}
              title="Toggle Silent Mode (mutes coaching alerts)"
            >
              {live?.silent_mode ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
              <span>{live?.silent_mode ? 'Silent' : 'Alerts On'}</span>
            </button>

            {activeSession ? (
              <button
                type="button"
                onClick={handleEndSession}
                className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#F43F5E]/16 border border-[#F43F5E]/35 hover:bg-[#F43F5E]/25 text-[#FB7185] text-[12px] font-medium transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="capitalize">{activeSession.kind}</span>
                <span className="tabular-nums font-semibold">{formatClockTimer(activeTimerMs)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleStartFocus(45)}
                className="btn-brand flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Focus</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 flow-scroll px-6 py-5">
          {view === 'home' && (
            <HomeView
              day={selectedDay}
              live={live}
              refreshTick={refreshTick}
              onRefresh={bumpRefresh}
              onStartFocus={handleStartFocus}
              onStartBreak={handleStartBreak}
              onEndSession={handleEndSession}
              onNavigate={(v) => setView(v as ViewId)}
            />
          )}
          {view === 'timeline' && <TimelineView day={selectedDay} refreshTick={refreshTick} onRefresh={bumpRefresh} />}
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
          {view === 'reports' && <ReportsView anchorDay={selectedDay} refreshTick={refreshTick} />}
          {view === 'assistant' && <AssistantView day={selectedDay} onNavigate={(v) => setView(v as ViewId)} />}
          {view === 'rules' && <RulesView refreshTick={refreshTick} onRefresh={bumpRefresh} />}
          {view === 'settings' && <SettingsView onRefresh={bumpRefresh} />}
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
        onSetPillMode={handleSetPillMode}
      />
    </div>
  );
}

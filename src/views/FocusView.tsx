import { useEffect, useState } from 'react';
import { Coffee, Play, Shield, Square } from 'lucide-react';
import { Switch } from '../components/Switch';
import { displayTarget, formatClockTimer, formatTimeOfDay } from '../lib/format';
import type { AppSettings, BlockerEvent, LiveState, Rule } from '../types/flowline';

interface FocusViewProps {
  live: LiveState | null;
  refreshTick: number;
  onRefresh: () => void;
  onStartFocus: (mins: number, goal?: string, blockerEnabled?: boolean) => void;
  onStartBreak: () => void;
  onEndSession: () => void;
}

const PRESETS = [25, 45, 60, 90];

export function FocusView({ live, refreshTick, onRefresh, onStartFocus, onStartBreak, onEndSession }: FocusViewProps) {
  const [duration, setDuration] = useState(45);
  const [goal, setGoal] = useState('');
  const [blockerEnabled, setBlockerEnabled] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [blockerEvents, setBlockerEvents] = useState<BlockerEvent[]>([]);

  useEffect(() => {
    window.flowline.getSettings().then(setSettings);
    window.flowline.getRules().then(setRules);
    window.flowline.getBlockerEvents(30).then(setBlockerEvents);
  }, [refreshTick]);

  const updateSetting = async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    const next = await window.flowline.updateSettings({ [key]: value });
    setSettings(next);
    onRefresh();
  };

  const toggleRuleBlock = async (r: Rule) => {
    await window.flowline.upsertRule({
      id: r.id,
      match_type: r.match_type,
      pattern: r.pattern,
      domain_scope: r.domain_scope,
      category_id: r.category_id,
      mode: r.mode,
      block_policy: r.block_policy === 'never' ? 'focus_only' : 'never',
      priority: r.priority,
    });
    onRefresh();
  };

  const activeSession = live?.active_session;
  const remainingMs = activeSession?.target_end_ts
    ? Math.max(0, activeSession.target_end_ts - (live?.ts ?? Date.now()))
    : activeSession
      ? Math.max(0, (live?.ts ?? Date.now()) - activeSession.start_ts)
      : duration * 60_000;

  const distractionRules = rules.filter((r) => r.mode === 'distraction' || r.block_policy !== 'never');

  return (
    <div className="max-w-[1080px] mx-auto flex flex-col gap-5">
      <div className="panel-surface p-7 flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex flex-col gap-4 flex-1 w-full">
          <div>
            <h2 className="text-[18px] font-semibold text-[#EEF2F3]">
              {activeSession ? `${activeSession.goal || activeSession.kind} in progress` : 'Start a Focus Session'}
            </h2>
            <p className="mt-1 text-[13px] text-[#8D9A9E]">
              {activeSession
                ? 'Stay locked in. Distractions past your grace window trigger the Urge-Surfing overlay.'
                : 'Choose a duration and optional goal to activate automatic distraction interception.'}
            </p>
          </div>

          {!activeSession && (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setDuration(p)}
                    className={`px-3.5 py-2 rounded-xl text-[13px] font-medium border transition-colors cursor-pointer tabular-nums ${
                      duration === p
                        ? 'bg-[#10B981]/16 border-[#10B981]/50 text-[#34D399]'
                        : 'bg-[#0E1214] border-white/[0.08] text-[#8D9A9E] hover:text-[#EEF2F3]'
                    }`}
                  >
                    {p} min
                  </button>
                ))}
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={duration}
                  onChange={(e) => setDuration(Math.max(1, Math.min(240, Number(e.target.value) || 25)))}
                  aria-label="Custom focus duration minutes"
                  className="w-20 px-3 py-2 rounded-xl bg-[#0E1214] border border-white/[0.08] text-[13px] text-[#EEF2F3] tabular-nums"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="Optional goal (e.g. Finish landing page)"
                  className="flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl bg-[#0E1214] border border-white/[0.08] text-[13px] text-[#EEF2F3] placeholder-[#5F6D72]"
                />
                <div className="flex items-center gap-2.5 text-[13px] text-[#D8E1E3]">
                  <Switch checked={blockerEnabled} onChange={setBlockerEnabled} label="Enable blocker" />
                  <span>Blocker on</span>
                </div>
              </div>
            </>
          )}

          <div className="flex items-center gap-3 pt-1">
            {activeSession ? (
              <>
                <button
                  type="button"
                  onClick={onEndSession}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F43F5E]/16 hover:bg-[#F43F5E]/25 border border-[#F43F5E]/35 text-[#FB7185] text-[13px] font-medium transition-colors cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" />
                  End session
                </button>
                <button
                  type="button"
                  onClick={onStartBreak}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[#D8E1E3] text-[13px] transition-colors cursor-pointer"
                >
                  <Coffee className="w-4 h-4 text-[#84CC16]" />
                  Switch to break
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onStartFocus(duration, goal || undefined, blockerEnabled)}
                className="btn-brand flex items-center gap-2 px-6 py-2.5 rounded-xl text-[14px] cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Start {duration}m Focus
              </button>
            )}
          </div>
        </div>

        <div className="shrink-0 flex flex-col items-center justify-center px-8 py-5 rounded-2xl bg-[#0F1315] border border-white/[0.065] min-w-[210px]">
          <div className="text-[12px] text-[#8D9A9E] capitalize">
            {activeSession ? (activeSession.target_end_ts ? 'Remaining' : 'Elapsed') : 'Timer preview'}
          </div>
          <div
            className="mt-1 text-[44px] font-semibold tabular-nums tracking-tight leading-none"
            style={{ color: activeSession?.kind === 'focus' ? '#34D399' : '#EEF2F3' }}
          >
            {formatClockTimer(remainingMs)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="panel-surface p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#34D399]" />
            <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Blocker Behavior</h2>
          </div>

          {settings && (
            <div className="flex flex-col divide-y divide-white/[0.06]">
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[#EEF2F3]">Grace Threshold</div>
                  <div className="text-[12px] text-[#8D9A9E]">Seconds before overlay triggers</div>
                </div>
                <input
                  type="number"
                  min={3}
                  max={120}
                  value={settings.blocker_grace_sec}
                  onChange={(e) => updateSetting('blocker_grace_sec', Math.max(3, Number(e.target.value) || 15))}
                  className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right"
                />
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[#EEF2F3]">Urge Surfing Lock</div>
                  <div className="text-[12px] text-[#8D9A9E]">Pause overrides before unlocking</div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Switch
                    checked={settings.urge_surfing_enabled}
                    onChange={(v) => updateSetting('urge_surfing_enabled', v)}
                    label="Urge surfing lock"
                  />
                  <input
                    type="number"
                    min={3}
                    max={60}
                    disabled={!settings.urge_surfing_enabled}
                    value={settings.urge_surfing_sec}
                    onChange={(e) => updateSetting('urge_surfing_sec', Math.max(3, Number(e.target.value) || 10))}
                    className="w-16 px-2 py-1 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right disabled:opacity-40"
                  />
                  <span className="text-[12px] text-[#8D9A9E]">s</span>
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[#EEF2F3]">Hard Auto-Minimize</div>
                  <div className="text-[12px] text-[#8D9A9E]">Also minimize offending window when blocked</div>
                </div>
                <Switch
                  checked={settings.hard_mode_minimize}
                  onChange={(v) => updateSetting('hard_mode_minimize', v)}
                  label="Hard auto-minimize"
                />
              </div>
            </div>
          )}
        </div>

        <div className="panel-surface p-5 flex flex-col gap-3">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Blocked During Focus</h2>
          <div className="max-h-[240px] flow-scroll flex flex-col divide-y divide-white/[0.06]">
            {distractionRules.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-3 text-[13px]">
                <span className="text-[#D8E1E3] truncate">{r.pattern}</span>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-[11px] text-[#8D9A9E]">
                    {r.block_policy === 'always' ? 'Always' : r.block_policy === 'focus_only' ? 'Focus' : 'Off'}
                  </span>
                  <Switch
                    checked={r.block_policy !== 'never'}
                    onChange={() => toggleRuleBlock(r)}
                    label={`Block ${r.pattern}`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="panel-surface p-5">
        <h2 className="text-[14px] font-semibold text-[#EEF2F3] mb-3">Recent Interventions</h2>
        {blockerEvents.length === 0 ? (
          <div className="py-4 text-[13px] text-[#8D9A9E]">No distraction blocks triggered yet.</div>
        ) : (
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {blockerEvents.slice(0, 12).map((ev) => (
              <div key={ev.id} className="py-2 flex items-center justify-between text-[13px] gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-[#EEF2F3] font-medium truncate">
                    {displayTarget(ev.app_name, ev.domain)}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-white/[0.06] text-[#8D9A9E] capitalize">
                    {ev.action.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="text-[12px] text-[#8D9A9E] tabular-nums shrink-0">
                  {ev.waited_urge_sec > 0 ? `${ev.waited_urge_sec}s pause · ` : ''}
                  {formatTimeOfDay(ev.ts)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

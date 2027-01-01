import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Coffee, MessageSquare, Play, Shield, Square } from 'lucide-react';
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
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    window.flowline.getSettings().then(setSettings);
    window.flowline.getRules().then(setRules);
    window.flowline.getBlockerEvents(20).then(setBlockerEvents);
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
    <div className="max-w-[960px] mx-auto flex flex-col gap-6">
      <section className="panel-surface p-7 flex flex-col md:flex-row items-center justify-between gap-7">
        <div className="flex flex-col gap-4 flex-1 w-full">
          <div>
            <h2 className="text-[18px] font-semibold text-[#EDF2F4]">
              {activeSession ? `${activeSession.goal || activeSession.kind} in progress` : 'Start a Focus block'}
            </h2>
            <p className="mt-1 text-[13px] text-[#8A99A0]">
              {activeSession
                ? 'Blocked sites and apps trigger a brief pause overlay before letting you in.'
                : 'Pick a length and optional goal. Blocked sites stay out of your way until time is up.'}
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
                        ? 'bg-white/[0.08] border-[#10B981]/60 text-[#EDF2F4]'
                        : 'bg-[#0D1114] border-white/[0.07] text-[#8A99A0] hover:text-[#EDF2F4]'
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
                  className="w-20 px-3 py-2 rounded-xl bg-[#0D1114] border border-white/[0.07] text-[13px] text-[#EDF2F4] tabular-nums"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="What are you working on? (optional)"
                  className="flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl bg-[#0D1114] border border-white/[0.07] text-[13px] text-[#EDF2F4] placeholder-[#5C6B73]"
                />
                <div className="flex items-center gap-2.5 text-[13px] text-[#C8D3D6]">
                  <Switch checked={blockerEnabled} onChange={setBlockerEnabled} label="Block distractions during session" />
                  <span>Block distractions</span>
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
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F87171]/15 hover:bg-[#F87171]/24 border border-[#F87171]/35 text-[#FCA5A5] text-[13px] font-medium transition-colors cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  End session
                </button>
                <button
                  type="button"
                  onClick={onStartBreak}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[#D8E1E3] text-[13px] transition-colors cursor-pointer"
                >
                  <Coffee className="w-4 h-4 text-[#86EFAC]" />
                  Take a break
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

        <div className="shrink-0 flex flex-col items-center justify-center px-8 py-6 rounded-2xl bg-[#0F1316] border border-white/[0.06] min-w-[200px]">
          <div className="text-[12px] text-[#8A99A0]">
            {activeSession ? (activeSession.target_end_ts ? 'Time left' : 'Elapsed') : 'Duration'}
          </div>
          <div
            className="mt-1 text-[42px] font-semibold tabular-nums tracking-tight leading-none"
            style={{ color: activeSession?.kind === 'focus' ? '#34D399' : '#EDF2F4' }}
          >
            {formatClockTimer(remainingMs)}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="panel-surface p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#10B981]" />
            <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Blocker Behavior</h2>
          </div>

          {settings && (
            <div className="flex flex-col divide-y divide-white/[0.055]">
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[#EDF2F4]">Delay before blocking</div>
                  <div className="text-[12px] text-[#8A99A0]">Ignores brief accidental clicks</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={3}
                    max={120}
                    value={settings.blocker_grace_sec}
                    onChange={(e) => updateSetting('blocker_grace_sec', Math.max(3, Number(e.target.value) || 15))}
                    className="w-16 px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right"
                  />
                  <span className="text-[12px] text-[#8A99A0]">s</span>
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[#EDF2F4]">Pause before override</div>
                  <div className="text-[12px] text-[#8A99A0]">Brief countdown before allowing bypass</div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Switch
                    checked={settings.urge_surfing_enabled}
                    onChange={(v) => updateSetting('urge_surfing_enabled', v)}
                    label="Pause before override"
                  />
                  <input
                    type="number"
                    min={3}
                    max={60}
                    disabled={!settings.urge_surfing_enabled}
                    value={settings.urge_surfing_sec}
                    onChange={(e) => updateSetting('urge_surfing_sec', Math.max(3, Number(e.target.value) || 10))}
                    className="w-14 px-2 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right disabled:opacity-40"
                  />
                  <span className="text-[12px] text-[#8A99A0]">s</span>
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[#EDF2F4]">Auto-minimize blocked apps</div>
                  <div className="text-[12px] text-[#8A99A0]">Minimizes distracting windows when triggered</div>
                </div>
                <Switch
                  checked={settings.hard_mode_minimize}
                  onChange={(v) => updateSetting('hard_mode_minimize', v)}
                  label="Auto-minimize blocked apps"
                />
              </div>
            </div>
          )}
        </section>

        <section className="panel-surface p-5 flex flex-col gap-3">
          <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Sites & Apps Blocked in Focus</h2>
          <div className="max-h-[225px] flow-scroll flex flex-col divide-y divide-white/[0.055]">
            {distractionRules.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-3 text-[13px]">
                <span className="text-[#D8E1E3] truncate">{r.pattern}</span>
                <Switch
                  checked={r.block_policy !== 'never'}
                  onChange={() => toggleRuleBlock(r)}
                  label={`Block ${r.pattern}`}
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      {settings && (
        <section className="panel-surface p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#FBBF24]" />
              <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Comms Batching &amp; Micro-Check Radar</h2>
            </div>
            {live?.comms_window && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.06] text-[#C8D3D6] tabular-nums">
                {live.comms_window.active
                  ? `Window open (${Math.max(1, Math.ceil(live.comms_window.remaining_sec / 60))}m left)`
                  : `Next window in ${live.comms_window.next_in_min}m`}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[#0D1114] border border-white/[0.06]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-medium text-[#EDF2F4]">Scheduled comms windows</div>
                  <div className="text-[11px] text-[#8A99A0]">Keep Telegram, WhatsApp &amp; Slack guarded except on schedule</div>
                </div>
                <Switch
                  checked={settings.comms_batching_enabled}
                  onChange={(v) => updateSetting('comms_batching_enabled', v)}
                  label="Scheduled comms windows"
                />
              </div>
              <div className="flex items-center gap-2 text-[12px] text-[#8A99A0]">
                <span>Open for</span>
                <input
                  type="number"
                  min={2}
                  max={60}
                  disabled={!settings.comms_batching_enabled}
                  value={settings.comms_window_duration_min}
                  onChange={(e) => updateSetting('comms_window_duration_min', Math.max(2, Number(e.target.value) || 10))}
                  className="w-14 px-2 py-1 rounded-lg bg-[#0B0E10] border border-white/[0.1] text-[#EDF2F4] text-right tabular-nums disabled:opacity-40"
                />
                <span>m every</span>
                <input
                  type="number"
                  min={15}
                  max={360}
                  disabled={!settings.comms_batching_enabled}
                  value={settings.comms_window_every_min}
                  onChange={(e) => updateSetting('comms_window_every_min', Math.max(15, Number(e.target.value) || 90))}
                  className="w-16 px-2 py-1 rounded-lg bg-[#0B0E10] border border-white/[0.1] text-[#EDF2F4] text-right tabular-nums disabled:opacity-40"
                />
                <span>m</span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[#0D1114] border border-white/[0.06]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-medium text-[#EDF2F4]">Micro-check radar</div>
                  <div className="text-[11px] text-[#8A99A0]">
                    Gentle nudge after repeated rapid chat checks ({live?.comms_radar_count_15m ?? 0} in last 15m)
                  </div>
                </div>
                <Switch
                  checked={settings.comms_microcheck_enabled}
                  onChange={(v) => updateSetting('comms_microcheck_enabled', v)}
                  label="Micro-check radar"
                />
              </div>
              <div className="flex items-center gap-2 text-[12px] text-[#8A99A0]">
                <span>Alert after</span>
                <input
                  type="number"
                  min={2}
                  max={15}
                  disabled={!settings.comms_microcheck_enabled}
                  value={settings.comms_microcheck_threshold}
                  onChange={(e) => updateSetting('comms_microcheck_threshold', Math.max(2, Number(e.target.value) || 3))}
                  className="w-14 px-2 py-1 rounded-lg bg-[#0B0E10] border border-white/[0.1] text-[#EDF2F4] text-right tabular-nums disabled:opacity-40"
                />
                <span>checks in 15m</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {blockerEvents.length > 0 && (
        <section className="panel-surface px-5 py-3.5">
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="w-full flex items-center justify-between text-[13px] font-medium text-[#C8D3D6] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {showHistory ? <ChevronDown className="w-4 h-4 text-[#8A99A0]" /> : <ChevronRight className="w-4 h-4 text-[#8A99A0]" />}
              Recent blocks ({blockerEvents.length})
            </span>
            <span className="text-[12px] text-[#8A99A0]">{showHistory ? 'Hide' : 'Show'}</span>
          </button>

          {showHistory && (
            <div className="mt-3 pt-2 border-t border-white/[0.06] flex flex-col divide-y divide-white/[0.055]">
              {blockerEvents.slice(0, 10).map((ev) => (
                <div key={ev.id} className="py-2 flex items-center justify-between text-[12px] gap-4">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[#EDF2F4] font-medium truncate">{displayTarget(ev.app_name, ev.domain)}</span>
                    <span className="text-[#8A99A0] capitalize">{ev.action.replace(/_/g, ' ')}</span>
                  </div>
                  <span className="text-[#8A99A0] tabular-nums shrink-0">{formatTimeOfDay(ev.ts)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Calendar, Download, Eye, EyeOff, Plus, RefreshCw, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { Switch } from '../components/Switch';
import { formatShortHour, formatTimeOfDay, localDayKey } from '../lib/format';
import type { AppSettings, CalendarFeed, CalendarProvider, PillMode } from '../types/flowline';

type SettingsTab = 'general' | 'coaching' | 'ai' | 'calendars' | 'data';

const WEEKDAYS = [
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
  { id: 0, label: 'Sun' },
];

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const AI_MODEL_PRESETS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'openrouter/free',
  'openai/gpt-4o-mini',
];

interface SettingsViewProps {
  onRefresh: () => void;
}

export function SettingsView({ onRefresh }: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [feeds, setFeeds] = useState<CalendarFeed[]>([]);
  const [feedName, setFeedName] = useState('');
  const [feedProvider, setFeedProvider] = useState<CalendarProvider>('google');
  const [feedUrl, setFeedUrl] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [feedMsg, setFeedMsg] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const resetDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    window.flowline.getSettings().then(setSettings);
    window.flowline.getCalendarFeeds().then(setFeeds);
  }, []);

  useEffect(() => {
    const dlg = resetDialogRef.current;
    if (!dlg) return;
    if (resetOpen && !dlg.open) dlg.showModal();
    else if (!resetOpen && dlg.open) dlg.close();
  }, [resetOpen]);

  const update = async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    const next = await window.flowline.updateSettings({ [key]: value });
    setSettings(next);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
    onRefresh();
  };

  const handleAddFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedName.trim() || !feedUrl.trim()) return;
    setSyncing(true);
    setFeedMsg(null);
    try {
      await window.flowline.addCalendarFeed({ name: feedName.trim(), provider: feedProvider, ics_url: feedUrl.trim() });
      setFeedName('');
      setFeedUrl('');
      setFeeds(await window.flowline.getCalendarFeeds());
      onRefresh();
    } catch (err) {
      setFeedMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncFeeds = async () => {
    setSyncing(true);
    setFeedMsg(null);
    try {
      const res = await window.flowline.syncCalendarFeeds();
      setFeeds(await window.flowline.getCalendarFeeds());
      setFeedMsg(res.errors.length > 0 ? res.errors.join(' · ') : `Synced ${res.synced} calendar(s)`);
      onRefresh();
    } finally {
      setSyncing(false);
    }
  };

  const confirmReset = async () => {
    if (confirmText.trim().toUpperCase() !== 'RESET') return;
    await window.flowline.resetAllData();
    setResetOpen(false);
    setConfirmText('');
    onRefresh();
  };

  if (!settings) return null;

  return (
    <div className="max-w-[780px] mx-auto flex flex-col gap-5">
      {/* Clean Horizontal Tabs — replaces long scrolling settings wall */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 bg-[#0F1316] border border-white/[0.06] rounded-xl p-1">
          {(
            [
              { id: 'general', label: 'General' },
              { id: 'coaching', label: 'Nudges & Breaks' },
              { id: 'ai', label: 'AI Coach' },
              { id: 'calendars', label: 'Calendars' },
              { id: 'data', label: 'Data' },
            ] as Array<{ id: SettingsTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                tab === t.id ? 'bg-white/[0.08] text-[#EDF2F4]' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {savedNotice && <span className="text-[12px] text-[#34D399]">Saved</span>}
      </div>

      {tab === 'general' && (
        <section className="panel-surface p-5 flex flex-col divide-y divide-white/[0.055]">
          <div className="py-3.5 first:pt-1 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Workdays</div>
              <div className="text-[12px] text-[#8A99A0]">Auto-guard and Morning Plan only run on your chosen workdays</div>
            </div>
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {WEEKDAYS.map((d) => {
                const active = settings.workdays.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? settings.workdays.filter((x) => x !== d.id)
                        : [...settings.workdays, d.id];
                      void update('workdays', next);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#10B981]/18 text-[#34D399] border border-[#10B981]/35'
                        : 'bg-[#0D1114] text-[#8A99A0] border border-white/[0.08] hover:text-[#EDF2F4]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Work hours</div>
              <div className="text-[12px] text-[#8A99A0]">Outside these hours, Flowline tracks quietly with zero blocking or popups</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Work start hour"
                value={settings.work_start_hour}
                onChange={(e) => update('work_start_hour', Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4] tabular-nums"
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>{formatShortHour(h)}</option>
                ))}
              </select>
              <span className="text-[12px] text-[#5C6B73]">to</span>
              <select
                aria-label="Work end hour"
                value={settings.work_end_hour}
                onChange={(e) => update('work_end_hour', Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4] tabular-nums"
              >
                {[...HOURS.slice(1), 24].map((h) => (
                  <option key={h} value={h}>{h === 24 ? '24:00' : formatShortHour(h)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Auto-guard distractions during work hours</div>
              <div className="text-[12px] text-[#8A99A0]">Guards blocked apps and sites automatically without manually starting Focus</div>
            </div>
            <Switch
              checked={settings.auto_guard_work_hours}
              onChange={(v) => update('auto_guard_work_hours', v)}
              label="Auto-guard distractions during work hours"
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Morning Plan prompt</div>
              <div className="text-[12px] text-[#8A99A0]">Asks for your 1–3 priorities once at the start of each workday</div>
            </div>
            <Switch
              checked={settings.morning_plan_enabled}
              onChange={(v) => update('morning_plan_enabled', v)}
              label="Morning Plan prompt"
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Daily productive goal (hours)</div>
              <div className="text-[12px] text-[#8A99A0]">Sets your daily target line on Today and Reports</div>
            </div>
            <input
              type="number"
              min={1}
              max={16}
              step={0.5}
              value={settings.daily_target_min / 60}
              onChange={(e) => update('daily_target_min', Math.round((Number(e.target.value) || 8) * 60))}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right"
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Pause tracking when away (minutes)</div>
              <div className="text-[12px] text-[#8A99A0]">Stops logging active time after this long with no mouse or keyboard input</div>
            </div>
            <input
              type="number"
              min={1}
              max={15}
              value={Math.round(settings.idle_threshold_sec / 60)}
              onChange={(e) => update('idle_threshold_sec', Math.max(60, (Number(e.target.value) || 3) * 60))}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right"
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Show Floating Pill</div>
              <div className="text-[12px] text-[#8A99A0]">Compact corner indicator (hide it if you prefer a clean desktop)</div>
            </div>
            <Switch checked={settings.pill_visible} onChange={(v) => update('pill_visible', v)} label="Show Floating Pill" />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Floating Pill style</div>
              <div className="text-[12px] text-[#8A99A0]">Right-click the pill anytime for quick actions</div>
            </div>
            <select
              value={settings.pill_mode}
              onChange={(e) => update('pill_mode', e.target.value as PillMode)}
              className="px-3 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4]"
            >
              <option value="timer">Calm Status / Active Timer</option>
              <option value="work">Daily Progress Bar</option>
              <option value="expanded">Expanded</option>
              <option value="minimal">Minimal Dot</option>
            </select>
          </div>

          <div className="py-3.5 last:pb-1 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Launch on Windows startup</div>
              <div className="text-[12px] text-[#8A99A0]">Starts quietly in the tray when you sign in</div>
            </div>
            <Switch checked={settings.start_with_windows} onChange={(v) => update('start_with_windows', v)} label="Launch on Windows startup" />
          </div>
        </section>
      )}

      {tab === 'coaching' && (
        <section className="panel-surface p-5 flex flex-col divide-y divide-white/[0.055]">
          <div className="py-3.5 first:pt-1 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Break reminder (minutes)</div>
              <div className="text-[12px] text-[#8A99A0]">Nudges you to step away after continuous uninterrupted work</div>
            </div>
            <input
              type="number"
              min={15}
              max={180}
              value={settings.smart_break_min}
              onChange={(e) => update('smart_break_min', Math.max(15, Number(e.target.value) || 60))}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right"
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Full-screen break screen</div>
              <div className="text-[12px] text-[#8A99A0]">Covers your monitor with a calm breathing countdown during breaks</div>
            </div>
            <Switch checked={settings.fullscreen_break} onChange={(v) => update('fullscreen_break', v)} label="Full-screen break screen" />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Auto-detect Focus threshold (%)</div>
              <div className="text-[12px] text-[#8A99A0]">Opens an automatic Focus session when 15m hits this % Productive</div>
            </div>
            <input
              type="number"
              min={50}
              max={95}
              value={Math.round(settings.auto_focus_ratio * 100)}
              onChange={(e) => update('auto_focus_ratio', Math.max(0.5, Math.min(0.95, (Number(e.target.value) || 75) / 100)))}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right"
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Rapid app-switching alert</div>
              <div className="text-[12px] text-[#8A99A0]">Sends a gentle nudge when switches exceed this count in 5 minutes</div>
            </div>
            <input
              type="number"
              min={3}
              max={25}
              value={settings.context_switch_threshold}
              onChange={(e) => update('context_switch_threshold', Math.max(3, Number(e.target.value) || 6))}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4] tabular-nums text-right"
            />
          </div>

          <div className="py-3.5 last:pb-1 flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Overwork reminder</div>
              <div className="text-[12px] text-[#8A99A0]">Alerts you once when working more than an hour past your daily goal</div>
            </div>
            <Switch checked={settings.overwork_alert} onChange={(v) => update('overwork_alert', v)} label="Overwork reminder" />
          </div>
        </section>
      )}

      {tab === 'ai' && (
        <section className="panel-surface p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#10B981]" />
            <h2 className="text-[14px] font-semibold text-[#EDF2F4]">OpenRouter AI Coach</h2>
          </div>
          <p className="text-[12px] text-[#8A99A0]">
            Powers Daily Reviews and natural-language chat over your last 7 days. Your key stays in local SQLite on your D: drive.
          </p>

          <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1.5">
            OpenRouter API Key
            <div className="flex items-center gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={settings.openrouter_api_key}
                onChange={(e) => update('openrouter_api_key', e.target.value)}
                placeholder="sk-or-v1-..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="p-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#8A99A0] hover:text-[#EDF2F4] cursor-pointer"
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1.5">
            Model
            <input
              list="openrouter-models"
              type="text"
              value={settings.openrouter_model}
              onChange={(e) => update('openrouter_model', e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[13px] text-[#EDF2F4]"
            />
            <datalist id="openrouter-models">
              {AI_MODEL_PRESETS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>

          <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#EDF2F4]">Auto-classify dual-use pages &amp; videos</div>
              <div className="text-[12px] text-[#8A99A0]">
                Checks unknown YouTube videos, chats, and social pages once using today&apos;s priorities, then caches locally forever
              </div>
            </div>
            <Switch
              checked={settings.ai_context_classifier}
              onChange={(v) => update('ai_context_classifier', v)}
              label="Auto-classify dual-use pages and videos"
            />
          </div>
        </section>
      )}

      {tab === 'calendars' && (
        <section className="panel-surface p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#FBBF24]" />
              <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Google Calendar & Outlook</h2>
            </div>
            {feeds.length > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncFeeds}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-[12px] text-[#EDF2F4] disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sync now
              </button>
            )}
          </div>

          <p className="text-[12px] text-[#8A99A0] leading-relaxed">
            Paste your secret iCal <code className="text-[#EDF2F4]">.ics</code> link from Google Calendar (Settings → Integrate calendar) or Outlook (Shared calendars → Publish). Syncs every 15 minutes with 2-minute meeting reminders.
          </p>

          <form onSubmit={handleAddFeed} className="grid grid-cols-1 sm:grid-cols-[140px_115px_1fr_auto] gap-2">
            <input
              type="text"
              value={feedName}
              onChange={(e) => setFeedName(e.target.value)}
              placeholder="Name (e.g. Work)"
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
            />
            <select
              value={feedProvider}
              onChange={(e) => setFeedProvider(e.target.value as CalendarProvider)}
              className="px-2.5 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
            >
              <option value="google">Google</option>
              <option value="outlook">Outlook</option>
              <option value="other">Other ICS</option>
            </select>
            <input
              type="url"
              value={feedUrl}
              onChange={(e) => setFeedUrl(e.target.value)}
              placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
            />
            <button
              type="submit"
              disabled={syncing || !feedName.trim() || !feedUrl.trim()}
              className="btn-brand px-3 py-2 rounded-lg text-[12px] flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>

          {feedMsg && <div className="text-[12px] text-[#34D399]">{feedMsg}</div>}

          {feeds.length > 0 && (
            <div className="flex flex-col divide-y divide-white/[0.055]">
              {feeds.map((f) => (
                <div key={f.id} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: f.color }} />
                      <span className="font-medium text-[#EDF2F4] truncate">{f.name}</span>
                      <span className="text-[11px] text-[#8A99A0] capitalize">{f.provider}</span>
                      <span className="text-[11px] text-[#5C6B73] tabular-nums">{f.event_count ?? 0} events</span>
                    </div>
                    <div className="text-[11px] mt-0.5" style={{ color: f.last_error ? '#F87171' : '#5C6B73' }}>
                      {f.last_error
                        ? f.last_error
                        : f.last_synced_at
                          ? `Last synced ${formatTimeOfDay(f.last_synced_at)}`
                          : 'Pending first sync'}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <Switch
                      checked={f.enabled === 1}
                      onChange={async (v) => {
                        await window.flowline.toggleCalendarFeed(f.id, v);
                        setFeeds(await window.flowline.getCalendarFeeds());
                        onRefresh();
                      }}
                      label={`Toggle ${f.name}`}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await window.flowline.deleteCalendarFeed(f.id);
                        setFeeds(await window.flowline.getCalendarFeeds());
                        onRefresh();
                      }}
                      className="p-1.5 rounded-lg text-[#8A99A0] hover:text-[#F87171] hover:bg-[#F87171]/10 cursor-pointer"
                      aria-label={`Remove ${f.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'data' && (
        <section className="panel-surface p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-[14px] font-semibold text-[#EDF2F4]">Local Storage</h2>
            <p className="text-[12px] text-[#8A99A0] mt-1">
              All activity logs, AI summaries, and settings are stored locally in SQLite on your D: drive.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.flowline.exportData('csv', 'month', localDayKey())}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[12px] text-[#EDF2F4] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export 30d CSV
            </button>
            <button
              type="button"
              onClick={() => window.flowline.exportData('json', 'month', localDayKey())}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[12px] text-[#EDF2F4] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export 30d JSON
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmText('');
                setResetOpen(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F87171]/12 hover:bg-[#F87171]/22 border border-[#F87171]/30 text-[12px] text-[#FCA5A5] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All Data
            </button>
          </div>
        </section>
      )}

      <dialog ref={resetDialogRef} aria-labelledby="reset-title" onCancel={(e) => { e.preventDefault(); setResetOpen(false); }}>
        <div className="panel-surface p-6 flex flex-col gap-4 shadow-2xl" style={{ borderColor: 'rgba(248,113,113,0.35)' }}>
          <h1 id="reset-title" className="text-[17px] font-semibold text-[#EDF2F4]">Delete all local history?</h1>
          <p className="text-[13px] text-[#8A99A0]">
            This permanently deletes all tracked events, sessions, AI summaries, and custom rules, then restores default rules. Type <strong className="text-[#EDF2F4]">RESET</strong> to confirm.
          </p>
          <input
            autoFocus
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="RESET"
            className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetOpen(false)}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[13px] text-[#EDF2F4] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmText.trim().toUpperCase() !== 'RESET'}
              onClick={confirmReset}
              className="px-4 py-2 rounded-xl bg-[#F87171] hover:bg-[#EF4444] disabled:opacity-40 disabled:cursor-not-allowed text-[#1F070A] text-[13px] font-semibold cursor-pointer"
            >
              Delete everything
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

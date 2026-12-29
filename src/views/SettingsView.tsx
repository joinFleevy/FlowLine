import { useEffect, useRef, useState } from 'react';
import { Calendar, Download, Eye, EyeOff, Plus, RefreshCw, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { Switch } from '../components/Switch';
import { formatTimeOfDay, localDayKey } from '../lib/format';
import type { AppSettings, CalendarFeed, CalendarProvider, PillMode } from '../types/flowline';

const AI_MODEL_PRESETS = [
  'openai/gpt-4o-mini',
  'google/gemini-3.1-flash-lite',
  'deepseek/deepseek-v3.2',
  'google/gemini-3-flash-preview',
];

interface SettingsViewProps {
  onRefresh: () => void;
}

export function SettingsView({ onRefresh }: SettingsViewProps) {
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
      setFeedMsg(res.errors.length > 0 ? res.errors.join(' · ') : `Synced ${res.synced} feed(s)`);
      onRefresh();
    } finally {
      setSyncing(false);
    }
  };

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

  const confirmReset = async () => {
    if (confirmText.trim().toUpperCase() !== 'RESET') return;
    await window.flowline.resetAllData();
    setResetOpen(false);
    setConfirmText('');
    onRefresh();
  };

  if (!settings) return null;

  return (
    <div className="max-w-[820px] mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <p className="text-[13px] text-[#8D9A9E]">
          All settings and tracked history are saved locally on your D: drive.
        </p>
        {savedNotice && <span className="text-[12px] text-[#34D399]">Saved</span>}
      </div>

      <section className="panel-surface p-5 flex flex-col divide-y divide-white/[0.06]">
        <h2 className="text-[14px] font-semibold text-[#EEF2F3] pb-3">Work & Tracking Thresholds</h2>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Daily work target (hours)</div>
            <div className="text-[12px] text-[#8D9A9E]">Used for progress bar, chart target line, and alerts</div>
          </div>
          <input
            type="number"
            min={1}
            max={16}
            step={0.5}
            value={settings.daily_target_min / 60}
            onChange={(e) => update('daily_target_min', Math.round((Number(e.target.value) || 8) * 60))}
            className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right"
          />
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Auto-Focus minimum ratio (%)</div>
            <div className="text-[12px] text-[#8D9A9E]">Focus app share needed to auto-open a Focus session</div>
          </div>
          <input
            type="number"
            min={50}
            max={95}
            value={Math.round(settings.auto_focus_ratio * 100)}
            onChange={(e) => update('auto_focus_ratio', Math.max(0.5, Math.min(0.95, (Number(e.target.value) || 75) / 100)))}
            className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right"
          />
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Idle / AFK threshold (minutes)</div>
            <div className="text-[12px] text-[#8D9A9E]">Applies immediately without restarting</div>
          </div>
          <input
            type="number"
            min={1}
            max={15}
            value={Math.round(settings.idle_threshold_sec / 60)}
            onChange={(e) => update('idle_threshold_sec', Math.max(60, (Number(e.target.value) || 3) * 60))}
            className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right"
          />
        </div>
      </section>

      <section className="panel-surface p-5 flex flex-col divide-y divide-white/[0.06]">
        <h2 className="text-[14px] font-semibold text-[#EEF2F3] pb-3">Coaching & Smart Alerts</h2>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Smart Break reminder (minutes)</div>
            <div className="text-[12px] text-[#8D9A9E]">Notify after this many continuous active minutes</div>
          </div>
          <input
            type="number"
            min={15}
            max={180}
            value={settings.smart_break_min}
            onChange={(e) => update('smart_break_min', Math.max(15, Number(e.target.value) || 60))}
            className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right"
          />
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Full-screen break overlay</div>
            <div className="text-[12px] text-[#8D9A9E]">Cover screen during scheduled breaks</div>
          </div>
          <Switch
            checked={settings.fullscreen_break}
            onChange={(v) => update('fullscreen_break', v)}
            label="Full-screen break overlay"
          />
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Context-switch alert threshold</div>
            <div className="text-[12px] text-[#8D9A9E]">Switches within 5 minutes that trigger a nudge</div>
          </div>
          <input
            type="number"
            min={3}
            max={25}
            value={settings.context_switch_threshold}
            onChange={(e) => update('context_switch_threshold', Math.max(3, Number(e.target.value) || 6))}
            className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3] tabular-nums text-right"
          />
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Overwork alert</div>
            <div className="text-[12px] text-[#8D9A9E]">Warn when working more than 1 hour past your daily target</div>
          </div>
          <Switch
            checked={settings.overwork_alert}
            onChange={(v) => update('overwork_alert', v)}
            label="Overwork alert"
          />
        </div>
      </section>

      <section className="panel-surface p-5 flex flex-col divide-y divide-white/[0.06]">
        <h2 className="text-[14px] font-semibold text-[#EEF2F3] pb-3">Floating Pill & Windows</h2>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Show Floating Pill</div>
            <div className="text-[12px] text-[#8D9A9E]">Always-on-top corner indicator (right-click pill for menu)</div>
          </div>
          <Switch
            checked={settings.pill_visible}
            onChange={(v) => update('pill_visible', v)}
            label="Show Floating Pill"
          />
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Pill Display Mode</div>
            <div className="text-[12px] text-[#8D9A9E]">Choose what appears on your screen</div>
          </div>
          <select
            value={settings.pill_mode}
            onChange={(e) => update('pill_mode', e.target.value as PillMode)}
            className="px-3 py-1.5 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3]"
          >
            <option value="timer">Focus Timer</option>
            <option value="work">Work Hours</option>
            <option value="expanded">Expanded</option>
            <option value="minimal">Minimal Orb</option>
          </select>
        </div>

        <div className="py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium text-[#EEF2F3]">Start with Windows</div>
            <div className="text-[12px] text-[#8D9A9E]">Launch silently in the tray on login</div>
          </div>
          <Switch
            checked={settings.start_with_windows}
            onChange={(v) => update('start_with_windows', v)}
            label="Start with Windows"
          />
        </div>
      </section>

      <section className="panel-surface p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#34D399]" />
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">AI Coach (OpenRouter)</h2>
        </div>

        <div className="flex flex-col gap-3">
          <label className="text-[12px] text-[#8D9A9E] flex flex-col gap-1">
            OpenRouter API Key (stored strictly in local SQLite on D:)
            <div className="flex items-center gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={settings.openrouter_api_key}
                onChange={(e) => update('openrouter_api_key', e.target.value)}
                placeholder="sk-or-v1-..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="p-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <label className="text-[12px] text-[#8D9A9E] flex flex-col gap-1">
            Model
            <input
              list="openrouter-models"
              type="text"
              value={settings.openrouter_model}
              onChange={(e) => update('openrouter_model', e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[13px] text-[#EEF2F3]"
            />
            <datalist id="openrouter-models">
              {AI_MODEL_PRESETS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>
      </section>

      <section className="panel-surface p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#F59E0B]" />
            <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Calendar Sync (Google & Outlook)</h2>
          </div>
          {feeds.length > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncFeeds}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-[12px] text-[#EEF2F3] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync now
            </button>
          )}
        </div>

        <p className="text-[12px] text-[#8D9A9E]">
          Paste your secret iCal <code className="text-[#EEF2F3]">.ics</code> URL from Google Calendar (Settings → Integrate calendar) or Outlook (Shared calendars → Publish). Syncs every 15 minutes with 2-minute meeting reminders.
        </p>

        <form onSubmit={handleAddFeed} className="grid grid-cols-1 sm:grid-cols-[150px_120px_1fr_auto] gap-2">
          <input
            type="text"
            value={feedName}
            onChange={(e) => setFeedName(e.target.value)}
            placeholder="Label (e.g. Work)"
            className="px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[12px] text-[#EEF2F3]"
          />
          <select
            value={feedProvider}
            onChange={(e) => setFeedProvider(e.target.value as CalendarProvider)}
            className="px-2.5 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[12px] text-[#EEF2F3]"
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
            className="px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[12px] text-[#EEF2F3]"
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
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {feeds.map((f) => (
              <div key={f.id} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: f.color }} />
                    <span className="font-medium text-[#EEF2F3] truncate">{f.name}</span>
                    <span className="text-[11px] text-[#8D9A9E] capitalize">{f.provider}</span>
                    <span className="text-[11px] text-[#5F6D72] tabular-nums">{f.event_count ?? 0} events</span>
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: f.last_error ? '#FB7185' : '#5F6D72' }}>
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
                    className="p-1.5 rounded-lg text-[#8D9A9E] hover:text-[#FB7185] hover:bg-[#F43F5E]/10 cursor-pointer"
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

      <section className="panel-surface p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Local Data</h2>
          <p className="text-[12px] text-[#8D9A9E] mt-0.5">Export your last 30 days or clear all recorded history.</p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.flowline.exportData('json', 'month', localDayKey())}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[12px] text-[#EEF2F3] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmText('');
              setResetOpen(true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 border border-[#F43F5E]/30 text-[12px] text-[#FB7185] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Data
          </button>
        </div>
      </section>

      <dialog ref={resetDialogRef} aria-labelledby="reset-title" onCancel={(e) => { e.preventDefault(); setResetOpen(false); }}>
        <div className="panel-surface p-6 flex flex-col gap-4 shadow-2xl" style={{ borderColor: 'rgba(244,63,94,0.35)' }}>
          <h1 id="reset-title" className="text-[17px] font-semibold text-[#EEF2F3]">Reset all local data?</h1>
          <p className="text-[13px] text-[#8D9A9E]">
            This permanently deletes all recorded activity events, sessions, metrics, and custom rules, and restores default rules. Type <strong className="text-[#EEF2F3]">RESET</strong> to confirm.
          </p>
          <input
            autoFocus
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="RESET"
            className="px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[#EEF2F3] text-[13px]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetOpen(false)}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[13px] text-[#EEF2F3] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmText.trim().toUpperCase() !== 'RESET'}
              onClick={confirmReset}
              className="px-4 py-2 rounded-xl bg-[#F43F5E] hover:bg-[#E11D48] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-medium cursor-pointer"
            >
              Delete everything
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

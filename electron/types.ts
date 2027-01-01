export type Mode = 'focus' | 'neutral' | 'distraction';
export type ActivityMode = Mode | 'idle';
export type ActivityKind = 'video' | 'messaging' | 'work' | 'other';
export type BlockPolicy = 'never' | 'focus_only' | 'always';
export type MatchType = 'app' | 'domain' | 'url_path' | 'title_keyword';
export type SessionKind = 'focus' | 'break' | 'meeting';
export type SessionSource = 'auto' | 'manual';
export type SessionStatus = 'active' | 'completed' | 'cancelled';
export type PillMode = 'timer' | 'work' | 'expanded' | 'minimal';
export type ThemeMode = 'dark' | 'light' | 'system';
export type ReportRange = 'day' | 'week' | 'month';
export type BlockerAction =
  | 'triggered'
  | 'back_to_work'
  | 'allowlisted'
  | 'work_pass'
  | 'session_ended'
  | 'blocker_disabled'
  | 'auto_minimized';

export interface ContextClassification {
  id: number;
  target_key: string;
  item_title: string;
  url_path: string | null;
  mode: Mode;
  category_slug: string;
  source: 'manual' | 'ai';
  reason: string | null;
  updated_at: number;
}

export interface Category {
  id: number;
  slug: string;
  name: string;
  color: string;
  default_mode: Mode;
  is_work: number;
  sort_order: number;
}

export interface Rule {
  id: number;
  match_type: MatchType;
  pattern: string;
  domain_scope: string | null;
  category_id: number;
  mode: Mode;
  block_policy: BlockPolicy;
  priority: number;
  is_seeded: number;
  created_at: number;
  category_slug?: string;
  category_name?: string;
  category_color?: string;
}

export interface ActivityEvent {
  id: number;
  start_ts: number;
  end_ts: number;
  duration_ms: number;
  app_name: string;
  window_title: string;
  url: string | null;
  domain: string | null;
  category_id: number | null;
  category_slug?: string;
  category_name?: string;
  category_color?: string;
  mode: ActivityMode;
  is_context_switch: number;
  is_incognito: number;
  session_id: number | null;
}

export interface Session {
  id: number;
  kind: SessionKind;
  source: SessionSource;
  goal: string | null;
  start_ts: number;
  end_ts: number | null;
  target_end_ts: number | null;
  duration_ms: number;
  focus_score: number | null;
  context_switches: number;
  distraction_ms: number;
  blocker_enabled: number;
  status: SessionStatus;
}

export interface DailyMetrics {
  day: string;
  focus_score: number | null;
  focus_ms: number;
  work_ms: number;
  neutral_ms: number;
  distraction_ms: number;
  break_ms: number;
  meeting_ms: number;
  idle_ms: number;
  context_switches: number;
  longest_streak_ms: number;
  updated_at: number;
}

export interface BlockerEvent {
  id: number;
  ts: number;
  session_id: number | null;
  app_name: string;
  domain: string | null;
  action: BlockerAction;
  waited_urge_sec: number;
}

export interface PrioritySubtask {
  id: number;
  priority_id: number;
  title: string;
  is_done: number;
  position: number;
  created_at: number;
}

export interface NoteItem {
  id: number;
  title: string;
  content_html: string;
  plain_text: string;
  tags: string[];
  is_pinned: number;
  is_favorite: number;
  is_archived: number;
  created_at: number;
  updated_at: number;
}

export interface UpsertNoteInput {
  id?: number;
  title?: string;
  content_html?: string;
  plain_text?: string;
  tags?: string[];
  is_pinned?: number;
  is_favorite?: number;
  is_archived?: number;
}

export interface DailyPriority {
  id: number;
  day: string;
  title: string;
  position: number;
  is_active: number;
  is_done: number;
  tracked_ms: number;
  earned_pass_min: number;
  completed_at: number | null;
  created_at: number;
  subtasks: PrioritySubtask[];
}

export interface ProjectItem {
  id: number;
  name: string;
  color: string;
  patterns: string[];
  is_work: number;
  created_at: number;
}

export interface UpsertProjectInput {
  id?: number;
  name: string;
  color?: string;
  patterns: string[];
  is_work?: number;
}

export interface ProjectBreakdownItem {
  project_id: number;
  name: string;
  color: string;
  total_ms: number;
  pct: number;
}

export interface QuickFiller {
  id: number;
  title: string;
  is_done: number;
  position: number;
  created_at: number;
  completed_at: number | null;
}

export interface WrapUpRecord {
  day: string;
  focus_score: number | null;
  priorities_done: number;
  priorities_total: number;
  biggest_leak: string | null;
  ai_suggestion: string | null;
  tomorrow_planned: number;
  completed_at: number;
}

export interface ChronotypeSummary {
  peak_window: { start_hour: number; end_hour: number; focus_min: number } | null;
  cliff_window: { start_hour: number; end_hour: number; distraction_min: number } | null;
  advice: string;
}

export interface DataInfo {
  db_path: string;
  data_dir: string;
  is_packaged: boolean;
}

export interface AppSettings {
  daily_target_min: number;
  workdays: number[];
  work_start_hour: number;
  work_end_hour: number;
  day_rollover_hour: number;
  auto_guard_work_hours: boolean;
  auto_detect_games: boolean;
  morning_plan_enabled: boolean;
  day_off_date: string | null;
  morning_plan_dismissed_day: string | null;
  eod_wrapup_enabled: boolean;
  eod_wrapup_dismissed_day: string | null;
  comms_batching_enabled: boolean;
  comms_window_every_min: number;
  comms_window_duration_min: number;
  comms_microcheck_enabled: boolean;
  comms_microcheck_threshold: number;
  wind_down_enabled: boolean;
  wind_down_hour: number;
  wind_down_block_distractions: boolean;
  quick_capture_shortcut: string;
  auto_focus_ratio: number;
  auto_focus_min_sec: number;
  idle_threshold_sec: number;
  smart_break_min: number;
  break_duration_min: number;
  fullscreen_break: boolean;
  context_switch_threshold: number;
  blocker_grace_sec: number;
  urge_surfing_enabled: boolean;
  urge_surfing_sec: number;
  hard_mode_minimize: boolean;
  silent_mode: boolean;
  pill_mode: PillMode;
  pill_visible: boolean;
  pill_position: { x: number; y: number } | null;
  theme: ThemeMode;
  overwork_alert: boolean;
  start_with_windows: boolean;
  openrouter_api_key: string;
  openrouter_model: string;
  ai_context_classifier: boolean;
  telegram_bot_token: string;
  telegram_chat_id: string;
  telegram_daily_enabled: boolean;
  telegram_daily_hour: number;
  telegram_last_sent_day: string | null;
  webhook_url: string;
  onboarding_completed: boolean;
}

export interface AiSummary {
  day: string;
  summary_md: string;
  model: string;
  generated_at: number;
}

export interface AiMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  created_at: number;
}

export type CalendarProvider = 'google' | 'outlook' | 'other';

export interface CalendarFeed {
  id: number;
  name: string;
  provider: CalendarProvider;
  ics_url: string;
  color: string;
  enabled: number;
  last_synced_at: number | null;
  last_error: string | null;
  created_at: number;
  event_count?: number;
}

export interface CalendarEvent {
  id: number;
  feed_id: number;
  feed_name?: string;
  feed_color?: string;
  uid: string;
  title: string;
  start_ts: number;
  end_ts: number;
  is_all_day: number;
  location: string | null;
  join_url: string | null;
  status: string;
}

export interface WatcherEvent {
  type: 'activity' | 'idle' | 'heartbeat' | 'error' | 'pong';
  ts: number;
  hwnd?: number;
  pid?: number;
  app_name?: string;
  exe_path?: string;
  window_title?: string;
  url?: string | null;
  domain?: string | null;
  is_incognito?: boolean;
  is_fullscreen?: boolean;
  idle_ms?: number;
  message?: string;
}

export interface LiveState {
  ts: number;
  current_day: string;
  day_rollover_hour: number;
  daily_target_min: number;
  status: 'focus' | 'break' | 'meeting' | 'distracted' | 'idle' | 'neutral';
  current_app: string;
  current_domain: string | null;
  current_title: string;
  current_category_name: string;
  current_category_color: string;
  current_mode: ActivityMode;
  current_project: { id: number; name: string; color: string } | null;
  active_session: Session | null;
  time_since_break_ms: number;
  switches_5m: number;
  today: DailyMetrics;
  yesterday_score: number | null;
  silent_mode: boolean;
  pill_mode: PillMode;
  theme: ThemeMode;
  resolved_theme: 'dark' | 'light';
  blocker_grace_remaining_sec: number;
  blocker_disabled_for_session: boolean;
  watcher_connected: boolean;
  in_work_hours: boolean;
  in_wind_down: boolean;
  guard_active: boolean;
  is_day_off: boolean;
  active_priority: DailyPriority | null;
  today_priorities: DailyPriority[];
  priorities_done_count: number;
  priorities_total_count: number;
  earned_pass_min: number;
  morning_plan_due: boolean;
  wrap_up_due: boolean;
  onboarding_due: boolean;
  active_work_pass: { target: string; remaining_sec: number } | null;
  comms_window: { active: boolean; remaining_sec: number; next_in_min: number } | null;
  comms_radar_count_15m: number;
  quick_fillers: QuickFiller[];
}

export interface BlockerPrompt {
  app_name: string;
  domain: string | null;
  window_title: string;
  hwnd: number;
  goal: string | null;
  wasted_today_ms: number;
  urge_surfing_sec: number;
  hard_mode: boolean;
  is_dual_use: boolean;
  session_id: number | null;
  next_filler?: { id: number; title: string } | null;
  comms_next_window_min?: number | null;
  reason_banner?: string | null;
}

export interface BreakPrompt {
  duration_min: number;
  started_ts: number;
  continuous_work_min: number;
}

export interface AppTitleDetail {
  title: string;
  url: string | null;
  total_ms: number;
  visits: number;
  mode: ActivityMode;
  override_source: 'manual' | 'ai' | null;
}

export interface ActivityBreakdownItem {
  key: string;
  title: string;
  app_name: string;
  domain: string | null;
  url: string | null;
  kind: ActivityKind;
  category_name: string;
  category_color: string;
  mode: ActivityMode;
  total_ms: number;
  visits: number;
  last_ts: number;
}

export interface AppStat {
  key: string;
  app_name: string;
  domain: string | null;
  total_ms: number;
  sessions_count: number;
  category_id: number | null;
  category_name: string;
  category_color: string;
  mode: ActivityMode;
  block_policy: BlockPolicy;
  last_title: string;
  split_label?: 'Work' | 'Distracting';
  details: AppTitleDetail[];
}

export interface DaySummary {
  day: string;
  metrics: DailyMetrics;
  yesterday_score: number | null;
  sessions: Session[];
  categories: Array<{
    category_id: number;
    slug: string;
    name: string;
    color: string;
    default_mode: Mode;
    total_ms: number;
    pct: number;
  }>;
  top_productive: AppStat[];
  top_wasters: AppStat[];
  top_apps: AppStat[];
  activity_breakdown: ActivityBreakdownItem[];
  priorities: DailyPriority[];
  earned_pass_min: number;
}

export interface ReportData {
  range: ReportRange;
  start_day: string;
  end_day: string;
  daily_series: DailyMetrics[];
  totals: {
    focus_ms: number;
    work_ms: number;
    neutral_ms: number;
    distraction_ms: number;
    break_ms: number;
    meeting_ms: number;
    idle_ms: number;
    context_switches: number;
    avg_focus_score: number | null;
  };
  previous_totals: {
    focus_ms: number;
    work_ms: number;
    distraction_ms: number;
    context_switches: number;
    avg_focus_score: number | null;
  };
  insights: {
    active_days: number;
    avg_daily_focus_ms: number;
    longest_streak_ms: number;
    focus_sessions_count: number;
    peak_focus_hour: { hour: number; focus_min: number } | null;
    worst_leak_hour: { hour: number; distraction_min: number } | null;
    priorities_done: number;
    priorities_total: number;
    blocker_saves: number;
    blocker_triggers: number;
  };
  daily_priorities: Record<string, { done: number; total: number }>;
  categories: Array<{
    category_id: number;
    slug: string;
    name: string;
    color: string;
    default_mode: Mode;
    total_ms: number;
    pct: number;
  }>;
  project_breakdown: ProjectBreakdownItem[];
  chronotype: ChronotypeSummary;
  peak_hours: Array<{
    hour: number;
    focus_min: number;
    work_min: number;
    distraction_min: number;
  }>;
  top_productive: AppStat[];
  top_wasters: AppStat[];
  top_apps: AppStat[];
  activity_breakdown: ActivityBreakdownItem[];
}

export interface UpsertRuleInput {
  id?: number;
  match_type: MatchType;
  pattern: string;
  domain_scope?: string | null;
  category_id: number;
  mode: Mode;
  block_policy: BlockPolicy;
  priority?: number;
}

export interface FlowlineApi {
  getLiveState: () => Promise<LiveState>;
  getDaySummary: (day: string) => Promise<DaySummary>;
  getDayTimeline: (day: string) => Promise<{ events: ActivityEvent[]; sessions: Session[] }>;
  getReport: (range: ReportRange, anchorDay: string) => Promise<ReportData>;
  getCategories: () => Promise<Category[]>;
  getRules: () => Promise<Rule[]>;
  getObservedApps: () => Promise<AppStat[]>;
  upsertRule: (input: UpsertRuleInput) => Promise<Rule>;
  deleteRule: (id: number) => Promise<void>;
  getBlockerEvents: (limit?: number) => Promise<BlockerEvent[]>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  startFocus: (opts: { durationMin: number; goal?: string; blockerEnabled?: boolean }) => Promise<Session>;
  startBreak: (durationMin?: number, fullscreen?: boolean) => Promise<Session>;
  endActiveSession: () => Promise<void>;
  toggleSilentMode: () => Promise<boolean>;
  setPillMode: (mode: PillMode) => Promise<void>;
  setPillVisible: (visible: boolean) => Promise<void>;
  getPillBounds: () => Promise<{ x: number; y: number; width: number; height: number } | null>;
  setPillPosition: (x: number, y: number) => Promise<void>;
  setPillMetrics: (metrics: { width: number; expandedHeight: number }) => Promise<void>;
  setPillInputFocused: (focused: boolean) => Promise<void>;
  collapsePill: () => Promise<void>;
  showDashboard: () => Promise<void>;
  showPillMenu: () => Promise<void>;
  respondBlocker: (
    choice: 'back_to_work' | 'do_filler' | 'allowlist' | 'work_pass_5' | 'work_pass_10' | 'end_session' | 'disable_blocker',
    waitedSec: number,
  ) => Promise<void>;
  setContextOverride: (input: {
    app_name: string;
    domain: string | null;
    title: string;
    url?: string | null;
    mode: Mode;
  }) => Promise<void>;
  getContextClassifications: () => Promise<ContextClassification[]>;
  deleteContextClassification: (id: number) => Promise<void>;
  getBlockerPrompt: () => Promise<BlockerPrompt | null>;
  respondBreak: (choice: 'extend' | 'skip' | 'done') => Promise<void>;
  getBreakPrompt: () => Promise<BreakPrompt | null>;
  exportData: (format: 'csv' | 'json', range: ReportRange, anchorDay: string) => Promise<{ ok: boolean; path?: string; cancelled?: boolean }>;
  resetAllData: () => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  getAiSummary: (day: string) => Promise<AiSummary | null>;
  generateAiSummary: (day: string) => Promise<AiSummary>;
  getAiMessages: () => Promise<AiMessage[]>;
  sendAiChat: (message: string, anchorDay: string) => Promise<AiMessage>;
  clearAiChat: () => Promise<void>;
  getCalendarFeeds: () => Promise<CalendarFeed[]>;
  addCalendarFeed: (input: { name: string; provider: CalendarProvider; ics_url: string; color?: string }) => Promise<CalendarFeed>;
  toggleCalendarFeed: (id: number, enabled: boolean) => Promise<void>;
  deleteCalendarFeed: (id: number) => Promise<void>;
  syncCalendarFeeds: () => Promise<{ synced: number; errors: string[] }>;
  getDayCalendarEvents: (day: string) => Promise<CalendarEvent[]>;
  getDayPriorities: (day: string) => Promise<DailyPriority[]>;
  getCarryOverPriorities: (day: string) => Promise<DailyPriority[]>;
  saveMorningPlan: (day: string, titles: string[]) => Promise<DailyPriority[]>;
  dismissMorningPlan: (day: string) => Promise<void>;
  addDayPriority: (day: string, title: string) => Promise<DailyPriority | null>;
  setActivePriority: (day: string, id: number) => Promise<DailyPriority[]>;
  togglePriorityDone: (id: number) => Promise<DailyPriority[]>;
  deletePriority: (id: number) => Promise<DailyPriority[]>;
  addPrioritySubtask: (priorityId: number, title: string) => Promise<DailyPriority[]>;
  togglePrioritySubtask: (subtaskId: number) => Promise<DailyPriority[]>;
  deletePrioritySubtask: (subtaskId: number) => Promise<DailyPriority[]>;
  getNotes: () => Promise<NoteItem[]>;
  createNote: (input?: Partial<UpsertNoteInput>) => Promise<NoteItem>;
  updateNote: (id: number, patch: Partial<UpsertNoteInput>) => Promise<NoteItem | null>;
  deleteNote: (id: number) => Promise<void>;
  sendNoteToMission: (noteId: number, day?: string) => Promise<DailyPriority | null>;
  toggleDayOff: (day?: string) => Promise<boolean>;
  getProjects: () => Promise<ProjectItem[]>;
  upsertProject: (input: UpsertProjectInput) => Promise<ProjectItem>;
  deleteProject: (id: number) => Promise<void>;
  getQuickFillers: () => Promise<QuickFiller[]>;
  addQuickFiller: (title: string) => Promise<QuickFiller[]>;
  toggleQuickFiller: (id: number) => Promise<QuickFiller[]>;
  deleteQuickFiller: (id: number) => Promise<QuickFiller[]>;
  clearDoneFillers: () => Promise<QuickFiller[]>;
  getWrapUp: (day: string) => Promise<WrapUpRecord | null>;
  completeWrapUp: (input: { day: string; tomorrow_titles: string[]; ai_suggestion?: string | null }) => Promise<WrapUpRecord>;
  dismissWrapUp: (day: string) => Promise<void>;
  generateWrapUpSuggestion: (day: string) => Promise<string>;
  submitQuickCapture: (dest: 'filler' | 'priority' | 'note', text: string) => Promise<{ ok: boolean; error?: string }>;
  closeQuickCapture: () => Promise<void>;
  sendTestScorecard: (day?: string) => Promise<{ ok: boolean; telegram?: string; webhook?: string; error?: string }>;
  getDataInfo: () => Promise<DataInfo>;
  openDataFolder: () => Promise<void>;
  onLiveState: (cb: (state: LiveState) => void) => () => void;
  onBlockerPrompt: (cb: (prompt: BlockerPrompt | null) => void) => () => void;
  onBreakPrompt: (cb: (prompt: BreakPrompt | null) => void) => () => void;
  onNavigate: (cb: (view: string) => void) => () => void;
  onPillState: (cb: (state: { expanded: boolean; direction: 'down' | 'up'; tab?: 'subtasks' | 'fillers' }) => void) => () => void;
  onOpenWrapUp: (cb: () => void) => () => void;
}

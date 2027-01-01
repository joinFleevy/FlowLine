import type { AppSettings, BlockPolicy, MatchType, Mode } from './types';

export interface SeedCategory {
  slug: string;
  name: string;
  color: string;
  default_mode: Mode;
  is_work: number;
  sort_order: number;
}

export interface SeedRule {
  match_type: MatchType;
  pattern: string;
  domain_scope?: string | null;
  category_slug: string;
  mode: Mode;
  block_policy: BlockPolicy;
  priority: number;
}

export const DEFAULT_CATEGORIES: SeedCategory[] = [
  { slug: 'coding', name: 'Coding', color: '#60A5FA', default_mode: 'focus', is_work: 1, sort_order: 1 },
  { slug: 'design', name: 'Design', color: '#C084FC', default_mode: 'focus', is_work: 1, sort_order: 2 },
  { slug: 'writing', name: 'Writing & Docs', color: '#2DD4BF', default_mode: 'focus', is_work: 1, sort_order: 3 },
  { slug: 'meetings', name: 'Meetings & Comms', color: '#FBBF24', default_mode: 'neutral', is_work: 1, sort_order: 4 },
  { slug: 'browsing', name: 'Browsing', color: '#64748B', default_mode: 'neutral', is_work: 1, sort_order: 5 },
  { slug: 'breaks', name: 'Breaks', color: '#86EFAC', default_mode: 'neutral', is_work: 0, sort_order: 6 },
  { slug: 'distractions', name: 'Distractions', color: '#F87171', default_mode: 'distraction', is_work: 0, sort_order: 7 },
];

export const DEFAULT_SETTINGS: AppSettings = {
  daily_target_min: 480,
  workdays: [1, 2, 3, 4, 5],
  work_start_hour: 9,
  work_end_hour: 18,
  day_rollover_hour: 5,
  auto_guard_work_hours: true,
  auto_detect_games: true,
  morning_plan_enabled: true,
  day_off_date: null,
  morning_plan_dismissed_day: null,
  eod_wrapup_enabled: true,
  eod_wrapup_dismissed_day: null,
  comms_batching_enabled: false,
  comms_window_every_min: 90,
  comms_window_duration_min: 10,
  comms_microcheck_enabled: true,
  comms_microcheck_threshold: 3,
  wind_down_enabled: false,
  wind_down_hour: 23,
  wind_down_block_distractions: true,
  quick_capture_shortcut: 'Alt+Shift+N',
  auto_focus_ratio: 0.75,
  auto_focus_min_sec: 900,
  idle_threshold_sec: 180,
  smart_break_min: 60,
  break_duration_min: 10,
  fullscreen_break: false,
  context_switch_threshold: 6,
  blocker_grace_sec: 15,
  urge_surfing_enabled: true,
  urge_surfing_sec: 10,
  hard_mode_minimize: false,
  silent_mode: false,
  pill_mode: 'timer',
  pill_visible: true,
  pill_position: null,
  theme: 'dark',
  overwork_alert: true,
  start_with_windows: false,
  openrouter_api_key: '',
  openrouter_model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  ai_context_classifier: true,
  telegram_bot_token: '',
  telegram_chat_id: '',
  telegram_daily_enabled: false,
  telegram_daily_hour: 21,
  telegram_last_sent_day: null,
  webhook_url: '',
  onboarding_completed: false,
};

export const DEFAULT_RULES: SeedRule[] = [
  // High-priority URL-path rules separating Work surfaces from Scrolling traps on dual-use sites
  { match_type: 'url_path', pattern: 'instagram.com/direct', category_slug: 'meetings', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'instagram.com/reels', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 230 },
  { match_type: 'url_path', pattern: 'instagram.com/explore', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 230 },
  { match_type: 'url_path', pattern: 'instagram.com/stories', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 230 },
  { match_type: 'url_path', pattern: 'youtube.com/shorts', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 230 },
  { match_type: 'url_path', pattern: 'studio.youtube.com', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'x.com/messages', category_slug: 'meetings', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'x.com/compose', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'twitter.com/messages', category_slug: 'meetings', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'linkedin.com/messaging', category_slug: 'meetings', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'linkedin.com/feed', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 220 },
  { match_type: 'url_path', pattern: 'business.facebook.com', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'adsmanager.facebook.com', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 220 },
  { match_type: 'url_path', pattern: 'facebook.com/reel', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 230 },

  // High-priority educational overrides on YouTube
  { match_type: 'title_keyword', pattern: 'tutorial', domain_scope: 'youtube.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 200 },
  { match_type: 'title_keyword', pattern: 'course', domain_scope: 'youtube.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 200 },
  { match_type: 'title_keyword', pattern: 'coding', domain_scope: 'youtube.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 200 },
  { match_type: 'title_keyword', pattern: 'programming', domain_scope: 'youtube.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 200 },
  { match_type: 'title_keyword', pattern: 'documentation', domain_scope: 'youtube.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 200 },

  // Coding & Engineering desktop apps
  { match_type: 'app', pattern: 'Code.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'cursor.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'antigravity.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'T3 Code (Beta).exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'T3 Code.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Claude.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Warp.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'wezterm-gui.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'alacritty.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Windsurf.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'devenv.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'rider64.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'pycharm64.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'webstorm64.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'idea64.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'WindowsTerminal.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'pwsh.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'powershell.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'cmd.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Docker Desktop.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Postman.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'godot.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Godot_v4.8-stable_win64.exe', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 100 },

  // Design & Creative desktop apps
  { match_type: 'app', pattern: 'Figma.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'blender.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Photoshop.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Illustrator.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'AfterFX.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Adobe Premiere Pro.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Resolve.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'audacity.exe', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 100 },

  // Writing & Docs desktop apps
  { match_type: 'app', pattern: 'Obsidian.exe', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Notion.exe', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'WINWORD.EXE', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'EXCEL.EXE', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'POWERPNT.EXE', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 100 },

  // Meetings & Comms desktop apps
  { match_type: 'app', pattern: 'Zoom.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Teams.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'ms-teams.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Slack.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'OUTLOOK.EXE', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Thunderbird.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 100 },
  { match_type: 'app', pattern: 'Discord.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Telegram.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'AyuGram.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'WhatsApp.exe', category_slug: 'meetings', mode: 'neutral', block_policy: 'focus_only', priority: 100 },

  // Distracting desktop apps
  { match_type: 'app', pattern: 'steam.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'steamwebhelper.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'EpicGamesLauncher.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'RainbowSix.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'RainbowSix_BE.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Valorant-Win64-Shipping.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'League of Legends.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'cs2.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'FortniteClient-Win64-Shipping.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'RobloxPlayerBeta.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Minecraft.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Bannerlord.BLSE.LauncherEx.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Bannerlord.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Bannerlord_BE.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'Overwolf.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },
  { match_type: 'app', pattern: 'OverwolfLauncher.exe', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 100 },

  // Productive domains
  { match_type: 'domain', pattern: 'github.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'gitlab.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'localhost', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'sslip.io', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'nip.io', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'vercel.app', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'netlify.app', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'pages.dev', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'ngrok-free.app', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'trycloudflare.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'stackoverflow.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'developer.mozilla.org', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'supabase.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'dash.cloudflare.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'vercel.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'figma.com', category_slug: 'design', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'linear.app', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'notion.so', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'docs.google.com', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'sheets.google.com', category_slug: 'writing', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'chatgpt.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'claude.ai', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'gemini.google.com', category_slug: 'coding', mode: 'focus', block_policy: 'never', priority: 120 },

  // Meeting & comms domains
  { match_type: 'domain', pattern: 'meet.google.com', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'zoom.us', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'mail.google.com', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'calendar.google.com', category_slug: 'writing', mode: 'neutral', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'slack.com', category_slug: 'meetings', mode: 'neutral', block_policy: 'never', priority: 120 },
  { match_type: 'domain', pattern: 'web.whatsapp.com', category_slug: 'meetings', mode: 'neutral', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'web.telegram.org', category_slug: 'meetings', mode: 'neutral', block_policy: 'focus_only', priority: 120 },

  // Distraction domains
  { match_type: 'domain', pattern: 'youtube.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'x.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'twitter.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'reddit.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'instagram.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'tiktok.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'facebook.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'netflix.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'twitch.tv', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'discord.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
  { match_type: 'domain', pattern: 'news.ycombinator.com', category_slug: 'distractions', mode: 'distraction', block_policy: 'focus_only', priority: 120 },
];

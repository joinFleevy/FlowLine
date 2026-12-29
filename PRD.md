# Flowline — Product Requirements Document (PRD)

**Version:** 1.0 (Personal Focus Edition)  
**Platform:** Windows 10 / 11 (x64, local-first on `D:\`)  
**Status:** Draft for approval (no application code written yet)

---

## 1. Product Vision & Goals

**Flowline** is a 100% free, local-first automatic time tracker and behavioral focus coach for Windows. It replicates the clean dark aesthetic and core focus workflows of **Rize.io** while beating it on privacy, cost, zero-extension URL tracking, and distraction blocking.

### Core Principles
- **Zero Cost, Zero Cloud:** No subscription, no account, no telemetry, no remote sync. Everything lives locally in SQLite on `D:\Jondi\Biz\My\flowline\data\flowline.db`.
- **Metadata-Only Privacy:** Logs active executable name, window title, active browser URL, and idle state. No keylogging, no screenshots, and Incognito/Private windows are ignored.
- **Zero Extension Required:** Reads Chromium browser URLs natively via Windows UI Automation.
- **Behavioral Coaching Over Noise:** Gentle cooldown-gated nudges, automatic focus session detection, and an optional Urge-Surfing distraction blocker.
- **Strict No-Music Rule:** No bundled music, melodies, or synthwave tracks. Any future optional audio is restricted to silence or non-music ambient noise beds.

### Out of Scope for v1 (Personal Focus Edition)
- Team/agency workspaces, multi-user roles, or cloud sync
- Client/project billing, hourly rates, or invoicing
- Calendar OAuth integrations (Google/Outlook)
- Bundled focus music

---

## 2. Architecture Decision (Hybrid Stack)

To maximize UI polish and multi-window ergonomics while keeping native Windows tracking lightweight and zero-extension, Flowline uses a hybrid stack running entirely from `D:\`:

| Layer | Technology | Why |
| :--- | :--- | :--- |
| **Desktop Shell & Multi-Window UI** | **Electron** + **React 19** + **TypeScript** + **Vite** + **Tailwind CSS v4** | Best-in-class support for a frameless, transparent, always-on-top, non-focus-stealing **Floating Pill**, crisp **Urge-Surfing Blocker Overlay**, **Full-Screen Break Overlay**, native **System Tray**, **Windows Toast notifications**, and `Ctrl+K` command palette. |
| **Native Windows Activity Watcher** | **Python 3.12** persistent sidecar (~15–20 MB RAM) | Uses Win32 (`GetForegroundWindow`, `GetWindowTextW`, `QueryFullProcessImageNameW`, `GetLastInputInfo`) + **Windows UI Automation** (`OmniboxViewViews` / `ValuePattern`) for zero-extension URL capture on Chrome, Edge, Brave, Opera, and Vivaldi (with window-title domain parsing fallback for Firefox). Streams NDJSON events to Electron Main over `stdout`. |
| **Local Storage** | **SQLite (WAL mode)** via Node 22 built-in `node:sqlite` | Zero C++ `node-gyp` build steps, ACID durability, fast aggregations, single-file backup/export at `D:\Jondi\Biz\My\flowline\data\flowline.db`. |
| **Storage Footprint** | All app code, `node_modules`, build output, caches, and DB on `D:\` | Preserves limited free space on `C:` (~8 GB free). |

**Runtime Diagram:** See [docs/architecture.html](docs/architecture.html) (source: [docs/architecture.json](docs/architecture.json)).

### Process Communication Contract
- Electron Main spawns `python watcher/tracker.py` on startup and restarts it automatically with exponential backoff if it exits unexpectedly.
- Watcher emits one JSON line per event (`activity`, `idle`, `heartbeat`, `error`):
  ```json
  {
    "type": "activity",
    "ts": 1767036000000,
    "app_name": "Code.exe",
    "exe_path": "C:\\...\\Code.exe",
    "window_title": "PRD.md - flowline - Visual Studio Code",
    "url": null,
    "domain": null,
    "is_incognito": false,
    "idle_ms": 420
  }
  ```
- Electron Main handles event coalescing, rule categorization, SQLite persistence, session state machine, Focus Score updates, blocker triggers, tray icon state, and typed IPC broadcasts to renderer windows (`dashboard`, `pill`, `blocker-overlay`, `break-overlay`).

---

## 3. Complete v1 Feature Specification

### 3.1 Home Dashboard
- **Daily Scoreboard KPI Row:**
  - **Focus Score (0–100)** circular/arc gauge with delta vs. yesterday
  - **Focus Time** (auto + manual focus sessions combined)
  - **Work Hours vs. Target** (e.g., `5h 12m / 8h 00m` with progress bar)
  - **Break Time** (total recovery minutes)
  - **Context Switches** (count + trend badge)
- **Live Active Status Strip:** Currently tracked app/domain, assigned category chip, active mode badge (`Focus` / `Neutral` / `Distraction`), current session timer, plus quick buttons: **Start Focus**, **Take Break**, **Silent Mode**.
- **Category Distribution Bar:** Segmented horizontal bar showing % share of today's tracked active time.
- **Today's Sessions List:** Chronological cards for Focus, Break, and Meeting sessions with duration and per-session Focus Score.
- **Top Apps & Websites Card:** Ranked list with duration bars and inline 1-click re-categorization.

### 3.2 Live Visual Day Timeline
- Scrollable hourly vertical timeline (`00:00`–`23:59`, auto-scrolls to current hour) with **Current Time Indicator** line.
- **Two Synchronized Tracks:**
  - **Sessions Track (left):** Solid vertical blocks for `Focus` (violet), `Break` (emerald), and `Meeting` (cyan) sessions showing auto vs. manual badge.
  - **Activity / Category Track (right):** Color-coded spans of actual app/domain usage snapped to real timestamps.
- **Block Inspector Drawer:** Clicking any span or session opens a compact detail panel displaying app name, domain, individual window titles, timestamps, and 1-click controls to **Change Category**, **Toggle Focus/Neutral/Distraction**, or **Mark as Blocker Rule**.

### 3.3 Focus Mode & Distraction Blocker
- **Session Launcher:** Presets (`25`, `45`, `60`, `90` min) + custom duration, optional session goal label, toggle for **Distraction Blocker**, toggle for **Hard Auto-Minimize**.
- **Grace Threshold:** Configurable delay (default `15s`) before intervening on a blocked app/site so accidental Alt-Tab switches do not trigger false alerts.
- **Intervention Modes:**
  - **Soft Overlay (default):** Frameless violet/red always-on-top intervention card over the active display.
  - **Hard Mode (optional):** Automatically minimizes the offending window in addition to showing the overlay.
- **4 Intervention Choices:**
  1. **Back to Work** — dismisses overlay and restores focus to the last Focus app.
  2. **Not a Distraction** — temporarily allowlists that app/domain for the current session.
  3. **End Focus Session** — stops the active focus timer immediately.
  4. **Disable Blocker This Session** — keeps the timer running while muting the blocker until session end.
- **Urge Surfing Mode (on by default):** Disables the override/dismiss actions for **`10s`** with a calm countdown ring, interrupting autopilot scrolling.
- **Silent Mode Toggle:** Mutes all coaching toasts, auto-break prompts, and context-switch alerts while keeping passive tracking active.

### 3.4 Floating Desktop Pill (Always-on-Top)
- Transparent, frameless, draggable corner pill (`skipTaskbar: true`, non-focus-stealing, remembers position per display).
- **4 Modes** (switchable via right-click menu or `Ctrl+K`):
  1. **Focus Timer (default):** Countdown/elapsed session timer + time since last break.
  2. **Work Hours:** Today's tracked work time + compact % progress bar toward target.
  3. **Expanded:** Timer + Work Hours stacked cleanly.
  4. **Minimal:** Small pulsing status orb (violet = Focus, emerald = Break, cyan = Meeting, coral = Distracted, slate = Idle).
- Click to restore main dashboard; right-click for quick actions (Start/End Focus, Take Break, Silent Mode, Switch Mode, Quit).

### 3.5 Reports & Analytics (`Day` / `Week` / `Month`)
- **Focus Score Trend:** Line/area chart over the selected period.
- **Work Hours vs. Target:** Bar chart with dashed daily target reference line.
- **Category Breakdown:** Donut chart + ranked table (time, % share, focus/distraction flag).
- **Peak Focus Hours:** Hour-of-day bar/heatmap showing average focus minutes per hour (`0–23`).
- **Context-Switch Trend:** Daily switch count chart to spot fragmented days.
- **Top Apps & Websites Table:** Searchable/sortable aggregated view with `total_duration`, `sessions_count`, and category badge.
- **Local Export:** One-click export of filtered data to **CSV** or **JSON** saved to user-selected path.

### 3.6 Apps, Websites & Rules
- Searchable table of every observed app and domain with inline controls:
  - **Category** selector (color-coded)
  - **Classification:** `focus` | `neutral` | `distraction`
  - **Block Policy:** `never` | `focus_only` | `always`
- **Custom Title-Keyword Overrides:** Higher-priority pattern rules (e.g., `domain = youtube.com` AND `title contains "tutorial"` → `focus` / `Coding`).
- **Pre-Seeded Rules (50+):** Common Windows apps & domains pre-configured out of the box (e.g., `Code.exe`, `cursor.exe`, `WindowsTerminal.exe`, `Figma.exe`, `Blender.exe`, `Godot`, `github.com`, `localhost` as Focus; `Slack`, `Teams`, `Zoom`, `meet.google.com` as Meetings; `x.com`, `reddit.com`, `instagram.com`, `tiktok.com`, `netflix.com`, `twitch.tv`, `youtube.com` as Distraction).

### 3.7 Settings & System Tray
- **Work Schedule & Targets:** Daily work hours target (default `8h`), workdays toggle.
- **Tracking Thresholds:** Auto-Focus min ratio (`75%`), Auto-Focus min duration (`15m`), Idle/AFK threshold (`3m`).
- **Coaching Rules:** Smart Break interval (`60m` continuous work → `10m` break), Full-Screen Break Overlay toggle, Context-Switch warning threshold (`6 switches / 5m`), Overwork alert toggle.
- **Blocker Defaults:** Grace threshold (`15s`), Urge Surfing lock (`10s`), Hard Auto-Minimize toggle.
- **App Preferences:** Pill mode & visibility, Start with Windows toggle (registry/shortcut pointing to `D:`), Silent Mode default, Data Export (JSON/CSV), Reset Local Data (with typed confirmation).
- **System Tray Icon:** Dynamic tint matching current state, quick menu for Start Focus, Break, Silent Mode, Show Pill, Open Dashboard, Quit.
- **Command Palette (`Ctrl+K`):** Fast keyboard navigation across views, Start/End Focus, Take Break, Toggle Silent Mode, Switch Pill Mode, and jump to rules/settings.

---

## 4. Core Algorithms & Exact Formulas

### 4.1 Event Coalescing & Idle Handling
- Python watcher polls foreground window every **`1,000 ms`** and reads `GetLastInputInfo()`.
- Emits immediately when `(app_name, domain, window_title, is_idle)` changes, or sends a **`15,000 ms`** heartbeat if unchanged.
- Electron Main merges contiguous identical `(app_name, domain, window_title)` rows inside SQLite by extending `end_ts` and recomputing `duration_ms` (caps single gap increments at `20s` so sleep/suspend never creates phantom multi-hour blocks).
- When `idle_ms >= idle_threshold_ms` (default `180,000 ms` / 3 min), emits `idle` state and attributes inactive span to `idle` / Break evaluation instead of the last open app.
- Incognito/Private browser windows (`InPrivate`, `Incognito`, `Private Browsing` title suffix) record only `app_name = browser.exe`, `window_title = "[Private Window]"`, `url = null`, `domain = null`.

### 4.2 Session State Machine
- **Manual Focus Session:** Highest priority; opens immediately with `source = 'manual'`, optional `goal`, and `target_end_ts`. Ends on timer completion or user stop.
- **Auto Focus Session:** Evaluated over a rolling **15-minute (`900 s`) window** of tracked active time:
  - Opens when `focus_sec / active_sec >= 0.75` AND `active_sec >= 600` (at least 10 active minutes).
  - Extends continuously while the rolling window stays `>= 0.70` focus ratio.
  - Closes after **`3 consecutive minutes`** of non-focus or idle time (trimming trailing idle minutes from `end_ts`).
- **Meeting Session:** Triggered automatically when foreground app/domain is tagged category `Meetings` (e.g., Zoom, Teams, Google Meet, Discord Voice) for `>= 2 consecutive minutes`.
- **Break Session:** Opened automatically after `>= 3 consecutive idle minutes` (up to `45 min` max before treating as away/off-work) or manually via **Take Break**.

### 4.3 Context-Switch Counting
- A **Context Switch** is counted when the active `(app_name, domain)` changes **after** dwelling for `>= 3s` AND the target differs in category or app from the previous event (ignoring transient `Alt+Tab` popups, `explorer.exe` shell chrome, and system notifications).
- Rolling **5-minute (`300 s`) counter** drives real-time context-switch alerts when `switches_5m >= threshold` (default `6`).

### 4.4 Focus Quality Score (0–100)
Computed daily and per Focus Session from 4 weighted components (clamped `0..100`):

$$\text{FocusScore} = \text{round}\big(0.40 \cdot R + 0.25 \cdot S + 0.20 \cdot C + 0.15 \cdot D\big)$$

Where:
1. **Focus Ratio (`R`, 40%):**
   - `R = clamp((focus_sec / max(work_sec, 1)) * 100, 0, 100)`
   - (`work_sec` = active time in `focus` + `neutral` categories + meetings; excludes `idle` and `Break`.)
2. **Streak Depth (`S`, 25%):**
   - Based on average continuous Focus Session duration (`avg_streak_min`) relative to a `45 min` deep-work target:
   - `S = clamp((avg_streak_min / 45) * 100, 0, 100)`
3. **Context-Switch Stability (`C`, 20%):**
   - Penalizes high switches per active work hour (`sw_per_hr = context_switches / max(work_hours, 0.25)`):
   - `C = clamp(100 - max(0, sw_per_hr - 6) * 2.5, 0, 100)` (≤ 6 switches/hr = 100; 46 switches/hr = 0).
4. **Distraction Resistance (`D`, 15%):**
   - Measures how little active time leaked into `distraction` apps/sites:
   - `D = clamp(100 - (distraction_sec / max(active_sec, 1)) * 200, 0, 100)` (0% distraction = 100; ≥ 50% distraction = 0).

*(If `active_sec < 300`, Focus Score shows `—` instead of a misleading noisy number.)*

### 4.5 Coaching Cooldowns & Alert Suppression
- **Smart Break Toast / Overlay:** Triggers when continuous active work since last Break ≥ `smart_break_min` (default `60m`). Cooldown: `20m` after snooze/dismiss.
- **Context-Switch Warning:** Triggers when `switches_5m >= 6`. Cooldown: `15m`.
- **Daily Target / Overwork Alert:** Fires once per day when `work_sec` crosses `daily_target_min` (default `480m`) and once at `+60m` over target.
- **Silent Mode:** Suppresses all coaching notifications (keeps Blocker active only if user manually started a Focus Session with Blocker enabled).

---

## 5. Strict SQLite Data Schema (SQL DDL)

Database file: `D:\Jondi\Biz\My\flowline\data\flowline.db` (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`).

```sql
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  default_mode TEXT NOT NULL CHECK (default_mode IN ('focus', 'neutral', 'distraction')),
  is_work INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_type TEXT NOT NULL CHECK (match_type IN ('app', 'domain', 'title_keyword')),
  pattern TEXT NOT NULL,
  domain_scope TEXT,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  mode TEXT NOT NULL CHECK (mode IN ('focus', 'neutral', 'distraction')),
  block_policy TEXT NOT NULL DEFAULT 'never' CHECK (block_policy IN ('never', 'focus_only', 'always')),
  priority INTEGER NOT NULL DEFAULT 100,
  is_seeded INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE(match_type, pattern, domain_scope)
);

CREATE TABLE IF NOT EXISTS activity_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  start_ts INTEGER NOT NULL,
  end_ts INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  app_name TEXT NOT NULL,
  window_title TEXT NOT NULL,
  url TEXT,
  domain TEXT,
  category_id INTEGER REFERENCES categories(id),
  mode TEXT NOT NULL CHECK (mode IN ('focus', 'neutral', 'distraction', 'idle')),
  is_context_switch INTEGER NOT NULL DEFAULT 0,
  is_incognito INTEGER NOT NULL DEFAULT 0,
  session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('focus', 'break', 'meeting')),
  source TEXT NOT NULL CHECK (source IN ('auto', 'manual')),
  goal TEXT,
  start_ts INTEGER NOT NULL,
  end_ts INTEGER,
  target_end_ts INTEGER,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  focus_score INTEGER,
  context_switches INTEGER NOT NULL DEFAULT 0,
  distraction_ms INTEGER NOT NULL DEFAULT 0,
  blocker_enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('active', 'completed', 'cancelled'))
);

CREATE TABLE IF NOT EXISTS daily_metrics (
  day TEXT PRIMARY KEY,
  focus_score INTEGER,
  focus_ms INTEGER NOT NULL DEFAULT 0,
  work_ms INTEGER NOT NULL DEFAULT 0,
  neutral_ms INTEGER NOT NULL DEFAULT 0,
  distraction_ms INTEGER NOT NULL DEFAULT 0,
  break_ms INTEGER NOT NULL DEFAULT 0,
  meeting_ms INTEGER NOT NULL DEFAULT 0,
  idle_ms INTEGER NOT NULL DEFAULT 0,
  context_switches INTEGER NOT NULL DEFAULT 0,
  longest_streak_ms INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blocker_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
  app_name TEXT NOT NULL,
  domain TEXT,
  action TEXT NOT NULL CHECK (action IN ('triggered', 'back_to_work', 'allowlisted', 'session_ended', 'blocker_disabled', 'auto_minimized')),
  waited_urge_sec INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_start_ts ON activity_events(start_ts);
CREATE INDEX IF NOT EXISTS idx_activity_domain ON activity_events(domain);
CREATE INDEX IF NOT EXISTS idx_activity_app ON activity_events(app_name);
CREATE INDEX IF NOT EXISTS idx_sessions_start_ts ON sessions(start_ts);
CREATE INDEX IF NOT EXISTS idx_rules_priority ON rules(priority DESC);
CREATE INDEX IF NOT EXISTS idx_blocker_ts ON blocker_events(ts);
```

---

## 6. Visual Design System (Rize-Inspired Dark UI)

### Color Tokens
- **App Canvas:** `#0D0D12` (violet-tinted deep charcoal, never pure `#000000`)
- **Sidebar & Dock Panels:** `#13131A`
- **Elevated Cards:** `#191923` with `1px solid rgba(255, 255, 255, 0.07)`
- **Hover / Active Surface:** `#222230`
- **Primary Text:** `#F4F4F8`
- **Secondary / Muted Text:** `#8E8EA0`
- **Semantic Category & Status Palette** *(identical across Timeline, Charts, Pill, and Rules)*:
  - **Focus / Brand Accent:** Electric Violet `#7C5CFF`
  - **Coding / Engineering:** Cobalt Blue `#3B82F6`
  - **Design / Creative:** Magenta `#EC4899`
  - **Meetings / Comms:** Cyan `#06B6D4`
  - **Breaks / Recovery:** Emerald `#10B981`
  - **Warnings / Overwork:** Amber `#F59E0B`
  - **Distractions:** Coral Red `#EF4444`

### Layout & Typography
- **Font:** `Inter` (bundled locally or system fallback), **`font-variant-numeric: tabular-nums`** on every timer, KPI, duration, and chart axis.
- **Navigation Shell:** Collapsible left sidebar (`220px` expanded / `64px` collapsed) containing: `Home`, `Timeline`, `Focus`, `Reports`, `Apps & Rules`, `Settings`.
- **Global Top Bar:** `< Today >` date navigator, `Day / Week / Month` segmented control (on Reports), **Silent Mode** pill button, **Start Focus** CTA button, and `Ctrl+K` quick-command trigger.
- **Motion:** Subtle compositor-only transitions (`transform`, `opacity`, `150–220ms` ease-out); respects `prefers-reduced-motion`.

---

## 7. Phased Implementation Roadmap (M1–M5)

### M1 — Foundation, Watcher Sidecar & SQLite
- Scaffold `D:\Jondi\Biz\My\flowline` (Electron + Vite + React 19 + TypeScript + Tailwind v4).
- Build Python 3.12 Win32 + UI Automation watcher (`watcher/tracker.py`) emitting NDJSON over `stdout`.
- Implement `node:sqlite` WAL database initializer, schema migrations, and event coalescer in Electron Main.
- **Acceptance:** Active app switches, Chromium URLs (Chrome/Edge/Brave), and 3-min AFK states persist reliably in `flowline.db` with zero browser extensions.

### M2 — Rules Engine, Sessions & Focus Score
- Seed 7 default categories and 50+ Windows app/domain rules.
- Implement rule precedence matcher (`title_keyword` → `domain` → `app` → fallback `neutral`).
- Build Manual/Auto Session state machine, Context-Switch counter, and daily/session Focus Score calculator.
- **Acceptance:** Unit tests pass for rule matching, auto-focus 75% / 15m rule, idle trimming, and Focus Score bounds (0–100).

### M3 — Rize-Grade Dashboard UI
- Implement violet-dark design tokens, collapsible sidebar, global top bar, and `Ctrl+K` command palette.
- Build **Home**, **Live Dual-Track Timeline**, **Focus**, **Reports** (`Day/Week/Month` charts + CSV/JSON export), **Apps & Rules**, and **Settings** screens wired to live SQLite IPC.
- **Acceptance:** Clean visual polish with zero layout shifts, live updates within `1s` of window switches, and working inline rule editing + export.

### M4 — Multi-Window Coaching & Blocker
- Build frameless transparent always-on-top **Floating Pill** (all 4 modes + drag/position persistence).
- Build **Urge-Surfing Blocker Overlay** (`15s` grace threshold, `10s` dismiss lock, 4 choices, optional Hard Auto-Minimize).
- Build **Full-Screen Break Overlay**, dynamic **System Tray** icon/menu, and cooldown-gated **Windows Toast** coaching alerts.
- **Acceptance:** Opening a blocked app/URL during Focus triggers the overlay after grace time; `10s` lock holds accurately; Silent Mode mutes coaching nudges cleanly.

### M5 — Verification & Local Installation
- Verify idle CPU (< 1% average) and steady RAM usage across Electron + Python sidecar.
- Verify no files written outside `D:\Jondi\Biz\My\flowline` (except optional Start Menu shortcut).
- Create Start Menu shortcut (`Flowline.lnk`), optional Start-with-Windows toggle, and run full end-to-end smoke check.

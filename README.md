# Flowline

A free, local-first automatic time tracker, context-aware distraction blocker, and AI focus coach for Windows.

## Features
- **Zero-Python Native Windows Tracking:** Lightweight compiled C# Win32 + UI Automation sidecar (`watcher/flowline-watcher.exe`, with Python fallback in `watcher/tracker.py`) tracks active windows, fullscreen state, idle time, and Chromium URLs with zero browser extensions and an automatic heartbeat watchdog.
- **Custom Day Rollover & Forgiving Streaks:** Group late-night sessions before your chosen rollover hour (default `05:00`) with yesterday, and calculate real focus streaks that forgive brief neutral glances (`<=45s`).
- **Auto-Game Detection & Project Tagging:** Detects installed/fullscreen games automatically unless overridden by a user rule, and maps domains, wildcards (`*.sslip.io`), window titles, and repo names to **Time by Project** reports.
- **Dual-Use Context Engine & Comms Batching:** Separates work surfaces from scrolling traps via URL-path rules, cached AI title checks, timed 5m/10m Work Passes, scheduled comms windows, and a rapid micro-check radar.
- **Morning Plan, End-of-Day Wrap-Up & Quick Capture:** Plan 1–3 daily priorities, close out the day with a 60-second wrap-up and tomorrow's top 3, and hit `Alt+Shift+N` anywhere to drop a **2m Filler** (also accessible on the Floating Pill and Blocker redirect), priority, or quick note.
- **Chronotype Map, Wind-Down & Notes:** Spots your strongest 3-hour focus block and 2-hour distraction cliff, optionally guards late-night distractions, and includes a built-in TipTap Notes & Tasks workspace.
- **Calendar Sync, AI Coach & Scorecard Push:** Connect `.ics` feeds (Google/Outlook), bring your own OpenRouter key for reviews/chat, and optionally send a daily scorecard to Telegram or an HTTPS webhook.
- **100% Local & Encrypted Secrets:** All history lives locally in SQLite (with API keys and tokens encrypted via Windows DPAPI).

## Development

```bash
npm install
npm run build:icon
npm run build
npm start
```

- Run unit tests: `npm test`
- Build Windows `.exe` installer (`release/Flowline Setup 1.0.0.exe`): `npm run dist:win`
- Note: The native watcher compiles using Windows' built-in `.NET Framework 4.x` `csc.exe`, so end users of the `.exe` installer do not need Python or .NET SDK installed.

## Distribution Note
Public unsigned Windows installers trigger a standard Microsoft SmartScreen prompt until code-signed with an EV/OV certificate.

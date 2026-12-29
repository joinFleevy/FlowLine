# Flowline

A free, local-first automatic time tracker, distraction blocker, and AI productivity coach for Windows.

## Features
- **Automatic Windows Tracking:** Lightweight Python 3.12 Win32 sidecar reads active windows, idle time, and Chromium URLs (Chrome, Edge, Brave, Opera, Vivaldi) with zero browser extensions.
- **Granular Activity Reports:** Cleans window titles to surface exact videos watched, chats messaged, and expandable per-app drill-downs across Day, Week, and Month views.
- **Focus Score & Live Timeline:** Honest 0–100 Focus Score (weighted across focus ratio, streak depth, context switches, and distraction leakage) plus a 24h dual-track timeline.
- **Focus Mode & Urge-Surfing Blocker:** Custom timers, grace threshold, 10-second urge-surfing override lock, optional hard auto-minimize, and passive 15-minute distraction-spiral alerts.
- **AI Coach (OpenRouter):** Bring your own OpenRouter key in **Settings → AI Coach** for daily summaries and natural-language chat over your tracked history.
- **Calendar Sync (Google & Outlook):** Paste any `.ics` secret iCal URL in **Settings → Calendar Sync** to see upcoming meetings, get 2-minute reminders, auto-log meeting sessions, and join calls in one click.
- **100% Local Storage:** All activity data lives locally in SQLite (`data/flowline.db`).

## Setup

```bash
npm install
python -m venv watcher/.venv
watcher/.venv/Scripts/pip install -r watcher/requirements.txt
npm run build
npm start
```

## Development

- Run unit tests: `npm test`
- Build renderer and Electron main process: `npm run build`

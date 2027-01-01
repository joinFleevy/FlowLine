# Flowline v2 — Habit & Focus Roadmap

## Core Goal
Beat Rize at actually changing daily habits — stopping unstructured drift before it starts, keeping enforcement smart rather than annoying, and staying 100% calm and local-first.

## Ground Rules
- **Calm, uncluttered UI:** No loud neon colors, no ticking idle stopwatches, no nagging popups outside work hours.
- **Zero off-hours friction:** Guarding and daily prompts only run during your chosen workday schedule, and a 1-click **Day Off** toggle turns Flowline into quiet passive tracking for the rest of the day.
- **100% local & privacy-first:** Priorities, rules, schedules, and cached classifications live locally in SQLite on `D:`.

---

## Phase 1 — Morning Plan, Daily Priorities & Auto-Armed Work Hours *(Building now)*
Solves the #1 failure mode: sitting down without a clear plan and drifting into YouTube, games, or chat before ever starting Focus.

1. **60-Second Morning Plan**
   - Pops once at the start of a workday (when no priorities are set yet) — or open manually anytime from **Today**.
   - Pick **1 to 3 priorities** for the day, with 1-click carry-over from yesterday's unfinished items.
   - Includes a 1-click **Take a Day Off** option for chill days.
2. **Self-Contained Daily Priorities (`Today` + Floating Pill)**
   - Stored locally in SQLite (`daily_priorities`).
   - One priority is marked active at a time; productive time is automatically credited to the active priority.
   - The active priority is pinned gently on the **Today** screen and **Floating Pill** so your main outcome stays in sight.
   - Checking off a priority earns **+15m** of guilt-free break/pass credit.
3. **Auto-Armed Work Hours & 1-Click Day Off Mode**
   - Configure your **Workdays** and **Work Hours** (e.g., `09:00–18:00`) in **Settings → General**.
   - During scheduled work hours (outside active breaks), Flowline automatically guards your blocked apps and sites even if you didn't manually click **Start Focus**.
   - Outside work hours — or anytime **Day Off** is toggled from the top bar or tray — blocking and coaching nudges stay completely off.

---

## Phase 2 — Smart Context-Aware Blocker & Earned Passes *(Next)*
Makes guarding strict on obvious leaks without getting in the way of real work.

1. **Tiered Enforcement**
   - **Games & pure entertainment:** Hard-blocked during guarded hours (auto-minimize + lock overlay).
   - **Mixed tools (YouTube, Telegram/AyuGram, Discord):** Allow work use without turning off the blocker.
2. **Hybrid Local Rules + Cached AI Title Check**
   - Step 1 (`$0`, `0ms`): Check local work keywords and whitelisted contacts/channels first.
   - Step 2 (OpenRouter `gpt-4o-mini`, cached forever in SQLite): Classify unknown YouTube video titles once as `work` or `distraction` so coding/design tutorials pass cleanly while entertainment triggers the guard.
3. **Timed Work-Reason Passes & Earned Passes**
   - Need YouTube or chat for a quick work task? Grant a **5m or 10m pass** with a 1-line reason; protection re-arms automatically when the timer ends.
   - Spend earned minutes from completed priorities for guilt-free downtime without breaking your Focus score or toggling Day Off.

---

## Phase 3 — End-of-Day Wrap-Up, Quick Flow & Packaging *(Completed in v2.5)*
1. **60-Second End-of-Day Wrap-Up** — Priorities finished, biggest leak, Focus Score, 1-line AI tweak, and tomorrow's top 3 priorities with carry-over chips.
2. **Flowline v2.5 Reliability & Intelligence** — Zero-Python native Win32/UIA watcher (`flowline-watcher.exe`) + heartbeat watchdog, custom day rollover (`05:00` default), forgiving focus streaks, auto-game detection, comms batching + micro-check radar, project auto-tagging, chronotype energy map + wind-down guard, global Quick Capture (`Alt+Shift+N`) + 2m Fillers, optional Telegram/webhook scorecard push, DPAPI-encrypted secrets, onboarding modal, and `electron-builder` NSIS Windows installer.

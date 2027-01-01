import { describe, expect, it } from 'vitest';
import { countCommsVisitsInWindow, evaluateCommsWindow, isCommsTarget } from '../electron/core/comms';
import { matchProject, patternMatchesValue } from '../electron/core/projects';
import { isDualUseTarget, isLikelyGameProcess, matchActivityRule, normalizeDomain, urlPathMatches } from '../electron/core/rules';
import { computeChronotype, evaluateWorkSchedule } from '../electron/core/schedule';
import { computeFocusScore, computeFocusScoreBreakdown, computeFocusStreaks } from '../electron/core/scorer';
import {
  capDeltaMs,
  countSwitchesInWindow,
  dayRangeBounds,
  evaluateAutoFocus,
  isInternalFlowlineWindow,
  isMeaningfulContextSwitch,
  localDayKey,
  MAX_TICK_GAP_MS,
} from '../electron/core/sessions';
import { parseIcsCalendar, extractJoinUrl } from '../electron/core/calendar';
import { classifyActivityKind, cleanWindowTitle } from '../electron/core/titles';
import { buildTimelineBlocks } from '../src/lib/timeline';
import type { ActivityEvent, Category, ProjectItem, Rule } from '../electron/types';

const categories: Category[] = [
  { id: 1, slug: 'coding', name: 'Coding', color: '#3B82F6', default_mode: 'focus', is_work: 1, sort_order: 1 },
  { id: 2, slug: 'meetings', name: 'Meetings', color: '#06B6D4', default_mode: 'neutral', is_work: 1, sort_order: 2 },
  { id: 3, slug: 'browsing', name: 'Browsing', color: '#9494A8', default_mode: 'neutral', is_work: 1, sort_order: 3 },
  { id: 4, slug: 'distractions', name: 'Distractions', color: '#EF4444', default_mode: 'distraction', is_work: 0, sort_order: 4 },
];

const rules: Rule[] = [
  {
    id: 1,
    match_type: 'app',
    pattern: 'Code.exe',
    domain_scope: null,
    category_id: 1,
    mode: 'focus',
    block_policy: 'never',
    priority: 100,
    is_seeded: 1,
    created_at: 0,
  },
  {
    id: 2,
    match_type: 'domain',
    pattern: 'youtube.com',
    domain_scope: null,
    category_id: 4,
    mode: 'distraction',
    block_policy: 'focus_only',
    priority: 120,
    is_seeded: 1,
    created_at: 0,
  },
  {
    id: 3,
    match_type: 'title_keyword',
    pattern: 'tutorial',
    domain_scope: 'youtube.com',
    category_id: 1,
    mode: 'focus',
    block_policy: 'never',
    priority: 200,
    is_seeded: 1,
    created_at: 0,
  },
];

describe('rules engine', () => {
  it('normalizes URLs and strips www.', () => {
    expect(normalizeDomain('https://www.YouTube.com/watch?v=123')).toBe('youtube.com');
    expect(normalizeDomain('http://127.0.0.1:5173/app')).toBe('localhost');
    expect(normalizeDomain(null)).toBeNull();
  });

  it('prefers title_keyword override over domain distraction rule', () => {
    const res = matchActivityRule(
      { app_name: 'chrome.exe', domain: 'www.youtube.com', window_title: 'React 19 Tutorial - YouTube' },
      rules,
      categories,
    );
    expect(res.category_slug).toBe('coding');
    expect(res.mode).toBe('focus');
    expect(res.block_policy).toBe('never');
  });

  it('classifies plain youtube.com as distraction with focus_only block', () => {
    const res = matchActivityRule(
      { app_name: 'chrome.exe', domain: 'youtube.com', window_title: 'Funny Cats - YouTube' },
      rules,
      categories,
    );
    expect(res.category_slug).toBe('distractions');
    expect(res.mode).toBe('distraction');
    expect(res.block_policy).toBe('focus_only');
  });

  it('falls back to browsing/neutral when unmatched', () => {
    const res = matchActivityRule(
      { app_name: 'notepad.exe', domain: null, window_title: 'notes.txt' },
      rules,
      categories,
    );
    expect(res.category_slug).toBe('browsing');
    expect(res.mode).toBe('neutral');
  });

  it('splits dual-use sites via url_path rules, cached AI, and manual overrides', () => {
    const dualRules: Rule[] = [
      ...rules,
      {
        id: 10,
        match_type: 'domain',
        pattern: 'instagram.com',
        domain_scope: null,
        category_id: 4,
        mode: 'distraction',
        block_policy: 'focus_only',
        priority: 120,
        is_seeded: 1,
        created_at: 0,
      },
      {
        id: 11,
        match_type: 'url_path',
        pattern: 'instagram.com/direct',
        domain_scope: null,
        category_id: 2,
        mode: 'focus',
        block_policy: 'never',
        priority: 220,
        is_seeded: 1,
        created_at: 0,
      },
      {
        id: 12,
        match_type: 'url_path',
        pattern: 'instagram.com/reels',
        domain_scope: null,
        category_id: 4,
        mode: 'distraction',
        block_policy: 'focus_only',
        priority: 230,
        is_seeded: 1,
        created_at: 0,
      },
    ];

    expect(urlPathMatches('https://www.instagram.com/direct/inbox/', 'instagram.com/direct')).toBe(true);
    expect(urlPathMatches('https://instagram.com/reels/abc123/', 'instagram.com/reels')).toBe(true);
    expect(urlPathMatches('https://instagram.com/mindak.agency/', 'instagram.com/direct')).toBe(false);
    expect(isDualUseTarget('chrome.exe', 'instagram.com')).toBe(true);
    expect(isDualUseTarget('RainbowSix.exe', null)).toBe(false);

    // DMs match work url_path
    const dm = matchActivityRule(
      { app_name: 'chrome.exe', domain: 'instagram.com', url: 'https://instagram.com/direct/inbox/', window_title: '(3) Instagram • Messages - Google Chrome' },
      dualRules,
      categories,
    );
    expect(dm.mode).toBe('focus');
    expect(dm.block_policy).toBe('never');
    expect(dm.matched_by).toBe('url_path');

    // Unclassified root feed stays strict distraction by default
    const feed = matchActivityRule(
      { app_name: 'chrome.exe', domain: 'instagram.com', url: 'https://instagram.com', window_title: '(3) Instagram - Google Chrome' },
      dualRules,
      categories,
    );
    expect(feed.mode).toBe('distraction');

    // Cached AI classification lifts an agency profile page to Work
    const ctxMap = new Map([
      [
        'domain:instagram.com|mindak agency (@mindak.agency) • instagram photos and videos',
        {
          id: 1,
          target_key: 'domain:instagram.com',
          item_title: 'Mindak agency (@mindak.agency) • Instagram photos and videos',
          url_path: 'instagram.com/mindak.agency',
          mode: 'focus' as const,
          category_slug: 'coding',
          source: 'ai' as const,
          reason: 'Agency research',
          updated_at: 0,
        },
      ],
    ]);
    const profile = matchActivityRule(
      {
        app_name: 'chrome.exe',
        domain: 'instagram.com',
        url: 'https://instagram.com/mindak.agency/',
        window_title: 'Mindak agency (@mindak.agency) • Instagram photos and videos - Google Chrome',
      },
      dualRules,
      categories,
      ctxMap,
    );
    expect(profile.mode).toBe('focus');
    expect(profile.matched_by).toBe('ai_override');
  });
});

describe('focus quality scorer', () => {
  it('returns null when active time is under 5 minutes', () => {
    expect(
      computeFocusScore({
        focusMs: 240_000,
        workMs: 240_000,
        distractionMs: 0,
        activeMs: 240_000,
        contextSwitches: 0,
        avgFocusStreakMin: 4,
      }),
    ).toBeNull();
  });

  it('scores a spotless 45-minute focus block as 100', () => {
    const b = computeFocusScoreBreakdown({
      focusMs: 45 * 60_000,
      workMs: 45 * 60_000,
      distractionMs: 0,
      activeMs: 45 * 60_000,
      contextSwitches: 2,
      avgFocusStreakMin: 45,
    });
    expect(b.score).toBe(100);
    expect(b.focusRatio).toBe(100);
    expect(b.streakDepth).toBe(100);
    expect(b.switchStability).toBe(100);
    expect(b.distractionResistance).toBe(100);
  });

  it('penalizes high distraction leakage and heavy context switching', () => {
    const score = computeFocusScore({
      focusMs: 10 * 60_000,
      workMs: 30 * 60_000,
      distractionMs: 30 * 60_000,
      activeMs: 60 * 60_000,
      contextSwitches: 40,
      avgFocusStreakMin: 5,
    });
    expect(score).not.toBeNull();
    expect(score!).toBeLessThan(30);
    expect(score!).toBeGreaterThanOrEqual(0);
  });

  it('keeps score low when 5m focused vs 65m distracted', () => {
    const score = computeFocusScore({
      focusMs: 5 * 60_000,
      workMs: 6 * 60_000,
      distractionMs: 65 * 60_000,
      activeMs: 71 * 60_000,
      contextSwitches: 8,
      avgFocusStreakMin: 5,
    });
    expect(score).not.toBeNull();
    expect(score!).toBeLessThan(30);
  });
});

describe('sessions and context switching', () => {
  it('caps large sleep gaps to 20s', () => {
    expect(capDeltaMs(3_600_000)).toBe(MAX_TICK_GAP_MS);
    expect(capDeltaMs(1000)).toBe(1000);
    expect(capDeltaMs(-50)).toBe(0);
  });

  it('filters out shell apps and quick Alt-Tab dwell under 3s', () => {
    expect(
      isMeaningfulContextSwitch(
        { app_name: 'Code.exe', domain: null, category_slug: 'coding', dwell_ms: 1500 },
        { app_name: 'chrome.exe', domain: 'reddit.com', category_slug: 'distractions' },
      ),
    ).toBe(false);

    expect(
      isMeaningfulContextSwitch(
        { app_name: 'Code.exe', domain: null, category_slug: 'coding', dwell_ms: 10_000 },
        { app_name: 'explorer.exe', domain: null, category_slug: 'browsing' },
      ),
    ).toBe(false);

    expect(
      isMeaningfulContextSwitch(
        { app_name: 'Code.exe', domain: null, category_slug: 'coding', dwell_ms: 15_000 },
        { app_name: 'chrome.exe', domain: 'reddit.com', category_slug: 'distractions' },
      ),
    ).toBe(true);
  });

  it('triggers auto focus at >= 75% focus over >= 10 active minutes', () => {
    const start = 1_000_000;
    const samples = [
      ...Array.from({ length: 10 }, (_, i) => ({
        ts: start + i * 60_000,
        deltaMs: 60_000,
        mode: 'focus' as const,
        categorySlug: 'coding',
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        ts: start + (10 + i) * 60_000,
        deltaMs: 60_000,
        mode: 'distraction' as const,
        categorySlug: 'distractions',
      })),
    ];
    const evalRes = evaluateAutoFocus(samples, start + 12 * 60_000);
    expect(evalRes.shouldOpen).toBe(true);
    expect(evalRes.focusRatio).toBeCloseTo(10 / 12, 2);
  });

  it('counts rolling context switches within 5 minutes', () => {
    const now = 600_000;
    expect(countSwitchesInWindow([100_000, 350_000, 500_000, 590_000], now, 300_000)).toBe(3);
  });

  it('recognizes internal Flowline windows in dev and packaged modes', () => {
    expect(isInternalFlowlineWindow('Flowline.exe', 'Flowline')).toBe(true);
    expect(isInternalFlowlineWindow('electron.exe', 'Flowline')).toBe(true);
    expect(isInternalFlowlineWindow('electron.exe', 'My Other App')).toBe(false);
    expect(isInternalFlowlineWindow('Code.exe', 'Flowline - VS Code')).toBe(false);
  });
});

describe('title cleaning and activity kind classification', () => {
  it('strips unread counters, bidi marks, browser and YouTube suffixes', () => {
    expect(
      cleanWindowTitle(
        '(29) Hikaru Puts Down Money vs South African Chess Hustler - YouTube - Google Chrome',
        'chrome.exe',
        'youtube.com',
      ),
    ).toBe('Hikaru Puts Down Money vs South African Chess Hustler');
    expect(cleanWindowTitle('\u200e(6) Ahmed — Telegram', 'AyuGram.exe', null)).toBe('Ahmed');
    expect(cleanWindowTitle('RADAN @ عزيز (885386)', 'AyuGram.exe', null)).toBe('RADAN @ عزيز');
  });

  it('classifies video, messaging, and work activities accurately', () => {
    expect(classifyActivityKind('chrome.exe', 'youtube.com', 'distractions')).toBe('video');
    expect(classifyActivityKind('AyuGram.exe', null, 'meetings')).toBe('messaging');
    expect(classifyActivityKind('chrome.exe', 'web.whatsapp.com', 'meetings')).toBe('messaging');
    expect(classifyActivityKind('Code.exe', null, 'coding')).toBe('work');
    expect(classifyActivityKind('RainbowSix.exe', null, 'distractions')).toBe('other');
  });
});

describe('ICS calendar parser', () => {
  it('parses UTC meetings, all-day events, weekly RRULE, and Meet/Zoom links', () => {
    const sample = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:standup-1',
      'SUMMARY:Daily Standup',
      'DTSTART:20261229T090000Z',
      'DTEND:20261229T093000Z',
      'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=3',
      'DESCRIPTION:Join via https://meet.google.com/abc-defg-hij please',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:allday-1',
      'SUMMARY:Release Day',
      'DTSTART;VALUE=DATE:20261230',
      'DTEND;VALUE=DATE:20261231',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const start = Date.UTC(2026, 11, 28);
    const end = Date.UTC(2027, 0, 15);
    const events = parseIcsCalendar(sample, start, end);
    const standups = events.filter((e) => e.uid === 'standup-1');
    const allday = events.find((e) => e.uid === 'allday-1');

    expect(standups).toHaveLength(3);
    expect(standups[0].join_url).toBe('https://meet.google.com/abc-defg-hij');
    expect(allday?.is_all_day).toBe(true);
    expect(extractJoinUrl('https://us02web.zoom.us/j/123456789', null)).toBe('https://us02web.zoom.us/j/123456789');
  });
});

describe('work hours schedule and Day Off gating', () => {
  const baseCfg = {
    workdays: [1, 2, 3, 4, 5],
    work_start_hour: 9,
    work_end_hour: 18,
    auto_guard_work_hours: true,
    day_off_date: null as string | null,
  };

  it('activates auto-guard inside configured workday hours', () => {
    const tuesday11am = new Date(2026, 11, 29, 11, 30, 0).getTime(); // Tue Dec 29 2026
    const res = evaluateWorkSchedule(tuesday11am, baseCfg);
    expect(res.isWorkday).toBe(true);
    expect(res.isDayOff).toBe(false);
    expect(res.inWorkHours).toBe(true);
    expect(res.autoGuardActive).toBe(true);
  });

  it('stays quiet outside work hours and on weekends', () => {
    const tuesday9pm = new Date(2026, 11, 29, 21, 0, 0).getTime();
    expect(evaluateWorkSchedule(tuesday9pm, baseCfg).autoGuardActive).toBe(false);

    const sunday11am = new Date(2026, 11, 27, 11, 0, 0).getTime();
    const sunRes = evaluateWorkSchedule(sunday11am, baseCfg);
    expect(sunRes.isWorkday).toBe(false);
    expect(sunRes.autoGuardActive).toBe(false);
  });

  it('disables auto-guard and work hours when Day Off matches today', () => {
    const tuesday11am = new Date(2026, 11, 29, 11, 30, 0).getTime();
    const res = evaluateWorkSchedule(tuesday11am, { ...baseCfg, day_off_date: '2026-12-29' });
    expect(res.isDayOff).toBe(true);
    expect(res.inWorkHours).toBe(false);
    expect(res.autoGuardActive).toBe(false);
  });
});

describe('timeline block coalescing', () => {
  it('merges hundreds of rapid switches into clean non-overlapping blocks', () => {
    const base = new Date(2026, 11, 30, 8, 0, 0).getTime();
    const rapid: ActivityEvent[] = Array.from({ length: 120 }, (_, i) => ({
      id: i + 1,
      start_ts: base + i * 30_000,
      end_ts: base + (i + 1) * 30_000,
      duration_ms: 30_000,
      app_name: i % 3 === 0 ? 'chrome.exe' : 'Antigravity.exe',
      window_title: i % 3 === 0 ? 'Instagram' : 'Flowline',
      url: i % 3 === 0 ? 'https://instagram.com' : null,
      domain: i % 3 === 0 ? 'instagram.com' : null,
      category_id: i % 3 === 0 ? 7 : 1,
      category_slug: i % 3 === 0 ? 'distractions' : 'coding',
      category_name: i % 3 === 0 ? 'Distractions' : 'Coding',
      category_color: i % 3 === 0 ? '#F87171' : '#60A5FA',
      mode: i % 3 === 0 ? 'distraction' : 'focus',
      is_context_switch: 1,
      is_incognito: 0,
      session_id: null,
    }));

    const compact = buildTimelineBlocks(rapid, 'compact');
    const normal = buildTimelineBlocks(rapid, 'normal');
    expect(compact.length).toBe(3); // 60 minutes -> 3 clean 20-minute buckets
    expect(normal.length).toBe(4); // 60 minutes -> 4 clean 15-minute buckets
    for (let i = 1; i < normal.length; i++) {
      expect(normal[i].start_ts).toBeGreaterThanOrEqual(normal[i - 1].end_ts);
    }
    expect(compact[0].primary.app_name).toBe('Antigravity.exe');
    expect(compact[0].apps.length).toBe(2);
    expect(compact[0].mix.length).toBe(2);
  });
});

describe('custom day rollover (sleep boundary)', () => {
  it('groups late-night hours before rolloverHour with yesterday', () => {
    const at330am = new Date(2027, 0, 1, 3, 30, 0).getTime();
    const at500am = new Date(2027, 0, 1, 5, 0, 0).getTime();
    expect(localDayKey(at330am, 5)).toBe('2026-12-31');
    expect(localDayKey(at500am, 5)).toBe('2027-01-01');
    expect(localDayKey(at330am, 0)).toBe('2027-01-01');

    const bounds = dayRangeBounds('2026-12-31', 5);
    expect(bounds.startTs).toBe(new Date(2026, 11, 31, 5, 0, 0, 0).getTime());
    expect(bounds.endTs).toBe(new Date(2027, 0, 1, 5, 0, 0, 0).getTime() - 1);
  });
});

describe('forgiving focus streaks', () => {
  it('forgives <=45s neutral glances and breaks on distractions or >45s neutral', () => {
    const t0 = 1_000_000;
    const streaks = computeFocusStreaks([
      { start_ts: t0, end_ts: t0 + 10 * 60_000, duration_ms: 10 * 60_000, mode: 'focus' },
      { start_ts: t0 + 10 * 60_000, end_ts: t0 + 10 * 60_000 + 25_000, duration_ms: 25_000, mode: 'neutral' },
      { start_ts: t0 + 10 * 60_000 + 25_000, end_ts: t0 + 25 * 60_000 + 25_000, duration_ms: 15 * 60_000, mode: 'focus' },
      { start_ts: t0 + 25 * 60_000 + 25_000, end_ts: t0 + 26 * 60_000 + 25_000, duration_ms: 60_000, mode: 'neutral' },
      { start_ts: t0 + 26 * 60_000 + 25_000, end_ts: t0 + 32 * 60_000 + 25_000, duration_ms: 6 * 60_000, mode: 'focus' },
      { start_ts: t0 + 32 * 60_000 + 25_000, end_ts: t0 + 33 * 60_000 + 25_000, duration_ms: 60_000, mode: 'distraction' },
    ]);
    expect(streaks.streakCount).toBe(2);
    expect(streaks.longestStreakMs).toBe(25 * 60_000);
    expect(Math.round(streaks.avgStreakMin)).toBe(16);
  });
});

describe('auto-game detection', () => {
  it('detects installed game folders, game launchers, and unknown fullscreen apps without flagging work apps', () => {
    expect(
      isLikelyGameProcess({
        app_name: 'Bannerlord.BLSE.LauncherEx.exe',
        exe_path: 'D:\\Games\\Mount & Blade II Bannerlord\\bin\\Win64_Shipping_Client\\Bannerlord.BLSE.LauncherEx.exe',
      }),
    ).toBe(true);
    expect(
      isLikelyGameProcess({
        app_name: 'SomeIndieGame.exe',
        exe_path: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Indie\\SomeIndieGame.exe',
      }),
    ).toBe(true);
    expect(isLikelyGameProcess({ app_name: 'UnknownApp.exe', exe_path: 'C:\\bin\\UnknownApp.exe', is_fullscreen: true })).toBe(true);

    // Must never flag known work/media/browser tools
    expect(isLikelyGameProcess({ app_name: 'chrome.exe', is_fullscreen: true })).toBe(false);
    expect(isLikelyGameProcess({ app_name: 'T3 Code (Beta).exe', is_fullscreen: true })).toBe(false);
    expect(isLikelyGameProcess({ app_name: 'Code.exe', is_fullscreen: true })).toBe(false);
    expect(isLikelyGameProcess({ app_name: 'blender.exe', is_fullscreen: true })).toBe(false);
    expect(isLikelyGameProcess({ app_name: 'vlc.exe', is_fullscreen: true })).toBe(false);

    const autoMatched = matchActivityRule(
      {
        app_name: 'Bannerlord.BLSE.LauncherEx.exe',
        domain: null,
        window_title: 'Bannerlord',
        exe_path: 'D:\\Games\\Bannerlord\\Bannerlord.BLSE.LauncherEx.exe',
      },
      [],
      categories,
      undefined,
      { autoDetectGames: true },
    );
    expect(autoMatched.matched_by).toBe('auto_game');
    expect(autoMatched.mode).toBe('distraction');
  });
});

describe('project auto-tagging', () => {
  const projects: ProjectItem[] = [
    { id: 1, name: 'Fleevy', color: '#10B981', patterns: ['fleevo-web', 'joinfleevy.cv'], is_work: 1, created_at: 0 },
    { id: 2, name: 'Coolify Staging', color: '#60A5FA', patterns: ['*.sslip.io'], is_work: 1, created_at: 0 },
  ];

  it('matches exact domains, wildcards, and window titles', () => {
    expect(patternMatchesValue('vmsmohamadia.185.183.181.158.sslip.io', '*.sslip.io')).toBe(true);
    expect(patternMatchesValue('google.com', '*.sslip.io')).toBe(false);

    expect(
      matchProject({ app_name: 'chrome.exe', domain: 'sihazad.185.183.181.158.sslip.io', window_title: 'SihaZad' }, projects)?.name,
    ).toBe('Coolify Staging');
    expect(
      matchProject({ app_name: 'Code.exe', domain: null, window_title: 'page.tsx - fleevo-web - VS Code' }, projects)?.name,
    ).toBe('Fleevy');
    expect(matchProject({ app_name: 'chrome.exe', domain: 'youtube.com', window_title: 'Chess' }, projects)).toBeNull();
  });
});

describe('comms batching and micro-check radar', () => {
  it('identifies comms targets, evaluates scheduled windows, and counts 15m visits', () => {
    expect(isCommsTarget('AyuGram.exe', null)).toBe(true);
    expect(isCommsTarget('chrome.exe', 'web.whatsapp.com')).toBe(true);
    expect(isCommsTarget('Code.exe', null)).toBe(false);

    const openAt905 = new Date(2027, 0, 1, 9, 5, 0).getTime();
    const closedAt925 = new Date(2027, 0, 1, 9, 25, 0).getTime();
    const cfg = { enabled: true, work_start_hour: 9, every_min: 90, duration_min: 10 };
    expect(evaluateCommsWindow(openAt905, cfg)?.active).toBe(true);
    expect(evaluateCommsWindow(closedAt925, cfg)?.active).toBe(false);
    expect(evaluateCommsWindow(closedAt925, cfg)?.next_in_min).toBe(65);

    const now = 1_000_000;
    expect(countCommsVisitsInWindow([now - 1_000_000, now - 600_000, now - 120_000, now - 10_000], now, 900_000)).toBe(3);
  });
});

describe('wind-down schedule, chronotype, and own-window detection', () => {
  it('activates wind-down across midnight until day rollover', () => {
    const cfg = {
      workdays: [1, 2, 3, 4, 5],
      work_start_hour: 9,
      work_end_hour: 18,
      day_rollover_hour: 5,
      auto_guard_work_hours: true,
      day_off_date: null as string | null,
      wind_down_enabled: true,
      wind_down_hour: 23,
      wind_down_block_distractions: true,
    };
    const at2330 = new Date(2026, 11, 29, 23, 30, 0).getTime(); // Tue night
    const at0200 = new Date(2026, 11, 30, 2, 0, 0).getTime(); // Early Wed, still Tue shift
    const at1400 = new Date(2026, 11, 29, 14, 0, 0).getTime();
    expect(evaluateWorkSchedule(at2330, cfg).windDownGuardActive).toBe(true);
    expect(evaluateWorkSchedule(at2330, cfg).afterWorkEnd).toBe(true);
    expect(evaluateWorkSchedule(at0200, cfg).windDownGuardActive).toBe(true);
    expect(evaluateWorkSchedule(at0200, cfg).dayKey).toBe('2026-12-29');
    expect(evaluateWorkSchedule(at1400, cfg).inWindDown).toBe(false);
  });

  it('finds peak 3h focus block and worst 2h distraction cliff', () => {
    const buckets = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      focus_min: hour >= 10 && hour <= 12 ? 45 : 5,
      work_min: hour >= 10 && hour <= 12 ? 50 : 10,
      distraction_min: hour === 20 || hour === 21 ? 40 : 2,
    }));
    const chrono = computeChronotype(buckets);
    expect(chrono.peak_window?.start_hour).toBe(10);
    expect(chrono.peak_window?.end_hour).toBe(13);
    expect(chrono.cliff_window?.start_hour).toBe(20);
    expect(chrono.cliff_window?.end_hour).toBe(22);
  });

  it('excludes own Flowline windows by PID, HWND, or title prefix', () => {
    expect(isInternalFlowlineWindow('other.exe', 'Anything', { pid: 4242, ownPid: 4242 })).toBe(true);
    expect(isInternalFlowlineWindow('other.exe', 'Anything', { hwnd: 999, ownHwnds: new Set([999]) })).toBe(true);
    expect(isInternalFlowlineWindow('electron.exe', 'Flowline — Quick Capture')).toBe(true);
  });
});

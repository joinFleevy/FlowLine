import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (filename: string) => SqliteDb;
};

import { matchProject } from './core/projects';
import { buildTargetKey, matchActivityRule, normalizeUrlPath } from './core/rules';
import { computeChronotype } from './core/schedule';
import { computeFocusScore, computeFocusStreaks } from './core/scorer';
import { dayRangeBounds, IGNORED_SHELL_APPS, isIgnoredShellApp, isInternalFlowlineWindow, localDayKey, shiftDayKey } from './core/sessions';
import { classifyActivityKind, cleanWindowTitle } from './core/titles';
import { decryptSecret, encryptSecret, SECRET_SETTING_KEYS } from './secrets';
import { DEFAULT_CATEGORIES, DEFAULT_RULES, DEFAULT_SETTINGS } from './seed';
import type {
  ActivityBreakdownItem,
  ActivityEvent,
  ActivityMode,
  AiMessage,
  AiSummary,
  AppSettings,
  AppStat,
  AppTitleDetail,
  BlockerAction,
  BlockerEvent,
  CalendarEvent,
  CalendarFeed,
  CalendarProvider,
  Category,
  ContextClassification,
  DailyMetrics,
  DailyPriority,
  DaySummary,
  Mode,
  NoteItem,
  PrioritySubtask,
  ProjectBreakdownItem,
  ProjectItem,
  ReportData,
  ReportRange,
  Rule,
  Session,
  SessionKind,
  SessionSource,
  SessionStatus,
  UpsertNoteInput,
  UpsertProjectInput,
  UpsertRuleInput,
  WrapUpRecord,
} from './types';
import type { ParsedCalendarEvent } from './core/calendar';

interface SqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  default_mode TEXT NOT NULL CHECK (default_mode IN ('focus', 'neutral', 'distraction')),
  is_work INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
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

CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_type TEXT NOT NULL CHECK (match_type IN ('app', 'domain', 'url_path', 'title_keyword')),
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
  action TEXT NOT NULL CHECK (action IN ('triggered', 'back_to_work', 'allowlisted', 'work_pass', 'session_ended', 'blocker_disabled', 'auto_minimized')),
  waited_urge_sec INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS context_classifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_key TEXT NOT NULL,
  item_title TEXT NOT NULL,
  url_path TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('focus', 'neutral', 'distraction')),
  category_slug TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('manual', 'ai')),
  reason TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(target_key, item_title)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_summaries (
  day TEXT PRIMARY KEY,
  summary_md TEXT NOT NULL,
  model TEXT NOT NULL,
  generated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'outlook', 'other')),
  ics_url TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#F59E0B',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_synced_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id INTEGER NOT NULL REFERENCES calendar_feeds(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  start_ts INTEGER NOT NULL,
  end_ts INTEGER NOT NULL,
  is_all_day INTEGER NOT NULL DEFAULT 0,
  location TEXT,
  join_url TEXT,
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  UNIQUE(feed_id, uid, start_ts)
);

CREATE TABLE IF NOT EXISTS daily_priorities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  title TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 0,
  is_done INTEGER NOT NULL DEFAULT 0,
  tracked_ms INTEGER NOT NULL DEFAULT 0,
  earned_pass_min INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS priority_subtasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  priority_id INTEGER NOT NULL REFERENCES daily_priorities(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL DEFAULT '',
  plain_text TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#10B981',
  patterns_json TEXT NOT NULL DEFAULT '[]',
  is_work INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quick_fillers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS wrap_ups (
  day TEXT PRIMARY KEY,
  focus_score INTEGER,
  priorities_done INTEGER NOT NULL DEFAULT 0,
  priorities_total INTEGER NOT NULL DEFAULT 0,
  biggest_leak TEXT,
  ai_suggestion TEXT,
  tomorrow_planned INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_start_ts ON activity_events(start_ts);
CREATE INDEX IF NOT EXISTS idx_activity_domain ON activity_events(domain);
CREATE INDEX IF NOT EXISTS idx_activity_app ON activity_events(app_name);
CREATE INDEX IF NOT EXISTS idx_sessions_start_ts ON sessions(start_ts);
CREATE INDEX IF NOT EXISTS idx_rules_priority ON rules(priority DESC);
CREATE INDEX IF NOT EXISTS idx_blocker_ts ON blocker_events(ts);
CREATE INDEX IF NOT EXISTS idx_cal_events_start ON calendar_events(start_ts);
CREATE INDEX IF NOT EXISTS idx_priorities_day ON daily_priorities(day, position);
CREATE INDEX IF NOT EXISTS idx_subtasks_priority ON priority_subtasks(priority_id, position);
CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(is_archived, is_pinned DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ctx_target ON context_classifications(target_key, item_title);
CREATE INDEX IF NOT EXISTS idx_quick_fillers_order ON quick_fillers(is_done, position, id);
`;

export class FlowlineDB {
  private db: SqliteDb;
  public readonly dbPath: string;
  private rolloverHour = 5;
  private stmtCache = new Map<string, SqliteStatement>();
  private settingsCache: AppSettings | null = null;
  private categoriesCache: Category[] | null = null;
  private rulesCache: Rule[] | null = null;
  private projectsCache: ProjectItem[] | null = null;
  private contextMapCache: Map<string, ContextClassification> | null = null;
  private hasAnyActivityCache = false;
  private lastActivityRow: ActivityEvent | null = null;
  private txDepth = 0;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA temp_store = MEMORY;');
    this.db.exec('PRAGMA cache_size = -8000;');
    this.db.exec('PRAGMA wal_autocheckpoint = 400;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA_SQL);
    this.migrateRulesTableForUrlPath();
    this.migrateBlockerEventsTable();
    this.seedIfEmpty();
    this.rolloverHour = this.readRolloverHourFromDb();
    this.migrateCategoryColors();
    this.ensureNewSeededRules();
    this.repairDistractionRuleModes();
    this.pruneHistoricalNoise();
    const today = localDayKey(Date.now(), this.rolloverHour);
    this.recomputeDailyMetrics(today);
    this.recomputeDailyMetrics(shiftDayKey(today, -1));
    this.checkpointWal();
  }

  private stmt(sql: string): SqliteStatement {
    let cached = this.stmtCache.get(sql);
    if (!cached) {
      cached = this.db.prepare(sql);
      this.stmtCache.set(sql, cached);
    }
    return cached;
  }

  private invalidateCaches(which: 'all' | 'settings' | 'categories' | 'rules' | 'projects' | 'context'): void {
    if (which === 'all' || which === 'settings') this.settingsCache = null;
    if (which === 'all' || which === 'categories') {
      this.categoriesCache = null;
      this.rulesCache = null;
    }
    if (which === 'all' || which === 'rules') this.rulesCache = null;
    if (which === 'all' || which === 'projects') this.projectsCache = null;
    if (which === 'all' || which === 'context') this.contextMapCache = null;
    if (which === 'all') {
      this.hasAnyActivityCache = false;
      this.lastActivityRow = null;
    }
  }

  public checkpointWal(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // Ignore checkpoint failure if DB is busy
    }
  }

  private readRolloverHourFromDb(): number {
    const row = this.queryGet<{ value_json: string }>("SELECT value_json FROM settings WHERE key = 'day_rollover_hour'");
    if (!row?.value_json) return DEFAULT_SETTINGS.day_rollover_hour;
    try {
      const val = Number(JSON.parse(row.value_json));
      return Number.isFinite(val) ? Math.max(0, Math.min(6, Math.floor(val))) : DEFAULT_SETTINGS.day_rollover_hour;
    } catch {
      return DEFAULT_SETTINGS.day_rollover_hour;
    }
  }

  public getRolloverHour(): number {
    return this.rolloverHour;
  }

  public hasAnyActivity(): boolean {
    if (this.hasAnyActivityCache) return true;
    const found = Boolean(this.queryGet<{ x: number }>('SELECT 1 AS x FROM activity_events LIMIT 1'));
    if (found) this.hasAnyActivityCache = true;
    return found;
  }

  private queryAll<T>(sql: string, ...params: unknown[]): T[] {
    return this.stmt(sql).all(...params) as T[];
  }

  private queryGet<T>(sql: string, ...params: unknown[]): T | undefined {
    return this.stmt(sql).get(...params) as T | undefined;
  }

  private withTx(fn: () => void): void {
    if (this.txDepth === 0) {
      this.db.exec('BEGIN IMMEDIATE;');
      this.txDepth = 1;
      try {
        fn();
        this.db.exec('COMMIT;');
      } catch (err) {
        this.db.exec('ROLLBACK;');
        throw err;
      } finally {
        this.txDepth = 0;
      }
      return;
    }
    const sp = `sp_${this.txDepth++}`;
    this.db.exec(`SAVEPOINT ${sp};`);
    try {
      fn();
      this.db.exec(`RELEASE SAVEPOINT ${sp};`);
    } catch (err) {
      this.db.exec(`ROLLBACK TO SAVEPOINT ${sp};`);
      this.db.exec(`RELEASE SAVEPOINT ${sp};`);
      throw err;
    } finally {
      this.txDepth -= 1;
    }
  }

  public close(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore checkpoint error during shutdown
    }
    this.stmtCache.clear();
    this.db.close();
  }

  private migrateRulesTableForUrlPath(): void {
    const row = this.queryGet<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'rules'");
    if (!row?.sql || row.sql.includes("'url_path'")) return;
    this.db.exec('PRAGMA foreign_keys = OFF;');
    try {
      this.withTx(() => {
        this.db.exec(`
          CREATE TABLE rules_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            match_type TEXT NOT NULL CHECK (match_type IN ('app', 'domain', 'url_path', 'title_keyword')),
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
          INSERT INTO rules_v2 (id, match_type, pattern, domain_scope, category_id, mode, block_policy, priority, is_seeded, created_at)
          SELECT id, match_type, pattern, domain_scope, category_id, mode, block_policy, priority, is_seeded, created_at FROM rules;
          DROP TABLE rules;
          ALTER TABLE rules_v2 RENAME TO rules;
          CREATE INDEX IF NOT EXISTS idx_rules_priority ON rules(priority DESC);
        `);
      });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  private migrateBlockerEventsTable(): void {
    const row = this.queryGet<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'blocker_events'");
    if (!row?.sql || row.sql.includes("'work_pass'")) return;
    this.db.exec('PRAGMA foreign_keys = OFF;');
    try {
      this.withTx(() => {
        this.db.exec(`
          CREATE TABLE blocker_events_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts INTEGER NOT NULL,
            session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
            app_name TEXT NOT NULL,
            domain TEXT,
            action TEXT NOT NULL CHECK (action IN ('triggered', 'back_to_work', 'allowlisted', 'work_pass', 'session_ended', 'blocker_disabled', 'auto_minimized')),
            waited_urge_sec INTEGER NOT NULL DEFAULT 0
          );
          INSERT INTO blocker_events_v2 (id, ts, session_id, app_name, domain, action, waited_urge_sec)
          SELECT id, ts, session_id, app_name, domain, action, waited_urge_sec FROM blocker_events;
          DROP TABLE blocker_events;
          ALTER TABLE blocker_events_v2 RENAME TO blocker_events;
          CREATE INDEX IF NOT EXISTS idx_blocker_ts ON blocker_events(ts);
        `);
      });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  private migrateCategoryColors(): void {
    const coding = this.queryGet<{ color: string }>("SELECT color FROM categories WHERE slug = 'coding'");
    const writing = this.queryGet<{ color: string }>("SELECT color FROM categories WHERE slug = 'writing'");
    const needsMigrate =
      writing?.color.toUpperCase() === '#7C5CFF' || coding?.color.toUpperCase() === '#38BDF8';
    if (!needsMigrate) return;

    const stmt = this.db.prepare('UPDATE categories SET color = ? WHERE slug = ?');
    this.withTx(() => {
      for (const c of DEFAULT_CATEGORIES) {
        stmt.run(c.color, c.slug);
      }
    });
    this.invalidateCaches('categories');
  }

  private ensureNewSeededRules(): void {
    const slugToId = new Map(this.getCategories().map((c) => [c.slug, c.id]));
    const now = Date.now();
    const check = this.db.prepare(
      `SELECT 1 FROM rules WHERE match_type = ? AND LOWER(pattern) = LOWER(?) AND COALESCE(domain_scope, '') = COALESCE(?, '')`,
    );
    const insert = this.db.prepare(
      `INSERT INTO rules (match_type, pattern, domain_scope, category_id, mode, block_policy, priority, is_seeded, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    let inserted = 0;
    this.withTx(() => {
      for (const r of DEFAULT_RULES) {
        const cid = slugToId.get(r.category_slug);
        if (!cid) continue;
        if (check.get(r.match_type, r.pattern, r.domain_scope ?? '')) continue;
        insert.run(r.match_type, r.pattern, r.domain_scope ?? null, cid, r.mode, r.block_policy, r.priority, now);
        inserted += 1;
      }
    });
    if (inserted > 0) {
      this.invalidateCaches('rules');
      const today = localDayKey(now, this.rolloverHour);
      const yest = shiftDayKey(today, -1);
      this.retagDayEvents(yest);
      this.recomputeDailyMetrics(yest);
      this.retagDayEvents(today);
      this.recomputeDailyMetrics(today);
    }
  }

  private pruneHistoricalNoise(): void {
    const shellNames = [...IGNORED_SHELL_APPS];
    const placeholders = shellNames.map(() => '?').join(',');
    const res = this.db
      .prepare(`DELETE FROM activity_events WHERE LOWER(app_name) IN (${placeholders})`)
      .run(...shellNames);
    if (res.changes > 0) {
      this.lastActivityRow = null;
      this.recomputeDailyMetrics(localDayKey(Date.now(), this.rolloverHour));
    }
  }

  private repairDistractionRuleModes(): void {
    const distCat = this.queryGet<{ id: number }>("SELECT id FROM categories WHERE slug = 'distractions'");
    if (!distCat) return;
    const res = this.db
      .prepare("UPDATE rules SET mode = 'distraction' WHERE category_id = ? AND mode = 'neutral'")
      .run(distCat.id);
    if (res.changes > 0) {
      this.invalidateCaches('rules');
      const today = localDayKey(Date.now(), this.rolloverHour);
      this.retagDayEvents(today);
      this.recomputeDailyMetrics(today);
    }
  }

  private seedIfEmpty(): void {
    const catCount = Number(this.queryGet<{ c: number }>('SELECT COUNT(*) AS c FROM categories')?.c ?? 0);
    if (catCount === 0) {
      const insertCat = this.db.prepare(
        `INSERT OR IGNORE INTO categories (slug, name, color, default_mode, is_work, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      this.withTx(() => {
        for (const c of DEFAULT_CATEGORIES) {
          insertCat.run(c.slug, c.name, c.color, c.default_mode, c.is_work, c.sort_order);
        }
      });
    }

    const ruleCount = Number(this.queryGet<{ c: number }>('SELECT COUNT(*) AS c FROM rules')?.c ?? 0);
    if (ruleCount === 0) {
      const slugToId = new Map(this.getCategories().map((c) => [c.slug, c.id]));
      const now = Date.now();
      const insertRule = this.db.prepare(
        `INSERT OR IGNORE INTO rules
         (match_type, pattern, domain_scope, category_id, mode, block_policy, priority, is_seeded, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      );
      this.withTx(() => {
        for (const r of DEFAULT_RULES) {
          const cid = slugToId.get(r.category_slug);
          if (!cid) continue;
          insertRule.run(r.match_type, r.pattern, r.domain_scope ?? null, cid, r.mode, r.block_policy, r.priority, now);
        }
      });
    }

    const settingCount = Number(this.queryGet<{ c: number }>('SELECT COUNT(*) AS c FROM settings')?.c ?? 0);
    if (settingCount === 0) {
      this.withTx(() => this.updateSettings(DEFAULT_SETTINGS));
    }
    this.invalidateCaches('all');
  }

  public getCategories(): Category[] {
    if (!this.categoriesCache) {
      this.categoriesCache = this.queryAll<Category>('SELECT * FROM categories ORDER BY sort_order ASC, id ASC');
    }
    return this.categoriesCache;
  }

  public getRules(): Rule[] {
    if (!this.rulesCache) {
      this.rulesCache = this.queryAll<Rule>(
        `SELECT r.*, c.slug AS category_slug, c.name AS category_name, c.color AS category_color
         FROM rules r
         JOIN categories c ON c.id = r.category_id
         ORDER BY r.priority DESC, r.id DESC`,
      );
    }
    return this.rulesCache;
  }

  public upsertRule(input: UpsertRuleInput): Rule {
    const now = Date.now();
    const pattern = input.pattern.trim();
    const domainScope = input.domain_scope ? input.domain_scope.trim().toLowerCase() : null;
    const priority =
      input.priority ??
      (input.match_type === 'url_path'
        ? 220
        : input.match_type === 'title_keyword'
          ? 200
          : input.match_type === 'domain'
            ? 130
            : 110);

    let ruleId: number;
    if (input.id) {
      this.db
        .prepare(
          `UPDATE rules
           SET match_type = ?, pattern = ?, domain_scope = ?, category_id = ?, mode = ?, block_policy = ?, priority = ?
           WHERE id = ?`,
        )
        .run(input.match_type, pattern, domainScope, input.category_id, input.mode, input.block_policy, priority, input.id);
      ruleId = input.id;
    } else {
      const existing = this.queryGet<{ id: number }>(
        `SELECT id FROM rules
         WHERE match_type = ? AND LOWER(pattern) = LOWER(?) AND COALESCE(domain_scope, '') = COALESCE(?, '')`,
        input.match_type,
        pattern,
        domainScope ?? '',
      );
      if (existing) {
        this.db
          .prepare('UPDATE rules SET category_id = ?, mode = ?, block_policy = ?, priority = ? WHERE id = ?')
          .run(input.category_id, input.mode, input.block_policy, priority, existing.id);
        ruleId = existing.id;
      } else {
        const res = this.db
          .prepare(
            `INSERT INTO rules (match_type, pattern, domain_scope, category_id, mode, block_policy, priority, is_seeded, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          )
          .run(input.match_type, pattern, domainScope, input.category_id, input.mode, input.block_policy, priority, now);
        ruleId = Number(res.lastInsertRowid);
      }
    }

    this.invalidateCaches('rules');
    const today = localDayKey(now, this.rolloverHour);
    this.retagDayEvents(today);
    this.recomputeDailyMetrics(today);

    return this.queryGet<Rule>(
      `SELECT r.*, c.slug AS category_slug, c.name AS category_name, c.color AS category_color
       FROM rules r JOIN categories c ON c.id = r.category_id WHERE r.id = ?`,
      ruleId,
    )!;
  }

  public deleteRule(id: number): void {
    this.db.prepare('DELETE FROM rules WHERE id = ?').run(id);
    this.invalidateCaches('rules');
    const today = localDayKey(Date.now(), this.rolloverHour);
    this.retagDayEvents(today);
    this.recomputeDailyMetrics(today);
  }

  public retagDayEvents(dayKey: string): void {
    const { startTs, endTs } = dayRangeBounds(dayKey, this.rolloverHour);
    const rules = this.getRules();
    const cats = this.getCategories();
    const contextMap = this.getContextClassificationMap();
    const projects = this.getProjects();
    const settings = this.getSettings();
    const codingCat = cats.find((c) => c.slug === 'coding') ?? cats[0];
    const rows = this.queryAll<{
      id: number;
      app_name: string;
      domain: string | null;
      url: string | null;
      window_title: string;
    }>(
      `SELECT id, app_name, domain, url, window_title
       FROM activity_events
       WHERE start_ts >= ? AND start_ts <= ? AND mode != 'idle'`,
      startTs,
      endTs,
    );

    const update = this.db.prepare('UPDATE activity_events SET category_id = ?, mode = ? WHERE id = ?');
    this.withTx(() => {
      for (const row of rows) {
        const m = matchActivityRule(row, rules, cats, contextMap, { autoDetectGames: settings.auto_detect_games });
        let categoryId = m.category_id;
        let mode = m.mode;
        if (m.matched_by === 'fallback' && codingCat) {
          const project = matchProject(row, projects);
          if (project && project.is_work === 1) {
            categoryId = codingCat.id;
            mode = 'focus';
          }
        }
        update.run(categoryId, mode, row.id);
      }
    });
    this.lastActivityRow = null;
  }

  public getContextClassifications(): ContextClassification[] {
    return this.queryAll<ContextClassification>(
      'SELECT * FROM context_classifications ORDER BY updated_at DESC LIMIT 500',
    );
  }

  public getContextClassificationMap(): Map<string, ContextClassification> {
    if (!this.contextMapCache) {
      const rows = this.queryAll<ContextClassification>('SELECT * FROM context_classifications');
      const map = new Map<string, ContextClassification>();
      for (const r of rows) {
        map.set(`${r.target_key}|${r.item_title.toLowerCase()}`, r);
      }
      this.contextMapCache = map;
    }
    return this.contextMapCache;
  }

  public upsertContextClassification(input: {
    app_name: string;
    domain: string | null;
    title: string;
    url?: string | null;
    mode: Mode;
    category_slug?: string;
    source: 'manual' | 'ai';
    reason?: string | null;
  }): ContextClassification {
    const targetKey = buildTargetKey(input.app_name, input.domain);
    const cleanedTitle = cleanWindowTitle(input.title, input.app_name, input.domain).trim();
    const itemTitle = cleanedTitle || input.title.trim() || input.domain || input.app_name;
    const urlPath = normalizeUrlPath(input.url);
    const categorySlug =
      input.category_slug ??
      (input.mode === 'distraction' ? 'distractions' : input.mode === 'focus' ? 'writing' : 'browsing');
    const now = Date.now();

    this.db
      .prepare(
        `INSERT INTO context_classifications (target_key, item_title, url_path, mode, category_slug, source, reason, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(target_key, item_title) DO UPDATE SET
           url_path = COALESCE(excluded.url_path, context_classifications.url_path),
           mode = excluded.mode,
           category_slug = excluded.category_slug,
           source = excluded.source,
           reason = excluded.reason,
           updated_at = excluded.updated_at`,
      )
      .run(targetKey, itemTitle, urlPath, input.mode, categorySlug, input.source, input.reason ?? null, now);

    this.invalidateCaches('context');
    const today = localDayKey(now, this.rolloverHour);
    this.retagDayEvents(today);
    this.recomputeDailyMetrics(today);

    return this.queryGet<ContextClassification>(
      'SELECT * FROM context_classifications WHERE target_key = ? AND item_title = ?',
      targetKey,
      itemTitle,
    )!;
  }

  public deleteContextClassification(id: number): void {
    this.db.prepare('DELETE FROM context_classifications WHERE id = ?').run(id);
    this.invalidateCaches('context');
    const today = localDayKey(Date.now(), this.rolloverHour);
    this.retagDayEvents(today);
    this.recomputeDailyMetrics(today);
  }

  public getSettings(): AppSettings {
    if (this.settingsCache) return this.settingsCache;
    const rows = this.queryAll<{ key: string; value_json: string }>('SELECT key, value_json FROM settings');
    const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const r of rows) {
      try {
        const parsed = JSON.parse(r.value_json);
        if (SECRET_SETTING_KEYS.has(r.key) && typeof parsed === 'string') {
          out[r.key] = decryptSecret(parsed);
        } else {
          out[r.key] = parsed;
        }
      } catch {
        // Keep default if a stored setting value is corrupted
      }
    }
    if (out.pill_mode === 'expanded') {
      out.pill_mode = 'timer';
    }
    this.settingsCache = out as unknown as AppSettings;
    return this.settingsCache;
  }

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const now = Date.now();
    const stmt = this.stmt(
      `INSERT INTO settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    );
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      const storedVal = SECRET_SETTING_KEYS.has(k) && typeof v === 'string' ? encryptSecret(v) : v;
      stmt.run(k, JSON.stringify(storedVal), now);
    }
    this.invalidateCaches('settings');
    if (typeof patch.day_rollover_hour === 'number' && Number.isFinite(patch.day_rollover_hour)) {
      this.rolloverHour = Math.max(0, Math.min(6, Math.floor(patch.day_rollover_hour)));
    }
    if (typeof patch.auto_detect_games === 'boolean' && this.hasAnyActivity()) {
      const today = localDayKey(now, this.rolloverHour);
      this.retagDayEvents(today);
      this.recomputeDailyMetrics(today);
    }
    return this.getSettings();
  }

  public recordActivitySlice(input: {
    start_ts: number;
    end_ts: number;
    duration_ms: number;
    app_name: string;
    window_title: string;
    url: string | null;
    domain: string | null;
    category_id: number | null;
    mode: ActivityMode;
    is_context_switch: boolean;
    is_incognito: boolean;
    session_id: number | null;
  }): number {
    this.hasAnyActivityCache = true;
    const last =
      this.lastActivityRow ??
      this.queryGet<ActivityEvent>('SELECT * FROM activity_events ORDER BY id DESC LIMIT 1') ??
      null;
    const canCoalesce =
      last &&
      localDayKey(last.start_ts, this.rolloverHour) === localDayKey(input.start_ts, this.rolloverHour) &&
      last.app_name === input.app_name &&
      (last.domain ?? null) === (input.domain ?? null) &&
      last.window_title === input.window_title &&
      last.mode === input.mode &&
      (last.session_id ?? null) === (input.session_id ?? null) &&
      input.start_ts - last.end_ts <= 25_000;

    if (canCoalesce && last) {
      const nextEnd = Math.max(last.end_ts, input.end_ts);
      const nextDur = last.duration_ms + input.duration_ms;
      this.stmt('UPDATE activity_events SET end_ts = ?, duration_ms = ? WHERE id = ?').run(nextEnd, nextDur, last.id);
      this.lastActivityRow = { ...last, end_ts: nextEnd, duration_ms: nextDur };
      return last.id;
    }

    const res = this.stmt(
      `INSERT INTO activity_events
       (start_ts, end_ts, duration_ms, app_name, window_title, url, domain, category_id, mode, is_context_switch, is_incognito, session_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.start_ts,
      input.end_ts,
      input.duration_ms,
      input.app_name,
      input.window_title,
      input.url,
      input.domain,
      input.category_id,
      input.mode,
      input.is_context_switch ? 1 : 0,
      input.is_incognito ? 1 : 0,
      input.session_id,
    );
    const id = Number(res.lastInsertRowid);
    this.lastActivityRow = {
      id,
      start_ts: input.start_ts,
      end_ts: input.end_ts,
      duration_ms: input.duration_ms,
      app_name: input.app_name,
      window_title: input.window_title,
      url: input.url,
      domain: input.domain,
      category_id: input.category_id,
      mode: input.mode,
      is_context_switch: input.is_context_switch ? 1 : 0,
      is_incognito: input.is_incognito ? 1 : 0,
      session_id: input.session_id,
    };
    return id;
  }

  public getDayEvents(dayKey: string): ActivityEvent[] {
    const { startTs, endTs } = dayRangeBounds(dayKey, this.rolloverHour);
    return this.queryAll<ActivityEvent>(
      `SELECT e.*, c.slug AS category_slug, c.name AS category_name, c.color AS category_color
       FROM activity_events e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.start_ts >= ? AND e.start_ts <= ?
       ORDER BY e.start_ts ASC`,
      startTs,
      endTs,
    );
  }

  public createSession(input: {
    kind: SessionKind;
    source: SessionSource;
    goal?: string | null;
    start_ts: number;
    target_end_ts?: number | null;
    blocker_enabled?: boolean;
  }): Session {
    const res = this.db
      .prepare(
        `INSERT INTO sessions
         (kind, source, goal, start_ts, end_ts, target_end_ts, duration_ms, focus_score, context_switches, distraction_ms, blocker_enabled, status)
         VALUES (?, ?, ?, ?, NULL, ?, 0, NULL, 0, 0, ?, 'active')`,
      )
      .run(
        input.kind,
        input.source,
        input.goal ?? null,
        input.start_ts,
        input.target_end_ts ?? null,
        input.blocker_enabled === false ? 0 : 1,
      );
    return this.getSession(Number(res.lastInsertRowid))!;
  }

  public getSession(id: number): Session | null {
    return this.queryGet<Session>('SELECT * FROM sessions WHERE id = ?', id) ?? null;
  }

  public getActiveSession(): Session | null {
    return this.queryGet<Session>("SELECT * FROM sessions WHERE status = 'active' ORDER BY start_ts DESC LIMIT 1") ?? null;
  }

  public updateSessionStats(
    id: number,
    patch: {
      end_ts?: number | null;
      duration_ms?: number;
      focus_score?: number | null;
      context_switches?: number;
      distraction_ms?: number;
      blocker_enabled?: number;
      target_end_ts?: number | null;
      status?: SessionStatus;
    },
  ): Session | null {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return this.getSession(id);
    const sets = entries.map(([k]) => `${k} = ?`).join(', ');
    this.db.prepare(`UPDATE sessions SET ${sets} WHERE id = ?`).run(...entries.map(([, v]) => v), id);
    return this.getSession(id);
  }

  public closeStaleActiveSessions(nowTs: number): void {
    const active = this.queryAll<Session>("SELECT * FROM sessions WHERE status = 'active'");
    for (const s of active) {
      const endTs = Math.max(s.start_ts, nowTs);
      this.db
        .prepare("UPDATE sessions SET status = 'completed', end_ts = ?, duration_ms = ? WHERE id = ?")
        .run(endTs, Math.max(s.duration_ms, endTs - s.start_ts), s.id);
    }
  }

  public getDaySessions(dayKey: string): Session[] {
    const { startTs, endTs } = dayRangeBounds(dayKey, this.rolloverHour);
    return this.queryAll<Session>(
      'SELECT * FROM sessions WHERE start_ts >= ? AND start_ts <= ? ORDER BY start_ts ASC',
      startTs,
      endTs,
    );
  }

  public recordBlockerEvent(input: {
    ts: number;
    session_id: number | null;
    app_name: string;
    domain: string | null;
    action: BlockerAction;
    waited_urge_sec?: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO blocker_events (ts, session_id, app_name, domain, action, waited_urge_sec)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.ts, input.session_id, input.app_name, input.domain, input.action, input.waited_urge_sec ?? 0);
  }

  public getBlockerEvents(limit = 50): BlockerEvent[] {
    return this.queryAll<BlockerEvent>('SELECT * FROM blocker_events ORDER BY ts DESC LIMIT ?', limit);
  }

  public recomputeDailyMetrics(dayKey: string): DailyMetrics {
    const { startTs, endTs } = dayRangeBounds(dayKey, this.rolloverHour);
    const events = this.queryAll<{
      start_ts: number;
      end_ts: number;
      duration_ms: number;
      mode: ActivityMode;
      is_context_switch: number;
      category_slug: string | null;
    }>(
      `SELECT e.start_ts, e.end_ts, e.duration_ms, e.mode, e.is_context_switch, c.slug AS category_slug
       FROM activity_events e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.start_ts >= ? AND e.start_ts <= ?
       ORDER BY e.start_ts ASC`,
      startTs,
      endTs,
    );

    let focusMs = 0;
    let neutralMs = 0;
    let distractionMs = 0;
    let meetingMs = 0;
    let idleMs = 0;
    let switches = 0;

    for (const e of events) {
      if (e.is_context_switch) switches += 1;
      if (e.mode === 'idle') idleMs += e.duration_ms;
      else if (e.mode === 'focus') focusMs += e.duration_ms;
      else if (e.mode === 'distraction') distractionMs += e.duration_ms;
      else neutralMs += e.duration_ms;
      if (e.category_slug === 'meetings' && e.mode !== 'idle') meetingMs += e.duration_ms;
    }

    const sessions = this.getDaySessions(dayKey);
    const focusSessions = sessions.filter((s) => s.kind === 'focus');
    const breakMs = sessions
      .filter((s) => s.kind === 'break')
      .reduce((acc, s) => acc + Math.max(0, s.duration_ms), 0);

    const streaks = computeFocusStreaks(events);
    const manualFocusMax = focusSessions.reduce((max, s) => Math.max(max, s.duration_ms), 0);
    const longestStreakMs = Math.max(streaks.longestStreakMs, manualFocusMax);
    const avgStreakMin =
      streaks.streakCount > 0
        ? streaks.avgStreakMin
        : focusSessions.length > 0
          ? focusSessions.reduce((acc, s) => acc + s.duration_ms, 0) / focusSessions.length / 60_000
          : Math.min(45, longestStreakMs / 60_000);

    const workMs = focusMs + neutralMs;
    const focusScore = computeFocusScore({
      focusMs,
      workMs,
      distractionMs,
      activeMs: workMs + distractionMs,
      contextSwitches: switches,
      avgFocusStreakMin: avgStreakMin,
    });

    const metrics: DailyMetrics = {
      day: dayKey,
      focus_score: focusScore,
      focus_ms: focusMs,
      work_ms: workMs,
      neutral_ms: neutralMs,
      distraction_ms: distractionMs,
      break_ms: breakMs,
      meeting_ms: meetingMs,
      idle_ms: idleMs,
      context_switches: switches,
      longest_streak_ms: longestStreakMs,
      updated_at: Date.now(),
    };

    this.db
      .prepare(
        `INSERT INTO daily_metrics
         (day, focus_score, focus_ms, work_ms, neutral_ms, distraction_ms, break_ms, meeting_ms, idle_ms, context_switches, longest_streak_ms, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(day) DO UPDATE SET
           focus_score = excluded.focus_score,
           focus_ms = excluded.focus_ms,
           work_ms = excluded.work_ms,
           neutral_ms = excluded.neutral_ms,
           distraction_ms = excluded.distraction_ms,
           break_ms = excluded.break_ms,
           meeting_ms = excluded.meeting_ms,
           idle_ms = excluded.idle_ms,
           context_switches = excluded.context_switches,
           longest_streak_ms = excluded.longest_streak_ms,
           updated_at = excluded.updated_at`,
      )
      .run(
        metrics.day,
        metrics.focus_score,
        metrics.focus_ms,
        metrics.work_ms,
        metrics.neutral_ms,
        metrics.distraction_ms,
        metrics.break_ms,
        metrics.meeting_ms,
        metrics.idle_ms,
        metrics.context_switches,
        metrics.longest_streak_ms,
        metrics.updated_at,
      );

    return metrics;
  }

  public getDailyMetrics(dayKey: string): DailyMetrics {
    return (
      this.queryGet<DailyMetrics>('SELECT * FROM daily_metrics WHERE day = ?', dayKey) ?? {
        day: dayKey,
        focus_score: null,
        focus_ms: 0,
        work_ms: 0,
        neutral_ms: 0,
        distraction_ms: 0,
        break_ms: 0,
        meeting_ms: 0,
        idle_ms: 0,
        context_switches: 0,
        longest_streak_ms: 0,
        updated_at: Date.now(),
      }
    );
  }

  private aggregateApps(startTs: number, endTs: number, splitByMode = true): AppStat[] {
    const rules = this.getRules();
    const cats = this.getCategories();
    const contextMap = this.getContextClassificationMap();
    const rows = this.queryAll<{
      app_name: string;
      domain: string | null;
      url: string | null;
      duration_ms: number;
      window_title: string;
      category_id: number | null;
      mode: ActivityMode;
      category_name: string | null;
      category_color: string | null;
    }>(
      `SELECT e.app_name, e.domain, e.url, e.duration_ms, e.window_title, e.category_id, e.mode,
              c.name AS category_name, c.color AS category_color
       FROM activity_events e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.start_ts >= ? AND e.start_ts <= ? AND e.mode != 'idle'
       ORDER BY e.start_ts ASC`,
      startTs,
      endTs,
    );

    const map = new Map<string, { baseKey: string; bucket: 'work' | 'distraction'; stat: AppStat; titles: Map<string, AppTitleDetail> }>();
    const baseBuckets = new Map<string, Set<'work' | 'distraction'>>();

    for (const r of rows) {
      if (isInternalFlowlineWindow(r.app_name, r.window_title) || isIgnoredShellApp(r.app_name)) continue;
      const baseKey = buildTargetKey(r.app_name, r.domain);
      const bucket: 'work' | 'distraction' = r.mode === 'distraction' ? 'distraction' : 'work';
      const key = splitByMode ? `${baseKey}::${bucket}` : baseKey;
      const cleanedTitle = cleanWindowTitle(r.window_title, r.app_name, r.domain);
      const ctx = contextMap.get(`${baseKey}|${cleanedTitle.toLowerCase()}`);
      const overrideSource = ctx?.source ?? null;

      if (!baseBuckets.has(baseKey)) baseBuckets.set(baseKey, new Set());
      baseBuckets.get(baseKey)!.add(bucket);

      const entry = map.get(key);
      if (entry) {
        entry.stat.total_ms += r.duration_ms;
        entry.stat.sessions_count += 1;
        entry.stat.last_title = cleanedTitle;
        if (r.category_id) {
          entry.stat.category_id = r.category_id;
          entry.stat.category_name = r.category_name ?? entry.stat.category_name;
          entry.stat.category_color = r.category_color ?? entry.stat.category_color;
          if (r.mode === 'focus' || entry.stat.mode !== 'focus') entry.stat.mode = r.mode;
        }
        const tEntry = entry.titles.get(cleanedTitle);
        if (tEntry) {
          tEntry.total_ms += r.duration_ms;
          tEntry.visits += 1;
          tEntry.mode = r.mode;
          tEntry.override_source = overrideSource;
          if (!tEntry.url && r.url) tEntry.url = r.url;
        } else {
          entry.titles.set(cleanedTitle, {
            title: cleanedTitle,
            url: r.url,
            total_ms: r.duration_ms,
            visits: 1,
            mode: r.mode,
            override_source: overrideSource,
          });
        }
        continue;
      }

      const matched = matchActivityRule(r, rules, cats, contextMap);
      const titles = new Map<string, AppTitleDetail>();
      titles.set(cleanedTitle, {
        title: cleanedTitle,
        url: r.url,
        total_ms: r.duration_ms,
        visits: 1,
        mode: r.mode,
        override_source: overrideSource,
      });
      map.set(key, {
        baseKey,
        bucket,
        stat: {
          key,
          app_name: r.app_name,
          domain: r.domain,
          total_ms: r.duration_ms,
          sessions_count: 1,
          category_id: r.category_id ?? matched.category_id,
          category_name: r.category_name ?? matched.category_name,
          category_color: r.category_color ?? matched.category_color,
          mode: r.mode,
          block_policy: bucket === 'distraction' ? matched.block_policy : 'never',
          last_title: cleanedTitle,
          details: [],
        },
        titles,
      });
    }

    return [...map.values()]
      .map(({ baseKey, bucket, stat, titles }) => {
        const isSplit = splitByMode && (baseBuckets.get(baseKey)?.size ?? 0) > 1;
        return {
          ...stat,
          split_label: isSplit ? (bucket === 'distraction' ? ('Distracting' as const) : ('Work' as const)) : undefined,
          details: [...titles.values()].sort((a, b) => b.total_ms - a.total_ms).slice(0, 8),
        };
      })
      .sort((a, b) => b.total_ms - a.total_ms);
  }

  private aggregateActivityBreakdown(startTs: number, endTs: number): ActivityBreakdownItem[] {
    const rows = this.queryAll<{
      app_name: string;
      domain: string | null;
      url: string | null;
      window_title: string;
      duration_ms: number;
      end_ts: number;
      mode: ActivityMode;
      category_slug: string | null;
      category_name: string | null;
      category_color: string | null;
    }>(
      `SELECT e.app_name, e.domain, e.url, e.window_title, e.duration_ms, e.end_ts, e.mode,
              c.slug AS category_slug, c.name AS category_name, c.color AS category_color
       FROM activity_events e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.start_ts >= ? AND e.start_ts <= ? AND e.mode != 'idle'
       ORDER BY e.start_ts ASC`,
      startTs,
      endTs,
    );

    const map = new Map<string, ActivityBreakdownItem>();
    for (const r of rows) {
      if (isInternalFlowlineWindow(r.app_name, r.window_title) || isIgnoredShellApp(r.app_name)) continue;
      const title = cleanWindowTitle(r.window_title, r.app_name, r.domain);
      const kind = classifyActivityKind(r.app_name, r.domain, r.category_slug);
      const key = `${(r.domain || r.app_name).toLowerCase()}|${title.toLowerCase()}`;
      const existing = map.get(key);

      if (existing) {
        existing.total_ms += r.duration_ms;
        existing.visits += 1;
        existing.last_ts = Math.max(existing.last_ts, r.end_ts);
        if (!existing.url && r.url) existing.url = r.url;
        continue;
      }

      map.set(key, {
        key,
        title,
        app_name: r.app_name,
        domain: r.domain,
        url: r.url,
        kind,
        category_name: r.category_name ?? 'Browsing',
        category_color: r.category_color ?? '#8D9A9E',
        mode: r.mode,
        total_ms: r.duration_ms,
        visits: 1,
        last_ts: r.end_ts,
      });
    }

    return [...map.values()].sort((a, b) => b.total_ms - a.total_ms).slice(0, 40);
  }

  public getObservedApps(): AppStat[] {
    return this.aggregateApps(Date.now() - 30 * 86_400_000, Date.now() + 86_400_000, false);
  }

  public getWastedTodayForTarget(appName: string, domain: string | null): number {
    const { startTs, endTs } = dayRangeBounds(localDayKey(Date.now(), this.rolloverHour), this.rolloverHour);
    const row = domain
      ? this.queryGet<{ total: number }>(
          `SELECT COALESCE(SUM(duration_ms), 0) AS total FROM activity_events
           WHERE start_ts >= ? AND start_ts <= ? AND domain = ? AND mode != 'idle'`,
          startTs,
          endTs,
          domain,
        )
      : this.queryGet<{ total: number }>(
          `SELECT COALESCE(SUM(duration_ms), 0) AS total FROM activity_events
           WHERE start_ts >= ? AND start_ts <= ? AND LOWER(app_name) = LOWER(?) AND domain IS NULL AND mode != 'idle'`,
          startTs,
          endTs,
          appName,
        );
    return Number(row?.total ?? 0);
  }

  private aggregateCategories(startTs: number, endTs: number): DaySummary['categories'] {
    const rows = this.queryAll<{
      category_id: number;
      slug: string;
      name: string;
      color: string;
      default_mode: Mode;
      total_ms: number;
    }>(
      `SELECT c.id AS category_id, c.slug, c.name, c.color, c.default_mode,
              COALESCE(SUM(e.duration_ms), 0) AS total_ms
       FROM activity_events e
       JOIN categories c ON c.id = e.category_id
       WHERE e.start_ts >= ? AND e.start_ts <= ? AND e.mode != 'idle'
       GROUP BY c.id
       ORDER BY total_ms DESC`,
      startTs,
      endTs,
    );

    const grandTotal = rows.reduce((sum, r) => sum + Number(r.total_ms), 0);
    return rows.map((r) => ({
      ...r,
      total_ms: Number(r.total_ms),
      pct: grandTotal > 0 ? Math.round((Number(r.total_ms) / grandTotal) * 1000) / 10 : 0,
    }));
  }

  public getDaySummary(dayKey: string): DaySummary {
    const { startTs, endTs } = dayRangeBounds(dayKey, this.rolloverHour);
    const metrics = this.recomputeDailyMetrics(dayKey);
    const prevMetrics = this.getDailyMetrics(shiftDayKey(dayKey, -1));
    const topApps = this.aggregateApps(startTs, endTs);

    const priorities = this.getDayPriorities(dayKey);
    return {
      day: dayKey,
      metrics,
      yesterday_score: prevMetrics.focus_score,
      sessions: this.getDaySessions(dayKey),
      categories: this.aggregateCategories(startTs, endTs),
      top_productive: topApps.filter((a) => a.mode === 'focus').slice(0, 8),
      top_wasters: topApps.filter((a) => a.mode === 'distraction').slice(0, 8),
      top_apps: topApps.slice(0, 12),
      activity_breakdown: this.aggregateActivityBreakdown(startTs, endTs),
      priorities,
      earned_pass_min: priorities.reduce((sum, p) => sum + (p.is_done ? p.earned_pass_min : 0), 0),
    };
  }

  public getReport(range: ReportRange, anchorDay: string): ReportData {
    const numDays = range === 'day' ? 1 : range === 'week' ? 7 : 30;
    const startDay = shiftDayKey(anchorDay, -(numDays - 1));
    const today = localDayKey(Date.now(), this.rolloverHour);

    const dailySeries: DailyMetrics[] = [];
    for (let i = 0; i < numDays; i++) {
      const d = shiftDayKey(startDay, i);
      dailySeries.push(d === today ? this.recomputeDailyMetrics(d) : this.getDailyMetrics(d));
    }

    const { startTs } = dayRangeBounds(startDay, this.rolloverHour);
    const { endTs } = dayRangeBounds(anchorDay, this.rolloverHour);
    const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      focus_ms: 0,
      work_ms: 0,
      distraction_ms: 0,
    }));

    const projects = this.getProjects();
    const projectTotals = new Map<number, { project: ProjectItem; total_ms: number }>();

    const rawEvents = this.queryAll<{
      start_ts: number;
      duration_ms: number;
      mode: ActivityMode;
      app_name: string;
      domain: string | null;
      url: string | null;
      window_title: string;
    }>(
      `SELECT start_ts, duration_ms, mode, app_name, domain, url, window_title FROM activity_events
       WHERE start_ts >= ? AND start_ts <= ? AND mode != 'idle'`,
      startTs,
      endTs,
    );
    for (const ev of rawEvents) {
      const b = hourBuckets[new Date(ev.start_ts).getHours()];
      if (b) {
        if (ev.mode === 'focus') {
          b.focus_ms += ev.duration_ms;
          b.work_ms += ev.duration_ms;
        } else if (ev.mode === 'neutral') {
          b.work_ms += ev.duration_ms;
        } else if (ev.mode === 'distraction') {
          b.distraction_ms += ev.duration_ms;
        }
      }
      if (projects.length > 0 && ev.mode !== 'distraction') {
        const proj = matchProject(ev, projects);
        if (proj) {
          const existing = projectTotals.get(proj.id);
          if (existing) existing.total_ms += ev.duration_ms;
          else projectTotals.set(proj.id, { project: proj, total_ms: ev.duration_ms });
        }
      }
    }

    const projectGrandTotal = [...projectTotals.values()].reduce((s, x) => s + x.total_ms, 0);
    const projectBreakdown: ProjectBreakdownItem[] = [...projectTotals.values()]
      .sort((a, b) => b.total_ms - a.total_ms)
      .map((x) => ({
        project_id: x.project.id,
        name: x.project.name,
        color: x.project.color,
        total_ms: x.total_ms,
        pct: projectGrandTotal > 0 ? Math.round((x.total_ms / projectGrandTotal) * 1000) / 10 : 0,
      }));

    const scores = dailySeries.map((d) => d.focus_score).filter((s): s is number => s !== null);
    const activeDaysList = dailySeries.filter((d) => d.work_ms + d.distraction_ms > 0);
    const totalFocusMs = dailySeries.reduce((s, d) => s + d.focus_ms, 0);

    // Previous period totals (same length immediately preceding startDay) for period-over-period deltas
    const prevStartDay = shiftDayKey(startDay, -numDays);
    const prevSeries: DailyMetrics[] = [];
    for (let i = 0; i < numDays; i++) {
      prevSeries.push(this.getDailyMetrics(shiftDayKey(prevStartDay, i)));
    }
    const prevScores = prevSeries.map((d) => d.focus_score).filter((s): s is number => s !== null);

    // Priorities & blocker stats inside the selected range
    const priRows = this.queryAll<{ day: string; is_done: number }>(
      'SELECT day, is_done FROM daily_priorities WHERE day >= ? AND day <= ?',
      startDay,
      anchorDay,
    );
    const dailyPriorities: Record<string, { done: number; total: number }> = {};
    let prioritiesDone = 0;
    for (const pr of priRows) {
      if (!dailyPriorities[pr.day]) dailyPriorities[pr.day] = { done: 0, total: 0 };
      dailyPriorities[pr.day].total += 1;
      if (pr.is_done === 1) {
        dailyPriorities[pr.day].done += 1;
        prioritiesDone += 1;
      }
    }

    const focusSessionsCount = Number(
      this.queryGet<{ c: number }>(
        "SELECT COUNT(*) AS c FROM sessions WHERE kind = 'focus' AND start_ts >= ? AND start_ts <= ?",
        startTs,
        endTs,
      )?.c ?? 0,
    );

    const blockerRows = this.queryAll<{ action: BlockerAction }>(
      'SELECT action FROM blocker_events WHERE ts >= ? AND ts <= ?',
      startTs,
      endTs,
    );
    const blockerTriggers = blockerRows.filter((b) => b.action === 'triggered').length;
    const blockerSaves = blockerRows.filter((b) => b.action === 'back_to_work' || b.action === 'auto_minimized').length;

    const peakHours = hourBuckets.map((b) => ({
      hour: b.hour,
      focus_min: Math.round(b.focus_ms / 60_000),
      work_min: Math.round(b.work_ms / 60_000),
      distraction_min: Math.round(b.distraction_ms / 60_000),
    }));

    const bestFocusBucket = [...peakHours].sort((a, b) => b.focus_min - a.focus_min)[0];
    const worstLeakBucket = [...peakHours].sort((a, b) => b.distraction_min - a.distraction_min)[0];
    const allApps = this.aggregateApps(startTs, endTs);

    return {
      range,
      start_day: startDay,
      end_day: anchorDay,
      daily_series: dailySeries,
      totals: {
        focus_ms: totalFocusMs,
        work_ms: dailySeries.reduce((s, d) => s + d.work_ms, 0),
        neutral_ms: dailySeries.reduce((s, d) => s + d.neutral_ms, 0),
        distraction_ms: dailySeries.reduce((s, d) => s + d.distraction_ms, 0),
        break_ms: dailySeries.reduce((s, d) => s + d.break_ms, 0),
        meeting_ms: dailySeries.reduce((s, d) => s + d.meeting_ms, 0),
        idle_ms: dailySeries.reduce((s, d) => s + d.idle_ms, 0),
        context_switches: dailySeries.reduce((s, d) => s + d.context_switches, 0),
        avg_focus_score: scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      },
      previous_totals: {
        focus_ms: prevSeries.reduce((s, d) => s + d.focus_ms, 0),
        work_ms: prevSeries.reduce((s, d) => s + d.work_ms, 0),
        distraction_ms: prevSeries.reduce((s, d) => s + d.distraction_ms, 0),
        context_switches: prevSeries.reduce((s, d) => s + d.context_switches, 0),
        avg_focus_score: prevScores.length > 0 ? Math.round(prevScores.reduce((a, b) => a + b, 0) / prevScores.length) : null,
      },
      insights: {
        active_days: activeDaysList.length,
        avg_daily_focus_ms: activeDaysList.length > 0 ? Math.round(totalFocusMs / activeDaysList.length) : 0,
        longest_streak_ms: dailySeries.reduce((max, d) => Math.max(max, d.longest_streak_ms), 0),
        focus_sessions_count: focusSessionsCount,
        peak_focus_hour:
          bestFocusBucket && bestFocusBucket.focus_min > 0
            ? { hour: bestFocusBucket.hour, focus_min: bestFocusBucket.focus_min }
            : null,
        worst_leak_hour:
          worstLeakBucket && worstLeakBucket.distraction_min > 0
            ? { hour: worstLeakBucket.hour, distraction_min: worstLeakBucket.distraction_min }
            : null,
        priorities_done: prioritiesDone,
        priorities_total: priRows.length,
        blocker_saves: blockerSaves,
        blocker_triggers: blockerTriggers,
      },
      daily_priorities: dailyPriorities,
      categories: this.aggregateCategories(startTs, endTs),
      project_breakdown: projectBreakdown,
      chronotype: computeChronotype(peakHours),
      peak_hours: peakHours,
      top_productive: allApps.filter((a) => a.mode === 'focus').slice(0, 8),
      top_wasters: allApps.filter((a) => a.mode === 'distraction').slice(0, 8),
      top_apps: allApps.slice(0, 25),
      activity_breakdown: this.aggregateActivityBreakdown(startTs, endTs),
    };
  }

  public getExportEvents(startDay: string, endDay: string): ActivityEvent[] {
    const { startTs } = dayRangeBounds(startDay, this.rolloverHour);
    const { endTs } = dayRangeBounds(endDay, this.rolloverHour);
    return this.queryAll<ActivityEvent>(
      `SELECT e.*, c.slug AS category_slug, c.name AS category_name, c.color AS category_color
       FROM activity_events e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.start_ts >= ? AND e.start_ts <= ?
       ORDER BY e.start_ts ASC`,
      startTs,
      endTs,
    );
  }

  public getAiSummary(day: string): AiSummary | null {
    return this.queryGet<AiSummary>('SELECT * FROM ai_summaries WHERE day = ?', day) ?? null;
  }

  public saveAiSummary(day: string, summaryMd: string, model: string): AiSummary {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO ai_summaries (day, summary_md, model, generated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(day) DO UPDATE SET
           summary_md = excluded.summary_md,
           model = excluded.model,
           generated_at = excluded.generated_at`,
      )
      .run(day, summaryMd, model, now);
    return { day, summary_md: summaryMd, model, generated_at: now };
  }

  public getAiMessages(limit = 60): AiMessage[] {
    return this.queryAll<AiMessage>(
      'SELECT * FROM (SELECT * FROM ai_messages ORDER BY id DESC LIMIT ?) ORDER BY id ASC',
      limit,
    );
  }

  public addAiMessage(role: 'user' | 'assistant', content: string, model: string | null = null): AiMessage {
    const now = Date.now();
    const res = this.db
      .prepare('INSERT INTO ai_messages (role, content, model, created_at) VALUES (?, ?, ?, ?)')
      .run(role, content, model, now);
    return { id: Number(res.lastInsertRowid), role, content, model, created_at: now };
  }

  public clearAiMessages(): void {
    this.db.exec('DELETE FROM ai_messages;');
  }

  public getCalendarFeeds(): CalendarFeed[] {
    return this.queryAll<CalendarFeed>(
      `SELECT f.*,
              (SELECT COUNT(*) FROM calendar_events e WHERE e.feed_id = f.id) AS event_count
       FROM calendar_feeds f
       ORDER BY f.id ASC`,
    );
  }

  public addCalendarFeed(input: {
    name: string;
    provider: CalendarProvider;
    ics_url: string;
    color?: string;
  }): CalendarFeed {
    const now = Date.now();
    const color = input.color || (input.provider === 'google' ? '#F59E0B' : input.provider === 'outlook' ? '#38BDF8' : '#2DD4BF');
    const res = this.db
      .prepare(
        `INSERT INTO calendar_feeds (name, provider, ics_url, color, enabled, created_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
      )
      .run(input.name.trim(), input.provider, input.ics_url.trim(), color, now);
    return this.queryGet<CalendarFeed>(
      `SELECT f.*, 0 AS event_count FROM calendar_feeds f WHERE f.id = ?`,
      Number(res.lastInsertRowid),
    )!;
  }

  public toggleCalendarFeed(id: number, enabled: boolean): void {
    this.db.prepare('UPDATE calendar_feeds SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  }

  public deleteCalendarFeed(id: number): void {
    this.db.prepare('DELETE FROM calendar_feeds WHERE id = ?').run(id);
  }

  public replaceFeedEvents(feedId: number, events: ParsedCalendarEvent[], syncedAt: number, error: string | null): void {
    this.withTx(() => {
      if (!error) {
        this.db.prepare('DELETE FROM calendar_events WHERE feed_id = ?').run(feedId);
        const ins = this.db.prepare(
          `INSERT OR IGNORE INTO calendar_events
           (feed_id, uid, title, start_ts, end_ts, is_all_day, location, join_url, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const ev of events) {
          ins.run(
            feedId,
            ev.uid,
            ev.title,
            ev.start_ts,
            ev.end_ts,
            ev.is_all_day ? 1 : 0,
            ev.location,
            ev.join_url,
            ev.status,
          );
        }
      }
      this.db
        .prepare('UPDATE calendar_feeds SET last_synced_at = ?, last_error = ? WHERE id = ?')
        .run(syncedAt, error, feedId);
    });
  }

  public getDayCalendarEvents(dayKey: string): CalendarEvent[] {
    const { startTs, endTs } = dayRangeBounds(dayKey, this.rolloverHour);
    return this.queryAll<CalendarEvent>(
      `SELECT e.*, f.name AS feed_name, f.color AS feed_color
       FROM calendar_events e
       JOIN calendar_feeds f ON f.id = e.feed_id
       WHERE f.enabled = 1 AND e.end_ts >= ? AND e.start_ts <= ?
       ORDER BY e.is_all_day DESC, e.start_ts ASC`,
      startTs,
      endTs,
    );
  }

  public getUpcomingCalendarEvents(nowTs: number, windowMs: number): CalendarEvent[] {
    return this.queryAll<CalendarEvent>(
      `SELECT e.*, f.name AS feed_name, f.color AS feed_color
       FROM calendar_events e
       JOIN calendar_feeds f ON f.id = e.feed_id
       WHERE f.enabled = 1 AND e.is_all_day = 0 AND e.end_ts >= ? AND e.start_ts <= ?
       ORDER BY e.start_ts ASC`,
      nowTs,
      nowTs + windowMs,
    );
  }

  private attachSubtasks(rows: Omit<DailyPriority, 'subtasks'>[]): DailyPriority[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');
    const subs = this.db
      .prepare(`SELECT * FROM priority_subtasks WHERE priority_id IN (${placeholders}) ORDER BY position ASC, id ASC`)
      .all(...ids) as unknown as PrioritySubtask[];
    const byPid = new Map<number, PrioritySubtask[]>();
    for (const s of subs) {
      const list = byPid.get(s.priority_id);
      if (list) list.push(s);
      else byPid.set(s.priority_id, [s]);
    }
    return rows.map((r) => ({ ...r, subtasks: byPid.get(r.id) ?? [] }));
  }

  public getDayPriorities(dayKey: string): DailyPriority[] {
    const rows = this.queryAll<Omit<DailyPriority, 'subtasks'>>(
      'SELECT * FROM daily_priorities WHERE day = ? ORDER BY position ASC, id ASC',
      dayKey,
    );
    return this.attachSubtasks(rows);
  }

  public getActivePriority(dayKey: string): DailyPriority | null {
    const row =
      this.queryGet<Omit<DailyPriority, 'subtasks'>>(
        'SELECT * FROM daily_priorities WHERE day = ? AND is_done = 0 AND is_active = 1 ORDER BY position ASC LIMIT 1',
        dayKey,
      ) ??
      this.queryGet<Omit<DailyPriority, 'subtasks'>>(
        'SELECT * FROM daily_priorities WHERE day = ? AND is_done = 0 ORDER BY position ASC, id ASC LIMIT 1',
        dayKey,
      );
    if (!row) return null;
    return this.attachSubtasks([row])[0] ?? null;
  }

  public getCarryOverPriorities(dayKey: string): DailyPriority[] {
    const prevDay = this.queryGet<{ day: string }>(
      'SELECT day FROM daily_priorities WHERE day < ? AND is_done = 0 ORDER BY day DESC LIMIT 1',
      dayKey,
    )?.day;
    if (!prevDay) return [];
    const rows = this.queryAll<Omit<DailyPriority, 'subtasks'>>(
      'SELECT * FROM daily_priorities WHERE day = ? AND is_done = 0 ORDER BY position ASC, id ASC LIMIT 3',
      prevDay,
    );
    return this.attachSubtasks(rows);
  }

  public saveMorningPlan(dayKey: string, titles: string[]): DailyPriority[] {
    const cleaned = titles
      .map((t) => t.trim())
      .filter((t) => t.length > 0)
      .slice(0, 3);
    const now = Date.now();

    this.withTx(() => {
      const existing = this.getDayPriorities(dayKey);
      const existingMap = new Map(existing.map((p) => [p.title.toLowerCase(), p]));
      this.db.prepare('DELETE FROM daily_priorities WHERE day = ?').run(dayKey);

      const ins = this.db.prepare(
        `INSERT INTO daily_priorities
         (day, title, position, is_active, is_done, tracked_ms, earned_pass_min, completed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insSub = this.db.prepare(
        `INSERT INTO priority_subtasks (priority_id, title, is_done, position, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      );
      cleaned.forEach((title, idx) => {
        const prev = existingMap.get(title.toLowerCase());
        const res = ins.run(
          dayKey,
          title,
          idx,
          idx === 0 && !(prev?.is_done) ? 1 : 0,
          prev?.is_done ?? 0,
          prev?.tracked_ms ?? 0,
          prev?.earned_pass_min ?? 0,
          prev?.completed_at ?? null,
          prev?.created_at ?? now,
        );
        const newPid = Number(res.lastInsertRowid);
        if (prev?.subtasks?.length) {
          prev.subtasks.forEach((sub, sIdx) => {
            insSub.run(newPid, sub.title, sub.is_done, sIdx, sub.created_at);
          });
        }
      });
    });

    this.ensureOneActivePriority(dayKey);
    this.updateSettings({ morning_plan_dismissed_day: dayKey });
    return this.getDayPriorities(dayKey);
  }

  public addDayPriority(dayKey: string, rawTitle: string): DailyPriority | null {
    const title = rawTitle.trim();
    if (!title) return null;
    const existing = this.getDayPriorities(dayKey);
    if (existing.length >= 8) return null;
    const hasUndoneActive = existing.some((p) => p.is_done === 0 && p.is_active === 1);
    const now = Date.now();
    const res = this.db
      .prepare(
        `INSERT INTO daily_priorities
         (day, title, position, is_active, is_done, tracked_ms, earned_pass_min, completed_at, created_at)
         VALUES (?, ?, ?, ?, 0, 0, 0, NULL, ?)`,
      )
      .run(dayKey, title, existing.length, hasUndoneActive ? 0 : 1, now);
    this.updateSettings({ morning_plan_dismissed_day: dayKey });
    const row = this.queryGet<Omit<DailyPriority, 'subtasks'>>(
      'SELECT * FROM daily_priorities WHERE id = ?',
      Number(res.lastInsertRowid),
    );
    return row ? { ...row, subtasks: [] } : null;
  }

  public addPrioritySubtask(priorityId: number, rawTitle: string): DailyPriority[] {
    const title = rawTitle.trim();
    const parent = this.queryGet<{ id: number; day: string }>(
      'SELECT id, day FROM daily_priorities WHERE id = ?',
      priorityId,
    );
    if (!parent || !title) return parent ? this.getDayPriorities(parent.day) : [];
    const count = Number(
      this.queryGet<{ c: number }>('SELECT COUNT(*) AS c FROM priority_subtasks WHERE priority_id = ?', priorityId)?.c ?? 0,
    );
    this.db
      .prepare('INSERT INTO priority_subtasks (priority_id, title, is_done, position, created_at) VALUES (?, ?, 0, ?, ?)')
      .run(priorityId, title, count, Date.now());
    return this.getDayPriorities(parent.day);
  }

  public togglePrioritySubtask(subtaskId: number): DailyPriority[] {
    const sub = this.queryGet<{ id: number; priority_id: number; is_done: number }>(
      'SELECT id, priority_id, is_done FROM priority_subtasks WHERE id = ?',
      subtaskId,
    );
    if (!sub) return [];
    const parent = this.queryGet<{ day: string }>('SELECT day FROM daily_priorities WHERE id = ?', sub.priority_id);
    this.db
      .prepare('UPDATE priority_subtasks SET is_done = ? WHERE id = ?')
      .run(sub.is_done === 1 ? 0 : 1, subtaskId);
    return parent ? this.getDayPriorities(parent.day) : [];
  }

  public deletePrioritySubtask(subtaskId: number): DailyPriority[] {
    const sub = this.queryGet<{ id: number; priority_id: number }>(
      'SELECT id, priority_id FROM priority_subtasks WHERE id = ?',
      subtaskId,
    );
    if (!sub) return [];
    const parent = this.queryGet<{ day: string }>('SELECT day FROM daily_priorities WHERE id = ?', sub.priority_id);
    this.db.prepare('DELETE FROM priority_subtasks WHERE id = ?').run(subtaskId);
    return parent ? this.getDayPriorities(parent.day) : [];
  }

  public setActivePriority(dayKey: string, id: number): DailyPriority[] {
    this.withTx(() => {
      this.db.prepare('UPDATE daily_priorities SET is_active = 0 WHERE day = ?').run(dayKey);
      this.db.prepare('UPDATE daily_priorities SET is_active = 1 WHERE id = ? AND day = ? AND is_done = 0').run(id, dayKey);
    });
    return this.getDayPriorities(dayKey);
  }

  public togglePriorityDone(id: number): DailyPriority[] {
    const row = this.queryGet<DailyPriority>('SELECT * FROM daily_priorities WHERE id = ?', id);
    if (!row) return [];
    const nextDone = row.is_done === 1 ? 0 : 1;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE daily_priorities
         SET is_done = ?, is_active = ?, earned_pass_min = 0, completed_at = ?
         WHERE id = ?`,
      )
      .run(nextDone, nextDone === 1 ? 0 : row.is_active, nextDone === 1 ? now : null, id);
    this.ensureOneActivePriority(row.day);
    return this.getDayPriorities(row.day);
  }

  public deletePriority(id: number): DailyPriority[] {
    const row = this.queryGet<DailyPriority>('SELECT * FROM daily_priorities WHERE id = ?', id);
    if (!row) return [];
    this.db.prepare('DELETE FROM daily_priorities WHERE id = ?').run(id);
    this.ensureOneActivePriority(row.day);
    return this.getDayPriorities(row.day);
  }

  public addPriorityTrackedMs(id: number, deltaMs: number): void {
    if (deltaMs <= 0) return;
    this.db.prepare('UPDATE daily_priorities SET tracked_ms = tracked_ms + ? WHERE id = ?').run(deltaMs, id);
  }

  private ensureOneActivePriority(dayKey: string): void {
    const rows = this.getDayPriorities(dayKey);
    const activeUndone = rows.find((p) => p.is_done === 0 && p.is_active === 1);
    if (activeUndone) return;
    const firstUndone = rows.find((p) => p.is_done === 0);
    if (!firstUndone) return;
    this.db.prepare('UPDATE daily_priorities SET is_active = 0 WHERE day = ?').run(dayKey);
    this.db.prepare('UPDATE daily_priorities SET is_active = 1 WHERE id = ?').run(firstUndone.id);
  }

  private mapNoteRow(row: {
    id: number;
    title: string;
    content_html: string;
    plain_text: string;
    tags_json: string;
    is_pinned: number;
    is_favorite: number;
    is_archived: number;
    created_at: number;
    updated_at: number;
  }): NoteItem {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(row.tags_json);
      if (Array.isArray(parsed)) tags = parsed.map((t) => String(t).trim()).filter(Boolean);
    } catch {
      tags = [];
    }
    return {
      id: row.id,
      title: row.title,
      content_html: row.content_html,
      plain_text: row.plain_text,
      tags,
      is_pinned: row.is_pinned,
      is_favorite: row.is_favorite,
      is_archived: row.is_archived,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  public getNotes(): NoteItem[] {
    const rows = this.queryAll<{
      id: number;
      title: string;
      content_html: string;
      plain_text: string;
      tags_json: string;
      is_pinned: number;
      is_favorite: number;
      is_archived: number;
      created_at: number;
      updated_at: number;
    }>('SELECT * FROM notes ORDER BY is_pinned DESC, updated_at DESC, id DESC');
    return rows.map((r) => this.mapNoteRow(r));
  }

  public getNote(id: number): NoteItem | null {
    const row = this.queryGet<{
      id: number;
      title: string;
      content_html: string;
      plain_text: string;
      tags_json: string;
      is_pinned: number;
      is_favorite: number;
      is_archived: number;
      created_at: number;
      updated_at: number;
    }>('SELECT * FROM notes WHERE id = ?', id);
    return row ? this.mapNoteRow(row) : null;
  }

  public createNote(input?: Partial<UpsertNoteInput>): NoteItem {
    const now = Date.now();
    const title = (input?.title ?? '').trim();
    const contentHtml =
      input?.content_html ??
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p></p></div></li></ul>';
    const plainText = input?.plain_text ?? '';
    const tags = Array.isArray(input?.tags) ? input.tags.map((t) => t.trim()).filter(Boolean) : [];
    const res = this.db
      .prepare(
        `INSERT INTO notes (title, content_html, plain_text, tags_json, is_pinned, is_favorite, is_archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        title,
        contentHtml,
        plainText,
        JSON.stringify(tags),
        input?.is_pinned ? 1 : 0,
        input?.is_favorite ? 1 : 0,
        input?.is_archived ? 1 : 0,
        now,
        now,
      );
    return this.getNote(Number(res.lastInsertRowid))!;
  }

  public updateNote(id: number, patch: Partial<UpsertNoteInput>): NoteItem | null {
    const existing = this.getNote(id);
    if (!existing) return null;
    const now = Date.now();
    const title = patch.title !== undefined ? patch.title : existing.title;
    const contentHtml = patch.content_html !== undefined ? patch.content_html : existing.content_html;
    const plainText = patch.plain_text !== undefined ? patch.plain_text : existing.plain_text;
    const tags = patch.tags !== undefined ? patch.tags.map((t) => t.trim()).filter(Boolean) : existing.tags;
    const isPinned = patch.is_pinned !== undefined ? (patch.is_pinned ? 1 : 0) : existing.is_pinned;
    const isFavorite = patch.is_favorite !== undefined ? (patch.is_favorite ? 1 : 0) : existing.is_favorite;
    const isArchived = patch.is_archived !== undefined ? (patch.is_archived ? 1 : 0) : existing.is_archived;

    this.db
      .prepare(
        `UPDATE notes
         SET title = ?, content_html = ?, plain_text = ?, tags_json = ?, is_pinned = ?, is_favorite = ?, is_archived = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(title, contentHtml, plainText, JSON.stringify(tags), isPinned, isFavorite, isArchived, now, id);
    return this.getNote(id);
  }

  public deleteNote(id: number): void {
    this.db.prepare('DELETE FROM notes WHERE id = ?').run(id);
  }

  public sendNoteToMission(noteId: number, dayKey: string): DailyPriority | null {
    const note = this.getNote(noteId);
    if (!note) return null;
    const title = note.title.trim() || note.plain_text.split(/\r?\n/)[0]?.trim().slice(0, 80) || 'Untitled Mission';

    const unchecked: string[] = [];
    const taskItemRe = /<li[^>]*data-type="taskItem"[^>]*>([\s\S]*?)<\/li>/gi;
    let m: RegExpExecArray | null;
    while ((m = taskItemRe.exec(note.content_html)) !== null) {
      const fullTag = m[0];
      if (/data-checked="true"/i.test(fullTag)) continue;
      const text = m[1]
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) unchecked.push(text.slice(0, 100));
    }

    const existing = this.getDayPriorities(dayKey);
    let target = existing.find((p) => p.title.toLowerCase() === title.toLowerCase()) ?? null;

    if (!target) {
      if (existing.length >= 3) {
        const removable = existing.find((p) => p.is_done === 1) ?? existing[existing.length - 1];
        if (removable) this.deletePriority(removable.id);
      }
      target = this.addDayPriority(dayKey, title);
    }
    if (!target) return null;

    this.setActivePriority(dayKey, target.id);
    const existingSubs = new Set((target.subtasks ?? []).map((s) => s.title.toLowerCase()));
    for (const subTitle of unchecked.slice(0, 12)) {
      if (!existingSubs.has(subTitle.toLowerCase())) {
        this.addPrioritySubtask(target.id, subTitle);
        existingSubs.add(subTitle.toLowerCase());
      }
    }
    return this.getDayPriorities(dayKey).find((p) => p.id === target!.id) ?? target;
  }

  public getProjects(): ProjectItem[] {
    if (this.projectsCache) return this.projectsCache;
    const rows = this.queryAll<{
      id: number;
      name: string;
      color: string;
      patterns_json: string;
      is_work: number;
      created_at: number;
    }>('SELECT * FROM projects ORDER BY name ASC, id ASC');
    this.projectsCache = rows.map((r) => {
      let patterns: string[] = [];
      try {
        const parsed = JSON.parse(r.patterns_json);
        if (Array.isArray(parsed)) patterns = parsed.map((p) => String(p).trim()).filter(Boolean);
      } catch {
        patterns = [];
      }
      return { id: r.id, name: r.name, color: r.color, patterns, is_work: r.is_work, created_at: r.created_at };
    });
    return this.projectsCache;
  }

  public upsertProject(input: UpsertProjectInput): ProjectItem {
    const name = input.name.trim();
    const color = input.color?.trim() || '#10B981';
    const patterns = input.patterns.map((p) => p.trim()).filter(Boolean);
    const isWork = input.is_work === 0 ? 0 : 1;
    const now = Date.now();
    let projectId: number;

    if (input.id) {
      this.db
        .prepare('UPDATE projects SET name = ?, color = ?, patterns_json = ?, is_work = ? WHERE id = ?')
        .run(name, color, JSON.stringify(patterns), isWork, input.id);
      projectId = input.id;
    } else {
      const existing = this.queryGet<{ id: number }>('SELECT id FROM projects WHERE LOWER(name) = LOWER(?)', name);
      if (existing) {
        this.db
          .prepare('UPDATE projects SET color = ?, patterns_json = ?, is_work = ? WHERE id = ?')
          .run(color, JSON.stringify(patterns), isWork, existing.id);
        projectId = existing.id;
      } else {
        const res = this.db
          .prepare('INSERT INTO projects (name, color, patterns_json, is_work, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(name, color, JSON.stringify(patterns), isWork, now);
        projectId = Number(res.lastInsertRowid);
      }
    }

    this.invalidateCaches('projects');
    const today = localDayKey(now, this.rolloverHour);
    this.retagDayEvents(today);
    this.recomputeDailyMetrics(today);
    return this.getProjects().find((p) => p.id === projectId)!;
  }

  public deleteProject(id: number): void {
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    this.invalidateCaches('projects');
    const today = localDayKey(Date.now(), this.rolloverHour);
    this.retagDayEvents(today);
    this.recomputeDailyMetrics(today);
  }

  public getWrapUp(dayKey: string): WrapUpRecord | null {
    return this.queryGet<WrapUpRecord>('SELECT * FROM wrap_ups WHERE day = ?', dayKey) ?? null;
  }

  public saveWrapUp(record: WrapUpRecord): WrapUpRecord {
    this.db
      .prepare(
        `INSERT INTO wrap_ups
         (day, focus_score, priorities_done, priorities_total, biggest_leak, ai_suggestion, tomorrow_planned, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(day) DO UPDATE SET
           focus_score = excluded.focus_score,
           priorities_done = excluded.priorities_done,
           priorities_total = excluded.priorities_total,
           biggest_leak = excluded.biggest_leak,
           ai_suggestion = excluded.ai_suggestion,
           tomorrow_planned = excluded.tomorrow_planned,
           completed_at = excluded.completed_at`,
      )
      .run(
        record.day,
        record.focus_score,
        record.priorities_done,
        record.priorities_total,
        record.biggest_leak,
        record.ai_suggestion,
        record.tomorrow_planned,
        record.completed_at,
      );
    return this.getWrapUp(record.day)!;
  }

  public appendQuickCaptureNote(rawText: string): NoteItem {
    const text = rawText.trim();
    const escHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const itemHtml = `<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>${escHtml(text)}</p></div></li>`;
    const existing = this.queryGet<{ id: number; content_html: string; plain_text: string }>(
      "SELECT id, content_html, plain_text FROM notes WHERE LOWER(title) = 'quick inbox' AND is_archived = 0 ORDER BY updated_at DESC LIMIT 1",
    );
    if (existing) {
      let nextHtml = existing.content_html;
      if (/<ul[^>]*data-type="taskList"[^>]*>/i.test(nextHtml) && /<\/ul>/i.test(nextHtml)) {
        const idx = nextHtml.lastIndexOf('</ul>');
        nextHtml = `${nextHtml.slice(0, idx)}${itemHtml}${nextHtml.slice(idx)}`;
      } else {
        nextHtml = `${nextHtml}<ul data-type="taskList">${itemHtml}</ul>`;
      }
      const nextPlain = existing.plain_text ? `${existing.plain_text}\n- ${text}` : `- ${text}`;
      return this.updateNote(existing.id, { content_html: nextHtml, plain_text: nextPlain })!;
    }
    return this.createNote({
      title: 'Quick Inbox',
      content_html: `<ul data-type="taskList">${itemHtml}</ul>`,
      plain_text: `- ${text}`,
      tags: ['inbox'],
      is_pinned: 1,
    });
  }

  public resetAllData(): void {
    this.withTx(() => {
      this.db.exec('DELETE FROM activity_events;');
      this.db.exec('DELETE FROM sessions;');
      this.db.exec('DELETE FROM daily_metrics;');
      this.db.exec('DELETE FROM blocker_events;');
      this.db.exec('DELETE FROM ai_summaries;');
      this.db.exec('DELETE FROM ai_messages;');
      this.db.exec('DELETE FROM daily_priorities;');
      this.db.exec('DELETE FROM rules;');
      this.db.exec('DELETE FROM context_classifications;');
      this.db.exec('DELETE FROM wrap_ups;');
      this.db.exec('DELETE FROM projects;');
    });
    this.invalidateCaches('all');
    this.seedIfEmpty();
  }
}

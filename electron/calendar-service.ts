import { Notification } from 'electron';
import { parseIcsCalendar } from './core/calendar';
import type { FlowlineDB } from './db';
import type { CalendarEvent } from './types';

export class CalendarService {
  private db: FlowlineDB;
  private syncTimer: NodeJS.Timeout | null = null;
  private reminderTimer: NodeJS.Timeout | null = null;
  private notifiedEventKeys = new Set<string>();

  constructor(db: FlowlineDB) {
    this.db = db;
  }

  public start(): void {
    void this.syncAllFeeds();
    this.syncTimer = setInterval(() => void this.syncAllFeeds(), 15 * 60_000);
    this.reminderTimer = setInterval(() => this.checkUpcomingMeetings(), 60_000);
  }

  public stop(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer);
      this.reminderTimer = null;
    }
  }

  public async syncAllFeeds(): Promise<{ synced: number; errors: string[] }> {
    const feeds = this.db.getCalendarFeeds().filter((f) => f.enabled === 1);
    const now = Date.now();
    const windowStart = now - 7 * 86_400_000;
    const windowEnd = now + 30 * 86_400_000;

    let synced = 0;
    const errors: string[] = [];

    for (const feed of feeds) {
      try {
        const res = await fetch(feed.ics_url, {
          headers: { 'User-Agent': 'Flowline/1.0' },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = await res.text();
        if (!raw.includes('BEGIN:VCALENDAR')) {
          throw new Error('URL did not return a valid .ics calendar');
        }
        const events = parseIcsCalendar(raw, windowStart, windowEnd);
        this.db.replaceFeedEvents(feed.id, events, now, null);
        synced += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.db.replaceFeedEvents(feed.id, [], now, msg);
        errors.push(`${feed.name}: ${msg}`);
      }
    }

    return { synced, errors };
  }

  public getActiveCalendarMeeting(nowTs: number): CalendarEvent | null {
    const upcoming = this.db.getUpcomingCalendarEvents(nowTs, 0);
    return upcoming.find((ev) => ev.start_ts <= nowTs && ev.end_ts > nowTs) ?? null;
  }

  private checkUpcomingMeetings(): void {
    const settings = this.db.getSettings();
    if (settings.silent_mode || !Notification.isSupported()) return;

    const now = Date.now();
    const soon = this.db.getUpcomingCalendarEvents(now, 3 * 60_000);
    for (const ev of soon) {
      const startsInMs = ev.start_ts - now;
      if (startsInMs < 0 || startsInMs > 2 * 60_000) continue;
      const key = `${ev.feed_id}:${ev.uid}:${ev.start_ts}`;
      if (this.notifiedEventKeys.has(key)) continue;
      this.notifiedEventKeys.add(key);

      const mins = Math.max(1, Math.round(startsInMs / 60_000));
      new Notification({
        title: `Meeting in ${mins} min`,
        body: ev.title,
        silent: false,
      }).show();
    }
  }
}

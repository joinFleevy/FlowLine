export interface ParsedCalendarEvent {
  uid: string;
  title: string;
  start_ts: number;
  end_ts: number;
  is_all_day: boolean;
  location: string | null;
  join_url: string | null;
  status: string;
}

const JOIN_URL_RE =
  /https?:\/\/(?:meet\.google\.com\/[a-z0-9-]+|[a-z0-9.-]*zoom\.us\/(?:j|my|w)\/[^\s<>"')]+|teams\.(?:microsoft|live)\.com\/l\/meetup-join\/[^\s<>"')]+)/i;

const DAY_CODES: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const out: string[] = [];
  for (const line of normalized.split('\n')) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsTimestamp(value: string, params: Record<string, string>): { ts: number; isAllDay: boolean } | null {
  const v = value.trim();
  if (!v) return null;

  if (params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    const y = Number(v.slice(0, 4));
    const m = Number(v.slice(4, 6)) - 1;
    const d = Number(v.slice(6, 8));
    return { ts: new Date(y, m, d, 0, 0, 0, 0).getTime(), isAllDay: true };
  }

  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6] ?? '0');

  if (m[7] === 'Z') {
    return { ts: Date.UTC(year, month, day, hour, min, sec), isAllDay: false };
  }

  // Try explicit TZID conversion using Intl when provided, otherwise treat as local time
  const tzid = params.TZID;
  if (tzid) {
    try {
      const approxUtc = Date.UTC(year, month, day, hour, min, sec);
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: tzid,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      const parts = formatter.formatToParts(new Date(approxUtc));
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
      const tzHour = get('hour') === 24 ? 0 : get('hour');
      const rendered = Date.UTC(get('year'), get('month') - 1, get('day'), tzHour, get('minute'), get('second'));
      const offset = rendered - approxUtc;
      return { ts: approxUtc - offset, isAllDay: false };
    } catch {
      // Fallback to local time if TZID is a Windows alias unrecognized by Intl
    }
  }

  return { ts: new Date(year, month, day, hour, min, sec, 0).getTime(), isAllDay: false };
}

function parseRrule(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).toUpperCase()] = part.slice(idx + 1).trim();
  }
  return out;
}

function expandRrule(
  base: ParsedCalendarEvent,
  rruleRaw: string,
  windowStart: number,
  windowEnd: number,
  exdates: Set<number>,
): ParsedCalendarEvent[] {
  const rrule = parseRrule(rruleRaw);
  const freq = (rrule.FREQ || '').toUpperCase();
  const interval = Math.max(1, Number(rrule.INTERVAL || '1') || 1);
  const maxCount = rrule.COUNT ? Math.max(1, Number(rrule.COUNT) || 1) : 500;
  const untilParsed = rrule.UNTIL ? parseIcsTimestamp(rrule.UNTIL, {}) : null;
  const hardEnd = untilParsed ? Math.min(windowEnd, untilParsed.ts) : windowEnd;
  const duration = Math.max(base.is_all_day ? 86_400_000 : 60_000, base.end_ts - base.start_ts);

  const results: ParsedCalendarEvent[] = [];
  const pushIfInWindow = (ts: number) => {
    if (exdates.has(ts)) return;
    if (ts + duration >= windowStart && ts <= windowEnd) {
      results.push({ ...base, start_ts: ts, end_ts: ts + duration });
    }
  };

  if (freq === 'DAILY') {
    let count = 0;
    const cursor = new Date(base.start_ts);
    while (count < maxCount && cursor.getTime() <= hardEnd) {
      pushIfInWindow(cursor.getTime());
      cursor.setDate(cursor.getDate() + interval);
      count += 1;
    }
    return results;
  }

  if (freq === 'WEEKLY') {
    const byDays = rrule.BYDAY
      ? rrule.BYDAY.split(',')
          .map((d) => DAY_CODES[d.trim().slice(-2).toUpperCase()])
          .filter((n): n is number => n !== undefined)
      : [new Date(base.start_ts).getDay()];
    const uniqueDays = [...new Set(byDays)].sort((a, b) => a - b);

    const origin = new Date(base.start_ts);
    const weekStart = new Date(origin);
    weekStart.setDate(origin.getDate() - origin.getDay());

    let emitted = 0;
    let weekIndex = 0;
    while (emitted < maxCount && weekIndex < 400) {
      const candidateWeek = new Date(weekStart);
      candidateWeek.setDate(weekStart.getDate() + weekIndex * interval * 7);
      if (candidateWeek.getTime() > hardEnd) break;

      for (const dow of uniqueDays) {
        const occ = new Date(candidateWeek);
        occ.setDate(candidateWeek.getDate() + dow);
        occ.setHours(origin.getHours(), origin.getMinutes(), origin.getSeconds(), 0);
        const ts = occ.getTime();
        if (ts < base.start_ts) continue;
        if (ts > hardEnd || emitted >= maxCount) break;
        pushIfInWindow(ts);
        emitted += 1;
      }
      weekIndex += 1;
    }
    return results;
  }

  if (freq === 'MONTHLY') {
    let count = 0;
    const cursor = new Date(base.start_ts);
    const targetDay = cursor.getDate();
    while (count < maxCount && cursor.getTime() <= hardEnd) {
      pushIfInWindow(cursor.getTime());
      const nextMonth = new Date(cursor.getFullYear(), cursor.getMonth() + interval, 1, cursor.getHours(), cursor.getMinutes(), cursor.getSeconds(), 0);
      const maxDay = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
      nextMonth.setDate(Math.min(targetDay, maxDay));
      cursor.setTime(nextMonth.getTime());
      count += 1;
    }
    return results;
  }

  pushIfInWindow(base.start_ts);
  return results;
}

export function extractJoinUrl(location: string | null, description: string | null): string | null {
  const hay = `${location ?? ''}\n${description ?? ''}`;
  const match = JOIN_URL_RE.exec(hay);
  return match ? match[0].replace(/[.,;]+$/, '') : null;
}

export function parseIcsCalendar(rawIcs: string, windowStart: number, windowEnd: number): ParsedCalendarEvent[] {
  const lines = unfoldIcsLines(rawIcs);
  const events: ParsedCalendarEvent[] = [];

  let inEvent = false;
  let props: Array<{ name: string; params: Record<string, string>; value: string }> = [];

  const flush = () => {
    const getProp = (name: string) => props.find((p) => p.name === name);
    const uid = unescapeIcsText(getProp('UID')?.value ?? '') || `ev-${events.length}`;
    const status = (getProp('STATUS')?.value ?? 'CONFIRMED').trim().toUpperCase();
    if (status === 'CANCELLED') return;

    const dtStartProp = getProp('DTSTART');
    if (!dtStartProp) return;
    const start = parseIcsTimestamp(dtStartProp.value, dtStartProp.params);
    if (!start) return;

    const dtEndProp = getProp('DTEND');
    let endTs: number;
    if (dtEndProp) {
      const parsedEnd = parseIcsTimestamp(dtEndProp.value, dtEndProp.params);
      endTs = parsedEnd ? parsedEnd.ts : start.ts + (start.isAllDay ? 86_400_000 : 1_800_000);
    } else {
      endTs = start.ts + (start.isAllDay ? 86_400_000 : 1_800_000);
    }

    const title = unescapeIcsText(getProp('SUMMARY')?.value ?? '') || 'Untitled Event';
    const location = unescapeIcsText(getProp('LOCATION')?.value ?? '') || null;
    const description = unescapeIcsText(getProp('DESCRIPTION')?.value ?? '') || null;
    const joinUrl = extractJoinUrl(location, description);

    const base: ParsedCalendarEvent = {
      uid,
      title,
      start_ts: start.ts,
      end_ts: Math.max(start.ts + 60_000, endTs),
      is_all_day: start.isAllDay,
      location,
      join_url: joinUrl,
      status,
    };

    const rrule = getProp('RRULE')?.value;
    if (!rrule) {
      if (base.end_ts >= windowStart && base.start_ts <= windowEnd) {
        events.push(base);
      }
      return;
    }

    const exdates = new Set<number>();
    for (const p of props) {
      if (p.name !== 'EXDATE') continue;
      for (const token of p.value.split(',')) {
        const parsed = parseIcsTimestamp(token, p.params);
        if (parsed) exdates.add(parsed.ts);
      }
    }

    events.push(...expandRrule(base, rrule, windowStart, windowEnd, exdates));
  };

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      props = [];
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent) flush();
      inEvent = false;
      props = [];
      continue;
    }
    if (!inEvent) continue;

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const lhs = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const [rawName, ...rawParams] = lhs.split(';');
    const params: Record<string, string> = {};
    for (const rp of rawParams) {
      const eq = rp.indexOf('=');
      if (eq === -1) continue;
      params[rp.slice(0, eq).toUpperCase()] = rp.slice(eq + 1).replace(/^"|"$/g, '');
    }
    props.push({ name: rawName.toUpperCase(), params, value });
  }

  return events.sort((a, b) => a.start_ts - b.start_ts);
}

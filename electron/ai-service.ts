import { cleanWindowTitle } from './core/titles';
import { localDayKey } from './core/sessions';
import type { FlowlineDB } from './db';
import type { AiMessage, AiSummary, ContextClassification, Mode } from './types';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_FREE_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const FREE_FALLBACK_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'openrouter/free',
];

function fmtMin(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return `${h}h ${rem}m`;
  }
  return `${m}m`;
}

export function buildContextDigest(db: FlowlineDB, anchorDay: string): string {
  const daySummary = db.getDaySummary(anchorDay);
  const weekReport = db.getReport('week', anchorDay);
  const calEvents = db.getDayCalendarEvents(anchorDay);

  const lines: string[] = [
    `Date: ${anchorDay}`,
    `Today totals: Focus Score=${daySummary.metrics.focus_score ?? 'N/A'}/100, Focus=${fmtMin(daySummary.metrics.focus_ms)}, Work=${fmtMin(daySummary.metrics.work_ms)}, Distractions/Wasted=${fmtMin(daySummary.metrics.distraction_ms)}, Breaks=${fmtMin(daySummary.metrics.break_ms)}, Context switches=${daySummary.metrics.context_switches}, Longest streak=${fmtMin(daySummary.metrics.longest_streak_ms)}.`,
    '',
    'Today categories:',
    ...daySummary.categories.map((c) => `- ${c.name}: ${fmtMin(c.total_ms)} (${c.pct}%)`),
    '',
    'Today top apps/sites:',
    ...daySummary.top_apps.slice(0, 12).map((a) => `- ${a.domain || a.app_name} [${a.category_name}/${a.mode}]: ${fmtMin(a.total_ms)}`),
    '',
    'Today detailed videos watched, chats, and active titles:',
    ...daySummary.activity_breakdown.slice(0, 22).map((item) => {
      const src = item.domain || item.app_name;
      return `- [${item.kind}] ${item.title} (${src}, ${item.mode}): ${fmtMin(item.total_ms)} across ${item.visits} visits`;
    }),
  ];

  if (calEvents.length > 0) {
    lines.push('', 'Calendar events today:');
    for (const ev of calEvents) {
      const start = new Date(ev.start_ts).toTimeString().slice(0, 5);
      const end = new Date(ev.end_ts).toTimeString().slice(0, 5);
      lines.push(`- ${ev.is_all_day ? 'All day' : `${start}-${end}`}: ${ev.title}`);
    }
  }

  lines.push(
    '',
    `Last 7 days (${weekReport.start_day} to ${weekReport.end_day}):`,
    `Avg Focus Score=${weekReport.totals.avg_focus_score ?? 'N/A'}, Work=${fmtMin(weekReport.totals.work_ms)}, Wasted=${fmtMin(weekReport.totals.distraction_ms)}, Switches=${weekReport.totals.context_switches}.`,
    'Daily breakdown:',
    ...weekReport.daily_series
      .filter((d) => d.work_ms > 0 || d.distraction_ms > 0)
      .map((d) => `- ${d.day}: Score=${d.focus_score ?? 'N/A'}, Focus=${fmtMin(d.focus_ms)}, Work=${fmtMin(d.work_ms)}, Wasted=${fmtMin(d.distraction_ms)}, Switches=${d.context_switches}`),
  );

  const peak = [...weekReport.peak_hours].sort((a, b) => b.focus_min - a.focus_min).slice(0, 3).filter((h) => h.focus_min > 0);
  if (peak.length > 0) {
    lines.push(`Peak focus hours (7d): ${peak.map((h) => `${String(h.hour).padStart(2, '0')}:00 (${h.focus_min}m)`).join(', ')}.`);
  }

  return lines.join('\n');
}

async function callOpenRouter(
  apiKey: string,
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  opts?: { temperature?: number; maxTokens?: number; disableReasoning?: boolean },
): Promise<string> {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('OpenRouter API key is not set. Add it in Settings → AI Coach.');
  }

  const selectedModel = model.trim() || DEFAULT_FREE_MODEL;
  const isFree = selectedModel.endsWith(':free') || selectedModel === 'openrouter/free';
  const fallbackChain = isFree
    ? [selectedModel, ...FREE_FALLBACK_MODELS.filter((m) => m !== selectedModel)].slice(0, 3)
    : undefined;

  const sendRequest = async (disableReasoning: boolean) => {
    const body: Record<string, unknown> = {
      model: selectedModel,
      messages,
      temperature: opts?.temperature ?? 0.4,
      max_tokens: opts?.maxTokens ?? 700,
    };
    if (fallbackChain && fallbackChain.length > 1) {
      body.models = fallbackChain;
    }
    if (disableReasoning) {
      body.reasoning = { enabled: false };
    }
    return fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
        'HTTP-Referer': 'https://github.com/joinFleevy/FlowLine',
        'X-Title': 'Flowline',
      },
      body: JSON.stringify(body),
    });
  };

  let res = await sendRequest(opts?.disableReasoning ?? true);
  if (res.status === 400 && (opts?.disableReasoning ?? true)) {
    const firstErr = await res.text().catch(() => '');
    if (/reasoning/i.test(firstErr)) {
      res = await sendRequest(false);
    } else {
      throw new Error(`OpenRouter error (400): ${firstErr.slice(0, 240)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenRouter error (${res.status}): ${errText.slice(0, 240) || res.statusText}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error('OpenRouter returned an empty response.');
  return content;
}

export async function generateDailySummary(db: FlowlineDB, day: string): Promise<AiSummary> {
  const settings = db.getSettings();
  const model = settings.openrouter_model || DEFAULT_FREE_MODEL;
  const digest = buildContextDigest(db, day);

  const text = await callOpenRouter(settings.openrouter_api_key, model, [
    {
      role: 'system',
      content:
        'You are Flowline, a blunt, practical personal focus coach reviewing one person\'s real Windows time-tracking data. Write plainly like a smart human friend — no hype, no corporate buzzwords, no clichés. Use ONLY facts and titles present in the data; never invent anything.',
    },
    {
      role: 'user',
      content: `Write a crisp daily review using these exact 3 short sections:\n**Where your time went**\n**Biggest win & biggest leak**\n**One fix for tomorrow**\n\nKeep the whole review under 160 words and cite exact numbers and app/video/chat names.\n\nDATA:\n${digest}`,
    },
  ]);

  return db.saveAiSummary(day, text, model);
}

export async function sendAiChat(db: FlowlineDB, userMessage: string, anchorDay: string): Promise<AiMessage> {
  const trimmed = userMessage.trim();
  if (!trimmed) throw new Error('Message cannot be empty.');

  const settings = db.getSettings();
  const model = settings.openrouter_model || DEFAULT_FREE_MODEL;
  const digest = buildContextDigest(db, anchorDay);
  const history = db.getAiMessages(10);

  db.addAiMessage('user', trimmed, null);

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    {
      role: 'system',
      content: `You are Flowline, a direct, practical personal productivity coach answering questions about the user's real local Windows time-tracking history. Stay concise, natural, and factual — cite exact minutes, apps, videos, chats, or meetings from the data below. Never fabricate numbers.\n\nTRACKED DATA:\n${digest}`,
    },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: trimmed },
  ];

  const reply = await callOpenRouter(settings.openrouter_api_key, model, messages);
  return db.addAiMessage('assistant', reply, model);
}

export async function generateWrapUpSuggestion(db: FlowlineDB, day: string): Promise<string> {
  const settings = db.getSettings();
  const model = settings.openrouter_model || DEFAULT_FREE_MODEL;
  const digest = buildContextDigest(db, day);
  return callOpenRouter(
    settings.openrouter_api_key,
    model,
    [
      {
        role: 'system',
        content:
          'You are Flowline, a blunt, practical focus coach. Give ONE concrete tweak for tomorrow in 1–2 short sentences (under 45 words). Cite exact apps, videos, or hours from the data. No hype or clichés.',
      },
      { role: 'user', content: `Give one fix for tomorrow based on today's data:\n\n${digest}` },
    ],
    { temperature: 0.3, maxTokens: 140, disableReasoning: true },
  );
}

export async function classifyContextItemWithAi(
  db: FlowlineDB,
  input: { app_name: string; domain: string | null; url: string | null; window_title: string },
): Promise<ContextClassification | null> {
  const settings = db.getSettings();
  if (!settings.ai_context_classifier || !settings.openrouter_api_key?.trim()) return null;

  const cleaned = cleanWindowTitle(input.window_title, input.app_name, input.domain).trim();
  if (!cleaned || cleaned.length < 3) return null;

  const today = localDayKey(Date.now(), db.getRolloverHour());
  const priorities = db.getDayPriorities(today);
  const priorityContext =
    priorities.length > 0
      ? priorities.map((p) => `${p.is_active ? '[ACTIVE] ' : ''}${p.title}`).join('; ')
      : 'Agency work, software development, design, client outreach & marketing';

  const model = settings.openrouter_model || DEFAULT_FREE_MODEL;
  const raw = await callOpenRouter(
    settings.openrouter_api_key,
    model,
    [
      {
        role: 'system',
        content:
          'Classify a single browser page, video, or chat on a dual-use platform as strictly one JSON object: {"mode":"focus"|"neutral"|"distraction","category":"coding"|"design"|"writing"|"meetings"|"browsing"|"distractions","reason":"4 words max"}.\n' +
          'Rules:\n' +
          '- "focus": directly productive work, coding/design/marketing tutorials, client/agency accounts, business research, work messages.\n' +
          '- "neutral": quick utility/login/settings or ambiguous chat.\n' +
          '- "distraction": entertainment, gaming, chess, memes, vlogs, scrolling feeds, personal stories/reels.\n' +
          '- Be strict: if unsure on YouTube/Instagram/X/Reddit, lean "distraction". Output JSON only.',
      },
      {
        role: 'user',
        content: `Priorities today: ${priorityContext}\nApp: ${input.app_name}\nDomain: ${input.domain ?? 'none'}\nURL: ${input.url ?? 'none'}\nTitle: ${cleaned}`,
      },
    ],
    { temperature: 0, maxTokens: 120, disableReasoning: true },
  );

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  let parsed: { mode?: string; category?: string; reason?: string };
  try {
    parsed = JSON.parse(jsonMatch[0]) as { mode?: string; category?: string; reason?: string };
  } catch {
    return null;
  }

  const mode: Mode =
    parsed.mode === 'focus' || parsed.mode === 'neutral' || parsed.mode === 'distraction'
      ? parsed.mode
      : 'distraction';
  const allowedCats = new Set(['coding', 'design', 'writing', 'meetings', 'browsing', 'distractions']);
  const categorySlug =
    parsed.category && allowedCats.has(parsed.category)
      ? parsed.category
      : mode === 'distraction'
        ? 'distractions'
        : mode === 'focus'
          ? 'writing'
          : 'browsing';

  return db.upsertContextClassification({
    app_name: input.app_name,
    domain: input.domain,
    title: cleaned,
    url: input.url,
    mode,
    category_slug: categorySlug,
    source: 'ai',
    reason: parsed.reason ? String(parsed.reason).slice(0, 80) : null,
  });
}

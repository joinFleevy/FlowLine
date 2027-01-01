import type { FlowlineDB } from './db';

function fmtDur(ms: number): string {
  const mins = Math.round(Math.max(0, ms) / 60_000);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return `${h}h ${String(rem).padStart(2, '0')}m`;
  }
  return `${mins}m`;
}

export function formatDailyScorecardText(db: FlowlineDB, day: string): string {
  const summary = db.getDaySummary(day);
  const report = db.getReport('day', day);
  const score = summary.metrics.focus_score !== null ? `${summary.metrics.focus_score}/100` : 'N/A';
  const prioritiesDone = summary.priorities.filter((p) => p.is_done === 1).length;
  const prioritiesTotal = summary.priorities.length;
  const topLeak = summary.top_wasters[0];
  const topProj = report.project_breakdown[0];
  const topWork = summary.top_productive[0];

  const lines = [
    `Flowline Daily Scorecard · ${day}`,
    `Focus Score: ${score}`,
    `Productive: ${fmtDur(summary.metrics.focus_ms)} | Distracting: ${fmtDur(summary.metrics.distraction_ms)} | Switches: ${summary.metrics.context_switches}`,
    `Priorities: ${prioritiesTotal > 0 ? `${prioritiesDone}/${prioritiesTotal} done` : 'None set'}`,
  ];
  if (topProj) {
    lines.push(`Top project: ${topProj.name} (${fmtDur(topProj.total_ms)})`);
  } else if (topWork) {
    lines.push(`Top work tool: ${topWork.domain || topWork.app_name} (${fmtDur(topWork.total_ms)})`);
  }
  if (topLeak) {
    lines.push(`Biggest leak: ${topLeak.domain || topLeak.app_name} (${fmtDur(topLeak.total_ms)})`);
  }
  return lines.join('\n');
}

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

export async function sendTelegramScorecard(
  db: FlowlineDB,
  day: string,
): Promise<{ ok: boolean; error?: string }> {
  const settings = db.getSettings();
  const token = settings.telegram_bot_token?.trim();
  const chatId = settings.telegram_chat_id?.trim();
  if (!token || !chatId) return { ok: false, error: 'Telegram bot token or chat ID missing.' };

  const text = formatDailyScorecardText(db, day);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Telegram ${res.status}: ${errText.slice(0, 160)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function sendWebhookScorecard(
  db: FlowlineDB,
  day: string,
): Promise<{ ok: boolean; error?: string }> {
  const settings = db.getSettings();
  const url = settings.webhook_url?.trim();
  if (!url) return { ok: false, error: 'Webhook URL is empty.' };
  if (!isAllowedWebhookUrl(url)) {
    return { ok: false, error: 'Webhook URL must use https:// (or http://localhost).' };
  }

  const summary = db.getDaySummary(day);
  const report = db.getReport('day', day);
  const text = formatDailyScorecardText(db, day);
  const payload = {
    source: 'flowline',
    day,
    text,
    metrics: summary.metrics,
    priorities_done: summary.priorities.filter((p) => p.is_done === 1).length,
    priorities_total: summary.priorities.length,
    top_project: report.project_breakdown[0] ?? null,
    biggest_leak: summary.top_wasters[0]
      ? {
          target: summary.top_wasters[0].domain || summary.top_wasters[0].app_name,
          total_ms: summary.top_wasters[0].total_ms,
        }
      : null,
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, error: `Webhook ${res.status}: ${res.statusText}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function sendDailyIntegrations(
  db: FlowlineDB,
  day: string,
): Promise<{ ok: boolean; telegram?: string; webhook?: string; error?: string }> {
  const settings = db.getSettings();
  const hasTg = Boolean(settings.telegram_bot_token?.trim() && settings.telegram_chat_id?.trim());
  const hasWh = Boolean(settings.webhook_url?.trim());
  if (!hasTg && !hasWh) {
    return { ok: false, error: 'Configure a Telegram bot token + chat ID or a webhook URL first.' };
  }

  const errors: string[] = [];
  let telegram: string | undefined;
  let webhook: string | undefined;

  if (hasTg) {
    const r = await sendTelegramScorecard(db, day);
    telegram = r.ok ? 'Sent' : r.error;
    if (!r.ok && r.error) errors.push(`Telegram: ${r.error}`);
  }
  if (hasWh) {
    const r = await sendWebhookScorecard(db, day);
    webhook = r.ok ? 'Sent' : r.error;
    if (!r.ok && r.error) errors.push(`Webhook: ${r.error}`);
  }

  return {
    ok: errors.length === 0,
    telegram,
    webhook,
    error: errors.length > 0 ? errors.join(' · ') : undefined,
  };
}

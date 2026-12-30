import type { ActivityKind } from '../types';

const BROWSER_SUFFIX_RE =
  /\s+[-—–]\s+(?:Google Chrome|Microsoft\s*\u200b?\s*Edge|Brave|Opera|Vivaldi|Mozilla Firefox|Arc|Chromium)$/i;

const SITE_SUFFIX_RE =
  /\s+(?:[-—–]\s+(?:YouTube|Twitch|Netflix|Discord|Telegram|WhatsApp|Reddit|LinkedIn|GitHub|Notion|Linear|Figma|Spotify)|\/\s*X)$/i;

const UNREAD_PREFIX_RE = /^(?:\(\d+\+?\)|\[\d+\+?\]|•)\s+/;
const UNREAD_SUFFIX_RE = /\s+(?:\(\d+\+?\)|\[\d+\+?\])$/;
const BIDI_MARKS_RE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

const VIDEO_DOMAINS = new Set([
  'youtube.com',
  'twitch.tv',
  'netflix.com',
  'vimeo.com',
  'kick.com',
  'tiktok.com',
]);

const VIDEO_APPS = new Set(['vlc.exe', 'mpv.exe']);

const MESSAGING_APPS = new Set([
  'ayugram.exe',
  'telegram.exe',
  'whatsapp.exe',
  'discord.exe',
  'slack.exe',
  'teams.exe',
  'ms-teams.exe',
  'signal.exe',
  'viber.exe',
  'messenger.exe',
]);

const MESSAGING_DOMAINS = new Set([
  'web.whatsapp.com',
  'web.telegram.org',
  'discord.com',
  'slack.com',
  'messenger.com',
  'mail.google.com',
  'outlook.live.com',
]);

const WORK_CATEGORY_SLUGS = new Set(['coding', 'design', 'writing']);

export function cleanWindowTitle(rawTitle: string, appName: string, domain: string | null): string {
  let title = (rawTitle || '').replace(BIDI_MARKS_RE, '').trim();
  title = title.replace(UNREAD_PREFIX_RE, '');
  title = title.replace(BROWSER_SUFFIX_RE, '');
  title = title.replace(SITE_SUFFIX_RE, '');
  title = title.replace(UNREAD_PREFIX_RE, '');
  title = title.replace(UNREAD_SUFFIX_RE, '');
  title = title.replace(/\s+/g, ' ').trim();

  if (title) return title;
  return domain || appName.replace(/\.exe$/i, '');
}

export function classifyActivityKind(
  appName: string,
  domain: string | null,
  categorySlug: string | null,
): ActivityKind {
  const lowApp = (appName || '').trim().toLowerCase();
  const lowDomain = (domain || '').trim().toLowerCase();

  if (VIDEO_DOMAINS.has(lowDomain) || VIDEO_APPS.has(lowApp)) return 'video';
  if (MESSAGING_APPS.has(lowApp) || MESSAGING_DOMAINS.has(lowDomain)) return 'messaging';
  if (categorySlug && WORK_CATEGORY_SLUGS.has(categorySlug)) return 'work';
  return 'other';
}

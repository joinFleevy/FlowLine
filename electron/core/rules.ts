import type { BlockPolicy, Category, ContextClassification, Mode, Rule } from '../types';
import { cleanWindowTitle } from './titles';

export interface RuleMatchResult {
  category_id: number;
  category_slug: string;
  category_name: string;
  category_color: string;
  mode: Mode;
  block_policy: BlockPolicy;
  matched_rule_id: number | null;
  matched_by: 'manual_override' | 'url_path' | 'title_keyword' | 'ai_override' | 'domain' | 'app' | 'fallback';
}

const DUAL_USE_DOMAINS = new Set([
  'youtube.com',
  'instagram.com',
  'x.com',
  'twitter.com',
  'reddit.com',
  'facebook.com',
  'linkedin.com',
  'tiktok.com',
  'discord.com',
  'web.telegram.org',
  'web.whatsapp.com',
]);

const DUAL_USE_APPS = new Set([
  'ayugram.exe',
  'telegram.exe',
  'whatsapp.exe',
  'discord.exe',
  'slack.exe',
]);

export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.trim().toLowerCase();
  if (!d) return null;
  d = d.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].split('#')[0];
  d = d.replace(/:\d+$/, '');
  if (d.startsWith('www.')) d = d.slice(4);
  if (d === '127.0.0.1') d = 'localhost';
  return d || null;
}

export function normalizeUrlPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^https?:\/\//, '').split('?')[0].split('#')[0];
  if (s.startsWith('www.')) s = s.slice(4);
  s = s.replace(/\/+$/, '');
  return s || null;
}

export function domainMatches(domain: string, pattern: string): boolean {
  const d = normalizeDomain(domain);
  const p = normalizeDomain(pattern);
  if (!d || !p) return false;
  return d === p || d.endsWith(`.${p}`);
}

export function urlPathMatches(url: string | null | undefined, pattern: string): boolean {
  const normUrl = normalizeUrlPath(url);
  const normPat = normalizeUrlPath(pattern);
  if (!normUrl || !normPat) return false;
  if (normUrl === normPat) return true;
  // Support matching subdomains (e.g. m.instagram.com/reels matches instagram.com/reels)
  const patSlash = normPat.indexOf('/');
  const urlSlash = normUrl.indexOf('/');
  const patHost = patSlash === -1 ? normPat : normPat.slice(0, patSlash);
  const patPath = patSlash === -1 ? '' : normPat.slice(patSlash);
  const urlHost = urlSlash === -1 ? normUrl : normUrl.slice(0, urlSlash);
  const urlPath = urlSlash === -1 ? '' : normUrl.slice(urlSlash);
  if (!(urlHost === patHost || urlHost.endsWith(`.${patHost}`))) return false;
  if (!patPath) return true;
  return urlPath === patPath || urlPath.startsWith(`${patPath}/`);
}

export function buildTargetKey(appName: string, domain: string | null | undefined): string {
  const d = normalizeDomain(domain);
  return d ? `domain:${d}` : `app:${(appName || '').trim().toLowerCase()}`;
}

export function isDualUseTarget(appName: string, domain: string | null | undefined): boolean {
  const d = normalizeDomain(domain);
  if (d) {
    for (const candidate of DUAL_USE_DOMAINS) {
      if (d === candidate || d.endsWith(`.${candidate}`)) return true;
    }
    return false;
  }
  return DUAL_USE_APPS.has((appName || '').trim().toLowerCase());
}

export function matchActivityRule(
  input: { app_name: string; domain: string | null; url?: string | null; window_title: string },
  rules: Rule[],
  categories: Category[],
  contextMap?: Map<string, ContextClassification>,
): RuleMatchResult {
  const catById = new Map<number, Category>(categories.map((c) => [c.id, c]));
  const catBySlug = new Map<string, Category>(categories.map((c) => [c.slug, c]));
  const fallbackCat =
    categories.find((c) => c.slug === 'browsing') ??
    categories[0] ?? {
      id: 1,
      slug: 'browsing',
      name: 'Browsing',
      color: '#64748B',
      default_mode: 'neutral' as Mode,
      is_work: 1,
      sort_order: 99,
    };

  const appLow = (input.app_name || '').trim().toLowerCase();
  const titleLow = (input.window_title || '').toLowerCase();
  const domain = normalizeDomain(input.domain);
  const url = input.url ?? (domain ? `https://${domain}` : null);
  const targetKey = buildTargetKey(input.app_name, domain);
  const cleanedTitle = cleanWindowTitle(input.window_title || '', input.app_name || '', domain).toLowerCase();

  const ctxOverride = contextMap?.get(`${targetKey}|${cleanedTitle}`) ?? null;

  const toOverrideResult = (ov: ContextClassification): RuleMatchResult => {
    const cat =
      catBySlug.get(ov.category_slug) ??
      (ov.mode === 'distraction'
        ? catBySlug.get('distractions')
        : ov.mode === 'focus'
          ? catBySlug.get('writing') ?? catBySlug.get('coding')
          : catBySlug.get('browsing')) ??
      fallbackCat;
    return {
      category_id: cat.id,
      category_slug: cat.slug,
      category_name: cat.name,
      category_color: cat.color,
      mode: ov.mode,
      block_policy: ov.mode === 'distraction' ? 'focus_only' : 'never',
      matched_rule_id: null,
      matched_by: ov.source === 'manual' ? 'manual_override' : 'ai_override',
    };
  };

  // 1. User's explicit 1-click manual override for this exact video/chat/profile always wins
  if (ctxOverride && ctxOverride.source === 'manual') {
    return toOverrideResult(ctxOverride);
  }

  // Precedence: priority DESC, then url_path > title_keyword > domain > app, then id DESC
  const typeRank = (t: Rule['match_type']): number =>
    t === 'url_path' ? 4 : t === 'title_keyword' ? 3 : t === 'domain' ? 2 : 1;

  const sorted = [...rules].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const rankDiff = typeRank(b.match_type) - typeRank(a.match_type);
    if (rankDiff !== 0) return rankDiff;
    return b.id - a.id;
  });

  // 2. High-specificity rules (url_path and title_keyword) beat cached AI guesses
  for (const rule of sorted) {
    if (rule.match_type !== 'url_path' && rule.match_type !== 'title_keyword') continue;
    const pat = (rule.pattern || '').trim().toLowerCase();
    if (!pat) continue;

    if (rule.match_type === 'url_path') {
      if (urlPathMatches(url, pat)) {
        const cat = catById.get(rule.category_id) ?? fallbackCat;
        return {
          category_id: cat.id,
          category_slug: cat.slug,
          category_name: cat.name,
          category_color: cat.color,
          mode: rule.mode,
          block_policy: rule.block_policy,
          matched_rule_id: rule.id,
          matched_by: 'url_path',
        };
      }
    } else if (rule.match_type === 'title_keyword') {
      if (rule.domain_scope && (!domain || !domainMatches(domain, rule.domain_scope))) continue;
      if (titleLow.includes(pat)) {
        const cat = catById.get(rule.category_id) ?? fallbackCat;
        return {
          category_id: cat.id,
          category_slug: cat.slug,
          category_name: cat.name,
          category_color: cat.color,
          mode: rule.mode,
          block_policy: rule.block_policy,
          matched_rule_id: rule.id,
          matched_by: 'title_keyword',
        };
      }
    }
  }

  // 3. Cached AI context classification for ambiguous pages on dual-use platforms
  if (ctxOverride && ctxOverride.source === 'ai') {
    return toOverrideResult(ctxOverride);
  }

  // 4. Domain & desktop app baseline rules (strict by default on dual-use sites)
  for (const rule of sorted) {
    if (rule.match_type !== 'domain' && rule.match_type !== 'app') continue;
    const pat = (rule.pattern || '').trim().toLowerCase();
    if (!pat) continue;

    if (rule.match_type === 'domain') {
      if (domain && domainMatches(domain, pat)) {
        const cat = catById.get(rule.category_id) ?? fallbackCat;
        return {
          category_id: cat.id,
          category_slug: cat.slug,
          category_name: cat.name,
          category_color: cat.color,
          mode: rule.mode,
          block_policy: rule.block_policy,
          matched_rule_id: rule.id,
          matched_by: 'domain',
        };
      }
    } else if (rule.match_type === 'app') {
      if (appLow === pat || appLow.replace(/\.exe$/, '') === pat.replace(/\.exe$/, '')) {
        const cat = catById.get(rule.category_id) ?? fallbackCat;
        return {
          category_id: cat.id,
          category_slug: cat.slug,
          category_name: cat.name,
          category_color: cat.color,
          mode: rule.mode,
          block_policy: rule.block_policy,
          matched_rule_id: rule.id,
          matched_by: 'app',
        };
      }
    }
  }

  return {
    category_id: fallbackCat.id,
    category_slug: fallbackCat.slug,
    category_name: fallbackCat.name,
    category_color: fallbackCat.color,
    mode: fallbackCat.default_mode,
    block_policy: 'never',
    matched_rule_id: null,
    matched_by: 'fallback',
  };
}

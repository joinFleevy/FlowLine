import type { BlockPolicy, Category, Mode, Rule } from '../types';

export interface RuleMatchResult {
  category_id: number;
  category_slug: string;
  category_name: string;
  category_color: string;
  mode: Mode;
  block_policy: BlockPolicy;
  matched_rule_id: number | null;
}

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

export function domainMatches(domain: string, pattern: string): boolean {
  const d = normalizeDomain(domain);
  const p = normalizeDomain(pattern);
  if (!d || !p) return false;
  return d === p || d.endsWith(`.${p}`);
}

export function matchActivityRule(
  input: { app_name: string; domain: string | null; window_title: string },
  rules: Rule[],
  categories: Category[],
): RuleMatchResult {
  const catById = new Map<number, Category>(categories.map((c) => [c.id, c]));
  const fallbackCat =
    categories.find((c) => c.slug === 'browsing') ??
    categories[0] ?? {
      id: 1,
      slug: 'browsing',
      name: 'Browsing',
      color: '#8E8EA0',
      default_mode: 'neutral' as Mode,
      is_work: 1,
      sort_order: 99,
    };

  const appLow = (input.app_name || '').trim().toLowerCase();
  const titleLow = (input.window_title || '').toLowerCase();
  const domain = normalizeDomain(input.domain);

  // Precedence: priority DESC, then title_keyword > domain > app, then id DESC
  const typeRank = (t: Rule['match_type']): number =>
    t === 'title_keyword' ? 3 : t === 'domain' ? 2 : 1;

  const sorted = [...rules].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const rankDiff = typeRank(b.match_type) - typeRank(a.match_type);
    if (rankDiff !== 0) return rankDiff;
    return b.id - a.id;
  });

  for (const rule of sorted) {
    const pat = (rule.pattern || '').trim().toLowerCase();
    if (!pat) continue;

    if (rule.match_type === 'title_keyword') {
      if (rule.domain_scope) {
        if (!domain || !domainMatches(domain, rule.domain_scope)) continue;
      }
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
        };
      }
    } else if (rule.match_type === 'domain') {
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
  };
}

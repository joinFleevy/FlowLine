import type { ProjectItem } from '../types';

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function patternMatchesValue(value: string | null | undefined, rawPattern: string): boolean {
  if (!value) return false;
  const pattern = rawPattern.trim().toLowerCase();
  if (!pattern) return false;
  const hay = value.toLowerCase();
  if (!pattern.includes('*')) {
    return hay.includes(pattern);
  }
  const regexBody = pattern
    .split('*')
    .map((part) => part.split('').map(escapeRegexChar).join(''))
    .join('.*');
  try {
    return new RegExp(regexBody, 'i').test(value);
  } catch {
    return hay.includes(pattern.replace(/\*/g, ''));
  }
}

export function matchProject(
  input: {
    app_name: string;
    domain?: string | null;
    url?: string | null;
    window_title?: string;
    exe_path?: string | null;
  },
  projects: ProjectItem[],
): ProjectItem | null {
  if (projects.length === 0) return null;
  const candidates = [
    input.domain ?? '',
    input.url ?? '',
    input.window_title ?? '',
    input.exe_path ?? '',
    input.app_name ?? '',
  ].filter(Boolean);

  for (const project of projects) {
    if (!Array.isArray(project.patterns) || project.patterns.length === 0) continue;
    for (const rawPat of project.patterns) {
      const pat = rawPat.trim();
      if (!pat) continue;
      for (const value of candidates) {
        if (patternMatchesValue(value, pat)) {
          return project;
        }
      }
    }
  }
  return null;
}

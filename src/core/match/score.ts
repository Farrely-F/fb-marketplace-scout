import { entryByCanon, lookup, LEXICON, type TermKind } from './lexicon';
import { jaroWinkler, levenshtein } from './distance';
import { tokenize } from './normalize';
import type { MatchMode } from '../types';

export interface QueryGroup {
  token: string;
  canon: string;
  kind: TermKind;
  weight: number;
}
export interface QueryPlan {
  mode: MatchMode;
  groups: QueryGroup[];
  required: number[]; // indexes of groups that must match
}

const KIND_WEIGHT: Record<TermKind, number> = { generic: 0.2, brand: 0.4, family: 1, other: 1 };

function weightOf(token: string, kind: TermKind): number {
  if (kind !== 'other') return KIND_WEIGHT[kind];
  if (/\d/.test(token)) return 0.8; // model numbers: x6, 11, a54
  if (token.length === 1) return 0.3;
  return 1;
}

export function compileQuery(query: string, mode: MatchMode = 'combined'): QueryPlan {
  const useLex = mode === 'semantic' || mode === 'combined';
  const groups: QueryGroup[] = tokenize(query).map((token) => {
    const e = useLex ? lookup(token) : undefined;
    const kind: TermKind = e?.kind ?? 'other';
    return { token, canon: e?.canon ?? token, kind, weight: weightOf(token, kind) };
  });
  const max = groups.reduce((m, g) => Math.max(m, g.weight), 0);
  const required = max >= 0.8 ? groups.flatMap((g, i) => (g.weight === max ? [i] : [])) : [];
  return { mode, groups, required };
}

/** Score a single query token against a single listing token, by mode. Returns 0..1. */
export function tokenScore(q: QueryGroup, t: string, mode: MatchMode): number {
  if (q.token === t) return 1;
  if (mode === 'exact') return 0;
  if ((mode === 'semantic' || mode === 'combined') && lookup(t)?.canon === q.canon && lookup(t)) return 0.95;
  if (mode === 'semantic') return 0;
  return fuzzyScore(q.token, t);
}

/** Levenshtein-gated, Jaro-Winkler-confirmed typo tolerance. Short tokens are capped below default threshold. */
export function fuzzyScore(a: string, b: string): number {
  const len = Math.max(a.length, b.length);
  if (len < 4) return 0;
  const allowed = len >= 8 ? 2 : 1;
  const d = levenshtein(a, b);
  if (d > allowed) return 0;
  const jw = jaroWinkler(a, b);
  if (jw < 0.85) return 0;
  const s = Math.min(0.88, 1 - d / len);
  return len <= 4 ? Math.min(s, 0.6) : s;
}

export function scoreTitle(plan: QueryPlan, title: string): number {
  if (!plan.groups.length) return 1;
  let toks = tokenize(title);
  if (plan.mode === 'semantic' || plan.mode === 'combined') {
    // a known model family implies its brand (Poco => Xiaomi), not vice versa
    const implied = toks.flatMap((t) => { const b = lookup(t)?.brand; return b ? [b] : []; });
    toks = toks.concat(implied);
  }
  let total = 0;
  let got = 0;
  const per: number[] = [];
  for (const g of plan.groups) {
    let best = 0;
    for (const t of toks) {
      const s = tokenScore(g, t, plan.mode);
      if (s > best) best = s;
      if (best === 1) break;
    }
    per.push(best);
    total += g.weight;
    got += g.weight * best;
  }
  for (const i of plan.required) if (per[i] < 0.6) return Math.min(0.3, got / total);
  return got / total;
}

/** Human-readable alternative spellings for click-to-search chips (never auto-run). */
export function expandQuery(query: string, max = 6): string[] {
  const toks = tokenize(query);
  const variants = new Set<string>();
  toks.forEach((tok, i) => {
    const e = lookup(tok);
    if (!e || e.kind === 'brand') return;
    for (const a of [e.canon, ...e.aliases].filter((x) => x !== tok).slice(0, 4)) {
      const copy = toks.slice();
      copy[i] = a;
      variants.add(copy.join(' '));
    }
  });
  return [...variants].slice(0, max);
}

export { entryByCanon, LEXICON };

import type { SellerRule } from './types';

/** "Joined Facebook in 2019" / "Bergabung dengan Facebook pada 2019". Year only, never inferred. */
export function parseJoinYear(text: string): number | undefined {
  const m = /(?:joined facebook|bergabung(?: dengan)? facebook)[^0-9]{0,20}((?:19|20)\d{2})/i.exec(text);
  if (!m) return undefined;
  const y = parseInt(m[1], 10);
  return y >= 2004 && y <= new Date().getFullYear() ? y : undefined;
}

export type AgeVerdict = 'pass' | 'fail' | 'unknown';

export function evaluateAge(joinYear: number | undefined, rule: SellerRule, nowYear = new Date().getFullYear()): AgeVerdict {
  if (rule.kind === 'none') return 'pass';
  if (joinYear === undefined) return 'unknown';
  if (rule.kind === 'beforeYear') return joinYear < rule.value ? 'pass' : 'fail';
  return nowYear - joinYear >= rule.value ? 'pass' : 'fail';
}

import { SPLIT_PREFIXES, lookup } from './lexicon';

/** lowercase, strip diacritics/punctuation, collapse 3+ repeated letters. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(.)\1{2,}/g, '$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Tokenize and split glued "<knownterm><rest>" tokens (pocox6 -> poco x6). */
export function tokenize(s: string): string[] {
  const out: string[] = [];
  for (const tok of normalizeText(s).split(' ')) {
    if (!tok) continue;
    if (lookup(tok)) { out.push(tok); continue; }
    const pre = SPLIT_PREFIXES.find((p) => tok.length > p.length && tok.startsWith(p));
    if (pre) { out.push(pre, tok.slice(pre.length)); } else out.push(tok);
  }
  return out;
}

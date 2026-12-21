/**
 * Hand-built ID/EN marketplace lexicon. Deliberately small and explicit: no ML.
 * kind: 'generic' (device-type words), 'brand', 'family' (model line), 'other'.
 * Users can extend via settings (future); keep this file the single source.
 */
export type TermKind = 'generic' | 'brand' | 'family' | 'other';
export interface Entry { canon: string; kind: TermKind; aliases: string[]; brand?: string }

export const LEXICON: Entry[] = [
  { canon: 'hp', kind: 'generic', aliases: ['hape', 'handphone', 'hanphone', 'henpon', 'ponsel', 'phone', 'smartphone', 'telepon', 'telpon', 'hpnya'] },
  { canon: 'laptop', kind: 'generic', aliases: ['leptop', 'labtop', 'notebook', 'lappie'] },
  { canon: 'kamera', kind: 'generic', aliases: ['camera', 'kamra'] },
  { canon: 'tv', kind: 'generic', aliases: ['televisi', 'television'] },
  { canon: 'kulkas', kind: 'generic', aliases: ['refrigerator', 'kulkass'] },
  { canon: 'sepeda', kind: 'generic', aliases: ['bike', 'bicycle'] },

  { canon: 'xiaomi', kind: 'brand', aliases: ['xiomi', 'xiami', 'shaomi', 'xiaomy'] },
  { canon: 'samsung', kind: 'brand', aliases: ['samsong', 'sasmung', 'samsumg'] },
  { canon: 'apple', kind: 'brand', aliases: ['aple'] },
  { canon: 'oppo', kind: 'brand', aliases: ['opo'] },
  { canon: 'vivo', kind: 'brand', aliases: ['fivo'] },
  { canon: 'realme', kind: 'brand', aliases: ['rialme', 'realmi'] },
  { canon: 'infinix', kind: 'brand', aliases: ['infinic'] },
  { canon: 'tecno', kind: 'brand', aliases: ['techno'] },

  { canon: 'poco', kind: 'family', brand: 'xiaomi', aliases: ['poko', 'pocco', 'pokko', 'pocophone'] },
  { canon: 'redmi', kind: 'family', brand: 'xiaomi', aliases: ['redmy', 'rdmi', 'readmi'] },
  { canon: 'iphone', kind: 'family', brand: 'apple', aliases: ['ipon', 'aipon', 'ifon', 'iphon', 'iphone'] },
  { canon: 'galaxy', kind: 'family', brand: 'samsung', aliases: ['galaksi', 'galxy'] },
  { canon: 'macbook', kind: 'family', brand: 'apple', aliases: ['mackbook', 'mac book'] },
  { canon: 'airpods', kind: 'family', brand: 'apple', aliases: ['airpod', 'airpots'] },
];

const aliasToCanon = new Map<string, Entry>();
const canonToEntry = new Map<string, Entry>();
for (const e of LEXICON) {
  canonToEntry.set(e.canon, e);
  aliasToCanon.set(e.canon, e);
  for (const a of e.aliases) aliasToCanon.set(a.replace(/\s+/g, ''), e);
}

export function lookup(token: string): Entry | undefined {
  return aliasToCanon.get(token);
}
export function entryByCanon(canon: string): Entry | undefined {
  return canonToEntry.get(canon);
}

/** Longest-first known prefixes for splitting glued tokens like "pocox6". */
export const SPLIT_PREFIXES: string[] = [...aliasToCanon.keys()].filter((k) => k.length >= 4).sort((a, b) => b.length - a.length);

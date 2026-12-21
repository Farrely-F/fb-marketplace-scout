const ITEM_RE = /\/marketplace\/(?:[a-z0-9_.-]+\/)?item\/(\d{5,})/i;

/** Stable numeric listing id from a Marketplace item URL; never from text. */
export function extractListingId(href: string | null | undefined): string | null {
  if (!href) return null;
  const m = ITEM_RE.exec(href);
  return m ? m[1] : null;
}

export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

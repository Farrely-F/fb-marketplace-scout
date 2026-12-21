import { extractListingId } from './listingId';
import { parseRelativeListed } from './timeparse';
import { parseJoinYear } from './seller';
import type { CardInfo } from './types';

/**
 * The ONLY module that knows Facebook's DOM. Everything is derived from
 * already-rendered content; selectors anchor on URL shape, never class names.
 */
const ITEM_SELECTOR = 'a[href*="/marketplace/"][href*="/item/"]';

export function findItemAnchors(root: ParentNode): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>(ITEM_SELECTOR));
}

const PRICE_RE = /(?:rp|idr|us?\$|\$|€|£|rm|s\$)\s?[\d.,]+|[\d.,]+\s?(?:rb|jt|ribu|juta)\b|^free$|^gratis$/i;

function leafTexts(el: Element): string[] {
  const out: string[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t) out.push(t);
  }
  return out;
}

/** Heuristic card parse: price = text with currency; title = longest remaining text. Location order not assumed. */
export function parseCard(a: HTMLAnchorElement, now = Date.now()): CardInfo | null {
  const id = extractListingId(a.getAttribute('href'));
  if (!id) return null;
  const texts = leafTexts(a);
  const priceText = texts.find((t) => PRICE_RE.test(t));
  const label = a.getAttribute('aria-label') ?? '';
  // Some Marketplace surfaces render "Ditawarkan 2 hari yang lalu di ..." / "Listed 2 days ago in ..." on the card.
  const listed = matchListedPhrase([...texts, label].join(' '), now);
  const rest = texts.filter((t) => t !== priceText && !LISTED_KEYWORD_RE.test(t));
  const title = rest.sort((x, y) => y.length - x.length)[0] ?? '';
  const img = a.querySelector('img');
  return {
    id, href: a.href, title, priceText, thumb: img?.getAttribute('src') ?? undefined,
    listedAtEst: listed.listedAtEst, listedPhrase: listed.listedPhrase,
  };
}

/**
 * The element to decorate/hide: climb through single-child wrapper ancestors (the grid cell chain)
 * and stop at the first ancestor that has siblings of the card, i.e. the grid itself. O(1) per card.
 * Depth cap guards against pathological DOMs. Assumption to verify on the live site (docs/02).
 */
export function cardElement(a: HTMLAnchorElement): HTMLElement {
  let el: HTMLElement = a;
  for (let i = 0; i < 5; i++) {
    const p = el.parentElement;
    if (!p || p === a.ownerDocument.body || p.children.length !== 1) break;
    el = p;
  }
  return el;
}

export interface DetailInfo {
  id: string;
  listedAtEst?: number;
  /** raw matched phrase, used as the dedupe/change key (the clock advancing must not look like a change) */
  listedPhrase?: string;
  sellerId?: string;
  sellerName?: string;
  joinYear?: number;
}

const UNIT = '(?:minute|min|menit|hour|hr|jam|day|hari|week|minggu|month|bulan|year|yr|tahun)\\w*';
// keyword + a number/"an"/glued "se" + unit + "ago"/"yang lalu"; requiring the whole phrase stops
// unrelated text (e.g. the sidebar "Date listed / Last 24 hours") from being read as a time.
const LISTED_RE = new RegExp(
  `(?:listed|offered|ditawarkan|dipasang|diposting|didaftarkan)\\s*(?:about\\s+)?(?:(?:\\d+|an?|se)\\s*${UNIT}\\s+(?:ago|yang\\s+lalu)|(?:just\\s+now|baru\\s+saja|yesterday|kemarin))`,
  'gi',
);
const LISTED_KEYWORD_RE = /(?:listed|offered|ditawarkan|dipasang|diposting|didaftarkan)/i;

/** Last "listed ... ago" phrase in already-rendered text, with its epoch estimate. Never guesses. */
export function matchListedPhrase(text: string, now = Date.now()): { listedAtEst?: number; listedPhrase?: string } {
  // Last match wins: if anything earlier mentions a time, the listing's own text comes after it.
  const all = [...text.matchAll(LISTED_RE)];
  const phrase = all.length ? all[all.length - 1][0].replace(/\s+/g, ' ') : undefined;
  const listedAtEst = phrase ? parseRelativeListed(phrase, now) : undefined;
  return { listedAtEst, listedPhrase: listedAtEst !== undefined ? phrase : undefined };
}

/** Prefer the dialog/main container: the feed stays mounted behind a listing modal. */
function detailRoot(doc: Document): HTMLElement | null {
  return doc.querySelector<HTMLElement>('[role="dialog"]') ?? doc.querySelector<HTMLElement>('[role="main"]') ?? doc.body;
}

export function parseDetail(doc: Document, locationHref: string, now = Date.now()): DetailInfo | null {
  const id = extractListingId(locationHref);
  if (!id) return null;
  const root = detailRoot(doc);
  // NB: jsdom has no innerText (textContent glues nodes together); tests must use explicit whitespace.
  const text = root?.innerText ?? root?.textContent ?? '';
  const { listedAtEst, listedPhrase } = matchListedPhrase(text, now);
  // the first profile link is often the "Detail penjual"/"Seller details" link; prefer one that carries the name
  const profileLinks = [...(root ?? doc).querySelectorAll<HTMLAnchorElement>('a[href*="/marketplace/profile/"]')];
  const sellerLink = profileLinks.find((a) => !/^(detail penjual|seller details?)$/i.test(a.textContent?.trim() ?? '')) ?? profileLinks[0];
  const sellerId = sellerLink ? /\/profile\/(\d+)/.exec(sellerLink.href)?.[1] : undefined;
  return {
    id,
    listedAtEst,
    listedPhrase,
    sellerId,
    sellerName: sellerLink && !/^(detail penjual|seller details?)$/i.test(sellerLink.textContent?.trim() ?? '') ? sellerLink.textContent?.trim() || undefined : undefined,
    joinYear: parseJoinYear(text),
  };
}

export function isMarketplacePath(pathname: string): boolean {
  return pathname.startsWith('/marketplace');
}

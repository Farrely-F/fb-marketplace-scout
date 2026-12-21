/**
 * Reads listing facts from Facebook's own feed responses that the page already received (passive; the
 * extension issues no requests). The payload format is undocumented and UNVERIFIED: this extractor is
 * deliberately conservative (explicit key names, plausible date range, never from seller/user objects) and
 * the probe output tells us what the real payload looks like so the key list can be corrected.
 */
export interface FeedFact { id: string; at: number; key: string }

export interface EngineStats {
  /** card anchors tracked by the content script */
  scanned: number;
  /** distinct card ids on screen */
  uniqueCards: number;
  /** tracked cards whose time is known (feed or detail page) */
  timed: number;
  /** tracked cards whose time came from feed data */
  fromFeed: number;
  /** distinct listing ids for which the content script has received a feed time */
  feedIds: number;
  /** how many on-screen card ids have a feed time (0 while feedIds > 0 = the ids do not match) */
  matchedCards: number;
  /** how many feed ids belong to an on-screen card */
  matchedFeedIds: number;
}

export interface Probe {
  responses: number;
  /** server-rendered <script type="application/json"> data blocks parsed (initial page load) */
  inlineScripts: number;
  listingObjects: number;
  listingsWithTime: number;
  /** distinct listing ids seen / distinct ids that have a usable time (tells duplicates apart from missing times) */
  uniqueListings: number;
  uniqueWithTime: number;
  listingTypenames: Record<string, number>;
  noTimeKeys: string[];
  noTimeTypenames: Record<string, number>;
  listingKeys: string[];
  /** every time-like key seen anywhere (`*_time`, `*_at`, `*timestamp`), with a sample value */
  timeKeys: Record<string, { count: number; sample?: number; typenames: string[] }>;
  sellerKeys: string[];
  /** page-world check: do the listing ids in the feed data match the ids of the cards on screen? */
  cards: { onPage: number; feedIds: number; matched: number };
  /** what the content script reports back: how many feed facts it received and how many cards they matched */
  engine: EngineStats | null;
}

export const newProbe = (): Probe => ({ responses: 0, inlineScripts: 0, listingObjects: 0, listingsWithTime: 0, uniqueListings: 0, uniqueWithTime: 0, listingTypenames: {}, noTimeKeys: [], noTimeTypenames: {}, listingKeys: [], timeKeys: {}, sellerKeys: [], cards: { onPage: 0, feedIds: 0, matched: 0 }, engine: null });

const TIME_KEY = /^(creation_time|creation_timestamp|created_time|time_created|listing_creation_time|story_creation_time|publish_time|created_at|listed_time|listing_time)$/i;
/** Probe-only: surface every time-like field (e.g. seller `join_time`) so new keys are discovered. */
const PROBE_TIME_KEY = /(?:time|timestamp|_at)$/i;
const SELLER_KEY = /seller|owner|actor|user|author|profile|viewer|page/i;
const LISTING_MARK = ['marketplace_listing_title', 'listing_price', 'custom_title', 'marketplace_listing_seller', 'primary_listing_photo'];

export function toMs(v: unknown, now = Date.now()): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{9,13}$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const ms = n >= 1.2e9 && n <= 4e9 ? n * 1000 : n >= 1.2e12 && n <= 4e12 ? n : NaN;
  if (!Number.isFinite(ms)) return undefined;
  // plausible: not in the future, not older than ~6 years
  return ms <= now + 86400e3 && ms >= now - 6 * 365 * 86400e3 ? ms : undefined;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isListing(o: Record<string, unknown>): boolean {
  if (typeof o.id !== 'string' || !/^\d{6,}$/.test(o.id)) return false;
  return LISTING_MARK.some((k) => k in o) || (typeof o.__typename === 'string' && /Listing|ProductItem/i.test(o.__typename));
}

/** Time lookup inside one listing object, never descending into seller/user-like objects. */
function findTime(o: Record<string, unknown>, now: number, depth = 0, path = ''): { at: number; key: string } | undefined {
  for (const [k, v] of Object.entries(o)) {
    if (TIME_KEY.test(k)) {
      const at = toMs(v, now);
      if (at !== undefined) return { at, key: path + k };
    }
  }
  if (depth >= 3) return undefined;
  for (const [k, v] of Object.entries(o)) {
    if (isObj(v) && !SELLER_KEY.test(k)) {
      const r = findTime(v, now, depth + 1, `${path}${k}.`);
      if (r) return r;
    }
  }
  return undefined;
}

const idSets = new WeakMap<Probe, { ids: Set<string>; timed: Set<string> }>();

export function extractFeedFacts(root: unknown, probe?: Probe, now = Date.now()): FeedFact[] {
  const facts: FeedFact[] = [];
  const stack: unknown[] = [root];
  let budget = 300_000;
  const sets = probe ? (idSets.get(probe) ?? (idSets.set(probe, { ids: new Set(), timed: new Set() }), idSets.get(probe)!)) : undefined;
  const keys = new Set(probe?.listingKeys);
  const noTimeKeys = new Set(probe?.noTimeKeys);
  const sellers = new Set(probe?.sellerKeys);
  while (stack.length && budget-- > 0) {
    const v = stack.pop();
    if (Array.isArray(v)) { for (const x of v) stack.push(x); continue; }
    if (!isObj(v)) continue;
    if (probe) {
      for (const [k, x] of Object.entries(v)) {
        if (PROBE_TIME_KEY.test(k)) {
          const e = (probe.timeKeys[k] ??= { count: 0, typenames: [] });
          e.count++;
          if (e.sample === undefined) e.sample = typeof x === 'number' ? x : Number(x);
          const tn = typeof v.__typename === 'string' ? v.__typename : '?';
          if (!e.typenames.includes(tn) && e.typenames.length < 8) e.typenames.push(tn);
        }
      }
    }
    if (isListing(v)) {
      const t = findTime(v, now);
      if (probe) {
        probe.listingObjects++;
        const tn = typeof v.__typename === 'string' ? v.__typename : '?';
        probe.listingTypenames[tn] = (probe.listingTypenames[tn] ?? 0) + 1;
        sets!.ids.add(v.id as string);
        if (t) { probe.listingsWithTime++; sets!.timed.add(v.id as string); }
        else {
          probe.noTimeTypenames[tn] = (probe.noTimeTypenames[tn] ?? 0) + 1;
          for (const k of Object.keys(v)) if (noTimeKeys.size < 200) noTimeKeys.add(k);
        }
        probe.uniqueListings = sets!.ids.size;
        probe.uniqueWithTime = sets!.timed.size;
        for (const k of Object.keys(v)) if (keys.size < 300) keys.add(k);
        for (const [k, x] of Object.entries(v)) if (SELLER_KEY.test(k) && isObj(x)) for (const kk of Object.keys(x)) if (sellers.size < 100) sellers.add(`${k}.${kk}`);
      }
      if (t) facts.push({ id: v.id as string, at: t.at, key: t.key });
    }
    for (const x of Object.values(v)) if (typeof x === 'object' && x !== null) stack.push(x);
  }
  if (probe) { probe.listingKeys = [...keys]; probe.sellerKeys = [...sellers]; probe.noTimeKeys = [...noTimeKeys]; }
  return facts;
}

/** Facebook responses are JSON, sometimes prefixed ("for (;;);") and/or several JSON documents, one per line. */
export function parseGraphqlText(text: string): unknown[] {
  const out: unknown[] = [];
  for (const raw of text.replace(/^for \(;;\);/, '').split('\n')) {
    const line = raw.trim();
    if (!line || (line[0] !== '{' && line[0] !== '[')) continue;
    try { out.push(JSON.parse(line)); } catch { /* partial/unrelated line */ }
  }
  return out;
}

import { cardElement, findItemAnchors, parseCard, parseDetail, isMarketplacePath } from '../core/adapter';
import { evaluate, tally } from '../core/filters';
import { compileQuery, type QueryPlan } from '../core/match/score';
import { transition } from '../core/seen';
import { evaluateAge } from '../core/seller';
import { extractListingId } from '../core/listingId';
import type { CardInfo, FilterReason, ListingRecord, SellerRecord, Settings, Verdict } from '../core/types';
import type { Msg, RecordsReply } from '../messages';

export type Send = <T = unknown>(m: Msg) => Promise<T>;

interface Tracked { card: CardInfo; el: HTMLElement; verdict?: Verdict }

const STYLE_ID = 'mps-style';
const CSS = `
[data-mps-hidden="dim"]{opacity:.28;transition:opacity .15s}
[data-mps-hidden="dim"]:hover,[data-mps-reveal="1"]{opacity:1}
[data-mps-hidden="hide"]:not([data-mps-reveal="1"]){display:none!important}
.mps-strip{position:absolute;left:6px;top:6px;z-index:5;display:flex;gap:4px;flex-wrap:wrap;font:600 10px/1.2 system-ui,sans-serif;pointer-events:none}
.mps-strip>*{pointer-events:auto;background:rgba(20,20,24,.82);color:#f4f4f5;padding:2px 5px;border-radius:5px;border:0;cursor:default}
.mps-strip .mps-new{background:#0d9f6e}.mps-strip .mps-warn{background:#b45309}
.mps-strip button{cursor:pointer}
`;

export class Engine {
  private tracked = new Map<HTMLAnchorElement, Tracked>();
  private listings = new Map<string, ListingRecord>();
  private sellers = new Map<string, SellerRecord>();
  private pendingEncounter = new Map<string, CardInfo>();
  private timers = new Map<HTMLAnchorElement, ReturnType<typeof setTimeout>>();
  private io?: IntersectionObserver;
  private flushT?: ReturnType<typeof setTimeout>;
  private raf?: number;
  private plan?: QueryPlan;
  private lastDetailKey = '';
  private feedTimes = new Map<string, number>();
  now = () => Date.now();

  constructor(private doc: Document, private send: Send, private settings: Settings, private win: Window & typeof globalThis = doc.defaultView as Window & typeof globalThis) {}

  start() {
    if (!this.doc.getElementById(STYLE_ID)) {
      const st = this.doc.createElement('style');
      st.id = STYLE_ID;
      st.textContent = CSS;
      this.doc.head.appendChild(st);
    }
    this.io = new this.win.IntersectionObserver((entries) => this.onIntersect(entries), { threshold: [0.5] });
    new this.win.MutationObserver(() => this.schedule()).observe(this.doc.body, { childList: true, subtree: true });
    this.doc.addEventListener('click', (e) => this.onClick(e), true);
    this.win.addEventListener('message', (e) => this.onFeedMessage(e));
    this.schedule();
    // The page-world hook starts at document_start and may have captured feed responses before this
    // script was ready; ask it to replay everything it has seen so far.
    try { this.win.postMessage({ __mps: 'feed-ready' }, this.win.location.origin); } catch { /* ignore */ }
  }

  updateSettings(s: Settings) {
    this.settings = s;
    this.plan = s.fuzzy.enabled ? compileQuery(s.fuzzy.query, s.fuzzy.mode) : undefined;
    this.refresh();
  }

  counts(): Record<FilterReason, number> & { scanned: number; timed: number; fromFeed: number } {
    const t = tally([...this.tracked.values()].flatMap((x) => (x.verdict ? [x.verdict] : [])));
    let timed = 0, fromFeed = 0;
    for (const x of this.tracked.values()) {
      const f = this.feedTimes.has(x.card.id);
      if (f) fromFeed++;
      if (f || x.card.listedAtEst !== undefined || this.listings.get(x.card.id)?.listedAtEst !== undefined) timed++;
    }
    return { ...t, scanned: this.tracked.size, timed, fromFeed };
  }

  /** Listing times read by the page-world hook from Facebook's own feed responses. */
  private onFeedMessage(e: MessageEvent) {
    if (e.source !== this.win || !e.data || e.data.__mps !== 'feed' || !Array.isArray(e.data.facts)) return;
    let changed = false;
    for (const f of e.data.facts as { id: unknown; at: unknown }[]) {
      if (typeof f.id !== 'string' || !/^\d{6,}$/.test(f.id) || typeof f.at !== 'number' || !Number.isFinite(f.at)) continue;
      if (this.feedTimes.get(f.id) !== f.at) { this.feedTimes.set(f.id, f.at); changed = true; }
    }
    if (changed) { this.refresh(); this.postStats(); }
  }

  /** Share matching diagnostics with the page-world probe panel (counts only, no titles or ids). */
  private postStats() {
    try {
      const ids = new Set<string>();
      let timed = 0, fromFeed = 0;
      for (const t of this.tracked.values()) {
        ids.add(t.card.id);
        const f = this.feedTimes.has(t.card.id);
        if (f) fromFeed++;
        if (f || t.card.listedAtEst !== undefined || this.listings.get(t.card.id)?.listedAtEst !== undefined) timed++;
      }
      let matchedCards = 0, matchedFeedIds = 0;
      for (const id of ids) if (this.feedTimes.has(id)) matchedCards++;
      for (const id of this.feedTimes.keys()) if (ids.has(id)) matchedFeedIds++;
      this.win.postMessage({ __mps: 'engine-stats', stats: { scanned: this.tracked.size, uniqueCards: ids.size, timed, fromFeed, feedIds: this.feedTimes.size, matchedCards, matchedFeedIds } }, this.win.location.origin);
    } catch { /* diagnostics only */ }
  }

  private schedule() {
    if (this.raf !== undefined) return;
    const raf = this.win.requestAnimationFrame ?? ((f: FrameRequestCallback) => setTimeout(() => f(0), 16) as unknown as number);
    this.raf = raf(() => { this.raf = undefined; void this.scan(); });
  }

  async scan() {
    if (!this.settings.enabled || !isMarketplacePath(this.win.location.pathname)) return;
    this.scanDetail();
    const fresh: Tracked[] = [];
    for (const [a, t] of this.tracked) if (!a.isConnected) { this.io?.unobserve(a); this.tracked.delete(a); void t; }
    for (const a of findItemAnchors(this.doc)) {
      if (this.tracked.has(a)) continue;
      const card = parseCard(a, this.now());
      if (!card) continue;
      const t: Tracked = { card, el: cardElement(a) };
      this.tracked.set(a, t);
      fresh.push(t);
      this.io?.observe(a);
    }
    this.postStats();
    if (!fresh.length) return;
    const need = [...new Set(fresh.map((f) => f.card.id).filter((id) => !this.listings.has(id)))];
    if (need.length) {
      const r = await this.send<RecordsReply>({ t: 'records', ids: need });
      for (const l of r.listings) this.mergeRecord(l);
      for (const s of r.sellers) this.sellers.set(s.id, s);
    }
    for (const f of fresh) this.apply(f);
    this.postStats();
  }

  /** Merge a DB record into the cache without losing newer in-memory detail facts. */
  private mergeRecord(l: ListingRecord) {
    const c = this.listings.get(l.id);
    this.listings.set(l.id, c ? { ...l, listedAtEst: c.listedAtEst ?? l.listedAtEst, listedAtSource: c.listedAtSource ?? l.listedAtSource, sellerId: c.sellerId ?? l.sellerId, sellerJoinYear: c.sellerJoinYear ?? l.sellerJoinYear } : l);
  }

  private sellerFor(rec?: ListingRecord): SellerRecord | undefined {
    if (!rec) return undefined;
    const s = rec.sellerId ? this.sellers.get(rec.sellerId) : undefined;
    if (s?.joinYear !== undefined) return s;
    return rec.sellerJoinYear !== undefined ? { id: rec.sellerId ?? '', joinYear: rec.sellerJoinYear, capturedAt: rec.lastSeenAt } : s;
  }

  refresh() { for (const t of this.tracked.values()) this.apply(t); }

  private apply(t: Tracked) {
    const rec = this.listings.get(t.card.id);
    const seller = this.sellerFor(rec);
    // precedence: exact feed time > time rendered on the card > estimate captured on the detail page
    const v = evaluate(t.card, { record: rec, seller, now: this.now(), plan: this.plan, listedAtEst: this.feedTimes.get(t.card.id) ?? t.card.listedAtEst }, this.settings);
    t.verdict = v;
    const el = t.el;
    if (!this.settings.enabled || v.visible) { delete el.dataset.mpsHidden; delete el.dataset.mpsReveal; }
    else el.dataset.mpsHidden = this.settings.hideStyle;
    if (this.settings.fuzzy.enabled && this.settings.fuzzy.sortByRelevance && v.score !== undefined) el.style.order = String(-Math.round(v.score * 100));
    else if (el.style.order) el.style.order = '';
    this.badges(t, rec, seller);
  }

  private badges(t: Tracked, rec?: ListingRecord, seller?: SellerRecord) {
    const el = t.el;
    let strip = el.querySelector<HTMLElement>(':scope > .mps-strip');
    if (!strip) {
      if (this.win.getComputedStyle(el).position === 'static') el.style.position = 'relative';
      strip = this.doc.createElement('div');
      strip.className = 'mps-strip';
      el.appendChild(strip);
    }
    strip.textContent = '';
    const add = (text: string, cls = '') => { const s = this.doc.createElement('span'); s.textContent = text; if (cls) s.className = cls; strip!.appendChild(s); return s; };
    const feedAt = this.feedTimes.get(t.card.id);
    const cardAt = t.card.listedAtEst;
    const at = feedAt ?? cardAt ?? rec?.listedAtEst;
    if (at !== undefined) {
      const h = Math.max(0, Math.round((this.now() - at) / 3600e3));
      const label = h < 48 ? `${feedAt === undefined ? '~' : ''}${h}h` : `${feedAt === undefined ? '~' : ''}${Math.round(h / 24)}d`;
      const b = add(h < 6 ? `new ${label}` : label, h < 6 ? 'mps-new' : '');
      b.title = feedAt !== undefined
        ? 'Listing time from Facebook feed data'
        : cardAt !== undefined
          ? 'Estimated from the time shown on the listing card'
          : 'Estimated from the listing page you opened';
    }
    if (this.settings.sellerRule.kind !== 'none' || seller) {
      if (seller?.joinYear !== undefined) add(`Joined ${seller.joinYear}`, evaluateAge(seller.joinYear, this.settings.sellerRule) === 'fail' ? 'mps-warn' : '');
      else add('Age unknown');
    }
    if (t.verdict?.score !== undefined) add(t.verdict.score.toFixed(2));
    if (t.verdict && !t.verdict.visible) {
      const b = this.doc.createElement('button');
      b.textContent = `hidden: ${t.verdict.reasons.join(', ')}`;
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (el.dataset.mpsReveal) delete el.dataset.mpsReveal; else el.dataset.mpsReveal = '1'; };
      strip.appendChild(b);
    }
    const m = this.doc.createElement('button');
    const seen = !!rec && (rec.state === 'opened' || rec.state === 'marked_seen');
    m.textContent = seen ? '↺' : '✓';
    m.title = seen ? 'Mark unseen' : 'Mark seen';
    m.onclick = (e) => { e.preventDefault(); e.stopPropagation(); void this.mark(t.card, !seen); };
    strip.appendChild(m);
  }

  async mark(card: CardInfo, seen: boolean) {
    await this.send({ t: 'mark', card, seen });
    this.patch(card, seen ? 'marked_seen' : 'marked_unseen');
  }

  private patch(card: CardInfo, state: ListingRecord['state']) {
    const t = this.now();
    const old = this.listings.get(card.id);
    this.listings.set(card.id, old ? { ...old, state, lastSeenAt: t } : { id: card.id, title: card.title, titleHash: '', state, firstSeenAt: t, lastSeenAt: t });
    this.refresh();
  }

  private onIntersect(entries: IntersectionObserverEntry[]) {
    for (const e of entries) {
      const a = e.target as HTMLAnchorElement;
      const t = this.tracked.get(a);
      if (!t) continue;
      if (e.isIntersecting && e.intersectionRatio >= 0.5 && !this.timers.has(a)) {
        this.timers.set(a, setTimeout(() => { this.timers.delete(a); this.encounter(t.card); }, 1000));
      } else if (!e.isIntersecting && this.timers.has(a)) {
        clearTimeout(this.timers.get(a)); this.timers.delete(a);
      }
    }
  }

  private encounter(card: CardInfo) {
    const cur = this.listings.get(card.id);
    if (!cur) {
      const t = this.now();
      this.listings.set(card.id, { id: card.id, title: card.title, titleHash: '', state: transition(undefined, 'encounter'), firstSeenAt: t, lastSeenAt: t });
    }
    this.pendingEncounter.set(card.id, card);
    this.flushT ??= setTimeout(() => this.flush(), 500);
    if (this.settings.encounteredCountsAsSeen) this.refresh();
  }

  private flush() {
    this.flushT = undefined;
    const cards = [...this.pendingEncounter.values()];
    this.pendingEncounter.clear();
    if (cards.length) void this.send({ t: 'encounter', cards });
  }

  private onClick(e: Event) {
    const a = (e.target as Element | null)?.closest?.('a');
    if (!a || !(a instanceof this.win.HTMLAnchorElement)) return;
    const t = this.tracked.get(a);
    if (!t) return;
    void this.send({ t: 'open', card: t.card });
    setTimeout(() => this.patch(t.card, transition(this.listings.get(t.card.id)?.state, 'open')), 0);
  }

  /** On a listing detail page, record only what is literally rendered (relative time, seller join year). */
  private scanDetail() {
    const href = this.win.location.href;
    if (!extractListingId(href)) return;
    const d = parseDetail(this.doc, href, this.now());
    if (!d || (d.joinYear === undefined && d.listedAtEst === undefined && !d.sellerId)) return;
    // key on the raw phrase so a *different* time is re-sent, but the advancing clock is not a change
    const key = JSON.stringify([d.id, d.joinYear, d.sellerId, d.listedPhrase ?? null]);
    if (key === this.lastDetailKey) return;
    this.lastDetailKey = key;
    void this.send({ t: 'detail', info: d });
    // keep the in-memory cache in step so feed cards update without a reload; upsert even if not cached yet
    const t = this.now();
    const cur = this.listings.get(d.id) ?? { id: d.id, title: '', titleHash: '', state: 'opened' as const, firstSeenAt: t, lastSeenAt: t };
    this.listings.set(d.id, {
      ...cur,
      listedAtEst: d.listedAtEst ?? cur.listedAtEst,
      listedAtSource: (d.listedAtEst ?? cur.listedAtEst) !== undefined ? 'detail' : cur.listedAtSource,
      sellerId: d.sellerId ?? cur.sellerId,
      sellerJoinYear: d.joinYear ?? cur.sellerJoinYear,
    });
    this.refresh();
  }
}

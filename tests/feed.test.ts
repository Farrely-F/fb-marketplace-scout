import { describe, expect, it, vi } from 'vitest';
import { extractFeedFacts, newProbe, parseGraphqlText, toMs } from '../src/core/feed';
import { Engine } from '../src/content/engine';
import { DEFAULT_SETTINGS, type Settings } from '../src/core/types';

// NOTE: payload shapes here are SYNTHETIC. The real Facebook format is unverified (see docs/02); the probe
// (localStorage.mpsDebug = '1', window.__mpsProbe()) reports the real shape so the key list can be corrected.
const NOW = Date.UTC(2026, 11, 20, 12);
const sec = (msAgo: number) => Math.floor((NOW - msAgo) / 1000);

describe('toMs', () => {
  it('accepts unix seconds/ms (number or numeric string) in a plausible range only', () => {
    expect(toMs(sec(3600e3), NOW)).toBe(sec(3600e3) * 1000);
    expect(toMs(String(NOW - 5000), NOW)).toBe(NOW - 5000);
    expect(toMs(12345, NOW)).toBeUndefined();
    expect(toMs(sec(-5 * 86400e3), NOW)).toBeUndefined(); // future
    expect(toMs(sec(10 * 365 * 86400e3), NOW)).toBeUndefined(); // ancient
    expect(toMs('abc', NOW)).toBeUndefined();
  });
});

describe('extractFeedFacts', () => {
  const payload = { data: { viewer: { marketplace_feed: { edges: [
    { node: { listing: { id: '1111111111', marketplace_listing_title: 'Poco X6', creation_time: sec(30 * 60e3), marketplace_listing_seller: { id: '999', creation_time: sec(900 * 86400e3), name: 'A' } } } },
    { node: { listing: { id: '2222222222', marketplace_listing_title: 'Old', story: { creation_time: sec(40 * 86400e3) } } } },
    { node: { listing: { id: '3333333333', marketplace_listing_title: 'NoTime' } } },
    { node: { listing: { id: '4444444444', marketplace_listing_title: 'Seller only', marketplace_listing_seller: { creation_time: sec(60e3) } } } },
    { node: { something: { id: '5555555555', creation_time: sec(60e3) } } },
  ] } } } };

  it('extracts listing times, ignores seller/user times and non-listing objects', () => {
    const probe = newProbe();
    const facts = extractFeedFacts(payload, probe, NOW);
    expect(Object.fromEntries(facts.map((f) => [f.id, Math.round((NOW - f.at) / 60e3)]))).toEqual({ '1111111111': 30, '2222222222': 40 * 1440 });
    expect(probe.listingObjects).toBe(4);
    expect(probe.listingsWithTime).toBe(2);
    expect(probe.sellerKeys).toContain('marketplace_listing_seller.creation_time');
    expect(probe.timeKeys.creation_time.count).toBeGreaterThanOrEqual(4);
  });
  it('never throws on junk', () => {
    expect(extractFeedFacts(null, newProbe(), NOW)).toEqual([]);
    expect(extractFeedFacts([1, 'x', { id: 5 }], newProbe(), NOW)).toEqual([]);
  });
  it('parses prefixed and multi-document responses, skipping junk lines', () => {
    const docs = parseGraphqlText('for (;;);{"a":1}\n\nnot json\n{"b":2}\n[3]');
    expect(docs).toEqual([{ a: 1 }, { b: 2 }, [3]]);
  });
});

describe('probe diagnostics', () => {
  it('surfaces every time-like key (e.g. seller join_time) but never uses a seller time as the listing time', () => {
    const payload = { listing: { __typename: 'GroupCommerceProductItem', id: '1234567890123456', marketplace_listing_title: 'x', creation_time: sec(3600e3), marketplace_listing_seller: { id: '999', join_time: 1180000000 } } };
    const probe = newProbe();
    const facts = extractFeedFacts(payload, probe, NOW);
    expect(facts).toHaveLength(1);
    expect(facts[0].key).toBe('creation_time');
    expect(probe.timeKeys.join_time).toEqual({ count: 1, sample: 1180000000, typenames: ['?'] });
    expect(probe.cards).toEqual({ onPage: 0, feedIds: 0, matched: 0 });
    expect(probe.engine).toBeNull();
  });
});

describe('real payload shape (reported by the live probe)', () => {
  it('thin GroupCommerceProductItem objects with creation_time are recognised by typename, duplicates counted once', () => {
    const real = { a: { __typename: 'GroupCommerceProductItem', id: '1234567890123456', creation_time: sec(7200e3), is_sold: false, is_live: true, is_hidden: false, is_pending: false, location: {} },
      b: { __typename: 'GroupCommerceProductItem', id: '1234567890123456', is_sold: false },
      c: { __typename: 'GroupCommerceProductItem', id: '6543210987654321', creation_time: sec(40 * 86400e3) } };
    const probe = newProbe();
    const facts = extractFeedFacts(real, probe, NOW);
    expect(facts.map((f) => f.id).sort()).toEqual(['1234567890123456', '6543210987654321']);
    expect(probe.listingObjects).toBe(3);
    expect(probe.listingsWithTime).toBe(2);
    expect(probe.uniqueListings).toBe(2);
    expect(probe.noTimeTypenames).toEqual({ GroupCommerceProductItem: 1 });
  });
});

describe('Engine uses feed times without opening anything', () => {
  class FakeIO { constructor(_cb: unknown) {} observe() {} unobserve() {} disconnect() {} }
  const cardHtml = (id: string, t: string) => `<div class="x1"><a href="/marketplace/item/${id}/"><span>Rp 1.000</span><span>${t}</span></a></div>`;
  const S = (o: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...o });

  it('1h window dims old cards and keeps fresh ones, purely from feed data (even if it arrives late)', async () => {
    Object.defineProperty(window, 'IntersectionObserver', { value: FakeIO, configurable: true });
    history.replaceState({}, '', '/marketplace/jakarta/');
    document.body.innerHTML = cardHtml('1111111111', 'Fresh') + cardHtml('2222222222', 'Old') + cardHtml('3333333333', 'Unknown');
    const s = S({ window: '1h' });
    const send = vi.fn(async (m: any) => (m.t === 'records' ? { listings: [], sellers: [] } : undefined)) as any;
    const e = new Engine(document, send, s);
    e.now = () => NOW;
    e.updateSettings(s);
    e.start();
    await e.scan();
    const cells = [...document.querySelectorAll<HTMLElement>('.x1')];
    expect(cells.map((c) => c.dataset.mpsHidden)).toEqual([undefined, undefined, undefined]); // no data yet -> unknown -> shown

    window.dispatchEvent(new MessageEvent('message', { source: window, data: { __mps: 'feed', facts: [{ id: '1111111111', at: NOW - 20 * 60e3 }, { id: '2222222222', at: NOW - 3 * 86400e3 }] } }));
    expect(cells.map((c) => c.dataset.mpsHidden)).toEqual([undefined, 'dim', undefined]);
    expect(cells[0].querySelector('.mps-strip')!.textContent).toContain('new 0h');
    expect(cells[1].querySelector('.mps-strip')!.textContent).toContain('3d');
    expect(e.counts().time).toBe(1);

    e.updateSettings(S({ window: '1h', unknownTimePolicy: 'hide' }));
    expect(cells.map((c) => c.dataset.mpsHidden)).toEqual([undefined, 'dim', 'dim']);
  });

  it('asks the hook to replay early feed facts on start and reports matching stats to the probe', async () => {
    Object.defineProperty(window, 'IntersectionObserver', { value: FakeIO, configurable: true });
    history.replaceState({}, '', '/marketplace/jakarta/');
    document.body.innerHTML = cardHtml('1111111111', 'A') + cardHtml('2222222222', 'B');
    const s = S({ window: '1h' });
    const e = new Engine(document, (async (m: any) => (m.t === 'records' ? { listings: [], sellers: [] } : undefined)) as any, s);
    e.now = () => NOW; e.updateSettings(s);
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    e.start();
    await e.scan();
    expect(post.mock.calls.some((c) => (c[0] as any)?.__mps === 'feed-ready')).toBe(true);
    window.dispatchEvent(new MessageEvent('message', { source: window, data: { __mps: 'feed', facts: [{ id: '1111111111', at: NOW - 600e3 }] } }));
    const stats = post.mock.calls.map((c) => c[0] as any).filter((d) => d?.__mps === 'engine-stats').pop();
    expect(stats?.stats).toMatchObject({ scanned: 2, uniqueCards: 2, timed: 1, fromFeed: 1, feedIds: 1, matchedCards: 1, matchedFeedIds: 1 });
    post.mockRestore();
  });

  it('ignores spoofed/invalid messages', async () => {
    Object.defineProperty(window, 'IntersectionObserver', { value: FakeIO, configurable: true });
    history.replaceState({}, '', '/marketplace/jakarta/');
    document.body.innerHTML = cardHtml('1111111111', 'A') + cardHtml('2222222222', 'B');
    const s = S({ window: '1h' });
    const e = new Engine(document, (async (m: any) => (m.t === 'records' ? { listings: [], sellers: [] } : undefined)) as any, s);
    e.now = () => NOW; e.updateSettings(s); e.start(); await e.scan();
    window.dispatchEvent(new MessageEvent('message', { source: null, data: { __mps: 'feed', facts: [{ id: '1111111111', at: 1 }] } }));
    window.dispatchEvent(new MessageEvent('message', { source: window, data: { __mps: 'feed', facts: [{ id: 'x', at: 'y' }, { id: '2222222222', at: NaN }] } }));
    expect(e.counts().time).toBe(0);
  });
});

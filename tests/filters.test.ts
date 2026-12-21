import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/core/filters';
import { DEFAULT_SETTINGS, type ListingRecord, type Settings } from '../src/core/types';
import { evaluateAge, parseJoinYear } from '../src/core/seller';
import { parseRelativeListed } from '../src/core/timeparse';
import { transition, isSeen } from '../src/core/seen';
import { applyNativeDiscovery } from '../src/core/urlRewrite';
import { extractListingId } from '../src/core/listingId';

const NOW = Date.UTC(2026, 11, 20, 12);
const card = { id: '1', href: '', title: 'Poco X6' };
const rec = (o: Partial<ListingRecord>): ListingRecord => ({ id: '1', title: '', titleHash: '', state: 'encountered', firstSeenAt: 0, lastSeenAt: 0, ...o });
const S = (o: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...o });

describe('ids', () => {
  it('extracts from varied url shapes', () => {
    expect(extractListingId('https://www.facebook.com/marketplace/item/123456789/?ref=x')).toBe('123456789');
    expect(extractListingId('/marketplace/jakarta/item/987654321')).toBe('987654321');
    expect(extractListingId('/marketplace/category/vehicles')).toBeNull();
    expect(extractListingId(null)).toBeNull();
  });
});

describe('seen state machine', () => {
  it('manual marks beat automatic events', () => {
    expect(transition('marked_unseen', 'open')).toBe('marked_unseen');
    expect(transition('marked_seen', 'encounter')).toBe('marked_seen');
    expect(transition(undefined, 'encounter')).toBe('encountered');
    expect(transition('encountered', 'open')).toBe('opened');
  });
  it('seen semantics', () => {
    expect(isSeen(rec({ state: 'encountered' }), { encounteredCountsAsSeen: false })).toBe(false);
    expect(isSeen(rec({ state: 'encountered' }), { encounteredCountsAsSeen: true })).toBe(true);
    expect(isSeen(rec({ state: 'opened' }), { encounteredCountsAsSeen: false })).toBe(true);
    expect(isSeen(rec({ state: 'marked_unseen' }), { encounteredCountsAsSeen: true })).toBe(false);
  });
});

describe('filters', () => {
  it('unseen mode hides opened only', () => {
    const s = S({ seenMode: 'unseen' });
    expect(evaluate(card, { record: rec({ state: 'opened' }), now: NOW }, s).reasons).toEqual(['seen']);
    expect(evaluate(card, { record: rec({ state: 'encountered' }), now: NOW }, s).visible).toBe(true);
    expect(evaluate(card, { now: NOW }, s).visible).toBe(true);
  });
  it('seen-only mode inverts', () => {
    expect(evaluate(card, { now: NOW }, S({ seenMode: 'seen' })).reasons).toEqual(['seen']);
  });
  it('seller age + unknown policy', () => {
    const s = S({ sellerRule: { kind: 'beforeYear', value: 2023 } });
    expect(evaluate(card, { record: rec({ sellerId: 's' }), seller: { id: 's', joinYear: 2024, capturedAt: 0 }, now: NOW }, s).reasons).toEqual(['sellerAge']);
    expect(evaluate(card, { now: NOW }, s).visible).toBe(true);
    expect(evaluate(card, { now: NOW }, { ...s, unknownSellerPolicy: 'hide' }).reasons).toEqual(['sellerUnknown']);
  });
  it('time window only judges listings with captured time (never fabricates)', () => {
    const s = S({ window: '6h' });
    expect(evaluate(card, { record: rec({ listedAtEst: NOW - 7 * 3600e3 }), now: NOW }, s).reasons).toEqual(['time']);
    expect(evaluate(card, { record: rec({ listedAtEst: NOW - 3600e3 }), now: NOW }, s).visible).toBe(true);
    expect(evaluate(card, { record: rec({}), now: NOW }, s).visible).toBe(true);
  });
  it('combined filters accumulate reasons and counts', () => {
    const s = S({ seenMode: 'unseen', fuzzy: { ...DEFAULT_SETTINGS.fuzzy, enabled: true, query: 'iphone' } });
    const v = evaluate(card, { record: rec({ state: 'opened' }), now: NOW }, s);
    expect(v.reasons).toEqual(['seen', 'match']);
    expect(v.score).toBeLessThan(0.65);
  });
});

describe('seller + time parsing', () => {
  it('year EN/ID, rejects nonsense', () => {
    expect(parseJoinYear('Joined Facebook in 2019')).toBe(2019);
    expect(parseJoinYear('Bergabung dengan Facebook pada 2016')).toBe(2016);
    expect(parseJoinYear('Joined Facebook in 1850')).toBeUndefined();
    expect(parseJoinYear('Active since 2019')).toBeUndefined();
  });
  it('age rules', () => {
    expect(evaluateAge(2021, { kind: 'beforeYear', value: 2022 }, 2026)).toBe('pass');
    expect(evaluateAge(2022, { kind: 'beforeYear', value: 2022 }, 2026)).toBe('fail');
    expect(evaluateAge(2023, { kind: 'atLeastYears', value: 3 }, 2026)).toBe('pass');
    expect(evaluateAge(2024, { kind: 'atLeastYears', value: 3 }, 2026)).toBe('fail');
    expect(evaluateAge(undefined, { kind: 'atLeastYears', value: 1 }, 2026)).toBe('unknown');
    expect(evaluateAge(undefined, { kind: 'none' }, 2026)).toBe('pass');
  });
  it('relative time EN/ID', () => {
    expect(parseRelativeListed('Listed 3 hours ago in Jakarta', NOW)).toBe(NOW - 3 * 3600e3);
    expect(parseRelativeListed('Dipasang 2 hari yang lalu', NOW)).toBe(NOW - 2 * 86400e3);
    expect(parseRelativeListed('Listed an hour ago', NOW)).toBe(NOW - 3600e3);
    expect(parseRelativeListed('Listed 5 minutes ago', NOW)).toBe(NOW - 5 * 60e3);
    expect(parseRelativeListed('Listed in Jakarta', NOW)).toBeUndefined();
    // real Facebook phrasing seen on a live page: "se" glued to the unit
    expect(parseRelativeListed('Ditawarkan seminggu yang lalu di Tangerang', NOW)).toBe(NOW - 7 * 86400e3);
    expect(parseRelativeListed('Ditawarkan sejam yang lalu', NOW)).toBe(NOW - 3600e3);
    expect(parseRelativeListed('Ditawarkan sebulan yang lalu', NOW)).toBe(NOW - 30 * 86400e3);
    expect(parseRelativeListed('Ditawarkan 2 minggu yang lalu', NOW)).toBe(NOW - 14 * 86400e3);
    expect(parseRelativeListed('Ditawarkan sebuah mobil', NOW)).toBeUndefined();
  });
});

describe('native url rewrite', () => {
  it('sets and clears params', () => {
    const u = applyNativeDiscovery('https://www.facebook.com/marketplace/search/?query=poco', { newest: true, window: '24h' });
    expect(u).toContain('sortBy=creation_time_descend');
    expect(u).toContain('daysSinceListed=1');
    const back = applyNativeDiscovery(u, { newest: false, window: 'any' });
    expect(back).not.toContain('sortBy');
    expect(back).not.toContain('daysSinceListed');
  });
  it('non-native windows leave daysSinceListed alone', () => {
    expect(applyNativeDiscovery('https://x.test/marketplace/search/?query=a', { newest: false, window: '6h' })).not.toContain('daysSinceListed');
  });
});

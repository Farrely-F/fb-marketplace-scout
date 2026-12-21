import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/content/engine';
import { MpsDB, Repo } from '../src/background/db';
import { parseDetail } from '../src/core/adapter';
import { DEFAULT_SETTINGS, type ListingRecord, type Settings } from '../src/core/types';

class FakeIO { constructor(_cb: unknown) {} observe() {} unobserve() {} disconnect() {} }
const NOW = Date.UTC(2026, 11, 20, 12);
const card = (id: string) => `<div class="c${id}"><a href="/marketplace/item/${id}/"><span>Rp 1.000</span><span>Item ${id}</span></a></div>`;
const rec = (id: string): ListingRecord => ({ id, title: '', titleHash: '', state: 'encountered', firstSeenAt: 1, lastSeenAt: 1 });
const S = (o: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...o });

function setup(records: ListingRecord[], s: Settings) {
  Object.defineProperty(window, 'IntersectionObserver', { value: FakeIO, configurable: true });
  const sent: any[] = [];
  const send = (async (m: any) => { sent.push(m); return m.t === 'records' ? { listings: records, sellers: [] } : undefined; }) as any;
  const e = new Engine(document, send, s);
  e.now = () => NOW;
  e.updateSettings(s);
  return { e, sent };
}

beforeEach(() => { document.head.innerHTML = ''; });

describe('parseDetail: strict, scoped, last match wins', () => {
  it('ignores the sidebar "Date listed / Last 24 hours" filter text', () => {
    document.body.innerHTML = '<div>Date listed\nAll\nLast 24 hours\nLast 7 days</div><div>Ditawarkan 37 minggu yang lalu di Tangerang Kota, Banten</div>';
    expect(parseDetail(document, 'https://www.facebook.com/marketplace/item/1234567/', NOW)!.listedAtEst).toBe(NOW - 37 * 7 * 86400e3);
  });
  it('prefers the dialog over the feed behind it', () => {
    document.body.innerHTML = '<div>Ditawarkan 30 menit yang lalu</div><div role="dialog"><span>Ditawarkan</span>\n<span>37 minggu yang lalu</span></div>';
    expect(parseDetail(document, 'https://www.facebook.com/marketplace/item/1234567/', NOW)!.listedAtEst).toBe(NOW - 37 * 7 * 86400e3);
  });
  it('listing with no relative time ("Ditawarkan di Bekasi Kota") stays unknown; seller name skips "Detail penjual"', () => {
    document.body.innerHTML = '<div role="dialog"><div>Ditawarkan di Bekasi Kota, Jawa Barat</div><a href="/marketplace/profile/61594133711364/">Detail penjual</a><a href="/marketplace/profile/61594133711364/">Adek Kaisan</a><div>Bergabung dengan Facebook pada 2026</div></div>';
    const d = parseDetail(document, 'https://www.facebook.com/marketplace/item/1455193526821412/', NOW)!;
    expect(d.listedAtEst).toBeUndefined();
    expect(d.sellerName).toBe('Adek Kaisan');
    expect(d.joinYear).toBe(2026);
  });
  it('no time phrase -> undefined, never a guess', () => {
    document.body.innerHTML = '<div>Listed items\nLast 24 hours</div>';
    expect(parseDetail(document, 'https://www.facebook.com/marketplace/item/1234567/', NOW)!.listedAtEst).toBeUndefined();
  });
});

describe('Engine: stale / uncached detail time', () => {
  it('a wrong first value (stale DOM during SPA navigation) is replaced by the real one', async () => {
    document.body.innerHTML = `<div id="feed">${card('1111111')}${card('2222222')}</div><div id="modal"></div>`;
    history.replaceState({}, '', '/marketplace/tangerang/');
    const { e, sent } = setup([rec('1111111'), rec('2222222')], S({ window: '1h' }));
    await e.scan();
    const modal = document.getElementById('modal')!;
    history.replaceState({}, '', '/marketplace/item/1111111/');
    modal.innerHTML = '<div>Ditawarkan 30 menit yang lalu di Tangerang</div>';
    await e.scan();
    history.replaceState({}, '', '/marketplace/item/2222222/');
    await e.scan(); // stale text from listing 1 still on screen -> B gets 30 min (wrong, temporarily)
    modal.innerHTML = '<div><span>Ditawarkan</span>\n<span>37 minggu yang lalu</span> di Tangerang Kota, Banten</div>';
    await e.scan();
    const c2 = document.querySelector<HTMLElement>('.c2222222')!;
    expect(c2.dataset.mpsHidden).toBe('dim');
    expect(sent.filter((m) => m.t === 'detail' && m.info.id === '2222222').length).toBe(2);
  });

  it('detail on a listing that is not cached yet is still applied once cached', async () => {
    history.replaceState({}, '', '/marketplace/item/3333333/');
    document.body.innerHTML = `<div id="feed">${card('3333333')}${card('4444444')}</div><div role="dialog">Ditawarkan 37 minggu yang lalu</div>`;
    const { e } = setup([], S({ window: '1h' }));
    await e.scan();
    expect(document.querySelector<HTMLElement>('.c3333333')!.dataset.mpsHidden).toBe('dim');
  });
});

describe('Repo: detail time is not lost', () => {
  let repo: Repo;
  beforeEach(() => { repo = new Repo(new MpsDB('dt-' + Math.random()), () => NOW); });
  const c = { id: '9999999', href: '', title: 'x' };

  it('saveDetail on a never-seen listing keeps the time (direct link / new tab)', async () => {
    await repo.saveDetail({ id: '9999999', listedAtEst: 123 });
    expect((await repo.getRecords(['9999999'])).listings[0].listedAtEst).toBe(123);
  });
  it('open and saveDetail running concurrently do not erase each other', async () => {
    for (const first of [0, 1]) {
      const id = String(8000000 + first);
      const card = { ...c, id };
      await Promise.all(first ? [repo.saveDetail({ id, listedAtEst: 77 }), repo.open(card)] : [repo.open(card), repo.saveDetail({ id, listedAtEst: 77 })]);
      const l = (await repo.getRecords([id])).listings[0];
      expect(l.listedAtEst).toBe(77);
      expect(l.state).toBe('opened');
    }
  });
  it('a newly parsed time replaces an older (wrong) one', async () => {
    await repo.saveDetail({ id: '9999999', listedAtEst: 1 });
    await repo.saveDetail({ id: '9999999', listedAtEst: 2 });
    expect((await repo.getRecords(['9999999'])).listings[0].listedAtEst).toBe(2);
    await repo.saveDetail({ id: '9999999' });
    expect((await repo.getRecords(['9999999'])).listings[0].listedAtEst).toBe(2);
  });
});

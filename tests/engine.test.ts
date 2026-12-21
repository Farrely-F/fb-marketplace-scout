import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/content/engine';
import { DEFAULT_SETTINGS, type Settings } from '../src/core/types';
import { parseCard, findItemAnchors, parseDetail } from '../src/core/adapter';

class FakeIO { static last: FakeIO; cb: IntersectionObserverCallback; els = new Set<Element>(); constructor(cb: IntersectionObserverCallback) { this.cb = cb; FakeIO.last = this; } observe(e: Element) { this.els.add(e); } unobserve(e: Element) { this.els.delete(e); } disconnect() {} }

const cardHtml = (id: string, title: string, price = 'Rp 1.500.000') =>
  `<div class="x1"><a href="/marketplace/item/${id}/?ref=feed"><div><span>${price}</span><span>${title}</span><span>Jakarta</span></div></a></div>`;

function mount(html: string) {
  document.body.innerHTML = `<div id="grid" style="display:flex">${html}</div>`;
  Object.defineProperty(window, 'IntersectionObserver', { value: FakeIO, configurable: true });
  history.replaceState({}, '', '/marketplace/jakarta/');
}
const S = (o: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...o });
const make = (s: Settings, records: unknown[] = []) => {
  const sent: any[] = [];
  const send = vi.fn(async (m: any) => { sent.push(m); return m.t === 'records' ? { listings: records, sellers: [] } : undefined; }) as any;
  const e = new Engine(document, send, s);
  e.updateSettings(s);
  return { e, sent, send };
};

beforeEach(() => { document.head.innerHTML = ''; vi.useRealTimers(); });

describe('adapter', () => {
  it('parses id, price and title from localized unordered text', () => {
    mount(cardHtml('111111', 'Poco X6 Pro 8/256'));
    const c = parseCard(findItemAnchors(document)[0])!;
    expect(c.id).toBe('111111');
    expect(c.priceText).toBe('Rp 1.500.000');
    expect(c.title).toBe('Poco X6 Pro 8/256');
  });
  it('ignores non-item links', () => {
    document.body.innerHTML = '<a href="/marketplace/category/vehicles">Vehicles</a>';
    expect(findItemAnchors(document)).toEqual([]);
  });
  it('parseDetail reads only rendered text', () => {
    document.body.innerHTML = '<div>Listed 2 hours ago in Bandung</div><a href="/marketplace/profile/4242/">Budi</a><div>Joined Facebook in 2018</div>';
    const d = parseDetail(document, 'https://www.facebook.com/marketplace/item/777777/', 10 * 3600e3)!;
    expect(d).toMatchObject({ id: '777777', sellerId: '4242', joinYear: 2018, listedAtEst: 8 * 3600e3 });
    document.body.innerHTML = '<div>nothing here</div>';
    expect(parseDetail(document, 'https://www.facebook.com/marketplace/item/777777/')).toMatchObject({ joinYear: undefined, listedAtEst: undefined, sellerId: undefined });
  });
});

describe('card-rendered listed time', () => {
  const cardWithTime = (id: string, timeLine: string) =>
    `<div class="x1"><a href="/marketplace/item/${id}/"><span>Rp 1.000.000</span><span>Barang ${id}</span><span>${timeLine}</span></a></div>`;

  it('parseCard reads "Ditawarkan ... yang lalu di ..." and keeps the real title', () => {
    mount(cardWithTime('1212121', 'Ditawarkan seminggu yang lalu di Jakarta Selatan, DKI Jakarta'));
    const c = parseCard(findItemAnchors(document)[0], Date.UTC(2026, 11, 20, 12))!;
    expect(c.title).toBe('Barang 1212121');
    expect(c.listedAtEst).toBe(Date.UTC(2026, 11, 20, 12) - 7 * 86400e3);
    expect(c.listedPhrase).toBe('Ditawarkan seminggu yang lalu');
  });

  it('parseCard reads English "Listed 2 hours ago in ..." and years', () => {
    mount(cardWithTime('1212122', 'Listed 2 hours ago in Bandung') + cardWithTime('1212123', 'Ditawarkan setahun yang lalu di Depok'));
    const [a, b] = findItemAnchors(document).map((x) => parseCard(x, 100 * 86400e3)!);
    expect(a.listedAtEst).toBe(100 * 86400e3 - 2 * 3600e3);
    expect(b.listedAtEst).toBe(100 * 86400e3 - 365 * 86400e3);
  });

  it('parseCard ignores cards with no time phrase', () => {
    mount(cardWithTime('1212124', 'Jakarta, Indonesia'));
    const c = parseCard(findItemAnchors(document)[0], 10 * 86400e3)!;
    expect(c.listedAtEst).toBeUndefined();
    expect(c.listedPhrase).toBeUndefined();
  });

  it('1h window hides a card whose own text says "seminggu yang lalu" without any feed data', async () => {
    mount(cardWithTime('1212125', 'Ditawarkan seminggu yang lalu di Jakarta Selatan, DKI Jakarta') + cardWithTime('1212126', 'Baru terdaftar'));
    const { e } = make(S({ window: '1h', hideStyle: 'hide' }), []);
    e.now = () => Date.UTC(2026, 11, 20, 12);
    await e.scan();
    const cells = [...document.querySelectorAll<HTMLElement>('.x1')];
    expect(cells[0].dataset.mpsHidden).toBe('hide');
    expect(cells[1].dataset.mpsHidden).toBeUndefined(); // no time text -> still unknown, never guessed
    expect(cells[0].querySelector('.mps-strip')!.textContent).toContain('~7d');
    const counts = e.counts();
    expect(counts.timed).toBe(1);
    expect(counts.fromFeed).toBe(0);
  });

  it('feed data takes precedence over the card text', async () => {
    const now = Date.UTC(2026, 11, 20, 12);
    mount(cardWithTime('1212127', 'Ditawarkan 30 menit yang lalu di Jakarta') + cardWithTime('1212128', 'Other'));
    const { e } = make(S({ window: '1h', hideStyle: 'hide' }), []);
    e.now = () => now;
    await e.scan();
    const cell = document.querySelector<HTMLElement>('.x1')!;
    expect(cell.dataset.mpsHidden).toBeUndefined(); // card text says 30 min -> fresh
    (e as any).onFeedMessage(new MessageEvent('message', { source: window, data: { __mps: 'feed', facts: [{ id: '1212127', at: now - 3 * 86400e3 }] } }));
    expect(e.counts().fromFeed).toBe(1);
    expect(cell.dataset.mpsHidden).toBe('hide'); // exact feed time wins
    expect(cell.querySelector('.mps-strip')!.textContent).toContain('3d');
    expect(cell.querySelector('.mps-strip')!.textContent).not.toContain('~3d');
  });
});

describe('real Indonesian detail page text (from a live listing)', () => {
  it('parses "Ditawarkan 2 hari yang lalu" and "Bergabung dengan Facebook pada 2014"', () => {
    document.body.innerHTML = '<div>Kandang kucing Rp600.000 Ditawarkan 2 hari yang lalu di Tangerang Kota, Banten</div><div>Informasi penjual</div><a href="/marketplace/profile/100/">Nisa Fadlillah</a><div>Bergabung dengan Facebook pada 2014</div>';
    const d = parseDetail(document, 'https://www.facebook.com/marketplace/item/5555555/', 10 * 86400e3)!;
    expect(d.listedAtEst).toBe(8 * 86400e3);
    expect(d.joinYear).toBe(2014);
  });
  it('detail captured on an open page updates feed cards without reload', async () => {
    vi.useFakeTimers();
    mount(cardHtml('7777777', 'Kandang') + cardHtml('8888888', 'Other'));
    const { e } = make(S({ window: '1h', hideStyle: 'hide' }), [{ id: '7777777', state: 'encountered', title: '', titleHash: '', firstSeenAt: 1, lastSeenAt: 1 }]);
    await e.scan();
    const first = document.querySelector<HTMLElement>('.x1')!;
    expect(first.dataset.mpsHidden).toBeUndefined();
    history.replaceState({}, '', '/marketplace/item/7777777/');
    document.body.insertAdjacentHTML('beforeend', '<div>Ditawarkan 4 hari yang lalu di Tangerang</div><a href="/marketplace/profile/9/">Gunawan</a><div>Bergabung dengan Facebook pada 2026</div>');
    await e.scan();
    expect(first.dataset.mpsHidden).toBe('hide');
    expect(first.querySelector('.mps-strip')!.textContent).toMatch(/~4d|~96h/);
  });
  it('time split across elements/lines ("Ditawarkan" / "seminggu yang lalu") still parses', () => {
    document.body.innerHTML = '<div><span>Ditawarkan</span>\n<span>seminggu yang lalu</span> di Tangerang</div>';
    expect(parseDetail(document, 'https://www.facebook.com/marketplace/item/5555555/', 10 * 86400e3)!.listedAtEst).toBe(3 * 86400e3);
  });
  it('an earlier non-time "dipasang" word in the feed does not shadow the real listed time', () => {
    document.body.innerHTML = '<div>Dipasang aman, Listed items</div><div>Ditawarkan 4 hari yang lalu di Tangerang</div>';
    expect(parseDetail(document, 'https://www.facebook.com/marketplace/item/5555555/', 10 * 86400e3)!.listedAtEst).toBe(6 * 86400e3);
  });
  it('1h window hides this 2-day-old listing once opened; unopened unknown follows policy', async () => {
    mount(cardHtml('5555555', 'Kandang kucing') + cardHtml('6666666', 'Other'));
    const old = { id: '5555555', state: 'opened', title: '', titleHash: '', firstSeenAt: 1, lastSeenAt: 1, listedAtEst: Date.now() - 2 * 86400e3 };
    const { e } = make(S({ window: '1h', hideStyle: 'hide' }), [old]);
    await e.scan();
    const cells = [...document.querySelectorAll<HTMLElement>('.x1')];
    expect(cells[0].dataset.mpsHidden).toBe('hide');
    expect(cells[1].dataset.mpsHidden).toBeUndefined();
    e.updateSettings(S({ window: '1h', hideStyle: 'hide', unknownTimePolicy: 'hide' }));
    expect(cells[1].dataset.mpsHidden).toBe('hide');
    expect(e.counts().timeUnknown).toBe(1);
  });
});

describe('Engine', () => {
  it('hides opened listings in unseen mode and leaves others', async () => {
    mount(cardHtml('111111', 'A') + cardHtml('222222', 'B'));
    const { e } = make(S({ seenMode: 'unseen', hideStyle: 'hide' }), [{ id: '111111', state: 'opened', title: 'A', titleHash: '', firstSeenAt: 1, lastSeenAt: 1 }]);
    await e.scan();
    const cells = [...document.querySelectorAll<HTMLElement>('.x1')];
    expect(cells[0].dataset.mpsHidden).toBe('hide');
    expect(cells[1].dataset.mpsHidden).toBeUndefined();
    expect(e.counts().seen).toBe(1);
  });

  it('regression: duplicate cards of one listing are both handled and share one record', async () => {
    mount(cardHtml('333333', 'Dup') + cardHtml('333333', 'Dup') + cardHtml('444444', 'Other'));
    const { e, sent } = make(S({ seenMode: 'unseen' }), [{ id: '333333', state: 'marked_seen', title: 'Dup', titleHash: '', firstSeenAt: 1, lastSeenAt: 1 }]);
    await e.scan();
    expect(e.counts().seen).toBe(2);
    expect(sent.filter((m) => m.t === 'records')[0].ids.sort()).toEqual(['333333', '444444']);
  });

  it('scan is idempotent: re-scan neither re-parses nor re-requests', async () => {
    mount(cardHtml('111111', 'A'));
    const { e, send } = make(S({}));
    await e.scan(); await e.scan(); await e.scan();
    expect(send.mock.calls.filter((c: any[]) => c[0].t === 'records')).toHaveLength(1);
    expect(document.querySelectorAll('.mps-strip')).toHaveLength(1);
  });

  it('records encounter only after 1s dwell, batched', async () => {
    vi.useFakeTimers();
    mount(cardHtml('111111', 'A') + cardHtml('222222', 'B'));
    const { e, sent } = make(S({}));
    e.start();
    await e.scan();
    const [a1, a2] = [...FakeIO.last.els] as HTMLAnchorElement[];
    const entry = (t: Element, r: boolean) => ({ target: t, isIntersecting: r, intersectionRatio: r ? 0.8 : 0 }) as IntersectionObserverEntry;
    FakeIO.last.cb([entry(a1, true), entry(a2, true)], FakeIO.last as any);
    vi.advanceTimersByTime(500);
    FakeIO.last.cb([entry(a2, false)], FakeIO.last as any); // scrolled past too fast
    vi.advanceTimersByTime(600);
    vi.advanceTimersByTime(600);
    const enc = sent.filter((m) => m.t === 'encounter');
    expect(enc).toHaveLength(1);
    expect(enc[0].cards.map((c: any) => c.id)).toEqual(['111111']);
    void e;
  });

  it('click marks opened and hides afterwards in unseen mode', async () => {
    vi.useFakeTimers();
    mount(cardHtml('111111', 'A') + cardHtml('555555', 'B'));
    const { e, sent } = make(S({ seenMode: 'unseen' }));
    e.start();
    await vi.advanceTimersByTimeAsync(50);
    document.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(10);
    expect(sent.some((m) => m.t === 'open')).toBe(true);
    expect(document.querySelector<HTMLElement>('.x1')!.dataset.mpsHidden).toBe('dim');
  });

  it('inert outside /marketplace', async () => {
    mount(cardHtml('111111', 'A'));
    history.replaceState({}, '', '/groups/1');
    const { e, send } = make(S({ seenMode: 'unseen' }));
    await e.scan();
    expect(send).not.toHaveBeenCalled();
  });

  it('fuzzy filter marks non-matching cards and sets relevance order', async () => {
    mount(cardHtml('1000001', 'Hape Poko X6') + cardHtml('1000002', 'Samsung A54') + cardHtml('1000003', 'Poco F6'));
    const { e } = make(S({ fuzzy: { enabled: true, query: 'hp poco', mode: 'combined', threshold: 0.65, sortByRelevance: true } }));
    await e.scan();
    const cells = [...document.querySelectorAll<HTMLElement>('.x1')];
    expect(cells.map((c) => c.dataset.mpsHidden)).toEqual([undefined, 'dim', undefined]);
    expect(cells[0].style.order).toBe('-95');
  });

  it('shows "Age unknown" and never invents a year', async () => {
    mount(cardHtml('111111', 'A'));
    const { e } = make(S({ sellerRule: { kind: 'atLeastYears', value: 2 } }));
    await e.scan();
    expect(document.querySelector('.mps-strip')!.textContent).toContain('Age unknown');
    expect(document.querySelector('.mps-strip')!.textContent).not.toMatch(/Joined/);
  });

  it('performance: 1000 cards scanned and decorated quickly, then incremental batch of 50', async () => {
    mount(Array.from({ length: 1000 }, (_, i) => cardHtml(String(2000000 + i), `Item ${i} Poco`)).join(''));
    const { e } = make(S({ seenMode: 'unseen', fuzzy: { ...DEFAULT_SETTINGS.fuzzy, enabled: true, query: 'hp poco' } }));
    let t0 = performance.now();
    await e.scan();
    const full = performance.now() - t0;
    document.getElementById('grid')!.insertAdjacentHTML('beforeend', Array.from({ length: 50 }, (_, i) => cardHtml(String(3000000 + i), 'new ' + i)).join(''));
    t0 = performance.now();
    await e.scan();
    const inc = performance.now() - t0;
    expect(e.counts().scanned).toBe(1050);
    expect(full).toBeLessThan(5000);
    expect(inc).toBeLessThan(1500);
  });
});

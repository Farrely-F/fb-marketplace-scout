import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const EXT = path.resolve('.output/chrome-mv3');
const card = (id: number, title: string) => `<div><a href="/marketplace/item/${id}/" style="display:block;height:120px"><div><span>Rp 1.000.000</span><span>${title}</span><span>Jakarta</span></div></a></div>`;
const page1 = (n = 12) => `<!doctype html><html><body><div id="grid" style="display:grid;grid-template-columns:repeat(3,200px);gap:8px">${Array.from({ length: n }, (_, i) => card(1000001 + i, i === 0 ? 'Hape Poko X6' : i === 1 ? 'Samsung A54' : `Item ${i}`)).join('')}</div></body></html>`;
const detail = `<!doctype html><html><body><div>Listed 2 hours ago in Bandung</div><a href="/marketplace/profile/4242/">Budi</a><div>Joined Facebook in 2018</div></body></html>`;

let ctx: BrowserContext;
test.beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mps-'));
  ctx = await chromium.launchPersistentContext(dir, { channel: undefined, headless: false, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--headless=new'] });
  await ctx.route('https://www.facebook.com/**', (r) => {
    const u = new URL(r.request().url());
    r.fulfill({ contentType: 'text/html', body: u.pathname.includes('/item/') ? detail : page1() });
  });
});
test.afterAll(async () => { await ctx.close(); });

async function extId() {
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');
  return sw.url().split('/')[2];
}

test('open -> hidden in unseen mode, persists across reload; fuzzy dims non-matches', async () => {
  const id = await extId();
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${id}/popup.html`);
  // enable unseen mode + fuzzy via storage (popup UI covered by unit/visual checks)
  await opts.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { seenMode: 'unseen', hideStyle: 'hide', fuzzy: { enabled: true, query: 'hp poco', mode: 'combined', threshold: 0.65, sortByRelevance: false } } }));

  const p = await ctx.newPage();
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  await expect(p.locator('.mps-strip').first()).toBeVisible();
  // 11 of 12 cards fail the fuzzy filter -> hidden; Hape Poko matches
  await expect(p.locator('[data-mps-hidden="hide"]')).toHaveCount(10 + 1);
  const visible = p.locator('#grid > div:not([data-mps-hidden])');
  await expect(visible).toHaveCount(1);
  await expect(visible).toContainText('Hape Poko X6');

  // open it, come back: now seen -> hidden too
  await visible.locator('a').click();
  await expect(p).toHaveURL(/item\/1000001/);
  await p.waitForTimeout(500);
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  await expect(p.locator('#grid > div:not([data-mps-hidden])')).toHaveCount(0);

  // detail page capture stored verified seller year + listed time
  const stats = await opts.evaluate(() => (globalThis as any).chrome.runtime.sendMessage({ t: 'stats' }));
  expect(stats.opened).toBe(1);
  expect(stats.sellersWithAge).toBe(1);
});

test('infinite scroll: appended cards get processed without duplicating strips', async () => {
  const p = await ctx.newPage();
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  await p.evaluate((html) => document.getElementById('grid')!.insertAdjacentHTML('beforeend', html), Array.from({ length: 200 }, (_, i) => card(2000001 + i, `Scroll ${i}`)).join(''));
  await expect.poll(() => p.locator('.mps-strip').count()).toBe(212);
});

test('feed hook: times from the page\'s own graphql response filter cards without opening any (synthetic payload)', async () => {
  const id = await extId();
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${id}/popup.html`);
  await opts.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { window: '1h', seenMode: 'all', hideStyle: 'hide', fuzzy: { enabled: false } } }));
  await opts.close();

  const now = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ data: { edges: [
    { node: { listing: { id: '1000001', marketplace_listing_title: 'a', creation_time: now - 600 } } },
    { node: { listing: { id: '1000002', marketplace_listing_title: 'b', creation_time: now - 5 * 86400 } } },
  ] } });
  const p = await ctx.newPage();
  await p.route('https://www.facebook.com/api/graphql/', (r) => r.fulfill({ contentType: 'application/json', body: 'for (;;);' + payload }));
  await p.route('https://www.facebook.com/marketplace/jakarta/', (r) => r.fulfill({ contentType: 'text/html', body: page1(4).replace('</body>', `<script>setTimeout(()=>fetch('/api/graphql/',{method:'POST',body:'x'}),300)</script></body>`) }));
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  // card 1000002 is 5 days old -> hidden; 1000001 (10 min) and unknown ones stay
  await expect.poll(() => p.locator('[data-mps-hidden="hide"]').count()).toBe(1);
  await expect(p.locator('#grid > div:not([data-mps-hidden])')).toHaveCount(3);
  await expect(p.locator('.mps-strip').first()).toContainText('new 0h');
  const probe = await p.evaluate(() => (window as any).__mpsProbe?.());
  // the console helper works in the page world and reports field names/counts only
  expect(probe).toMatchObject({ responses: 1, listingObjects: 2, listingsWithTime: 2 });
  expect(probe.listingKeys).toContain('creation_time');
  // ids in the feed data match the ids of the cards on screen, and the content script received them
  expect(probe.cards).toEqual({ onPage: 4, feedIds: 2, matched: 2 });
  await expect.poll(() => p.evaluate(() => (window as any).__mpsProbe?.().engine?.matchedCards)).toBe(2);
  expect(probe.engine).toMatchObject({ scanned: 4, uniqueCards: 4, timed: 2, fromFeed: 2, feedIds: 2, matchedFeedIds: 2 });
});

test('feed hook: initial server-rendered JSON data filters cards on first paint (no scroll, no fetch)', async () => {
  const id = await extId();
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${id}/popup.html`);
  await opts.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { window: '1h', seenMode: 'all', hideStyle: 'hide', fuzzy: { enabled: false } } }));
  await opts.close();

  const now = Math.floor(Date.now() / 1000);
  const data = { require: [['ScheduledServerJS', 'handle', null, [{ __bbox: { result: { data: { marketplace_listings: [
    { __typename: 'GroupCommerceProductItem', id: '5000001', marketplace_listing_title: 'fresh', creation_time: now - 600 },
    { __typename: 'GroupCommerceProductItem', id: '5000002', marketplace_listing_title: 'old', creation_time: now - 5 * 86400 },
  ] } } } }]]] };
  const html = `<!doctype html><html><body><div id="grid" style="display:grid;grid-template-columns:repeat(2,200px);gap:8px">${[5000001, 5000002, 5000003, 5000004].map((i) => card(i, `Item ${i}`)).join('')}</div><script type="application/json">${JSON.stringify(data)}</script></body></html>`;
  const p = await ctx.newPage();
  await p.route('https://www.facebook.com/marketplace/jakarta/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  await expect.poll(() => p.locator('[data-mps-hidden="hide"]').count()).toBe(1);
  await expect(p.locator('#grid > div:not([data-mps-hidden])')).toHaveCount(3);
  await expect(p.locator('.mps-strip').first()).toContainText('new 0h');
  const probe = await p.evaluate(() => (window as any).__mpsProbe?.());
  expect(probe.inlineScripts).toBe(1);
  expect(probe).toMatchObject({ responses: 0, listingObjects: 2, listingsWithTime: 2 });
  await expect.poll(() => p.evaluate(() => (window as any).__mpsProbe?.().engine?.matchedCards)).toBe(2);
  expect(probe.engine).toMatchObject({ timed: 2, fromFeed: 2, feedIds: 2 });
});

test('card-rendered "Ditawarkan ... yang lalu" hides old cards without any feed data', async () => {
  const id = await extId();
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${id}/popup.html`);
  await opts.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { window: '1h', seenMode: 'all', hideStyle: 'hide', fuzzy: { enabled: false } } }));
  await opts.close();

  const timedCard = (n: number, line: string) => `<div><a href="/marketplace/item/${n}/" style="display:block;height:120px"><div><span>Rp 1.000.000</span><span>Barang ${n}</span><span>${line}</span></div></a></div>`;
  const html = `<!doctype html><html><body><div id="grid" style="display:grid;grid-template-columns:repeat(2,200px);gap:8px">${timedCard(6000001, 'Ditawarkan seminggu yang lalu di Jakarta Selatan, DKI Jakarta')}${timedCard(6000002, 'Baru terdaftar')}${timedCard(6000003, 'Listed 20 minutes ago in Bandung')}</div></body></html>`;
  const p = await ctx.newPage();
  await p.route('https://www.facebook.com/marketplace/jakarta/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  await expect.poll(() => p.locator('[data-mps-hidden="hide"]').count()).toBe(1);
  await expect(p.locator('#grid > div:not([data-mps-hidden])')).toHaveCount(2);
  await expect(p.locator('.mps-strip').first()).toContainText('~7d');
  const probe = await p.evaluate(() => (window as any).__mpsProbe?.());
  expect(probe.engine).toMatchObject({ timed: 2, fromFeed: 0 });
});

test('feed hook: responses captured before the content script starts are replayed', async () => {
  const id = await extId();
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${id}/popup.html`);
  await opts.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { window: '1h', seenMode: 'all', hideStyle: 'hide', fuzzy: { enabled: false } } }));
  await opts.close();

  const now = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ data: { edges: [
    { node: { listing: { id: '1000005', marketplace_listing_title: 'a', creation_time: now - 600 } } },
    { node: { listing: { id: '1000006', marketplace_listing_title: 'b', creation_time: now - 5 * 86400 } } },
  ] } });
  const p = await ctx.newPage();
  await p.route('https://www.facebook.com/api/graphql/', (r) => r.fulfill({ contentType: 'application/json', body: 'for (;;);' + payload }));
  // the page fires the request while it is still parsing, i.e. before the document_idle content script exists
  await p.route('https://www.facebook.com/marketplace/jakarta/', (r) => r.fulfill({ contentType: 'text/html', body: page1(12).replace('</body>', `<script>fetch('/api/graphql/',{method:'POST',body:'x'})</script></body>`) }));
  await p.goto('https://www.facebook.com/marketplace/jakarta/');
  // 1000006 is 5 days old -> hidden by feed time; 1000005 (10 min) gets a badge; the rest stay unknown
  // (checked on those two cards because earlier tests may have stored a detail-page estimate for other cards)
  await expect.poll(() => p.locator('#grid > div:nth-child(6)[data-mps-hidden="hide"]').count()).toBe(1);
  await expect(p.locator('#grid > div:nth-child(5) .mps-strip')).toContainText('new 0h');
});

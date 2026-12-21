import { beforeEach, describe, expect, it } from 'vitest';
import { MpsDB, Repo } from '../src/background/db';
import { DEFAULT_SETTINGS } from '../src/core/types';

let t = 1_000_000;
let repo: Repo;
beforeEach(async () => { const db = new MpsDB('test-' + Math.random()); repo = new Repo(db, () => t); });
const c = (id: string, title = 'Poco X6') => ({ id, href: '', title, priceText: 'Rp 2.000.000' });

describe('Repo', () => {
  it('persists encounter, dedupes within a batch', async () => {
    await repo.encounter([c('1'), c('1'), c('2')]);
    expect((await repo.stats()).total).toBe(2);
    const r = await repo.getRecords(['1', '2', '3']);
    expect(r.listings.map((l) => l.id).sort()).toEqual(['1', '2']);
  });
  it('encounter never downgrades opened or manual marks', async () => {
    await repo.open(c('1'));
    await repo.encounter([c('1')]);
    expect((await repo.getRecords(['1'])).listings[0].state).toBe('opened');
    await repo.mark(c('1'), false);
    await repo.open(c('1'));
    expect((await repo.getRecords(['1'])).listings[0].state).toBe('marked_unseen');
  });
  it('keeps firstSeenAt on repeat visits and updates lastSeenAt', async () => {
    await repo.encounter([c('1')]); t += 1000; await repo.encounter([c('1')]);
    const l = (await repo.getRecords(['1'])).listings[0];
    expect(l.lastSeenAt - l.firstSeenAt).toBe(1000);
  });
  it('detail capture stores verified seller year and listed time only', async () => {
    await repo.encounter([c('1')]);
    await repo.saveDetail({ id: '1', sellerId: '99', joinYear: 2019, listedAtEst: t - 3600e3 });
    const r = await repo.getRecords(['1']);
    expect(r.sellers[0].joinYear).toBe(2019);
    expect(r.listings[0].listedAtSource).toBe('detail');
    await repo.saveDetail({ id: '1', sellerId: '99' }); // later parse without year must not erase it
    expect((await repo.getRecords(['1'])).sellers[0].joinYear).toBe(2019);
  });
  it('detail without a seller or year leaves no fabricated data', async () => {
    await repo.encounter([c('5')]);
    await repo.saveDetail({ id: '5' });
    const r = await repo.getRecords(['5']);
    expect(r.sellers).toEqual([]);
    expect(r.listings[0].listedAtEst).toBeUndefined();
  });
  it('prune honours retention but spares manual marks', async () => {
    await repo.encounter([c('1'), c('2')]); await repo.mark(c('2'), true);
    t += 200 * 86400e3;
    expect(await repo.prune(180)).toBe(1);
    expect((await repo.stats()).total).toBe(1);
  });
  it('reset clears', async () => { await repo.encounter([c('1')]); await repo.resetHistory(); expect((await repo.stats()).total).toBe(0); });
  it('export/import round trip merges newer wins and rejects garbage', async () => {
    await repo.encounter([c('1')]);
    await repo.saveSearch({ name: 'x', config: { query: 'a', newestMode: true, window: 'any', seenMode: 'unseen', sellerRule: { kind: 'none' }, unknownSellerPolicy: 'show', matchMode: 'combined', threshold: 0.65 } });
    const dump = JSON.parse(JSON.stringify(await repo.export(DEFAULT_SETTINGS)));
    const other = new Repo(new MpsDB('other-' + Math.random()), () => t);
    await other.import(dump);
    expect((await other.stats()).total).toBe(1);
    expect((await other.listSearches()).length).toBe(1);
    await expect(other.import({ nope: 1 })).rejects.toThrow();
  });
  it('saved search CRUD', async () => {
    const id = await repo.saveSearch({ name: 'a', config: {} as never });
    await repo.deleteSearch(id);
    expect(await repo.listSearches()).toEqual([]);
  });
});

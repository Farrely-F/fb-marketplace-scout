import Dexie, { type Table } from 'dexie';
import type { CardInfo, ListingRecord, SavedSearch, SellerRecord, Settings } from '../core/types';
import { fnv1a } from '../core/listingId';
import { normalizeText } from '../core/match/normalize';
import { transition } from '../core/seen';
import type { DetailInfo } from '../core/adapter';

export class MpsDB extends Dexie {
  listings!: Table<ListingRecord, string>;
  sellers!: Table<SellerRecord, string>;
  savedSearches!: Table<SavedSearch, number>;
  constructor(name = 'mps') {
    super(name);
    this.version(1).stores({
      listings: 'id, state, lastSeenAt, firstSeenAt, titleHash, sellerId',
      sellers: 'id, joinYear',
      savedSearches: '++id, name',
    });
  }
}

export function titleHash(title: string, price?: string): string {
  return fnv1a(normalizeText(title) + '|' + (price ?? ''));
}

export class Repo {
  constructor(readonly db: MpsDB, private now: () => number = Date.now) {}

  async getRecords(ids: string[]): Promise<{ listings: ListingRecord[]; sellers: SellerRecord[] }> {
    const listings = (await this.db.listings.bulkGet([...new Set(ids)])).filter((x): x is ListingRecord => !!x);
    const sellerIds = [...new Set(listings.map((l) => l.sellerId).filter((x): x is string => !!x))];
    const sellers = (await this.db.sellers.bulkGet(sellerIds)).filter((x): x is SellerRecord => !!x);
    return { listings, sellers };
  }

  /** Card was dwelled on (encountered). Never downgrades an existing state. */
  async encounter(cards: CardInfo[]): Promise<void> {
    const t = this.now();
    await this.db.transaction('rw', this.db.listings, async () => {
      const uniq = new Map(cards.map((c) => [c.id, c]));
      const existing = await this.db.listings.bulkGet([...uniq.keys()]);
      const puts: ListingRecord[] = [];
      [...uniq.values()].forEach((c, i) => {
        const e = existing[i];
        puts.push(e
          ? { ...e, lastSeenAt: t, state: transition(e.state, 'encounter') }
          : { id: c.id, title: c.title.slice(0, 120), priceText: c.priceText, thumb: c.thumb, titleHash: titleHash(c.title, c.priceText), state: 'encountered', firstSeenAt: t, lastSeenAt: t });
      });
      await this.db.listings.bulkPut(puts);
    });
  }

  private blank(card: CardInfo, t: number): ListingRecord {
    return { id: card.id, title: card.title.slice(0, 120), priceText: card.priceText, thumb: card.thumb, titleHash: titleHash(card.title, card.priceText), state: 'encountered', firstSeenAt: t, lastSeenAt: t };
  }

  // get+put inside one transaction so concurrent open/mark/saveDetail cannot erase each other's fields
  async open(card: CardInfo): Promise<void> {
    const t = this.now();
    await this.db.transaction('rw', this.db.listings, async () => {
      const base = (await this.db.listings.get(card.id)) ?? this.blank(card, t);
      await this.db.listings.put({ ...base, state: transition(base.state, 'open'), openedAt: base.openedAt ?? t, lastSeenAt: t });
    });
  }

  async mark(card: CardInfo, seen: boolean): Promise<void> {
    const t = this.now();
    await this.db.transaction('rw', this.db.listings, async () => {
      const base = (await this.db.listings.get(card.id)) ?? this.blank(card, t);
      await this.db.listings.put({ ...base, state: seen ? 'marked_seen' : 'marked_unseen', lastSeenAt: t });
    });
  }

  /** Detail-page facts. Only verified values are stored; a newly parsed time replaces an older one. */
  async saveDetail(d: DetailInfo): Promise<void> {
    const t = this.now();
    await this.db.transaction('rw', this.db.listings, this.db.sellers, async () => {
      const e = (await this.db.listings.get(d.id)) ?? { id: d.id, title: '', titleHash: '', state: 'opened' as const, firstSeenAt: t, lastSeenAt: t };
      const listedAtEst = d.listedAtEst ?? e.listedAtEst;
      await this.db.listings.put({
        ...e,
        sellerId: d.sellerId ?? e.sellerId,
        sellerJoinYear: d.joinYear ?? e.sellerJoinYear,
        listedAtEst,
        listedAtSource: listedAtEst !== undefined ? 'detail' : e.listedAtSource,
      });
      if (d.sellerId) {
        const s = await this.db.sellers.get(d.sellerId);
        await this.db.sellers.put({ id: d.sellerId, name: d.sellerName ?? s?.name, joinYear: d.joinYear ?? s?.joinYear, capturedAt: t });
      }
    });
  }

  async stats() {
    const [total, opened, marked, sellers, withAge] = await Promise.all([
      this.db.listings.count(),
      this.db.listings.where('state').equals('opened').count(),
      this.db.listings.where('state').anyOf('marked_seen', 'marked_unseen').count(),
      this.db.sellers.count(),
      this.db.sellers.filter((s) => s.joinYear !== undefined).count(),
    ]);
    return { total, opened, marked, sellers, sellersWithAge: withAge };
  }

  recent(limit = 50) {
    return this.db.listings.orderBy('lastSeenAt').reverse().limit(limit).toArray();
  }

  async resetHistory(): Promise<void> {
    await this.db.transaction('rw', this.db.listings, this.db.sellers, async () => {
      await this.db.listings.clear();
      await this.db.sellers.clear();
    });
  }

  async prune(retentionDays: number): Promise<number> {
    const cutoff = this.now() - retentionDays * 86400e3;
    const old = await this.db.listings.where('lastSeenAt').below(cutoff).filter((l) => l.state !== 'marked_seen' && l.state !== 'marked_unseen').primaryKeys();
    await this.db.listings.bulkDelete(old);
    return old.length;
  }

  saveSearch(s: Omit<SavedSearch, 'id' | 'createdAt'>) { return this.db.savedSearches.add({ ...s, createdAt: this.now() }); }
  listSearches() { return this.db.savedSearches.toArray(); }
  deleteSearch(id: number) { return this.db.savedSearches.delete(id); }

  async export(settings: Settings) {
    return { version: 1, exportedAt: this.now(), settings, listings: await this.db.listings.toArray(), sellers: await this.db.sellers.toArray(), savedSearches: await this.db.savedSearches.toArray() };
  }

  /** Merge by id; newer lastSeenAt wins. Validates shape, throws on garbage. */
  async import(data: unknown): Promise<{ listings: number }> {
    const d = data as { version?: number; listings?: ListingRecord[]; sellers?: SellerRecord[]; savedSearches?: SavedSearch[] };
    if (!d || d.version !== 1 || !Array.isArray(d.listings)) throw new Error('Invalid export file');
    const okL = d.listings.filter((l) => l && typeof l.id === 'string' && /^\d+$/.test(l.id) && typeof l.lastSeenAt === 'number');
    await this.db.transaction('rw', this.db.listings, this.db.sellers, this.db.savedSearches, async () => {
      const existing = await this.db.listings.bulkGet(okL.map((l) => l.id));
      await this.db.listings.bulkPut(okL.filter((l, i) => !existing[i] || existing[i]!.lastSeenAt < l.lastSeenAt));
      await this.db.sellers.bulkPut((d.sellers ?? []).filter((s) => s && typeof s.id === 'string'));
      for (const s of d.savedSearches ?? []) if (s?.name && s.config) await this.db.savedSearches.add({ name: s.name, config: s.config, createdAt: s.createdAt ?? this.now() });
    });
    return { listings: okL.length };
  }
}

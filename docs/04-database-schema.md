# Database schema (Dexie, background worker)

DB name `mps`, version 1.

```ts
listings: 'id, state, lastSeenAt, firstSeenAt, titleHash, sellerId'
// {
//  id: string                 // numeric Marketplace item id (PK)
//  title: string              // truncated 120 chars
//  priceText?: string
//  thumb?: string             // URL only, never image bytes
//  titleHash: string          // fnv1a(normalized title + price)
//  state: 'encountered'|'opened'|'marked_seen'|'marked_unseen'
//  firstSeenAt, lastSeenAt: number
//  openedAt?: number
//  listedAtEst?: number       // epoch ms, ONLY from detail-page parse
//  listedAtSource?: 'detail'  // provenance
//  sellerId?: string
// }
sellers: 'id, joinYear'
// { id, name?, joinYear?: number, capturedAt }   // joinYear only if verified on page
savedSearches: '++id, name'
// { id, name, config: DiscoveryConfig, createdAt }
```

Effective "seen" = `state ∈ {opened, marked_seen}` (or `encountered` if setting `encounteredCountsAsSeen`). `marked_unseen` forces unseen even after open.

`DiscoveryConfig`: `{query, category?, sort:'newest'|'default', window:'1h'|'6h'|'12h'|'24h'|'3d'|'7d'|'any', seenMode:'unseen'|'all'|'seen', sellerRule, matchMode, threshold}`.

Settings (`storage.local` key `settings`): theme, language, seenMode, newestMode, window, sellerRule `{kind:'none'|'beforeYear'|'atLeastYears', value, unknownPolicy}`, fuzzy `{enabled, mode, threshold, query, sortByRelevance}`, hideStyle `'dim'|'hide'`, encounteredCountsAsSeen, retentionDays (180).

Retention: on startup and daily alarm-free (on startup only, no `alarms` permission), delete listings with `lastSeenAt` older than retention, except `marked_*`.

Export: JSON `{version, listings, sellers, savedSearches, settings}`; import validates shape and merges by id with newer `lastSeenAt` winning.

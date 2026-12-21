# Architecture

```
 facebook.com/marketplace/*                     extension origin
┌────────────────────────────┐   messages   ┌──────────────────────────┐
│ content script             │ ───────────▶ │ background (SW)          │
│  adapter  → CardInfo       │ ◀─────────── │  Dexie (IndexedDB)       │
│  observer (mutation+IO)    │              │  repo: seen/seller/saved │
│  pipeline (filters+match)  │              │  settings (storage.sync) │
│  decorator (badges/dim)    │              └───────────▲──────────────┘
└─────────────▲──────────────┘                          │
              │ settings change events        popup / dashboard (React, Zustand)
```

## Why storage in the background
Content-script IndexedDB lives in facebook.com's origin (visible to page scripts, wiped with site data). Dexie runs in the background worker; content script talks via typed messages with batching (flush ≤ every 500 ms). Settings live in `storage.local` (small, observable by all contexts).

## Modules (`src/`)
- `core/types.ts` — shared types.
- `core/adapter.ts` — **only** place that knows Facebook DOM: `findCards(root)`, `parseCard(anchor)`, `parseDetail(document)`, `parseUrl(location)`. Pure functions on DOM nodes → unit-testable with jsdom fixtures.
- `core/listingId.ts` — `extractListingId(href)`.
- `core/seen.ts` — state machine: `encountered < opened < marked`.
- `core/timeparse.ts` — EN/ID relative time ("3 jam yang lalu", "listed 2 hours ago") → epoch estimate.
- `core/seller.ts` — "Joined Facebook in 2019"/"Bergabung dengan Facebook sejak 2019" → year; rule evaluator.
- `core/match/` — `normalize`, `levenshtein`, `jaroWinkler`, `tokens`, `lexicon`, `score`.
- `core/filters.ts` — pure pipeline: `(card, ctx, settings) → {visible, reasons[], score}`.
- `core/urlRewrite.ts` — builds native newest/time-window URL.
- `content/` — observer, decorator, message client.
- `background/` — db, handlers.
- `ui/` — popup, dashboard, shared store, i18n (`en`, `id`).

## Listing identification
Primary key: numeric id from `/marketplace/item/(\d+)`. Secondary (display only): `titleHash = fnv1a(normalize(title)+price+sellerId?)` to flag possible reposts. Duplicate cards with same id in the DOM are processed individually but share one record. Missing id (ads, "sponsored", non-item tiles) → card ignored.

## Pipeline
1. Observer finds new anchors (MutationObserver on `document.body`, debounced via rAF, processed in chunks of 50). SPA navigation: patched-free detection by polling `location.href` on mutations + `popstate`.
2. Adapter parses → `CardInfo{id,title,priceText,href}`.
3. Look up record cache (in-memory Map hydrated by batched `getMany`).
4. `evaluate()` → reasons: `seen`, `age`, `ageUnknown`, `time`, `match`. Decorator applies dim/hide and badge strip, marks element with `data-mps` to stay idempotent.
5. IntersectionObserver per card for encounter timer; click capture on anchors → `opened`.
6. On detail pages (`/marketplace/item/`), `parseDetail` extracts relative-listed-time and seller join year → stored. Never navigates or fetches.

## Age rule semantics
Only the join **year** Y is known, so age is calendar-year granularity. "Created before N": pass iff Y < N. "At least K years": pass iff `currentYear - Y >= K`. A seller who joined in Dec of Y may be younger than K by months; this is stated in the UI tooltip. Unknown join year is governed separately by `unknownPolicy: show | hide`.

## Matching
`normalize`: lowercase, strip diacritics/punct, collapse repeats ("poooco"→"poco"), expand lexicon abbreviations. Query → groups of tokens; each group is a set of equivalents (`hp ≡ hape ≡ handphone ≡ ponsel ≡ phone`). Classes: **generic** (device-type words, low weight 0.2), **brand** (xiaomi, weight 0.4), **model-family** (poco, redmi — weight 1). A listing's score = weighted coverage of query groups, each group's best token score from: exact 1.0, lexicon/semantic 0.9, Jaro-Winkler ≥0.88 / Levenshtein ≤1–2 by length → scaled ≤0.85. A required-group rule: the highest-weight query group must be matched ≥ threshold, so "Xiaomi Redmi" never satisfies "Poco". Modes: exact (only literal), fuzzy (no lexicon), semantic (lexicon only), combined.

## Permissions & storage
`permissions: ["storage"]`; content script `matches: ["*://*.facebook.com/*"]` (Facebook is an SPA, so a user can reach /marketplace without a page load); the script gates itself on `pathname.startsWith('/marketplace')` and is inert elsewhere. No `tabs`, `cookies`, `webRequest`, `alarms`, no remote hosts.

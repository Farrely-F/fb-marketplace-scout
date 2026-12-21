# Feed-data reader (listing times without opening listings)

**Status: verified live on a real Marketplace feed.** On first paint after a reload of the home feed with **Listed within = 1h**, the probe saw 139 server-rendered `<script type="application/json">` blocks parsed (`inlineScripts`), 24 listing objects of which 20 had `creation_time`; all 14 cards on screen matched a feed id and got a time immediately (`engine.timed` = 14, `fromFeed` = 14), with no scrolling and no fetch/XHR responses yet (`responses` = 0 for the initial batch). Old cards were hidden/dimmed on first paint. After scrolling (8 GraphQL responses), the probe saw 59 distinct listings, 55 with `creation_time`; all 22 cards on screen matched (`engine.timed` = 22, `fromFeed` = 22) and old cards (5d, 13d, 67d, 707d, ...) were excluded. In an earlier, longer scrolled session (24 GraphQL responses), 203 of 207 distinct listings carried `creation_time` and 197 of the 203 timed feed ids matched on-screen cards; with **7d** and **Excluded cards = Remove**, cards 7d+ (7d, 8d, 11d, 18d, 46d, 122d, 375d, 782d, ...) were hidden with reason `time`. The first probe's "half the objects had no time" was duplicates: the same listing appears several times, and copies without `creation_time` are counted as no-time objects. The seller object also exposes `join_time` (surfaced in `timeKeys`, not used as a listing time).

## What it does
A small script (`entrypoints/feed-hook.content.ts`) runs in the page's own JavaScript world at `document_start`. It reads listing times from two places, using the same JSON walker (`src/core/feed.ts`):

1. **Server-rendered data blocks.** The first feed batch is rendered into `<script type="application/json">` tags in the HTML, so it never passes through `fetch`/`XMLHttpRequest`. Each such script is parsed once (`DOMContentLoaded`, on `feed-ready`, or immediately if the document is already loaded). Parsed blocks are counted in the probe's `inlineScripts`.
2. **Later GraphQL responses.** It wraps `fetch` and `XMLHttpRequest`, and for URLs containing `graphql` it reads a **clone** of the response the page already received.

`src/core/feed.ts` looks for listing-like objects (numeric `id` plus a listing marker such as `marketplace_listing_title`) and an explicit time key (`creation_time`, `creation_timestamp`, ...) with a plausible unix time (not future, not older than ~6 years). Facts are sent with `window.postMessage` to the extension's content script, which uses them for the time window filter and the card badge.

As a fallback, `parseCard` in `src/core/adapter.ts` also reads a relative listed phrase rendered on the card itself (e.g. "Ditawarkan seminggu yang lalu di Jakarta Selatan, DKI Jakarta" / "Listed 20 minutes ago in Bandung", including `tahun`/`year`), from leaf text and `aria-label`. Time lines are excluded from the title candidates. Cards with no time anywhere stay unknown.

- No requests are made by the extension; nothing is sent off the page; no new permissions.
- Times are never read from seller/user-like objects (a seller's `creation_time` or `join_time` is account age, not listing age).
- The hook keeps every timed listing it has seen and replays them when the content script asks (`feed-ready`), so responses captured at page load, before the content script exists, are not lost.
- Precedence: exact feed time > time rendered on the card > estimate from a detail page you opened. Badge: `new 0h` / `3d` (no `~`) = feed data, `~2h` / `~7d` = estimate from card text or an opened listing. Hover the badge for the source.
- If no time is found, the card stays "unknown" exactly as before. Nothing is guessed.

## Test it (2 minutes)
1. `npm run build`, reload the extension in `chrome://extensions`.
2. Open DevTools console on a Marketplace tab and run `localStorage.mpsDebug = '1'`, then reload the page. A green panel appears at the bottom-left.
3. Reload the feed (no scrolling needed for the first screen). In the panel (or by running `__mpsProbe()` in the console) look at:
   - `inlineScripts`: how many server-rendered JSON blocks were parsed (0 = the page markup changed or the hook did not run at `document_start`).
   - `responses`: GraphQL responses captured so far (stays 0 for the first server-rendered batch).
   - `listingObjects`: how many listing-like objects were seen (0 = our listing detection does not match the real payload).
   - `listingsWithTime`: how many had a usable time (0 = the key is named differently or absent).
   - `uniqueListings` / `uniqueWithTime`: distinct ids vs distinct ids with a time. Close numbers mean duplicates explain the gap; a big gap means listings genuinely lack a time (see `noTimeTypenames`).
   - `cards`: `onPage` distinct card ids in the DOM, `feedIds` timed listings seen, `matched` how many card ids have a feed time. `matched: 0` with `feedIds > 0` means the ids do not match the cards.
   - `engine`: what the content script received and applied (`feedIds`, `matchedCards`, `fromFeed`, `timed`, `scanned`). `engine.feedIds: 0` while `cards.feedIds > 0` means the facts never reached the content script.
   - `timeKeys`: every time-like key seen (`*_time`, `*_at`, `*timestamp`), with `typenames` and a sample value. This is where the real name will show up.
   - `listingKeys` / `sellerKeys`: field names only (no values).
4. Set **Listed within** to 1h in the popup. Cards older than that should be dimmed or hidden without opening anything. Note: **Excluded cards = Dim** only fades them (with a `hidden: time` badge); choose **Remove** to make them disappear from the grid. The popup's "Time known: x/y" counts cards with a feed, card-text or detail-page time out of all cards on screen.
5. If `listingsWithTime` is 0 or `cards.matched` is 0, paste me the probe JSON (it has field names and counts, no titles, names or personal data) and I will correct the key list or the listing detection.

Turn the panel off with `localStorage.removeItem('mpsDebug')`.

## Risks
- Undocumented format: Facebook can change it at any time. The reader fails closed (time stays unknown).
- It reads data the page received but did not display. This goes beyond the original "rendered content only" brief; remove `entrypoints/feed-hook.content.ts` to turn it off entirely, the rest of the extension keeps working.
- Firefox: page-world content scripts need a recent Firefox; untested.

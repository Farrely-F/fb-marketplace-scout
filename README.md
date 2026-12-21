# Marketplace Scout

Browser extension (Chrome MV3, Firefox best-effort) that adds seen-tracking, newest-first discovery, seller join-year badges and Indonesian-aware fuzzy keyword filtering to Facebook Marketplace. Everything runs locally in your browser. No backend, no network calls of its own.

> **Status: MVP, verified live against Facebook Marketplace (feed time filtering, card-text parsing, detail-page seller/time).** Facebook's DOM is obfuscated and changes; see [limitations](#limitations) and `docs/02-feasibility.md` (claims tagged `[V]` still need a live check).

## Quick installation

### Option A: no git, no Node.js (recommended)
1. Download `marketplace-scout-<version>-chrome.zip` from the [latest release](https://github.com/Farrely-F/fb-marketplace-scout/releases/latest).
2. Unzip it into a folder you will keep (Chrome loads the extension from that folder, so don't delete it).
3. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the unzipped folder.
4. Open [facebook.com/marketplace](https://www.facebook.com/marketplace). The extension is active.

To update, download the newer zip, replace the folder contents and click the reload icon on the extension card.

### Option B: build from source
Requires [Node.js](https://nodejs.org) 18+. Either `git clone https://github.com/Farrely-F/fb-marketplace-scout.git` or use **Code → Download ZIP** on GitHub (no git needed), then:
```
cd fb-marketplace-scout
npm install
npm run build
npm run zip              # optional: produces .output/marketplace-scout-<version>-chrome.zip
```
Load `.output/chrome-mv3` as in step 3 above. Firefox and the verification checklist: see [Install](#install-development-build).

**Version:** 0.1.0 (see [releases](https://github.com/Farrely-F/fb-marketplace-scout/releases)).

## Features
| | What it does | Honest limits |
|---|---|---|
| Seen tracking | *Encountered* (≥50% visible 1 s), *opened* (clicked), *marked* (manual ✓/↺ on card). Modes: all / unseen only / seen only. Reset, export/import | A re-posted item gets a new id, so it counts as new |
| Newest | Applies Facebook's own `sortBy` / `daysSinceListed` URL params on search/category pages | Native windows are 24h/7d only. Home feed ignores sort. Finer windows (1h/6h/12h/3d) rely on listing times read from feed data, card text, or a detail page you opened |
| Seller age | Reads "Joined Facebook in YYYY" from a detail page you open; badge on cards | Year only; often absent → **Age unknown**. Never inferred, never fetched in background |
| Fuzzy search | Levenshtein + Jaro-Winkler + token coverage + ID/EN lexicon (hp/hape/handphone, poco/poko…), exact/fuzzy/semantic/combined, threshold, relevance order (experimental) | Filters only cards Facebook already rendered. "Expansion" chips open a normal search when *you* click |

Filtered cards are dimmed (or fully hidden, optional) with a "hidden: reason" chip that reveals them.

**Listing times without opening listings:** the extension reads `creation_time` from the feed data Facebook already sends to the page — both the server-rendered `<script type="application/json">` blocks on first load and later GraphQL responses — and also parses relative time text rendered on a card itself (e.g. "Ditawarkan seminggu yang lalu di ..." / "Listed 2 hours ago in ..."). So the time window works on the first screen right after a reload, without opening any listing. Live-verified on a real Marketplace feed: on first paint after reload, all 14 initial cards had a feed time and 14/14 matched, and old cards were excluded immediately (dimmed with the current "Dim" setting); after scrolling, 59 distinct listings were seen, 55 with `creation_time`, and all 22 on-screen cards matched a feed time (see [docs/FEED-DATA.md](docs/FEED-DATA.md) for the probe fields and numbers).

## Install (development build)
Full step-by-step guide with a verification checklist: [docs/INSTALL.md](docs/INSTALL.md). Short version:

```
npm install
npm run build            # Chrome → .output/chrome-mv3
npm run build:firefox    # Firefox (MV2 build) → .output/firefox-mv2
```
Chrome: `chrome://extensions` → Developer mode → *Load unpacked* → `.output/chrome-mv3`.
Firefox: `about:debugging` → *Load Temporary Add-on* → any file in `.output/firefox-mv2`.

## Develop & test
```
npm run dev              # WXT dev server with reload
npm run typecheck
npm test                 # Vitest: matching, filters, parsing, Dexie (fake-indexeddb), engine (jsdom), duplicates, 1000-card perf
npx playwright install chromium
npm run build && npm run test:e2e   # real Chromium + extension against a mocked facebook.com/marketplace
```
Layout: `src/core` pure logic (the only Facebook-specific code is `core/adapter.ts`), `src/background` Dexie repo, `src/content` DOM engine, `src/ui` popup/dashboard, `entrypoints/` WXT entries, `docs/` PRD, feasibility, architecture, schema, wireframes, roadmap.

## Privacy
- Permission: `storage` only. Content script runs on `facebook.com` but is inert outside `/marketplace`.
- Stored locally (IndexedDB in the extension origin): listing id, title (≤120 chars), price text, thumbnail **URL**, seen state and timestamps, seller id/name/join year (only when shown on a page you opened). No images, cookies, tokens, messages or profile data.
- No telemetry, no remote requests. Data leaves your machine only if you click *Export*.
- Retention: 180 days by default (manually marked listings are kept). *Reset history* deletes everything.

## Limitations
- Selectors rely on URL shape (`/marketplace/item/<id>`) and heuristics for price/title text; card text order is not assumed, but a Facebook redesign can break parsing. The dashboard-visible symptom is "0 cards recognised".
- Hiding assumes a card sits in a chain of single-child wrappers under a grid; verify on live DOM.
- Chronological order cannot be guaranteed by the extension; it only requests Facebook's own sort.
- Some listings show no relative time at all (e.g. "Ditawarkan di Bekasi Kota" or the "Baru terdaftar" pill, which carries no age); their time stays *unknown* and the time window cannot judge them (see the "Unknown listing time" setting).
- Seller age is a risk-reduction hint, not a trust signal.
- Language support for relative-time / "Joined" parsing: English and Indonesian only; otherwise values are *unknown*.
- Firefox build is untested beyond compiling.
- The abbreviation lexicon is small and hand-made (`src/core/match/lexicon.ts`); extend it for your categories.

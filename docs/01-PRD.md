# PRD — Marketplace Scout (working name)

Browser-side enhancement for Facebook Marketplace: seen-tracking, newest-first discovery, seller-age indicators, fuzzy Indonesian-aware keyword matching. Local-first, no backend.

## Users & problem
Second-hand hunters (Indonesia-heavy, mixed ID/EN listings) who are fed by Facebook's recommendation algorithm: they re-see the same listings, miss fresh ones, and can't cheaply screen sellers or misspelled titles.

## Decisions (settled)
| # | Decision |
|---|---|
| Q1 | Chrome MV3 primary, Firefox best-effort; WXT + React + Tailwind + Dexie + Zustand; Vitest + Playwright |
| Q2 | Seller join year captured **passively** from detail pages the user opens; never fetched in background. Unknown shown by default; "hide unknown" toggle |
| Q3 | Newest-first/time filter via Facebook's own URL params (`sortBy=creation_time_descend`, `daysSinceListed`). Finer windows (1h/6h/12h/3d) only for listings whose detail page was opened. No fabricated dates |
| Q4 | Seen states: *encountered* (≥50% visible ≥1s), *opened* (clicked), *marked* (manual override). "Unseen only" hides opened/marked-seen; encountered dims, optionally counts |
| Q5 | Fuzzy/semantic on rendered cards only; hand-built ID/EN lexicon + Levenshtein/Jaro-Winkler/token; no ML. Expansion = click-to-search chips, never automatic searches |
| Q6 | Filtered cards dimmed/collapsed with "why hidden" badge by default; optional full-hide; per-filter hidden counts |
| Q7 | 180-day retention (configurable), minimal data, JSON export/import, reset. Permissions: `storage` + host `*://*.facebook.com/marketplace/*` |
| Q8 | Docs first; one DOM adapter + fixtures; live-DOM claims flagged unverified |
| Q9 | UI in EN + ID, theme follows system; IDs parsed from `href`, never from localized text |

## Features & acceptance criteria
**A. Seen tracking** — Every card with `/marketplace/item/<id>` is recorded. Modes: All / Unseen only / Seen only. Manual mark seen/unseen per card. Reset history. Persist across sessions. Duplicates (same id, different card) share one record; same item re-posted under new id is *not* merged (listed as limitation; optional title-hash "possible repost" badge).
**B. Newest** — "Newest" button rewrites URL with native sort/filter. Cards show "listed ~Xh ago" only when captured from a detail page, labelled as captured. Saved discovery configs (query, category, sort, window, seen mode, seller rule).
**C. Seller age** — Badge `Joined 2019` (verified) or `Age unknown`. Rules: created before YEAR; at least N years (year granularity: a seller joined in year Y is treated as age ≥ currentYear−Y−1 conservatively... see Architecture §Age). Hide non-matching; unknown policy separate.
**D. Fuzzy search** — Modes exact/fuzzy/semantic/combined; per-card score 0–1; configurable threshold; sort-by-relevance toggle; expansion chips. Poco must not match generic Xiaomi.

## Non-goals
Background scraping, auto-searching, sending data anywhere, inferring account age, bypassing anything, ML embeddings, mobile.

## UX
Popup: four toggles, active-filter summary, hidden count per filter. Dashboard (options page): stats, recently seen, saved searches, filters, lexicon settings, export/import. Cards keep Facebook's look; only a small badge strip and dimming added.

## Success
No layout breakage on infinite scroll; <16 ms per processed mutation batch of 50 cards; zero network calls initiated by extension; features that lack data say "unavailable".

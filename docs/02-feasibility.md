# Technical feasibility

**Verification status.** I have no logged-in Facebook session in this environment. Each claim is tagged:
- **[K]** known/widely documented behaviour
- **[V]** must be verified against the live site before relying on it (fixtures encode the assumption; replace them with real captures)

## Observations
- Marketplace is a React SPA; navigation uses `history.pushState`, feed is infinitely scrolled, DOM is virtualised-ish and class names are obfuscated/rotating **[K]**. → No class selectors; anchor on `a[href*="/marketplace/item/"]` **[K]**.
- Item URL form `/marketplace/item/<numeric id>/…` is stable for years **[K]**; localisation-independent.
- Card text contains price, title, location in a locale-dependent order, spread across `span`s **[K]**. Parsing must be heuristic and tolerant: price = text with currency token/digits ("Rp", "IDR", "$"), title = longest remaining line.
- Native search URL params `sortBy=creation_time_descend`, `daysSinceListed=1|7|30`, `query=` **[V]** (observed in the wild; may change).
- Listing cards do **not** carry publication time **[V]**. Detail page shows relative "Listed X ago" in localised text **[V]**.
- Seller section on detail page often has "Joined Facebook in YYYY" **[V]**; absent for many sellers/regions/locales.
- Facebook rate-limits and flags automated requests **[K]** → extension issues none.

## Feasibility matrix
| Feature | Verdict | Data source | Limits / alternative |
|---|---|---|---|
| Listing detection & ID | **Feasible** | `href` regex on anchors | Relies on URL shape [V]. Adapter isolated |
| Seen tracking | **Feasible** | IntersectionObserver + click + manual | Re-posts get new ids |
| Newest-first | **Partial** | Facebook's own sort via URL | Not a real chronological guarantee for all feeds (home feed ignores sort [V]); UI states which mode is active |
| Time windows 24h/7d | **Partial** | native `daysSinceListed` | Only native values |
| Time windows 1h/6h/12h/3d | **Partial** | relative time captured on detail open | Only opened listings; others show "unknown", not hidden by default |
| Highlight recent | **Partial** | captured timestamps | same |
| Seller age | **Partial** | detail page "Joined" text | Year-only; unknown common. No inference, no fetching |
| Fuzzy / semantic | **Feasible** | card title text | Only filters what FB returned; chips for expansion |
| Popup/dashboard | **Feasible** | extension storage/Dexie | — |

## Risks
1. DOM drift → one `adapter/` module + fixtures + health indicator ("0 cards parsed" warning).
2. Facebook ToS: extension only reads/decorates content already displayed to the user. No requests, no automation of clicks.
3. Performance: batch mutations with `requestIdleCallback`/rAF, WeakMap per element, cap observers.
4. Locale: relative-time and "Joined" parsing supports EN + ID only; other locales → unknown.
5. Firefox: `browser`/`chrome` via WXT polyfill; IndexedDB in content script is per-origin (facebook.com), so storage is routed through the background service worker/extension origin instead (see architecture).

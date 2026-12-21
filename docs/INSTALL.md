# Installation

Marketplace Scout is not on any extension store. You build it from source and load it as an unpacked ("developer") extension.

## Requirements
- Node.js 20 or newer (tested on 22) and npm
- Chrome, Edge or another Chromium browser (primary target), or Firefox (best-effort)

## 1. Build
From the project folder:

```
npm install
npm run build            # Chrome/Edge/Chromium  -> .output/chrome-mv3
npm run build:firefox    # Firefox (MV2 build)   -> .output/firefox-mv2
```

`npm install` also runs `wxt prepare`, which generates the typed config. If the build says a module is missing, run `npm install` again.

## 2. Load in Chrome / Edge
1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder `.output/chrome-mv3`.
4. Optional: pin the extension from the puzzle-piece menu so the popup is one click away.

After you rebuild, click the reload icon on the extension card. Open Marketplace tabs need a refresh.

## 3. Load in Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**
3. Select any file inside `.output/firefox-mv2` (for example `manifest.json`).

Temporary add-ons are removed when Firefox closes, so repeat this after each restart. The Firefox build has only been checked to compile, not tested in Firefox.

## 4. Check it works
1. Open `https://www.facebook.com/marketplace/` and sign in as usual.
2. Scroll the feed. Each listing card should get a small dark strip at its bottom-left with a **✓** button.
3. Click the toolbar icon. Switch on **Unseen only**, open a listing, then go back. The listing should now be dimmed with a "hidden: seen" chip.
4. Open the dashboard from the popup to see stats, recent listings and data tools.

If cards show no strip, open DevTools on the Marketplace tab and check for errors from the content script. It may mean Facebook changed its page layout; see "Limitations" in the README. Parsing is isolated in `src/core/adapter.ts`.

## Development mode (optional)
```
npm run dev              # Chrome, with live reload
npm run dev:firefox
```
WXT opens a browser profile with the extension loaded. Sign in to Facebook in that profile.

## Updating and removing
- Update: pull or edit the source, run `npm run build`, then reload the extension on the extensions page.
- Your history lives in the extension's own storage and survives reloads. Use **Export JSON** in the dashboard first if you want a backup.
- Remove: click **Remove** on the extensions page. This deletes the stored history. To clear it without removing the extension, use **Reset history** in the dashboard.

## Permissions you will see
Chrome will say the extension can read and change data on `facebook.com`. That is the content script that decorates Marketplace pages. It does nothing outside `/marketplace`, and the only API permission is `storage`. See the Privacy section of the README for what is kept.

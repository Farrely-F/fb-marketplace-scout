import { extractFeedFacts, newProbe, parseGraphqlText, type EngineStats } from '../src/core/feed';
import { extractListingId } from '../src/core/listingId';

/**
 * Runs in the PAGE's world at document_start so it can see the page's own fetch/XHR responses.
 * Passive: it only reads a clone of responses the page already requested. It sends nothing anywhere
 * except a window.postMessage to the extension's content script on the same page.
 */
export default defineContentScript({
  matches: ['*://*.facebook.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const w = window as unknown as Record<string, any>;
    if (w.__mpsHooked) return;
    w.__mpsHooked = true;
    const probe = newProbe();
    w.__mpsProbe = () => JSON.parse(JSON.stringify(probe));
    const debug = () => { try { return localStorage.getItem('mpsDebug') === '1'; } catch { return false; } };
    /** every timed listing seen so far, so facts captured before the content script was ready can be replayed */
    const all = new Map<string, number>();
    const postAll = () => {
      if (all.size) window.postMessage({ __mps: 'feed', facts: [...all].map(([id, at]) => ({ id, at })) }, window.location.origin);
    };
    /**
     * The first feed batch is server-rendered into <script type="application/json"> blocks, so it never
     * passes through fetch/XHR. Parse those blocks once (passive, same JSON walker as GraphQL responses).
     */
    const scannedScripts = new WeakSet<HTMLScriptElement>();
    const scanInline = () => {
      let found = false;
      for (const s of document.scripts) {
        if (scannedScripts.has(s) || s.src) continue;
        if ((s.getAttribute('type') || '').toLowerCase() !== 'application/json') continue;
        scannedScripts.add(s);
        const text = s.textContent || '';
        if (!text || text.length > 8_000_000) continue;
        try {
          probe.inlineScripts++;
          let docs: unknown[];
          try { docs = [JSON.parse(text)]; } catch { docs = parseGraphqlText(text); }
          const facts = docs.flatMap((doc) => extractFeedFacts(doc, probe));
          for (const f of facts) all.set(f.id, f.at);
          if (facts.length) found = true;
        } catch { /* never break the page */ }
      }
      if (found) postAll();
      render();
    };
    document.addEventListener('DOMContentLoaded', scanInline);
    window.addEventListener('message', (e) => {
      if (e.source !== window || !e.data || typeof e.data !== 'object') return;
      if (e.data.__mps === 'feed-ready') { scanInline(); postAll(); return; }
      if (e.data.__mps === 'engine-stats') {
        const s = e.data.stats;
        if (s && typeof s === 'object') {
          const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
          const stats: EngineStats = { scanned: num(s.scanned), uniqueCards: num(s.uniqueCards), timed: num(s.timed), fromFeed: num(s.fromFeed), feedIds: num(s.feedIds), matchedCards: num(s.matchedCards), matchedFeedIds: num(s.matchedFeedIds) };
          probe.engine = stats;
          render();
        }
      }
    });

    let panel: HTMLElement | null = null;
    const render = () => {
      // keep the card-matching counts current even when the debug panel is off (cheap: one selector query)
      const cardIds = new Set<string>();
      for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href*="/marketplace/"][href*="/item/"]')) {
        const id = extractListingId(a.getAttribute('href'));
        if (id) cardIds.add(id);
      }
      let matched = 0;
      for (const id of cardIds) if (all.has(id)) matched++;
      probe.cards = { onPage: cardIds.size, feedIds: all.size, matched };
      if (!debug()) return;
      if (!panel) {
        panel = document.createElement('pre');
        panel.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;max-width:520px;max-height:40vh;overflow:auto;margin:0;padding:6px;background:#111;color:#9f9;font:11px/1.3 monospace;white-space:pre-wrap;opacity:.92';
        (document.body ?? document.documentElement).appendChild(panel);
      }
      panel.textContent = 'Marketplace Scout feed probe (localStorage.mpsDebug)\n' + JSON.stringify(probe, null, 1);
    };

    const handle = (url: string, text: string) => {
      if (text.length > 8_000_000) return;
      try {
        probe.responses++;
        const facts = parseGraphqlText(text).flatMap((doc) => extractFeedFacts(doc, probe));
        for (const f of facts) all.set(f.id, f.at);
        if (facts.length) window.postMessage({ __mps: 'feed', facts: facts.map((f) => ({ id: f.id, at: f.at })) }, window.location.origin);
        render();
      } catch { /* never break the page */ }
      void url;
    };
    const wanted = (url: string) => /graphql/i.test(url);

    const origFetch = window.fetch;
    window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      const p = origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : String(args[0]);
        if (wanted(url)) p.then((r) => r.clone().text().then((t) => handle(url, t)).catch(() => {})).catch(() => {});
      } catch { /* ignore */ }
      return p;
    } as typeof fetch;

    const XO = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
      try {
        const u = String(url);
        if (wanted(u)) this.addEventListener('load', () => { try { if (typeof this.responseText === 'string') handle(u, this.responseText); } catch { /* ignore */ } });
      } catch { /* ignore */ }
      return (XO as any).call(this, method, url, ...rest);
    } as typeof XMLHttpRequest.prototype.open;

    if (document.readyState !== 'loading') scanInline();
  },
});

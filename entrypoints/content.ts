import { browser } from 'wxt/browser';
import { Engine } from '../src/content/engine';
import { loadSettings, onSettingsChanged } from '../src/settings';
import { applyNativeDiscovery } from '../src/core/urlRewrite';
import type { Msg } from '../src/messages';

export default defineContentScript({
  matches: ['*://*.facebook.com/*'],
  runAt: 'document_idle',
  async main() {
    const send = async <T,>(m: Msg) => {
      const r = await browser.runtime.sendMessage(m);
      if (r && typeof r === 'object' && 'error' in r) throw new Error(String((r as { error: unknown }).error));
      return r as T;
    };
    const settings = await loadSettings();
    const engine = new Engine(document, send, settings);
    engine.updateSettings(settings);
    engine.start();

    let current = settings;
    const maybeRewrite = () => {
      const { pathname, href } = location;
      if (!current.enabled || !(current.newestMode || current.window !== 'any')) return;
      if (!/^\/marketplace\/[^/]*\/?(search|category)|\/marketplace\/category|\/marketplace\/search/.test(pathname)) return;
      const next = applyNativeDiscovery(href, { newest: current.newestMode, window: current.window });
      if (next !== href) location.replace(next);
    };
    onSettingsChanged((s) => { current = s; engine.updateSettings(s); maybeRewrite(); });
    maybeRewrite();

    browser.runtime.onMessage.addListener((msg: { t?: string }, _s, reply) => {
      if (msg?.t === 'counts') { reply(engine.counts()); return true; }
      if (msg?.t === 'applyNative') { maybeRewrite(); reply(true); return true; }
      return false;
    });
  },
});

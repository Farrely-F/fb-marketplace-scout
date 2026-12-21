import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, type Settings } from './core/types';

const KEY = 'settings';

export function mergeSettings(raw: Partial<Settings> | undefined): Settings {
  return { ...DEFAULT_SETTINGS, ...raw, fuzzy: { ...DEFAULT_SETTINGS.fuzzy, ...raw?.fuzzy } };
}

export async function loadSettings(): Promise<Settings> {
  const r = await browser.storage.local.get(KEY);
  return mergeSettings(r[KEY] as Partial<Settings> | undefined);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = mergeSettings({ ...(await loadSettings()), ...patch });
  await browser.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const h = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes[KEY]) cb(mergeSettings(changes[KEY].newValue as Partial<Settings>));
  };
  browser.storage.onChanged.addListener(h);
  return () => browser.storage.onChanged.removeListener(h);
}

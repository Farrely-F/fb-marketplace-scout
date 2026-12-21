import { create } from 'zustand';
import { DEFAULT_SETTINGS, type Settings } from '../core/types';
import { loadSettings, onSettingsChanged, saveSettings } from '../settings';

interface S { settings: Settings; ready: boolean; init(): Promise<void>; patch(p: Partial<Settings>): Promise<void> }

export const useSettings = create<S>((set) => ({
  settings: DEFAULT_SETTINGS,
  ready: false,
  async init() {
    set({ settings: await loadSettings(), ready: true });
    onSettingsChanged((settings) => set({ settings }));
  },
  async patch(p) { set({ settings: await saveSettings(p) }); },
}));

export function applyTheme(t: Settings['theme']) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

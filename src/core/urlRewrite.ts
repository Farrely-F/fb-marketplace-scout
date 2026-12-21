import type { TimeWindow } from './types';

/** Facebook's native "date listed" filter only has these values (unverified, see docs). */
export const NATIVE_DAYS: Partial<Record<TimeWindow, number>> = { '24h': 1, '7d': 7 };

export function applyNativeDiscovery(url: string, opts: { newest: boolean; window: TimeWindow }): string {
  const u = new URL(url);
  if (opts.newest) u.searchParams.set('sortBy', 'creation_time_descend');
  else u.searchParams.delete('sortBy');
  const days = NATIVE_DAYS[opts.window];
  if (days) u.searchParams.set('daysSinceListed', String(days));
  else u.searchParams.delete('daysSinceListed');
  return u.toString();
}

export function isNativeWindow(w: TimeWindow): boolean {
  return w === 'any' || w in NATIVE_DAYS;
}

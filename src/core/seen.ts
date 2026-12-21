import type { ListingRecord, SeenState, Settings } from './types';

const RANK: Record<SeenState, number> = { encountered: 0, opened: 1, marked_unseen: 2, marked_seen: 2 };

/** Next state when an automatic event occurs. Manual marks are never overridden by automatic events. */
export function transition(current: SeenState | undefined, event: 'encounter' | 'open'): SeenState {
  if (current === 'marked_seen' || current === 'marked_unseen') return current;
  if (event === 'open') return 'opened';
  return current ?? 'encountered';
}

export function isSeen(rec: Pick<ListingRecord, 'state'> | undefined, s: Pick<Settings, 'encounteredCountsAsSeen'>): boolean {
  if (!rec) return false;
  switch (rec.state) {
    case 'opened':
    case 'marked_seen':
      return true;
    case 'encountered':
      return s.encounteredCountsAsSeen;
    default:
      return false;
  }
}

export { RANK };

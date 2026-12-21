import type { CardInfo, ListingRecord, SavedSearch, SellerRecord, Settings } from './core/types';
import type { DetailInfo } from './core/adapter';

export type Msg =
  | { t: 'records'; ids: string[] }
  | { t: 'encounter'; cards: CardInfo[] }
  | { t: 'open'; card: CardInfo }
  | { t: 'mark'; card: CardInfo; seen: boolean }
  | { t: 'detail'; info: DetailInfo }
  | { t: 'stats' }
  | { t: 'recent'; limit?: number }
  | { t: 'reset' }
  | { t: 'export' }
  | { t: 'import'; data: unknown }
  | { t: 'searches' }
  | { t: 'saveSearch'; name: string; config: SavedSearch['config'] }
  | { t: 'deleteSearch'; id: number };

export interface RecordsReply { listings: ListingRecord[]; sellers: SellerRecord[] }
export type { Settings };

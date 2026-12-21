export type SeenState = 'encountered' | 'opened' | 'marked_seen' | 'marked_unseen';
export type SeenMode = 'all' | 'unseen' | 'seen';
export type MatchMode = 'exact' | 'fuzzy' | 'semantic' | 'combined';
export type TimeWindow = 'any' | '1h' | '6h' | '12h' | '24h' | '3d' | '7d';

export interface CardInfo {
  id: string;
  href: string;
  title: string;
  priceText?: string;
  thumb?: string;
  /** relative listed time parsed from text rendered on the card itself (estimate) */
  listedAtEst?: number;
  listedPhrase?: string;
}

export interface ListingRecord {
  id: string;
  title: string;
  priceText?: string;
  thumb?: string;
  titleHash: string;
  state: SeenState;
  firstSeenAt: number;
  lastSeenAt: number;
  openedAt?: number;
  listedAtEst?: number;
  listedAtSource?: 'detail' | 'feed';
  sellerId?: string;
  sellerJoinYear?: number;
}

export interface SellerRecord {
  id: string;
  name?: string;
  joinYear?: number;
  capturedAt: number;
}

export type SellerRule =
  | { kind: 'none' }
  | { kind: 'beforeYear'; value: number }
  | { kind: 'atLeastYears'; value: number };

export interface Settings {
  enabled: boolean;
  theme: 'system' | 'light' | 'dark';
  language: 'en' | 'id';
  seenMode: SeenMode;
  encounteredCountsAsSeen: boolean;
  newestMode: boolean;
  window: TimeWindow;
  unknownTimePolicy: 'show' | 'hide';
  sellerRule: SellerRule;
  unknownSellerPolicy: 'show' | 'hide';
  fuzzy: { enabled: boolean; query: string; mode: MatchMode; threshold: number; sortByRelevance: boolean };
  hideStyle: 'dim' | 'hide';
  retentionDays: number;
}

export interface DiscoveryConfig {
  query: string;
  newestMode: boolean;
  window: TimeWindow;
  seenMode: SeenMode;
  sellerRule: SellerRule;
  unknownSellerPolicy: 'show' | 'hide';
  matchMode: MatchMode;
  threshold: number;
}

export interface SavedSearch {
  id?: number;
  name: string;
  config: DiscoveryConfig;
  createdAt: number;
}

export type FilterReason = 'seen' | 'sellerAge' | 'sellerUnknown' | 'time' | 'timeUnknown' | 'match';

export interface Verdict {
  visible: boolean;
  reasons: FilterReason[];
  score?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  theme: 'system',
  language: 'en',
  seenMode: 'all',
  encounteredCountsAsSeen: false,
  newestMode: false,
  window: 'any',
  unknownTimePolicy: 'show',
  sellerRule: { kind: 'none' },
  unknownSellerPolicy: 'show',
  fuzzy: { enabled: false, query: '', mode: 'combined', threshold: 0.65, sortByRelevance: false },
  hideStyle: 'dim',
  retentionDays: 180,
};

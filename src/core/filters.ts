import type { CardInfo, FilterReason, ListingRecord, SellerRecord, Settings, Verdict } from './types';
import { isSeen } from './seen';
import { evaluateAge } from './seller';
import { WINDOW_MS } from './timeparse';
import { compileQuery, scoreTitle, type QueryPlan } from './match/score';

export interface EvalContext {
  record?: ListingRecord;
  /** time from the page's own feed data (exact); preferred over the detail-page estimate */
  listedAtEst?: number;
  seller?: SellerRecord;
  now: number;
  plan?: QueryPlan;
}

/** Pure: decides visibility and the reasons a card is hidden. Never fabricates missing data. */
export function evaluate(card: CardInfo, ctx: EvalContext, s: Settings): Verdict {
  const reasons: FilterReason[] = [];
  let score: number | undefined;

  const seen = isSeen(ctx.record, s);
  if ((s.seenMode === 'unseen' && seen) || (s.seenMode === 'seen' && !seen)) reasons.push('seen');

  if (s.sellerRule.kind !== 'none') {
    const v = evaluateAge(ctx.seller?.joinYear, s.sellerRule);
    if (v === 'fail') reasons.push('sellerAge');
    if (v === 'unknown' && s.unknownSellerPolicy === 'hide') reasons.push('sellerUnknown');
  }

  if (s.window !== 'any') {
    const at = ctx.listedAtEst ?? ctx.record?.listedAtEst;
    if (at === undefined) { if (s.unknownTimePolicy === 'hide') reasons.push('timeUnknown'); }
    else if (ctx.now - at > WINDOW_MS[s.window]) reasons.push('time');
  }

  if (s.fuzzy.enabled && s.fuzzy.query.trim()) {
    const plan = ctx.plan ?? compileQuery(s.fuzzy.query, s.fuzzy.mode);
    score = scoreTitle(plan, card.title);
    if (score < s.fuzzy.threshold) reasons.push('match');
  }

  return { visible: reasons.length === 0, reasons, score };
}

export function tally(verdicts: Verdict[]): Record<FilterReason, number> {
  const t: Record<FilterReason, number> = { seen: 0, sellerAge: 0, sellerUnknown: 0, time: 0, timeUnknown: 0, match: 0 };
  for (const v of verdicts) for (const r of v.reasons) t[r]++;
  return t;
}

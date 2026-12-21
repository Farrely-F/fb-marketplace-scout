import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { useSettings, applyTheme } from './store';
import { STR } from './i18n';
import type { FilterReason, MatchMode, TimeWindow } from '../core/types';

type Counts = Record<FilterReason, number> & { scanned: number; timed: number; fromFeed: number };

const Row = ({ label, children, sub }: { label: string; children: React.ReactNode; sub?: string }) => (
  <div className="py-2 border-b border-zinc-200 dark:border-zinc-800">
    <div className="flex items-center justify-between gap-2"><span className="text-sm">{label}</span>{children}</div>
    {sub && <div className="text-[11px] text-zinc-500 mt-1">{sub}</div>}
  </div>
);
const Toggle = ({ on, set }: { on: boolean; set: (v: boolean) => void }) => (
  <button onClick={() => set(!on)} aria-pressed={on} className={`w-9 h-5 rounded-full transition ${on ? 'bg-indigo-500' : 'bg-zinc-300 dark:bg-zinc-700'}`}>
    <span className={`block w-4 h-4 bg-white rounded-full transition-transform mx-0.5 ${on ? 'translate-x-4' : ''}`} />
  </button>
);
const sel = 'text-xs rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-1';

export function Popup() {
  const { settings: s, ready, init, patch } = useSettings();
  const [counts, setCounts] = useState<Counts | null>(null);
  useEffect(() => { void init(); }, [init]);
  useEffect(() => { applyTheme(s.theme); }, [s.theme]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        const c = tab?.id !== undefined ? await browser.tabs.sendMessage(tab.id, { t: 'counts' }) : null;
        if (alive) setCounts(c ?? null);
      } catch { if (alive) setCounts(null); }
    };
    void load();
    const i = setInterval(() => { void load(); }, 1000);
    return () => { alive = false; clearInterval(i); };
  }, [s]);
  if (!ready) return null;
  const t = STR[s.language];
  const rule = s.sellerRule;
  const ruleVal = rule.kind === 'none' ? 'none' : `${rule.kind}:${rule.value}`;
  const active = [s.seenMode === 'unseen' && t.unseen, s.newestMode && t.newest, rule.kind !== 'none' && t.seller, s.fuzzy.enabled && t.fuzzy].filter(Boolean).join(' · ') || t.none;
  const n = (k: FilterReason) => (counts ? counts[k] : '–');

  return (
    <div className="w-[340px] p-3 text-zinc-900 dark:text-zinc-100 bg-white dark:bg-zinc-900 text-sm">
      <div className="flex justify-between items-center pb-2">
        <b>Marketplace Scout</b>
        <div className="flex gap-1">
          <select className={sel} value={s.language} onChange={(e) => patch({ language: e.target.value as 'en' | 'id' })}><option value="en">EN</option><option value="id">ID</option></select>
          <select className={sel} value={s.theme} onChange={(e) => patch({ theme: e.target.value as typeof s.theme })}><option value="system">◐</option><option value="light">☀</option><option value="dark">☾</option></select>
        </div>
      </div>
      <Row label={t.hideStyle}>
        <select className={sel} value={s.hideStyle} onChange={(e) => patch({ hideStyle: e.target.value as 'dim' | 'hide' })}><option value="dim">{t.dim}</option><option value="hide">{t.remove}</option></select>
      </Row>
      <Row label={t.unseen} sub={`${t.hidden}: ${n('seen')}`}><Toggle on={s.seenMode === 'unseen'} set={(v) => patch({ seenMode: v ? 'unseen' : 'all' })} /></Row>
      <Row label={t.newest} sub={s.newestMode || s.window !== 'any' ? t.partial : undefined}><Toggle on={s.newestMode} set={(v) => patch({ newestMode: v })} /></Row>
      <Row label={t.window} sub={s.window !== 'any' ? `${t.timeKnown}: ${counts ? `${counts.timed}/${counts.scanned}` : '–'} · ${t.hidden}: ${n('time')} + ${n('timeUnknown')}` : undefined}>
        <select className={sel} value={s.window} onChange={(e) => patch({ window: e.target.value as TimeWindow })}>
          {['any', '1h', '6h', '12h', '24h', '3d', '7d'].map((w) => <option key={w} value={w}>{w === 'any' ? t.any : w}</option>)}
        </select>
      </Row>
      {s.window !== 'any' && (
        <Row label={t.timeUnk}>
          <select className={sel} value={s.unknownTimePolicy} onChange={(e) => patch({ unknownTimePolicy: e.target.value as 'show' | 'hide' })}><option value="show">{t.show}</option><option value="hide">{t.hide}</option></select>
        </Row>
      )}
      <Row label={t.seller} sub={`${t.hidden}: ${n('sellerAge')} + ${n('sellerUnknown')}`}>
        <select className={sel} value={ruleVal} onChange={(e) => {
          const [k, v] = e.target.value.split(':');
          patch({ sellerRule: k === 'none' ? { kind: 'none' } : { kind: k as 'beforeYear' | 'atLeastYears', value: Number(v) } });
        }}>
          <option value="none">{t.none}</option>
          {[2022, 2023, 2024].map((y) => <option key={y} value={`beforeYear:${y}`}>&lt; {y}</option>)}
          {[1, 2, 3, 5].map((y) => <option key={y} value={`atLeastYears:${y}`}>≥ {y}y</option>)}
        </select>
      </Row>
      <Row label={t.unknown}>
        <select className={sel} value={s.unknownSellerPolicy} onChange={(e) => patch({ unknownSellerPolicy: e.target.value as 'show' | 'hide' })}><option value="show">{t.show}</option><option value="hide">{t.hide}</option></select>
      </Row>
      <Row label={t.fuzzy} sub={`${t.hidden}: ${n('match')}`}><Toggle on={s.fuzzy.enabled} set={(v) => patch({ fuzzy: { ...s.fuzzy, enabled: v } })} /></Row>
      {s.fuzzy.enabled && (
        <div className="py-2 flex gap-1 items-center">
          <input className={`${sel} flex-1`} placeholder="hp poco" value={s.fuzzy.query} onChange={(e) => patch({ fuzzy: { ...s.fuzzy, query: e.target.value } })} />
          <select className={sel} value={s.fuzzy.mode} onChange={(e) => patch({ fuzzy: { ...s.fuzzy, mode: e.target.value as MatchMode } })}>
            {['exact', 'fuzzy', 'semantic', 'combined'].map((m) => <option key={m}>{m}</option>)}
          </select>
          <input type="number" step="0.05" min="0" max="1" className={`${sel} w-14`} title={t.min} value={s.fuzzy.threshold} onChange={(e) => patch({ fuzzy: { ...s.fuzzy, threshold: Number(e.target.value) } })} />
        </div>
      )}
      <div className="pt-2 text-[11px] text-zinc-500">{t.active}: {active}{counts ? '' : ` — ${t.noTab}`}</div>
      <button className="mt-2 w-full text-xs rounded bg-indigo-500 text-white py-1.5" onClick={() => browser.runtime.openOptionsPage()}>{t.dash}</button>
    </div>
  );
}

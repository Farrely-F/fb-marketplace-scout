import { useCallback, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { useSettings, applyTheme } from './store';
import { expandQuery } from '../core/match/score';
import type { ListingRecord, SavedSearch } from '../core/types';
import type { Msg } from '../messages';

const call = <T,>(m: Msg) => browser.runtime.sendMessage(m) as Promise<T>;
type Stats = { total: number; opened: number; marked: number; sellers: number; sellersWithAge: number };
const card = 'rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 mb-4';

export function Dashboard() {
  const { settings: s, ready, init, patch } = useSettings();
  const [stats, setStats] = useState<Stats>();
  const [recent, setRecent] = useState<ListingRecord[]>([]);
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    setStats(await call<Stats>({ t: 'stats' }));
    setRecent(await call<ListingRecord[]>({ t: 'recent', limit: 30 }));
    setSearches(await call<SavedSearch[]>({ t: 'searches' }));
  }, []);
  useEffect(() => { void init(); void load(); }, [init, load]);
  useEffect(() => { applyTheme(s.theme); }, [s.theme]);
  if (!ready) return null;

  const download = async () => {
    const data = await call({ t: 'export' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = 'marketplace-scout-export.json';
    a.click();
  };
  const upload = async (f: File) => {
    try { const r = await call<{ listings: number }>({ t: 'import', data: JSON.parse(await f.text()) }); setMsg(`Imported ${r.listings} listings`); await load(); }
    catch (e) { setMsg(String(e)); }
  };
  const save = async () => {
    if (!name.trim()) return;
    await call({ t: 'saveSearch', name, config: { query: s.fuzzy.query, newestMode: s.newestMode, window: s.window, seenMode: s.seenMode, sellerRule: s.sellerRule, unknownSellerPolicy: s.unknownSellerPolicy, matchMode: s.fuzzy.mode, threshold: s.fuzzy.threshold } });
    setName(''); await load();
  };
  const apply = (x: SavedSearch) => patch({ newestMode: x.config.newestMode, window: x.config.window, seenMode: x.config.seenMode, sellerRule: x.config.sellerRule, unknownSellerPolicy: x.config.unknownSellerPolicy, fuzzy: { ...s.fuzzy, enabled: !!x.config.query, query: x.config.query, mode: x.config.matchMode, threshold: x.config.threshold } });
  const inp = 'rounded bg-zinc-100 dark:bg-zinc-800 px-2 py-1 text-sm';
  const chips = expandQuery(s.fuzzy.query);

  return (
    <div className="min-h-screen bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 p-6"><div className="max-w-3xl mx-auto">
      <h1 className="text-lg font-semibold mb-4">Marketplace Scout</h1>
      <section className={card}><h2 className="font-medium mb-2">Statistics</h2>
        {stats && <div className="grid grid-cols-4 gap-2 text-sm">
          <div>Tracked<br /><b>{stats.total}</b></div><div>Opened<br /><b>{stats.opened}</b></div>
          <div>Marked<br /><b>{stats.marked}</b></div><div>Sellers w/ verified age<br /><b>{stats.sellersWithAge}/{stats.sellers}</b></div>
        </div>}</section>

      <section className={card}><h2 className="font-medium mb-2">Search expansion</h2>
        <div className="flex gap-2 mb-2 items-center text-sm">
          <input className={`${inp} flex-1`} value={s.fuzzy.query} placeholder="hp poco" onChange={(e) => patch({ fuzzy: { ...s.fuzzy, query: e.target.value } })} />
          <label className="flex items-center gap-1"><input type="checkbox" checked={s.fuzzy.sortByRelevance} onChange={(e) => patch({ fuzzy: { ...s.fuzzy, sortByRelevance: e.target.checked } })} />sort by relevance (experimental)</label>
        </div>
        <div className="text-xs text-zinc-500 mb-1">Fuzzy matching only filters what Facebook already shows. Click a variant to run a normal search yourself:</div>
        <div className="flex flex-wrap gap-1">{chips.map((c) => <a key={c} className="text-xs rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 px-2 py-0.5" target="_blank" rel="noreferrer" href={`https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(c)}`}>{c}</a>)}</div>
      </section>

      <section className={card}><h2 className="font-medium mb-2">Filters</h2>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label>Hidden style <select className={inp} value={s.hideStyle} onChange={(e) => patch({ hideStyle: e.target.value as 'dim' | 'hide' })}><option value="dim">dim</option><option value="hide">fully hide</option></select></label>
          <label>Seen mode <select className={inp} value={s.seenMode} onChange={(e) => patch({ seenMode: e.target.value as typeof s.seenMode })}><option value="all">all</option><option value="unseen">unseen only</option><option value="seen">seen only</option></select></label>
          <label className="col-span-2 flex gap-1 items-center"><input type="checkbox" checked={s.encounteredCountsAsSeen} onChange={(e) => patch({ encounteredCountsAsSeen: e.target.checked })} />Count scrolled-past (encountered) listings as seen</label>
          <label>Retention (days) <input type="number" className={`${inp} w-20`} min={1} value={s.retentionDays} onChange={(e) => patch({ retentionDays: Math.max(1, Number(e.target.value)) })} /></label>
        </div></section>

      <section className={card}><h2 className="font-medium mb-2">Saved searches</h2>
        <div className="flex gap-2 mb-2"><input className={`${inp} flex-1`} placeholder="Name current configuration" value={name} onChange={(e) => setName(e.target.value)} /><button className="rounded bg-indigo-500 text-white px-3 text-sm" onClick={save}>Save</button></div>
        {searches.map((x) => <div key={x.id} className="flex justify-between text-sm py-1 border-t border-zinc-200 dark:border-zinc-800"><span>{x.name} <span className="text-zinc-500">“{x.config.query}” {x.config.window}</span></span><span className="flex gap-2"><button onClick={() => apply(x)}>Apply</button><button onClick={async () => { await call({ t: 'deleteSearch', id: x.id! }); await load(); }}>Delete</button></span></div>)}
      </section>

      <section className={card}><h2 className="font-medium mb-2">Recently seen</h2>
        <table className="w-full text-xs"><tbody>{recent.map((l) => <tr key={l.id} className="border-t border-zinc-200 dark:border-zinc-800"><td className="py-1 pr-2">{l.title}</td><td>{l.priceText}</td><td>{l.state}</td><td>{new Date(l.lastSeenAt).toLocaleString()}</td></tr>)}</tbody></table>
      </section>

      <section className={card}><h2 className="font-medium mb-2">Data</h2>
        <div className="flex gap-2 items-center text-sm">
          <button className={inp} onClick={download}>Export JSON</button>
          <label className={`${inp} cursor-pointer`}>Import<input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
          <button className={`${inp} text-red-600`} onClick={async () => { if (confirm('Delete all seen history and seller data?')) { await call({ t: 'reset' }); await load(); } }}>Reset history</button>
          <span className="text-zinc-500">{msg}</span>
        </div></section>
    </div></div>
  );
}

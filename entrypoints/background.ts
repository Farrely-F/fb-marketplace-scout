import { browser } from 'wxt/browser';
import { MpsDB, Repo } from '../src/background/db';
import { loadSettings } from '../src/settings';
import type { Msg } from '../src/messages';

export default defineBackground(() => {
  const repo = new Repo(new MpsDB());
  void loadSettings().then((s) => repo.prune(s.retentionDays));

  browser.runtime.onMessage.addListener((msg: Msg, _sender, send) => {
    handle(repo, msg).then(send, (e) => send({ error: String(e) }));
    return true; // async reply
  });
});

async function handle(repo: Repo, m: Msg): Promise<unknown> {
  switch (m.t) {
    case 'records': return repo.getRecords(m.ids);
    case 'encounter': return repo.encounter(m.cards);
    case 'open': return repo.open(m.card);
    case 'mark': return repo.mark(m.card, m.seen);
    case 'detail': return repo.saveDetail(m.info);
    case 'stats': return repo.stats();
    case 'recent': return repo.recent(m.limit);
    case 'reset': return repo.resetHistory();
    case 'export': return repo.export(await loadSettings());
    case 'import': return repo.import(m.data);
    case 'searches': return repo.listSearches();
    case 'saveSearch': return repo.saveSearch({ name: m.name, config: m.config });
    case 'deleteSearch': return repo.deleteSearch(m.id);
  }
}

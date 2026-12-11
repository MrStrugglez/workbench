// The merge request of each ticket, one sheet per ticket, shared by its tab and its screen. WB.mrPage.sheet(ticket):
//   page                 the resource: what GitLab and this Mac have (GET /api/mr/page); watch(seen) asks it again only while it's in sight
//   ids, key, about()    the ticket; and which merge request the page shows, sent with every write
//   told                 { tone, text } what came of the last press, shown in the box; say(tone, text, name)
//   unreached            GitLab couldn't be asked: what's shown is the last known, and nothing public can be pressed
//   post(path, body), after({ big }), trying(id, task): a write; what's asked again after it; its failure, kept beside what it's about
//   add more with WB.mrPage.parts: each is called once with a new sheet
// Every write comes from a button. What you write is kept per ticket until it's sent, also over a reload and in other windows.

(() => {
  const { signal, computed, effect, untracked, batch } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const M = WB.mrPage;
  const CHECKING_MS = 3000;
  const ASKING_MS = 10000;
  const RUNNING_MS = 20000;
  const CALM_MS = 60000;
  const sheets = new Map();
  const made = signal(0);
  const quietly = (promise, what) => promise.catch((error) => WB.quiet(error, what));
  M.quietly = quietly;
  M.parts = [];

  function make(ticket) {
    const key = WB.ticketKey(ticket);
    const ids = { projectId: ticket.projectId, iid: ticket.iid };
    const sheet = { key, ids, project: ticket.project, told: signal(null), trouble: signal({}), doing: signal({}), asked: signal(null), merging: signal(null) };
    let inSight = false;

    const every = (data) => {
      if (sheet.merging.peek() === 'checking') return CHECKING_MS;
      if (!inSight || WB.state.view !== 'tickets') return 0;
      if (data?.box?.heading.kind === 'checking') return CHECKING_MS;
      if (sheet.asked.peek()) return ASKING_MS;
      return data?.autoMerge || data?.box?.lines.some((line) => line.tone === 'run') ? RUNNING_MS : CALM_MS;
    };
    sheet.page = WB.resource(`mr page ${key}`, { url: `/api/mr/page?${WB.ticketQuery(ticket)}`, every, fresh: CHECKING_MS });
    sheet.watch = (seen) => {
      inSight = seen;
      sheet.page.resume();
    };
    sheet.now = () => sheet.page.state.peek().data;
    sheet.about = () => ({ ...ids, mrProject: sheet.now()?.projectId, mr: sheet.now()?.iid });
    sheet.unreached = computed(() => Boolean(sheet.page.state.value.stale));

    // In the box while you're on this ticket; else it names the merge request, wherever you are.
    sheet.say = (tone, text, name = `!${sheet.now()?.iid || ''}`) => {
      sheet.told.value = tone === 'info' ? null : { tone, text };
      if (tone === 'info' || T.selectedKey.peek() !== key || T.frame.panel.peek()?.id !== 'merge-request') WB.toast(WB.esc(tone === 'info' ? text : `${name}: ${text}`), tone === 'info' ? 'info' : 'error');
    };

    sheet.post = (path, body) => WB.api(`/api/mr/${path}`, { ...sheet.about(), ...body });
    // What a write changed, asked again: here, in My tickets, and (big) the ticket's branch and the list. Failing to read isn't a failed write.
    sheet.after = async ({ big = false } = {}) => {
      await quietly(sheet.page.reload(), 'reading the merge request again');
      await quietly(T.askMine(), 'asking for your tickets again');
      if (!big) return;
      await Promise.all([WB.reloadTickets(), quietly(T.workspace(ticket).reload(), "reading the ticket's branch again")]);
      await quietly(sheet.page.reload(), 'reading the merge request again');
    };

    sheet.trying = (id, task) => async () => {
      if (sheet.doing.peek()[id]) return undefined;
      batch(() => {
        sheet.trouble.value = { ...sheet.trouble.peek(), [id]: null };
        sheet.doing.value = { ...sheet.doing.peek(), [id]: true };
      });
      try {
        return await task();
      } catch (error) {
        sheet.trouble.value = { ...sheet.trouble.peek(), [id]: error.message };
        if (T.selectedKey.peek() !== key) WB.toast(WB.esc(`#${ids.iid}: ${error.message}`), 'error');
        return undefined;
      } finally {
        sheet.doing.value = { ...sheet.doing.peek(), [id]: false };
      }
    };

    M.parts.forEach((add) => add(sheet));
    return sheet;
  }

  M.sheet = (ticket) => {
    const key = WB.ticketKey(ticket);
    if (!sheets.has(key)) {
      sheets.set(key, untracked(() => make(ticket)));
      queueMicrotask(() => { made.value += 1; });
    }
    return sheets.get(key);
  };

  const askAgain = (key, what) => {
    const sheet = sheets.get(key);
    if (sheet?.page.state.peek().data) quietly(sheet.page.reload(), what);
  };
  WB.on('view-shown', () => sheets.forEach((sheet) => sheet.page.resume()));
  // A commit, a push or a pull changes what isn't in it.
  const work = new Map();
  WB.on('workspace-loaded', (ws) => {
    const now = JSON.stringify([ws.mr?.iid, ws.merged?.iid, ws.branch, ws.localBranch, ws.remoteBranch, ws.unpushedCommits?.map((each) => each.hash), ws.uncommitted?.length]);
    const before = work.get(ws.key);
    work.set(ws.key, now);
    if (before && before !== now) askAgain(ws.key, 'reading the merge request after the branch changed');
  });
  // My tickets and this screen have one number of blockers. Whoever heard of a new one first, the other asks once.
  const told = new Map();
  effect(() => {
    const row = T.mine.state.value.data && T.mineRow(T.selectedKey.value);
    const sheet = row && sheets.get(row.key);
    const page = made.value && sheet?.page.state.value.data;
    if (page?.kind !== 'mr' || row.mr !== page.iid || page.state !== 'opened' || row.blockers === page.box.count) return;
    const pair = `${row.blockers} ${page.box.count}`;
    if (told.get(row.key) === pair) return;
    told.set(row.key, pair);
    untracked(() => {
      askAgain(row.key, 'reading the merge request: My tickets heard something else');
      quietly(T.askMine(), 'asking for your tickets again');
    });
  });
})();

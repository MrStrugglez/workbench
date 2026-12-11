// The Git screen's data and presses. One resource of facts per ticket, for the tab, the screen and whoever else asks: after each press the server
// answers with the new ones, and the rest of the page looks again when they changed. On WB.tickets.git:
//   facts(ticket)           the resource (GET /api/git/facts)
//   file(ticket, change), history(ticket, more), commit(ticket, id), incoming(ticket, facts), merged(ticket), setupLog(ticket),
//   conflict(ticket, blob)  a conflicted file's text in pieces, by the id of the version on disk
//   busy(key), online(key)  the press going on in the folder, and the one with GitLab (a fetch or push): one doesn't hold up the other
//   problem(key)            what last went wrong: { act, message, details }
//   press(ticket, act, more)   does it with what was shown; answers the server's answer, or null when it failed
//   follow(ticket, facts)   the rest of the page looks again when git moved

(() => {
  const { signal } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const PATHS = { commit: 'commit', commitPush: 'commit', push: 'push', fetch: 'fetch', pull: 'pull', merge: 'merge', putBack: 'put-back', restore: 'restore', lend: 'lend',
                  handBack: 'hand-back', open: 'open-worktree', remove: 'remove-worktree', setUp: 'set-up', hand: 'hand', undoCommit: 'undo-commit',
                  redoCommit: 'redo-commit', discard: 'discard', stash: 'stash', unstash: 'unstash', useVersion: 'use-version', unresolve: 'unresolve',
                  commitMerge: 'commit-merge', abort: 'abort-merge', cleanUp: 'clean-up', bringBack: 'bring-back' };
  const NOW_MS = 1500;
  const OPEN_MS = 4000;
  const AWAY_MS = 20000;
  const AFTER_TOOL_MS = 400;
  const FOREVER = Number.POSITIVE_INFINITY;
  const resources = new Map(); // key → its facts
  const followed = new Map(); // key → what the rest of the page last heard of
  const busyNow = signal({});
  const problems = signal({});

  const put = (store, key, value) => { store.value = { ...store.peek(), [key]: value }; };
  const isOpen = (key) => T.selectedKey.peek() === key && T.frame?.panel.peek()?.id === 'git';

  function every(key) {
    return (facts) => {
      if (WB.state.view !== 'tickets') return AWAY_MS;
      if (facts?.acting || facts?.handed || facts?.working || facts?.setup?.state === 'running') return NOW_MS;
      return isOpen(key) ? OPEN_MS : AWAY_MS;
    };
  }

  function facts(ticket) {
    const key = WB.ticketKey(ticket);
    const resource = WB.resource(`tickets git ${key}`, { url: `/api/git/facts?${WB.ticketQuery(ticket)}`, every: every(key), fresh: NOW_MS });
    resources.set(key, resource);
    return resource;
  }

  const look = (key) => resources.get(key)?.reload().catch((error) => WB.quiet(error, 'looking at git again'));

  // After Claude's tools: an answer already on its way isn't dropped for a newer question, or a slow folder would never be shown. It may be from
  // before the tool, so one more question follows it; more tools meanwhile ask for no more than that.
  const asking = new Map(); // key → whether to look once more after the look that's out
  function lookSoon(key, again = true) {
    const resource = resources.get(key);
    if (!resource) return;
    if (asking.has(key)) {
      asking.set(key, true);
      return;
    }
    asking.set(key, again);
    resource.load().catch((error) => WB.quiet(error, 'looking at git again')).finally(() => {
      const more = asking.get(key);
      asking.delete(key);
      if (more) lookSoon(key, false);
    });
  }

  const of = (ticket, name, path, query = {}) => WB.resource(`tickets git-${name} ${WB.ticketKey(ticket)} ${Object.values(query).join(' ')}`, {
    url: `/api/git/${path}?${WB.ticketQuery(ticket)}${Object.entries(query).map(([each, value]) => `&${each}=${encodeURIComponent(value)}`).join('')}`, fresh: FOREVER,
  });

  // Everything here is named by what it's of (ids of files and commits), so an answer never goes stale or ends up with another.
  const ends = (known) => [known.head, known.pushed, known.base].join('.');
  Object.assign(G, {
    facts,
    file: (ticket, change) => of(ticket, 'file', 'file', { old: change.oldBlob, new: change.blob }),
    history: (ticket, known, more) => of(ticket, 'history', 'history', { more, at: ends(known), upto: (known.merged && G.merged(ticket).state.value.data?.commit) || '' }),
    commit: (ticket, known, id) => of(ticket, 'commit', 'commit', { id, at: known.pushed || '' }),
    incoming: (ticket, known) => of(ticket, 'incoming', 'incoming', { at: ends(known) }),
    merged: (ticket) => of(ticket, 'merged', 'merged'),
    conflict: (ticket, blob) => of(ticket, 'conflict', 'conflict', { blob }),
    setupLog: (ticket) => WB.resource(`tickets git-setup-log ${WB.ticketKey(ticket)}`, {
      url: `/api/git/setup-log?${WB.ticketQuery(ticket)}`, every: (answer) => (answer?.setup?.state === 'running' ? NOW_MS : 0), fresh: 0 }),
  });

  // The presses. One at a time for a ticket; each sends what was shown when it was pressed.

  const shown = ({ head, seen, branch, base }) => ({ head, seen, branch, base });
  const ONLINE = ['fetch', 'push'];
  const slotOf = (key, act) => (ONLINE.includes(act) ? `${key} online` : key);
  G.busy = (key) => busyNow.value[key] || null;
  G.online = (key) => busyNow.value[`${key} online`] || null;
  G.problem = (key) => problems.value[key] || null;
  G.clearProblem = (key) => put(problems, key, null);
  // Where the Git screen isn't open, what went wrong is also said at once, with the ticket's number when it's another one.
  const tell = (ticket, words) => {
    if (isOpen(WB.ticketKey(ticket))) return;
    const here = T.selectedKey.peek() === WB.ticketKey(ticket);
    WB.toast(WB.esc(`${here ? '' : `#${ticket.iid}: `}${words}`), 'error');
  };
  G.notPushed = (ticket, error) => {
    put(problems, WB.ticketKey(ticket), { act: 'push', message: error.message, details: error.details, committed: true });
    tell(ticket, `Committed, but not pushed: ${error.message}`);
  };

  // Said where you are by then: after a switch to another ticket it names its own.
  G.say = (ticket, words, options) => {
    const here = T.selectedKey.peek() === WB.ticketKey(ticket);
    WB.toast(WB.esc(`${here ? '' : `#${ticket.iid}: `}${words}`), 'info', options);
  };

  // `seen`: the facts a question was asked with, sent instead of the newest so the server refuses what changed since.
  G.press = async (ticket, act, more = {}, seen = null) => {
    const key = WB.ticketKey(ticket);
    const known = seen || facts(ticket).state.peek().data;
    const slot = slotOf(key, act);
    if (!known || busyNow.peek()[slot]) return null;
    put(busyNow, slot, act);
    put(problems, key, null);
    try {
      const answer = await WB.api(`/api/git/${PATHS[act]}`, WB.ticketBody(ticket, { ...shown(known), ...more }));
      if (answer.facts) facts(ticket).set(answer.facts);
      else look(key);
      return answer;
    } catch (error) {
      put(problems, key, { act, message: error.message, details: error.details });
      tell(ticket, error.message);
      look(key);
      return null;
    } finally {
      put(busyNow, slot, null);
    }
  };

  G.do = async (ticket, act, more) => {
    const answer = await G.press(ticket, act, more);
    if (answer) G.say(ticket, G.done[act](answer, answer.facts));
    return answer;
  };

  G.hand = async (ticket, job) => {
    const answer = await G.press(ticket, 'hand', { job, chatId: T.selectedKey.peek() === WB.ticketKey(ticket) ? WB.activeChatId?.() : null });
    if (answer) WB.emit('chat-started', { id: answer.chatId, key: WB.ticketKey(ticket) });
  };

  G.openIn = (ticket, app, file) => WB.api('/api/git/open-in', WB.ticketBody(ticket, { app, file })).catch((error) => WB.toast(WB.esc(error.message), 'error'));
  G.removing = (ticket) => WB.api(`/api/git/removing?${WB.ticketQuery(ticket)}`);
  G.cleaning = (ticket) => WB.api(`/api/git/cleaning?${WB.ticketQuery(ticket)}`);

  // Staying in step with the rest of the page

  const printOf = (known) => [known.head, known.seen, known.pushed, known.base, known.folder, known.place, known.setup?.state].join(' ');
  G.follow = (ticket, known) => {
    const key = WB.ticketKey(ticket);
    const was = followed.get(key);
    const now = printOf(known);
    followed.set(key, now);
    if (was && was !== now) T.workspace(ticket).reload().catch((error) => WB.quiet(error, "reading the ticket's branch again"));
  };

  WB.on('workspace-loaded', (ws) => { if (ws?.repo) look(ws.key); });
  WB.on('view-shown', () => resources.forEach((resource) => resource.resume()));
  let soon = null;
  WB.on('chat-tool-done', () => {
    if (soon) return;
    soon = setTimeout(() => {
      soon = null;
      lookSoon(T.selectedKey.peek());
    }, AFTER_TOOL_MS);
  });
})();

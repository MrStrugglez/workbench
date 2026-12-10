// My tickets: the one resource every place takes a ticket's state and next step from, and how fresh it's kept
// (docs/ticket-revamp/specs/my-tickets.md, "Keeping it fresh"). On WB.tickets:
//   mine                  the resource: { at, problem, tickets: [row] } (GET /api/my-tickets)
//   askMine(...depths)    asks again: 'refresh' asks GitLab, 'look' this Mac; neither: what's known, with the chats as they are
//   mineReady()           once GitLab's list is known, however old, or throws why it isn't
//   mineRow(key)          a ticket's row; one that left the list while you were on it keeps its last, "Closed" when you closed it
//   ticketOf(key)         the same for the ticket itself   rows()   noteClosed(key), noteReopened(key)
//   free                  open tickets nobody has   hand(keys), take(ticket), reopen(row)

(() => {
  const { signal, effect, untracked } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const GITLAB_MS = 120000;
  const HERE_MS = 15000;
  const AT_ONCE_MS = 50;
  const wanted = new Set();
  const rowsSeen = new Map();
  const ticketsSeen = new Map();
  const closedHere = signal(new Set());
  let askedGitLab = 0;
  let looked = false;

  // The first answer is what the server knows already, then GitLab's if that's old, then this Mac's.
  const gitlabDue = () => Date.now() - askedGitLab >= GITLAB_MS;
  function load(abort) {
    const first = T.mine.state.peek().data === undefined;
    const depths = new Set(wanted);
    wanted.clear();
    if (!first && gitlabDue()) depths.add('refresh');
    else if (!first && !depths.size) depths.add('look');
    if (depths.has('refresh')) askedGitLab = Date.now();
    looked = looked || depths.has('look');
    const query = ['refresh', 'look'].filter((depth) => depths.has(depth)).map((depth) => `${depth}=1`).join('&');
    return WB.api(`/api/my-tickets${query ? `?${query}` : ''}`, undefined, { signal: abort }).then((answer) => {
      askedGitLab = Math.max(askedGitLab, answer.at || 0);
      return answer;
    });
  }
  function every(data) {
    if (data && (gitlabDue() || !looked)) return AT_ONCE_MS;
    return WB.state.view === 'tickets' || !data ? HERE_MS : GITLAB_MS;
  }
  T.mine = WB.resource('tickets mine', { load, every, fresh: HERE_MS });

  // An ask already out may have left before this one's reason came up, so then it's asked once more.
  T.askMine = async (...depths) => {
    ['known', ...depths].forEach((depth) => wanted.add(depth));
    await T.mine.load();
    if (wanted.size) await T.mine.load();
    return T.mine.get().data;
  };
  const askQuietly = (...depths) => T.askMine(...depths).catch((error) => WB.quiet(error, 'asking for your tickets again'));

  T.mineReady = async () => {
    let answer = T.mine.state.peek().data || await T.mine.load();
    if (!answer.at) answer = await T.mine.load();
    if (!answer.at) throw Object.assign(new Error(answer.problem?.message || "GitLab didn't answer."), answer.problem);
  };

  const rows = () => T.mine.state.value.data?.tickets || [];
  T.rows = rows;

  effect(() => {
    const found = rows();
    untracked(() => {
      found.forEach((row) => rowsSeen.set(row.key, row));
      const back = [...closedHere.value].filter((key) => !found.some((row) => row.key === key));
      if (back.length !== closedHere.value.size) closedHere.value = new Set(back);
    });
  });
  effect(() => (T.list.state.value.data || []).forEach((ticket) => ticketsSeen.set(WB.ticketKey(ticket), ticket)));

  const CLOSED = { who: 'others', stuck: false, lines: [{ text: 'Closed', kind: 'closed', opens: 'ticket' }] };
  T.mineRow = (key) => {
    const found = rows().find((row) => row.key === key);
    if (found || !rowsSeen.has(key)) return found || null;
    return closedHere.value.has(key) ? { ...rowsSeen.get(key), next: CLOSED, group: null } : { ...rowsSeen.get(key), group: null };
  };
  T.ticketOf = (key) => T.list.state.value.data?.find((ticket) => WB.ticketKey(ticket) === key) || ticketsSeen.get(key) || null;
  T.noteClosed = (key) => { closedHere.value = new Set([...closedHere.value, key]); };

  // Buttons that write to GitLab
  T.free = WB.resource('tickets free', { url: '/api/my-tickets/free', fresh: GITLAB_MS });
  T.hand = (keys) => WB.api('/api/tickets/hand', { tickets: keys }).then((answer) => answer.tickets);
  T.take = (ticket) => WB.api('/api/tickets/take', { projectId: ticket.projectId, iid: ticket.iid });
  T.reopen = (row) => WB.api('/api/tickets/reopen', { projectId: row.projectId, iid: row.iid, column: row.column }).then(() => WB.reloadTickets());

  // The full tickets follow each answer of GitLab's.
  let listedAt = 0;
  effect(() => {
    const at = T.mine.state.value.data?.at;
    if (!at || at === listedAt) return;
    const first = !listedAt;
    listedAt = at;
    untracked(() => (first ? T.list.load() : T.list.reload()).catch((error) => WB.quiet(error, 'reading your tickets')));
  });

  // Closing from the new page can be taken back.
  T.closeHere = (ticket) => {
    const key = WB.ticketKey(ticket);
    const row = T.mineRow(key);
    WB.closeTicket(ticket, async () => {
      await WB.reloadTickets();
      T.noteClosed(key);
    }, () => T.reopen({ ...ticket, column: row?.column }).catch((error) => WB.toast(WB.esc(error.message), 'error')));
  };

  // Chats count at once; a reply, a review mark and whatever changed the branch as soon as they're done.
  let chatsSeen = T.chats.peek();
  effect(() => {
    if (T.chats.value === chatsSeen) return;
    chatsSeen = T.chats.value;
    untracked(() => askQuietly());
  });
  for (const name of ['review-changed', 'chat-turn-ended', 'folders-changed']) WB.on(name, () => askQuietly('look'));
  let toPush = { key: null, count: 0 };
  WB.on('workspace-loaded', (ws) => {
    const now = { key: ws.key, count: ws.unpushedCommits?.length || 0 };
    const pushed = now.key === toPush.key && now.count < toPush.count;
    toPush = now;
    askQuietly('look', ...(pushed ? ['refresh'] : []));
  });
})();

// Starting a ticket: what the server knows of it, kept fresh while it runs, and the presses (docs/ticket-revamp/specs/starting.md).
// On WB.tickets.starting:
//   of(ticket)             the resource: { key, start, offer } (GET /api/starting)
//   how(ticket)            the name, base and place it starts with: what you chose, else what's offered; choose(ticket, changes)
//   branches(ticket)       the branches to start from
//   refused(key)           why nothing was made: { text, about: name | where | base, use }, until you change something
//   begin(ticket, way, message), again(ticket, more), leave(ticket), undo(ticket), clone(ticket, repo)
//   stageOf(ticket)        what the chat's place shows (domain/start-words.js), null until it's known

(() => {
  const { signal } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const RUNS_MS = 600;
  const AT_ONCE_MS = 50;
  const ASK_GITLAB_MS = 60000;
  const seen = new Map(); // key → the start last heard of
  const askedGitLab = new Map(); // key → when
  const refusals = signal({});
  const settling = signal({}); // key → true while what a step changed is asked again

  const put = (store, key, value) => { store.value = { ...store.peek(), [key]: value }; };

  // A start that was cut off or left unfinished is looked up on GitLab too: someone may have done the rest there.
  const isOpen = (answer) => answer?.start && !answer.start.finished && answer.start.phase !== 'running';
  const every = (key) => (answer) => {
    if (answer?.start?.phase === 'running' || answer?.start?.waits) return RUNS_MS;
    if (!isOpen(answer) || WB.state.view !== 'tickets') return 0;
    return askedGitLab.has(key) ? ASK_GITLAB_MS : AT_ONCE_MS;
  };

  const resources = new Map();
  WB.on('view-shown', () => resources.forEach((resource) => resource.resume()));
  function of(ticket) {
    const key = WB.ticketKey(ticket);
    const resource = WB.resource(`tickets starting ${key}`, {
      load: async (abort) => {
        const look = isOpen(resource.state.peek().data);
        if (look) askedGitLab.set(key, Date.now());
        return WB.api(`/api/starting?${WB.ticketQuery(ticket)}${look ? '&look=1' : ''}`, undefined, { signal: abort });
      },
      every: every(key),
      fresh: ASK_GITLAB_MS,
    });
    resources.set(key, resource);
    return resource;
  }

  // What a start changed, asked again as it goes: the ticket's workspace, My tickets, and its chat once there is one.
  const doneOf = (start) => (start ? start.steps.filter((step) => step.state === 'done').map((step) => step.id) : []);
  function hear(ticket, answer) {
    const { key, start } = answer;
    const known = seen.has(key);
    const was = seen.get(key);
    seen.set(key, start);
    if (!known) return;
    const fresh = doneOf(start).filter((id) => !doneOf(was).includes(id));
    if (!fresh.length && Boolean(was) === Boolean(start) && was?.phase === start?.phase) return;
    put(settling, key, true);
    T.workspace(ticket).reload().catch((error) => WB.quiet(error, 'reading what a start made')).finally(() => put(settling, key, false));
    T.askMine('look', ...(fresh.includes('mr') || fresh.includes('card') ? ['refresh'] : [])).catch((error) => WB.quiet(error, 'asking for your tickets again'));
    if (fresh.includes('card')) T.sheet(ticket).page.reload().catch((error) => WB.quiet(error, 'reading where the card is'));
    if (start?.chatId && start.chatId !== was?.chatId && fresh.includes('claude')) WB.emit('chat-started', { id: start.chatId, key });
  }

  // What it starts with

  const branches = (ticket) => WB.resource(`tickets start-branches ${WB.ticketKey(ticket)}`, { url: `/api/branches?${WB.ticketQuery(ticket)}`, fresh: ASK_GITLAB_MS });

  const chosen = (ticket) => T.kept(WB.ticketKey(ticket), 'start', null);
  function how(ticket) {
    const offer = of(ticket).state.value.data?.offer;
    const mine = chosen(ticket).value || {};
    const where = offer && !offer.worktrees ? 'clone' : mine.where || 'worktree';
    return { branch: mine.branch ?? offer?.name ?? '', base: mine.base || offer?.base || '', where, column: T.mineRow(WB.ticketKey(ticket))?.columns?.progress || null };
  }
  function choose(ticket, changes) {
    chosen(ticket).value = { ...chosen(ticket).peek(), ...changes };
    put(refusals, WB.ticketKey(ticket), null);
  }

  // The presses. Each answers with how things are now.

  async function press(ticket, what, body = {}) {
    const answer = await WB.api(`/api/starting/${what}`, WB.ticketBody(ticket, body));
    of(ticket).set(answer);
    if (answer.words) WB.giveBack(answer.key, answer.words.text || '', answer.words.images || []);
    return answer;
  }

  async function begin(ticket, way, message = {}) {
    const key = WB.ticketKey(ticket);
    const { branch, base, where } = how(ticket);
    put(refusals, key, null);
    askedGitLab.delete(key);
    try {
      const answer = await press(ticket, 'begin', { mode: WB.newChatMode(), ...message, way, branch, base, where });
      chosen(ticket).value = null;
      return answer;
    } catch (error) {
      if (error.details?.about) put(refusals, key, { text: error.message, ...error.details });
      throw error;
    }
  }

  function stageOf(ticket) {
    const key = WB.ticketKey(ticket);
    const ws = T.workspace(ticket).state.value.data;
    const answer = of(ticket).state.value.data;
    if (!ws || !answer) return null;
    const stage = T.startWords.stage(ws, answer.start);
    return stage === 'away' && settling.value[key] ? 'starting' : stage;
  }

  T.starting = {
    of, hear, how, choose, branches, begin, stageOf,
    refused: (key) => refusals.value[key] || null,
    again: (ticket, more) => press(ticket, 'again', more),
    leave: (ticket) => press(ticket, 'leave'),
    undo: (ticket) => press(ticket, 'undo'),
    clone: (ticket, repo) => press(ticket, 'clone', { repo }),
  };
})();

// The commit you're making, per ticket: its message, its description and the files left out. Kept over a reload and shared with other windows; only
// a commit that worked empties the boxes, and only while they still hold what it was made with.
//   WB.tickets.git.writing(key) → { message, text, out } (signals)      commitNow(ticket, push), draft(ticket), drafting(key)

(() => {
  const { signal, batch } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const draftsOut = signal({});

  const writing = (key) => ({ message: T.keptWords(key, 'git message', ''), text: T.keptWords(key, 'git description', ''), out: T.keptWords(key, 'git left out', []) });

  // Why the commit buttons are off, or null. `busy`: what's going on in the folder; `online`: a fetch or push, which holds up only a push.
  function whyNot(known, words, ticked, busy, push, online) {
    if (busy || (push && online)) return 'One moment';
    if (known.handed) return 'Claude is committing';
    const off = known.off[push ? 'commitPush' : 'commit'];
    if (off) return off;
    if (!ticked.length) return 'Tick a file first';
    return words.trim() ? null : 'Write a commit message first';
  }

  async function commitNow(ticket, push) {
    const key = WB.ticketKey(ticket);
    const known = G.facts(ticket).state.peek().data;
    const { message, text, out } = writing(key);
    const sent = { message: message.peek(), description: text.peek() };
    const ticked = known ? G.ticked(known.files, out.peek()) : [];
    if (!known || whyNot(known, sent.message, ticked, G.busy(key), push, G.online(key))) return false;
    const answer = await G.press(ticket, push ? 'commitPush' : 'commit', { ...sent, paths: ticked.map((file) => file.path), push });
    if (!answer) return false;
    batch(() => {
      if (message.peek() === sent.message) message.value = '';
      if (text.peek() === sent.description) text.value = '';
      if (answer.facts) out.value = G.stillOut(answer.facts.files, out.peek());
    });
    if (answer.pushError) G.notPushed(ticket, answer.pushError);
    G.say(ticket, push && !answer.pushError ? `Committed. ${G.done.push(answer)}` : G.done.commit());
    return true;
  }

  async function draft(ticket) {
    const key = WB.ticketKey(ticket);
    const known = G.facts(ticket).state.peek().data;
    const { message, text, out } = writing(key);
    const paths = G.ticked(known.files, out.peek()).map((file) => file.path);
    draftsOut.value = { ...draftsOut.peek(), [key]: true };
    try {
      const { head, seen, branch } = known;
      const made = await WB.api('/api/git/draft', WB.ticketBody(ticket, { head, seen, branch, paths }));
      // Its files may have been committed meanwhile: then it's a message for nothing that's there.
      if (G.facts(ticket).state.peek().data?.head !== head) return false;
      const before = [message.peek(), text.peek()];
      const set = (words) => batch(() => { [message.value, text.value] = words; });
      set([made.message, made.description]);
      if (before.some((words) => words.trim())) G.say(ticket, 'The draft took the place of your words', { undo: () => set(before) });
      return true;
    } finally {
      draftsOut.value = { ...draftsOut.peek(), [key]: false };
    }
  }

  Object.assign(G, { writing, whyNot, commitNow, draft, drafting: (key) => Boolean(draftsOut.value[key]) });
})();

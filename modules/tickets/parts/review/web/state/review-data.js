// What the server knows of a ticket's diff and review, one desk per ticket: WB.reviewPage.desk(key), kept while the page is open.
//   all, uncommitted (the diff at those levels), review (your marks and private comments), threads (GitLab's), print (a cheap
//   fingerprint, asked every few seconds while the diff is on screen: when it changed, the diff is read again)
//   inTurn(task) (for whatever changes your review), reply(id) (one of Claude's replies' changes)
//   files (the branch's, in the tree's order), hasChanges
// A file that's the same in a new answer stays the same object, so only what changed is drawn again.

(() => {
  const { signal, computed } = WB.ui;
  const R = WB.reviewPage;
  const T = WB.tickets;
  if (!T.newPage) return;
  const FAST_MS = 2500;
  const SLOW_MS = 10000;
  const AFTER_TOOL_MS = 250;
  const THREADS_FRESH_MS = 60000;
  const desks = new Map();

  const ids = (key) => ({ projectId: Number(key.split('-')[0]), iid: Number(key.split('-')[1]) });
  const query = (key) => `projectId=${ids(key).projectId}&iid=${ids(key).iid}`;
  const isWorking = (key) => (WB.state.chats || []).some((chat) => chat.ticket === key && (chat.state === 'working' || chat.state === 'starting'));

  // Answers the earlier object for each thing that's the same as it, by `name(thing)`.
  function sharer(name) {
    let known = new Map();
    return (things) => {
      const now = new Map(things.map((thing) => [name(thing), { thing, json: JSON.stringify(thing) }]));
      for (const [id, each] of now) {
        const was = known.get(id);
        if (was?.json === each.json) each.thing = was.thing;
      }
      known = now;
      return [...now.values()].map((each) => each.thing);
    };
  }

  // reply: one of Claude's replies (its id), for the level 'reply'.
  function changes(key, level, reply = null) {
    const share = sharer((file) => file.path);
    return WB.resource(`review-page ${level}${reply ? `-${reply}` : ''} ${key}`, {
      fresh: Infinity, // `print` says when it's out of date.
      load: async (abort) => {
        const answer = await WB.api(`/api/changes?${query(key)}&level=${level}${reply ? `&reply=${reply}` : ''}`, undefined, { signal: abort });
        return { ...answer, files: R.tree.order(share(answer.files)) };
      },
    });
  }

  function makeDesk(key) {
    const desk = { key, ids: ids(key), all: changes(key, 'all'), uncommitted: changes(key, 'uncommitted') };
    const replies = new Map();
    desk.reply = (id) => {
      if (!replies.has(id)) replies.set(id, changes(key, 'reply', id));
      return replies.get(id);
    };
    desk.review = WB.resource(`review-page review ${key}`, { url: `/api/review?${query(key)}` });
    desk.threads = WB.resource(`review-page threads ${key}`, { url: `/api/mr-threads?${query(key)}`, fresh: THREADS_FRESH_MS });
    desk.print = WB.resource(`review-page print ${key}`, {
      fresh: 0,
      every: () => (isWorking(key) ? FAST_MS : SLOW_MS),
      load: async (abort) => {
        const { fingerprint } = await WB.api(`/api/changes?${query(key)}&level=all&fingerprint=1`, undefined, { signal: abort });
        const have = desk.all.state.peek().data;
        if (have && have.fingerprint !== fingerprint) desk.readAgain();
        return { fingerprint };
      },
    });
    desk.readAgain = ({ show = false } = {}) => {
      const loaded = [desk.all, desk.uncommitted].filter((level) => level.state.peek().status !== 'idle');
      return Promise.all(loaded.map((level) => level.reload({ show }).catch((error) => WB.quiet(error, 'reading the diff again'))));
    };
    // Changes to your review go one after another: each answer is the whole review, and an older one mustn't come last.
    let turn = Promise.resolve();
    desk.inTurn = (task) => {
      const done = turn.then(task);
      turn = done.catch(() => undefined);
      return done;
    };
    desk.data = computed(() => desk.all.state.value.data);
    desk.merged = computed(() => desk.data.value?.level === 'merged');
    desk.files = computed(() => desk.data.value?.files || []);
    // null until it's known.
    desk.hasChanges = computed(() => (desk.data.value ? Boolean(desk.files.value.length || desk.data.value.note || desk.merged.value) : null));
    return desk;
  }

  // review-marks.js, review-view.js and review-talk.js add their own to each desk as it's made.
  R.sharer = sharer;
  R.deskParts = [];
  R.desk = (key) => {
    if (!desks.has(key)) {
      const desk = makeDesk(key);
      desks.set(key, desk);
      R.deskParts.forEach((add) => add(desk));
    }
    return desks.get(key);
  };
  R.openDesk = () => (T.selectedKey.peek() ? R.desk(T.selectedKey.peek()) : null);

  // Whether there's a branch to compare; without one nothing is asked.
  R.hasBranch = (ws) => Boolean(ws?.repo && (ws.localBranch || ws.remoteBranch || ws.merged));
  const branchOf = signal({});
  const check = (desk) => desk.print.reload().catch((error) => WB.quiet(error, 'checking whether files changed'));

  // Each time the ticket's workspace answers (you came, a reply ended, ↻), also while its text is the centre: that's how
  // its first changes are noticed.
  WB.on('workspace-loaded', (ws) => {
    branchOf.value = { ...branchOf.peek(), [ws.key]: R.hasBranch(ws) };
    if (!R.hasBranch(ws)) return;
    const desk = R.desk(ws.key);
    if (desk.all.state.peek().data === undefined) {
      desk.all.load().catch((error) => WB.quiet(error, 'reading the diff'));
      return;
    }
    if (WB.state.forceRefresh) desk.threads.reload().catch((error) => WB.quiet(error, "reading GitLab's comments"));
    desk.review.reload().catch((error) => WB.quiet(error, 'reading your review'));
    check(desk);
  });

  // Claude's tool calls are what change files: a burst of them checks once, straight away.
  let soon = null;
  WB.on('chat-tool-done', () => {
    const desk = R.openDesk();
    if (soon || !desk || !branchOf.peek()[desk.key]) return;
    soon = setTimeout(() => {
      soon = null;
      check(desk);
    }, AFTER_TOOL_MS);
  });
})();

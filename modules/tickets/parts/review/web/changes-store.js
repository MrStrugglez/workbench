// What the Changes and Review tabs share (WB.changes): the open ticket; its diff at the level picked, your
// review of it and the MR's GitLab threads, each a resource keyed by ticket; what you've folded, opened and selected
// on the diff. And keeping the diff fresh: a cheap fingerprint of the branch is asked every few seconds while a chat on
// the ticket works (else every ten), and straight after Claude's tool calls; the diff is read again only when it
// changed, and not while you're writing a comment: then the toolbar says "Files changed: refresh".
// GitLab's threads change only when someone comments, so they're asked when the ticket opens, on ↻, after you post,
// and otherwise at most once a minute; Claude's edits never ask for them.

(() => {
  const { signal, computed, effect, batch, untracked } = WB.ui;
  const FAST_POLL_MS = 2500;
  const SLOW_POLL_MS = 10000;
  const AFTER_TOOL_MS = 250;
  const THREADS_FRESH_MS = 60000;
  const ALL = 'level=all';
  const GENERATED = /(\.g\.dart|\.gr\.dart|\.freezed\.dart|\.mocks\.dart|\.lock|\.min\.js|\.pbxproj)$/;
  const EMPTY_REVIEW = { threads: [], rounds: [], gitlab: {}, approved: {} };

  const ticket = signal({ key: null, ws: null });
  const tab = signal(null);
  const page = signal(WB.state.view);
  const layout = signal(localStorage.getItem('workbench.layout') || 'inline');
  const summary = signal('');
  const shown = signal(undefined);
  const fresh = () => ({
    collapsed: new Set(), asFile: new Set(), unfolded: new Set(), expandedResolved: new Set(),
    closedFolders: new Set(), selection: null, editing: null, replying: null, prefill: null, gitlabPicked: new Set(),
    filesChanged: false, folded: false,
  });
  const ui = signal(fresh());

  // Changes the open ticket's state on the page: `change` gets a copy to change.
  function edit(change) {
    const next = { ...ui.value };
    change(next);
    ui.value = next;
  }
  // Puts one value into one of its sets or takes it out (`on` undefined: the other way round).
  function flip(name, value, on) {
    edit((s) => {
      const set = new Set(s[name]);
      if (on ?? !set.has(value)) set.add(value);
      else set.delete(value);
      s[name] = set;
    });
  }

  // Resources

  const idsOf = (key) => ({ projectId: Number(key.slice(0, key.lastIndexOf('-'))), iid: Number(key.slice(key.lastIndexOf('-') + 1)) });
  const queryOf = (key) => `projectId=${idsOf(key).projectId}&iid=${idsOf(key).iid}`;
  const bodyFor = (key, extra) => ({ ...idsOf(key), ...extra });
  const threadsAskedAt = new Map();

  const changesOf = (key, pick) => WB.resource(`code-review changes ${key} ${pick}`, { url: `/api/changes?${queryOf(key)}&${pick}` });
  const reviewOf = (key) => WB.resource(`code-review review ${key}`, { url: `/api/review?${queryOf(key)}` });
  const threadsOf = (key) => WB.resource(`code-review mr-threads ${key}`, {
    fresh: THREADS_FRESH_MS,
    load: (abort) => {
      threadsAskedAt.set(key, Date.now());
      return WB.api(`/api/mr-threads?${queryOf(key)}`, undefined, { signal: abort });
    },
  });
  const fingerprintOf = (key, pick) => WB.resource(`code-review fingerprint ${key} ${pick}`, {
    fresh: 0,
    every: () => (isWorking(key) ? FAST_POLL_MS : SLOW_POLL_MS),
    load: async (abort) => {
      const answer = await WB.api(`/api/changes?${queryOf(key)}&${pick}&fingerprint=1`, undefined, { signal: abort });
      afterFingerprint(key, pick, answer.fingerprint);
      return answer;
    },
  });

  const isWorking = (key) => (WB.state.chats || []).some((c) => c.ticket === key && (c.state === 'working' || c.state === 'starting'));
  const isWriting = () => !!(ui.value.selection || ui.value.editing || ui.value.replying
    || document.querySelector('#workspace .ws-pane:not([hidden]) :is(textarea, input):focus'));

  const pickQuery = computed(() => WB.compare.query(WB.compare.level.value));
  const changes = computed(() => (ticket.value.key ? changesOf(ticket.value.key, pickQuery.value) : null));
  const review = computed(() => (ticket.value.key ? reviewOf(ticket.value.key) : null));
  const threads = computed(() => (ticket.value.key && ticket.value.ws?.mr ? threadsOf(ticket.value.key) : null));
  const everything = computed(() => (ticket.value.key ? changesOf(ticket.value.key, ALL) : null));
  const isNarrow = () => WB.compare.level.value === 'uncommitted';
  const isMerged = () => !!ticket.value.ws?.merged;

  // The diff on screen: the current pick's once it's in, the one before it until then.
  effect(() => {
    const data = changes.value?.state.value.data;
    if (data !== undefined) shown.value = data;
  });
  const comparing = () => !!changes.value && changes.value.state.value.data === undefined && changes.value.state.value.status !== 'failed' && shown.value !== undefined;

  const reviewData = () => review.value?.state.value.data || EMPTY_REVIEW;
  const gitlabThreads = () => threads.value?.state.value.data?.threads || [];

  // Asks again for everything the tabs show: after a change on disk, or ↻ (`show` draws the refreshing line).
  function readAgain({ show = false, threads: alsoThreads = false } = {}) {
    const { key, ws } = ticket.value;
    if (!key) return Promise.resolve();
    const asks = [changesOf(key, pickQuery.value).reload({ show }), reviewOf(key).reload({ show })];
    if (pickQuery.value !== ALL && changesOf(key, ALL).get().data !== undefined) asks.push(changesOf(key, ALL).reload());
    if (ws?.mr && (alsoThreads || Date.now() - (threadsAskedAt.get(key) || 0) > THREADS_FRESH_MS)) asks.push(threadsOf(key).reload({ show }));
    return Promise.all(asks.map((ask) => ask.catch(() => undefined))).then(() => {
      if (ui.value.filesChanged && key === ticket.value.key) edit((s) => { s.filesChanged = false; });
    });
  }

  // Each fingerprint answer: the diff is read again when it changed, unless you're writing.
  function afterFingerprint(key, pick, fingerprint) {
    if (key !== ticket.value.key || pick !== pickQuery.value) return;
    const have = changesOf(key, pick).get().data;
    if (!have || have.fingerprint === fingerprint) return;
    if (!isWriting()) readAgain();
    else if (!ui.value.filesChanged) edit((s) => { s.filesChanged = true; });
  }

  // Claude's tool calls are what change files, so a burst of them checks the fingerprint once, straight away.
  let checkSoon = null;
  WB.on('chat-tool-done', () => {
    if (checkSoon) return;
    checkSoon = setTimeout(() => {
      checkSoon = null;
      const { key } = ticket.value;
      const fingerprint = key && fingerprintOf(key, pickQuery.value);
      if (fingerprint?.watched()) fingerprint.reload().catch(() => undefined);
    }, AFTER_TOOL_MS);
  });

  // Reviewed files: a mark keeps the version you reviewed; when the file changes after, the page says so and can show
  // just what changed since (file.sinceReview, from the server). reviewedVersion is that version with the target
  // branch's later changes carried in, which counts as reviewed too.
  // A merged ticket is only read: no marks.
  const approvalOf = (file) => (isMerged() ? null : reviewData().approved?.[file.path] || (file.status === 'R' ? reviewData().approved?.[file.oldPath] : null));
  const isReviewed = (file) => !!approvalOf(file) && (approvalOf(file).version === file.nowVersion || file.reviewedVersion === file.nowVersion);
  const changedSinceReview = (file) => !!approvalOf(file) && !isReviewed(file);
  const sinceAvailable = (file) => changedSinceReview(file) && !!file.sinceReview && file.sinceReview.from === approvalOf(file).version;
  // Shown as a file, it's the file at the end of the whole change.
  const fileMode = (file) => (WB.compare.level.value === 'since' && sinceAvailable(file) && !ui.value.asFile.has(file.path) ? 'since' : 'whole');

  // The files the level shows, with their index in the data. Since I reviewed leaves out the ones reviewed as they are, and
  // is the only one with files whose change was taken back after you reviewed it (undone).
  function shownFiles() {
    const files = (shown.value?.files || []).map((file, index) => ({ file, index }));
    return files.filter(({ file }) => (WB.compare.level.value === 'since' ? !isReviewed(file) : !file.undone));
  }
  // How many files each level has and how many are reviewed; from the marks on the page when it has the whole branch, so
  // they follow a click at once.
  function counts() {
    const data = shown.value;
    if (!data?.counts || data.level !== 'all') return data?.counts;
    const branch = data.files.filter((file) => !file.undone);
    return { ...data.counts, all: branch.length, reviewed: branch.filter(isReviewed).length, since: data.files.filter((file) => !isReviewed(file)).length };
  }
  // The Review tab lists every thread against the whole branch, whatever the Changes tab shows.
  const everythingFiles = () => (isNarrow() ? everything.value?.state.value.data : shown.value)?.files.filter((file) => !file.undone);
  // Open threads that have no file in this view to sit on (the MR as a whole, or files outside it).
  function threadsAway() {
    const paths = new Set(shownFiles().flatMap(({ file }) => [file.path, file.oldPath]));
    return WB.threads.all().filter((t) => !t.resolved && (!t.path || !paths.has(t.path)));
  }
  // Whether a picked line can take a comment on the MR: there's an open one and GitLab has the line. The server finds its
  // place there, and has the last word.
  function canCommentOnGitlab(file, side, number) {
    if (!ticket.value.ws?.mr || file.undone) return false;
    if (side === 'old') return !isNarrow();
    if (file.layers) return WB.compare.layerOf(file, number) === 'pushed';
    return file.hunks.some((hunk) => hunk.lines.some((line) => line.new === number && line.type === 'context'));
  }
  function isSelected(index, side, line) {
    const s = ui.value.selection;
    return !!s && s.file === index && s.side === side && line >= s.start && line <= s.end;
  }

  // Files you reviewed fold away when the diff first comes (with generated ones); one that changes after you reviewed
  // it opens again, so you see what changed.
  let seen = null;
  effect(() => {
    const data = shown.value;
    const loaded = review.value?.state.value.data;
    if (!data || !loaded || data.failed) return;
    untracked(() => {
      const reviewedNow = new Set(data.files.filter(isReviewed).map((f) => f.path));
      if (!ui.value.folded) {
        edit((s) => {
          s.folded = true;
          s.collapsed = new Set(data.files.filter((f) => isReviewed(f) || GENERATED.test(f.path)).map((f) => f.path));
        });
      } else if (seen && seen.data !== data) {
        const reopen = data.files.filter((f) => seen.reviewed.has(f.path) && changedSinceReview(f)).map((f) => f.path);
        if (reopen.length) edit((s) => { s.collapsed = new Set([...s.collapsed].filter((path) => !reopen.includes(path))); });
      }
      seen = { data, reviewed: reviewedNow };
    });
  });

  // Writing to your review (comments, replies, Reviewed marks): its answer is the review as it is now.
  async function change(action, payload, key = ticket.value.key) {
    const answer = await WB.api('/api/review/change', bodyFor(key, { action, ...payload }));
    reviewOf(key).set(answer);
    WB.emit('review-changed', key);
    return answer;
  }

  // A Reviewed mark at once, before the server has it (undone if it fails).
  function markLocally(files, on, key = ticket.value.key) {
    const at = new Date().toISOString();
    return reviewOf(key).change((data) => {
      const approved = { ...(data || EMPTY_REVIEW).approved };
      for (const file of files) {
        if (on) approved[file.path] = { version: file.nowVersion, at };
        else [file.path, file.oldPath].forEach((path) => delete approved[path]);
      }
      return { ...(data || EMPTY_REVIEW), approved };
    });
  }

  function foldReviewed(files, on) {
    edit((s) => {
      const collapsed = new Set(s.collapsed);
      for (const file of files) {
        if (on) collapsed.add(file.path);
        else collapsed.delete(file.path);
      }
      s.collapsed = collapsed;
    });
  }

  const showTab = (name) => WB.emit('want-tab', { key: ticket.value.key, tab: name });

  function setTicket(ws) {
    if (!ws) return;
    const same = ticket.value.key === ws.key;
    if (same && JSON.stringify(ws) === JSON.stringify(ticket.value.ws)) return;
    batch(() => {
      if (!same) {
        WB.compare.forTicket(ws.key);
        ui.value = fresh();
        summary.value = '';
        shown.value = undefined;
        seen = null;
      }
      ticket.value = { key: ws.key, ws };
    });
  }

  // When the workspace loads again (a turn ended, you came back to the window, ↻): ↻ reads everything again; otherwise
  // the fingerprint says whether the diff changed, and your review (Claude's answers) is read again either way.
  WB.on('workspace-loaded', (ws) => {
    const fresher = ticket.value.key === ws.key;
    setTicket(ws);
    if (!fresher || !['changes', 'review'].includes(tab.value)) return;
    if (WB.state.forceRefresh) {
      readAgain({ show: true, threads: true });
      return;
    }
    fingerprintOf(ws.key, pickQuery.value).reload().catch(() => undefined);
    reviewOf(ws.key).reload().catch(() => undefined);
    if (ws.mr && Date.now() - (threadsAskedAt.get(ws.key) || 0) > THREADS_FRESH_MS) threadsOf(ws.key).reload().catch(() => undefined);
  });
  // Coming to either tab reads your review again (Claude may have answered); the fingerprint checks the diff by itself.
  WB.on('tab-shown', (name) => {
    const was = tab.value;
    tab.value = name;
    const onTabs = ['changes', 'review'];
    if (onTabs.includes(name) && !onTabs.includes(was) && review.value?.get().data) review.value.reload().catch(() => undefined);
  });
  WB.on('view-shown', (name) => { page.value = name; });
  WB.on('compare-changed', () => edit((s) => { s.selection = null; }));
  WB.on('want-compare', (name) => {
    showTab('changes');
    WB.compare.set(name);
  });
  effect(() => localStorage.setItem('workbench.layout', layout.value));
  // The old events, for whoever still listens: the diff came in, and the threads changed.
  effect(() => {
    if (shown.value) untracked(() => WB.emit('changes-loaded'));
  });

  WB.changes = {
    ticket, tab, page, ui, layout, summary, shown, edit, flip, changes, review, threads, everything,
    changesOf, reviewOf: approvalOf, reviewResource: reviewOf, threadsOf, fingerprintOf, bodyFor, isNarrow, isMerged, counts, comparing,
    reviewData, gitlabThreads, readAgain, reload: () => readAgain({ show: true }), change, markLocally, foldReviewed,
    isReviewed, changedSinceReview, sinceAvailable, fileMode, shownFiles, everythingFiles, threadsAway, isSelected,
    canCommentOnGitlab, isWriting, showTab, GENERATED,
    reloadReview: () => review.value?.reload(),
    refreshGitlab: () => threads.value?.reload(),
    get view() { return { key: ticket.value.key, data: shown.value, review: reviewData(), gitlab: gitlabThreads(), ...ui.value }; },
  };
})();

// The Changes tab: the ticket's branch in the Compare view picked (compare.js), drawn by diff-view.js with the review
// threads on their lines (threads.js); files you mark reviewed; new comments, private for Claude or, on the On GitLab
// view, on the MR as you; and the review bar. Holds what the diff, the threads and the Review tab share (WB.changes),
// and keeps it fresh: the diff refreshes itself while Claude works.

(() => {
  WB.fill('ticket.tabs', { id: 'changes', label: 'Changes', order: 10, opensFirst: (ws) => ws.localBranch || ws.remoteBranch });
  WB.resizable('tree', { min: 140, max: 0.35, measureFrom: 'left', element: () => WB.$('changes-tree') });

  const FAST_POLL_MS = 2500;
  const SLOW_POLL_MS = 10000;
  const AFTER_TOOL_MS = 250;
  // GitLab's comments change only when someone comments, so they're fetched when the ticket opens, when you press ↻,
  // after you post, and otherwise at most once a minute; Claude's edits to the diff never fetch them.
  const THREADS_FRESH_MS = 60000;
  const GENERATED = /(\.g\.dart|\.gr\.dart|\.freezed\.dart|\.mocks\.dart|\.lock|\.min\.js|\.pbxproj)$/;

  const view = {
    key: null,
    data: null,
    review: { threads: [], rounds: [], gitlab: {}, approved: {} },
    gitlab: [],
    gitlabAt: 0,
    gitlabPicked: new Set(),
    layout: localStorage.getItem('workbench.layout') || 'inline',
    collapsed: new Set(),
    fileModes: new Map(),
    unfolded: new Set(),
    expandedResolved: new Set(),
    closedFolders: new Set(),
    selection: null,
    editing: null,
    replying: null,
    summary: '',
    isStale: false,
    comparing: false,
    polling: null,
    checkSoon: null,
    loading: 0,
    reviewVersion: 0,
    everything: null,
  };

  const pane = () => WB.$('ws-changes');
  const showTab = (tab) => WB.emit('want-tab', { key: WB.state.workspace?.key, tab });
  const ticketBody = (extra) => WB.ticketBody(WB.selectedTicket(), extra);
  const changesQuery = (ticket) => `/api/changes?${WB.ticketQuery(ticket)}&${WB.compare.query()}`;

  // Reviewed files: a mark keeps the version you reviewed; when the file changes after, the page says so and can show
  // just what changed since (file.sinceReview, from the server).
  const reviewOf = (file) => view.review.approved?.[file.path] || (file.status === 'R' ? view.review.approved?.[file.oldPath] : null);
  const isReviewed = (file) => !!reviewOf(file) && (file.reviewedVersion || reviewOf(file).version) === file.nowVersion;
  const changedSinceReview = (file) => !!reviewOf(file) && !isReviewed(file);
  const sinceAvailable = (file) => changedSinceReview(file) && !!file.sinceReview && file.sinceReview.from === reviewOf(file).version;
  const fileMode = (file) => (sinceAvailable(file) && (view.fileModes.get(file.path) || 'since') === 'since' ? 'since' : 'whole');

  // The files the view shows, with their index in the data: Still to review leaves out the ones reviewed as they are.
  function shownFiles() {
    const files = (view.data?.files || []).map((file, index) => ({ file, index }));
    return WB.compare.state.view === 'todo' ? files.filter(({ file }) => !isReviewed(file)) : files;
  }

  // Open threads that have no file in this view to sit on (the MR as a whole, or files outside it).
  function threadsAway() {
    const paths = new Set(shownFiles().flatMap(({ file }) => [file.path, file.oldPath]));
    return WB.threads.all().filter((t) => !t.resolved && (!t.path || !paths.has(t.path)));
  }

  // The Review tab lists every thread against the whole branch (Everything), whatever the Changes tab compares.
  const isNarrow = () => !['all', 'todo'].includes(WB.compare.state.view);
  const everythingFiles = () => (isNarrow() ? view.everything : view.data?.files);

  const canCommentOnGitlab = () => WB.compare.state.view === 'gitlab' && !!WB.state.workspace?.mr && !view.data?.note;

  function isSelected(index, side, line) {
    const s = view.selection;
    return !!s && s.file === index && s.side === side && line >= s.start && line <= s.end;
  }

  // Loading

  // A load that's already running for this ticket and view is shared rather than started twice.
  function load(options = {}) {
    const want = `${WB.state.workspace?.key}|${WB.compare.query()}`;
    if (view.pending && view.pendingKey === want && !options.force && !options.threads) return view.pending;
    view.pendingKey = want;
    view.pending = loadNow(options).finally(() => {
      if (view.pendingKey === want) view.pending = null;
    });
    return view.pending;
  }

  function forTicket(ws) {
    if (view.key === ws.key) return;
    WB.compare.forTicket(ws.key);
    Object.assign(view, {
      key: ws.key, data: null, review: { threads: [], rounds: [], gitlab: {}, approved: {} }, collapsed: new Set(),
      fileModes: new Map(), unfolded: new Set(), selection: null, editing: null, replying: null, summary: '',
      gitlab: [], gitlabPicked: new Set(), gitlabAt: 0, firstLoad: true, everything: null,
    });
  }

  async function loadNow({ keepScroll, force, threads } = {}) {
    const ticket = WB.selectedTicket();
    const ws = WB.state.workspace;
    if (!ticket || !ws || ws.key !== WB.ticketKey(ticket)) return;
    forTicket(ws);
    const wantThreads = !!ws.mr && (threads || !view.gitlabAt || Date.now() - view.gitlabAt > THREADS_FRESH_MS);
    if (wantThreads) view.gitlabAt = Date.now();
    if (keepScroll && !force && view.data && isWriting()) {
      view.isStale = true;
      return renderToolbar();
    }
    if (!ws.repo) return renderMessage('Start work to pick this project\'s local clone.');
    if (!ws.localBranch && !ws.remoteBranch) return renderMessage('No branch yet. <strong>Start work</strong> creates it.');

    const call = ++view.loading;
    const reviewVersion = view.reviewVersion;
    const wantEverything = isNarrow() && WB.$('ws-review')?.hidden === false;
    if (!view.data) renderMessage('<span class="spinner"></span> Reading the branch…');
    try {
      const [data, review, gitlab, everything] = await Promise.all([
        WB.api(changesQuery(ticket)),
        WB.api(`/api/review?${WB.ticketQuery(ticket)}`),
        wantThreads ? WB.api(`/api/mr-threads?${WB.ticketQuery(ticket)}`).catch(() => ({ threads: view.gitlab })) : { threads: ws.mr ? view.gitlab : [] },
        wantEverything ? WB.api(`/api/changes?${WB.ticketQuery(ticket)}&view=all`).catch(() => null) : null,
      ]);
      if (call !== view.loading || view.key !== ws.key) return;
      const wasReviewed = new Set((view.data?.files || []).filter(isReviewed).map((f) => f.path));
      view.data = data;
      // A comment or mark made while this was loading is newer than the review it read.
      if (view.reviewVersion === reviewVersion) view.review = review;
      view.everything = wantEverything ? (everything?.files || data.files) : null;
      view.gitlab = gitlab.threads;
      view.isStale = false;
      view.comparing = false;
      // A file that changes after you reviewed it opens again, so you see what changed.
      data.files.filter((f) => wasReviewed.has(f.path) && changedSinceReview(f)).forEach((f) => view.collapsed.delete(f.path));
      if (view.firstLoad) {
        view.firstLoad = false;
        view.collapsed = new Set(data.files.filter((f) => isReviewed(f) || GENERATED.test(f.path)).map((f) => f.path));
      }
      const scroller = WB.$('workspace');
      const scrollTop = scroller.scrollTop;
      render();
      if (keepScroll) scroller.scrollTop = scrollTop;
      WB.emit('changes-loaded');
    } catch (error) {
      view.comparing = false;
      if (call !== view.loading || view.key !== ws.key) return;
      // Kept as the view's data, so the Compare control stays to pick another view, and the next poll tries again.
      view.data = { files: [], note: error.message, failed: true, fingerprint: 'failed' };
      render();
      WB.emit('changes-loaded');
    }
  }

  async function reloadReview() {
    const ticket = WB.selectedTicket();
    if (!ticket || !view.key) return;
    const reviewVersion = view.reviewVersion;
    const review = await WB.api(`/api/review?${WB.ticketQuery(ticket)}`);
    if (view.reviewVersion !== reviewVersion) return;
    view.review = review;
    WB.emit('threads-changed', {});
  }

  async function refreshGitlab() {
    const ticket = WB.selectedTicket();
    if (!ticket || !WB.state.workspace?.mr) return;
    const { threads } = await WB.api(`/api/mr-threads?${WB.ticketQuery(ticket)}`);
    view.gitlab = threads;
    view.gitlabAt = Date.now();
    WB.emit('threads-changed', {});
  }

  async function change(action, payload) {
    view.reviewVersion += 1;
    view.review = await WB.api('/api/review/change', ticketBody({ action, ...payload }));
    view.reviewVersion += 1;
    WB.emit('review-changed', view.key);
  }

  // While a chat on this ticket works the diff checks for changes every few seconds and redraws itself, unless
  // you're in the middle of writing a comment; then it only says so.
  function startPolling() {
    clearTimeout(view.polling);
    const tick = async () => {
      const working = WB.state.chats.some((c) => c.ticket === view.key && (c.state === 'working' || c.state === 'starting'));
      await checkForChanges();
      view.polling = setTimeout(tick, working ? FAST_POLL_MS : SLOW_POLL_MS);
    };
    view.polling = setTimeout(tick, FAST_POLL_MS);
  }

  // Claude's tool calls are what change files, so the open chat's finished tool calls check the diff straight away
  // rather than waiting for the next poll; a burst of them checks at most once per AFTER_TOOL_MS.
  function checkSoon() {
    if (view.checkSoon) return;
    view.checkSoon = setTimeout(() => {
      view.checkSoon = null;
      checkForChanges();
    }, AFTER_TOOL_MS);
  }

  async function checkForChanges() {
    const ticket = WB.selectedTicket();
    const onScreen = !pane()?.hidden || !WB.$('ws-review')?.hidden;
    if (!ticket || !view.data || document.hidden || !onScreen || WB.state.view !== 'tickets') return;
    try {
      const { fingerprint } = await WB.api(`${changesQuery(ticket)}&fingerprint=1`);
      if (fingerprint === view.data.fingerprint) return;
      if (isWriting()) {
        view.isStale = true;
        renderToolbar();
      } else {
        await load({ keepScroll: true });
      }
    } catch {
    }
  }

  const isWriting = () => !!(view.selection || view.editing || view.replying
    || document.querySelector('#workspace .ws-pane:not([hidden]) :is(textarea, input):focus'));

  // Rendering

  function renderMessage(html) {
    pane().innerHTML = `<p class="empty">${html}</p>`;
  }

  function render() {
    if (!view.data) return;
    pane().innerHTML = `
      <div class="changes-toolbar" id="changes-toolbar"></div>
      <div class="changes-body">
        <nav class="tree" id="changes-tree"></nav>
        <div class="splitter tree-splitter" data-resize="tree" title="Drag to resize, double-click to reset"></div>
        <div class="files" id="changes-files"></div>
      </div>
      <div class="review-bar" data-review-bar></div>
    `;
    renderToolbar();
    WB.diffView.renderTree();
    WB.diffView.renderFiles();
    renderBars();
    toolbarSize.disconnect();
    toolbarSize.observe(WB.$('changes-toolbar'));
    WB.emit('tab-count', { tab: 'changes', count: shownFiles().length });
  }

  // The toolbar wraps onto two lines when the pane is narrow; the sticky file list and file headers sit below it.
  const toolbarSize = new ResizeObserver(([entry]) => {
    pane().style.setProperty('--toolbar-height', `${Math.ceil(entry.target.getBoundingClientRect().height)}px`);
  });

  function renderToolbar() {
    const { data } = view;
    const toolbar = WB.$('changes-toolbar');
    if (!toolbar) return;
    const files = shownFiles().map(({ file }) => file);
    const additions = files.reduce((sum, f) => sum + f.additions, 0);
    const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
    const all = data.files;
    const reviewed = all.filter(isReviewed).length;
    const changed = all.filter(changedSinceReview).length;
    const ws = WB.state.workspace;
    toolbar.innerHTML = `
      <div class="toolbar-group">
        ${WB.compare.html(data)}
        ${view.comparing ? '<span class="spinner"></span>' : ''}
        ${data.note ? '' : `<span class="small stat">${files.length} file${files.length === 1 ? '' : 's'} <span class="add-text">+${additions}</span> <span class="del-text">−${deletions}</span></span>`}
        ${view.isStale ? '<button class="button small warn" data-refresh>Files changed: refresh</button>' : ''}
      </div>
      <div class="toolbar-group tg-end">
        ${all.length ? `<button type="button" class="progress-button${reviewed === all.length ? ' done' : ''}" data-todo title="${changed ? `${changed} changed since you reviewed them. ` : ''}Show only what's still to review">
          <span class="progress" style="--done: ${Math.round((reviewed / all.length) * 100)}%"></span>${reviewed}/${all.length} reviewed${changed ? ` · <span class="warn-text">${changed} changed</span>` : ''}</button>` : ''}
        ${ws?.checkedOut && all.length ? `<button class="button small" data-self-review title="Claude looks over the changes in this view, without editing anything; what it finds comes back as Private suggestions for you to keep or dismiss">${WB.icon('sparkle')} Ask Claude to review</button>` : ''}
        <button class="button small" data-collapse-all>Collapse all</button>
        <div class="seg small-seg" data-group="layout">
          <button data-layout="inline" class="${view.layout === 'inline' ? 'on' : ''}">Inline</button>
          <button data-layout="split" class="${view.layout === 'split' ? 'on' : ''}"${view.layout === 'split' && !WB.diffView.isSplit() ? ' title="Too narrow for side by side: shown inline until there\'s room"' : ''}>Side by side</button>
        </div>
      </div>
      ${data.note ? '' : WB.compare.legend(files)}
    `;
  }

  // Both tabs' review bars, and the tab counts that go with them.
  function renderBars() {
    document.querySelectorAll('#workspace [data-review-bar]').forEach((bar) => {
      if (bar.contains(document.activeElement) && document.activeElement.matches('[data-summary]')) return;
      bar.innerHTML = WB.threads.bar();
    });
    WB.emit('tab-count', { tab: 'review', count: WB.threads.needsYou().length, urgent: true });
  }

  // Selection and new comments

  const snippetFor = (file, side, start, end) => WB.diffView.linesOf(file)
    .filter((l) => {
      const n = WB.diffView.lineNumber(l, side);
      return n != null && n >= start && n <= end;
    })
    .sort((a, b) => WB.diffView.lineNumber(a, side) - WB.diffView.lineNumber(b, side))
    .map((l) => l.text);

  function select(index, side, line, extend) {
    const s = view.selection;
    if (extend && s && s.file === index && s.side === side) {
      view.selection = { ...s, start: Math.min(s.anchor, line), end: Math.max(s.anchor, line) };
    } else {
      view.selection = { file: index, side, start: line, end: line, anchor: line, channel: s?.channel || 'local' };
    }
    WB.diffView.rerenderFile(index);
    pane().querySelector('[data-new-comment]')?.focus();
  }

  async function addComment(button) {
    const s = view.selection;
    const input = pane().querySelector('[data-new-comment]');
    const body = input.value.trim();
    const file = view.data.files[s.file];
    if (canCommentOnGitlab() && s.channel === 'gitlab') {
      if (!body) return input.focus();
      const line = file.hunks.flatMap((h) => h.lines).find((l) => WB.diffView.lineNumber(l, s.side) === s.end);
      button.disabled = true;
      button.textContent = 'Posting…';
      try {
        await WB.api('/api/gitlab/comment', ticketBody({ body, position: { path: file.path, oldPath: file.oldPath, old: line?.old ?? null, new: line?.new ?? null, head: view.data.endCommit } }));
        WB.toast(`Posted on !${WB.state.workspace.mr.iid}.`);
        view.selection = null;
        await refreshGitlab();
      } catch (error) {
        WB.toast(WB.esc(error.message), 'error');
        button.disabled = false;
        button.textContent = 'Post to GitLab';
      }
      return;
    }
    const images = await WB.images.ready(input);
    if (!body && !images.length) return input.focus();
    await change('create', { path: file.path, side: s.side, line: s.start, endLine: s.end, snippet: snippetFor(file, s.side, s.start, s.end), body, images });
    view.selection = null;
    WB.emit('threads-changed', { path: file.path });
  }

  async function setReviewed(index, reviewed) {
    const file = view.data.files[index];
    await change(reviewed ? 'approve' : 'unapprove', { path: file.path, oldPath: file.oldPath, version: file.nowVersion });
    if (reviewed) {
      view.collapsed.add(file.path);
      view.fileModes.delete(file.path);
    } else {
      view.collapsed.delete(file.path);
    }
    if (WB.compare.state.view === 'todo') {
      WB.diffView.renderTree();
      WB.diffView.renderFiles();
      renderToolbar();
      renderBars();
      return;
    }
    foldFile(index);
    renderToolbar();
  }

  // Folding a file you're reading inside would leave you further down the list; take you to its header instead.
  function foldFile(index) {
    WB.diffView.rerenderFile(index);
    const section = document.getElementById(`file-${index}`);
    if (!section) return;
    const below = WB.$('changes-toolbar').getBoundingClientRect().bottom;
    const top = section.getBoundingClientRect().top;
    if (top < below) WB.$('workspace').scrollTop += top - below;
  }

  // Shows a thread on the diff: switches to Everything when this view doesn't have its file, opens the file, and
  // brings the thread (or its line) into view.
  async function jumpTo(thread) {
    showTab('changes');
    const has = () => shownFiles().find(({ file }) => file.path === thread.path || file.oldPath === thread.path);
    if (!view.data) await load();
    if (thread.path && !has() && WB.compare.state.view !== 'all') {
      WB.compare.set('all', null, null, true);
      await load({ force: true });
    }
    const found = has();
    if (!found) {
      WB.toast(thread.path ? `${WB.esc(thread.path)} isn't in the branch's changes any more.` : 'That comment is on the MR as a whole.');
      return;
    }
    const { file, index } = found;
    view.collapsed.delete(file.path);
    if (thread.side === 'old' && fileMode(file) === 'since') view.fileModes.set(file.path, 'whole');
    view.expandedResolved.add(thread.key);
    WB.diffView.rerenderFile(index);
    const section = document.getElementById(`file-${index}`);
    const target = section.querySelector(`[data-thread-key="${CSS.escape(thread.key)}"]`)
      || section.querySelector(`tr[data-${thread.side}="${thread.line}"]`) || section;
    target.scrollIntoView({ block: 'center' });
    flash(target);
  }

  function flash(element) {
    element.classList.add('flash');
    setTimeout(() => element.classList.remove('flash'), 1400);
  }

  async function askSelfReview(button) {
    button.disabled = true;
    try {
      const { view: name, from, to } = WB.compare.state;
      const { chatId } = await WB.api('/api/review/self', ticketBody({ view: name === 'todo' ? 'all' : name, from, to, chatId: WB.activeChatId?.() }));
      WB.emit('chat-started', chatId);
      WB.toast('Claude is reviewing the changes. Its suggestions arrive on the Review tab as Private comments.');
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
    button.disabled = false;
  }

  // Events

  function fileIndexOf(element) {
    const section = element.closest('[data-file]');
    return section ? Number(section.dataset.file) : null;
  }

  // Clicking anywhere on a file's header folds it, except on its buttons and checkbox, or when you were selecting the path.
  function isBareFileHead(target) {
    const head = target.closest('.file-head');
    return !!head?.querySelector('.file-name') && !target.closest('button, a, input, label') && !String(window.getSelection());
  }

  async function onClick(event) {
    const target = event.target;
    const index = fileIndexOf(target);
    const closest = (selector) => target.closest(selector);
    try {
      if (await WB.threads.onClick(event)) return;
      const layout = closest('[data-layout]');
      if (layout && layout.dataset.layout !== view.layout) {
        view.layout = layout.dataset.layout;
        localStorage.setItem('workbench.layout', view.layout);
        return render();
      }
      if (closest('[data-refresh]')) return load({ keepScroll: true, force: true });
      if (closest('[data-todo]')) return WB.compare.set('todo');
      if (closest('[data-self-review]')) return askSelfReview(closest('[data-self-review]'));
      if (closest('[data-goto-review]')) return showTab('review');
      if (closest('[data-collapse-all]')) {
        view.collapsed = new Set(view.data.files.map((f) => f.path));
        return render();
      }
      const goto = closest('[data-goto]');
      if (goto) {
        event.preventDefault();
        const file = view.data.files[Number(goto.dataset.goto)];
        if (view.collapsed.delete(file.path)) WB.diffView.rerenderFile(Number(goto.dataset.goto));
        document.getElementById(`file-${goto.dataset.goto}`)?.scrollIntoView({ block: 'start' });
        return;
      }
      const folder = closest('[data-folder]');
      if (folder) {
        if (!view.closedFolders.delete(folder.dataset.folder)) view.closedFolders.add(folder.dataset.folder);
        return WB.diffView.renderTree();
      }
      if (closest('[data-reapprove]')) return await setReviewed(index, true);
      const mode = closest('[data-file-mode]');
      if (mode) {
        view.fileModes.set(view.data.files[index].path, mode.dataset.fileMode);
        return WB.diffView.rerenderFile(index);
      }
      const unfold = closest('[data-unfold]');
      if (unfold) {
        view.unfolded.add(unfold.dataset.unfold);
        return WB.diffView.rerenderFile(index);
      }
      if (closest('[data-toggle]') || isBareFileHead(target)) {
        const file = view.data.files[index];
        if (!view.collapsed.delete(file.path)) view.collapsed.add(file.path);
        return foldFile(index);
      }
      if (target.dataset.comment) {
        const [fileIndex, side, line] = target.dataset.comment.split(':');
        return select(Number(fileIndex), side, Number(line), event.shiftKey);
      }
      const channel = closest('[data-channel]');
      if (channel && view.selection) {
        const typed = pane().querySelector('[data-new-comment]')?.value || '';
        view.selection.channel = channel.dataset.channel;
        WB.diffView.rerenderFile(view.selection.file);
        const input = pane().querySelector('[data-new-comment]');
        input.value = typed;
        input.focus();
        return;
      }
      if (closest('[data-suggest]')) {
        const s = view.selection;
        const input = pane().querySelector('[data-new-comment]');
        const code = snippetFor(view.data.files[s.file], s.side, s.start, s.end).join('\n');
        input.value = `${input.value ? `${input.value}\n\n` : ''}\`\`\`suggestion\n${code}\n\`\`\``;
        input.focus();
        input.setSelectionRange(input.value.length - 4, input.value.length - 4);
        return;
      }
      if (closest('[data-add]')) return await addComment(closest('[data-add]'));
      if (closest('[data-cancel]')) {
        const previous = view.selection?.file;
        view.selection = null;
        return previous != null ? WB.diffView.rerenderFile(previous) : WB.diffView.renderFiles();
      }
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
  }

  function onChange(event) {
    const target = event.target;
    if (target.matches('[data-compare]')) return WB.compare.onChange(target);
    if (target.hasAttribute('data-approved')) {
      setReviewed(fileIndexOf(target), target.checked).catch((error) => WB.toast(WB.esc(error.message), 'error'));
    }
  }

  function onKeyDown(event) {
    if (WB.threads.onKeyDown(event)) return;
    if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter' || !event.target.hasAttribute('data-new-comment')) return;
    event.preventDefault();
    pane().querySelector('[data-add]').click();
  }

  WB.on('workspace-loaded', () => {
    const changesPane = pane();
    if (!changesPane.dataset.wired) {
      changesPane.dataset.wired = '1';
      changesPane.addEventListener('click', onClick);
      changesPane.addEventListener('change', onChange);
      changesPane.addEventListener('keydown', onKeyDown);
      changesPane.addEventListener('input', WB.threads.onInput);
    }
    const onScreen = !changesPane.hidden || !WB.$('ws-review').hidden;
    if (onScreen || !view.data) refreshIfChanged({ threads: WB.state.forceRefresh });
  });
  WB.on('tab-shown', (tab) => {
    if ((tab === 'changes' || tab === 'review') && WB.state.workspace && (!view.data || view.key !== WB.state.workspace.key)) load();
    else if (tab === 'review' && view.data && isNarrow() && !view.everything) load({ force: true });
  });
  WB.on('compare-changed', () => {
    view.selection = null;
    view.comparing = true;
    if (view.data) renderToolbar();
    load({ force: true });
  });
  WB.on('want-compare', (name) => {
    showTab('changes');
    WB.compare.set(name);
  });
  WB.on('threads-changed', ({ path } = {}) => {
    if (!view.data || !WB.$('changes-files')) return;
    const index = path ? view.data.files.findIndex((f) => f.path === path) : -1;
    if (index >= 0 && document.getElementById(`file-${index}`)) WB.diffView.rerenderFile(index);
    else {
      WB.diffView.renderTree();
      WB.diffView.renderFiles();
    }
    renderBars();
  });
  WB.on('ready', startPolling);
  WB.on('chat-tool-done', checkSoon);

  // When the workspace reloads (a turn ended, you came back to the window, ↻), the diff only reloads if the cheap
  // fingerprint says something changed, or if ↻ asked for everything; Claude's answers to your review are read again
  // either way.
  async function refreshIfChanged({ threads } = {}) {
    const ticket = WB.selectedTicket();
    const ws = WB.state.workspace;
    if (!view.data || view.key !== ws?.key || threads) return load({ keepScroll: true, threads });
    try {
      const { fingerprint } = await WB.api(`${changesQuery(ticket)}&fingerprint=1`);
      if (fingerprint !== view.data.fingerprint || (ws.mr && Date.now() - view.gitlabAt > THREADS_FRESH_MS)) await load({ keepScroll: true });
      else if (!isWriting()) await reloadReview();
    } catch {
    }
  }

  WB.changes = {
    view, reload: () => load({ force: true }), change, reloadReview, refreshGitlab, renderBars, jumpTo, askSelfReview, everythingFiles,
    reviewOf, isReviewed, changedSinceReview, sinceAvailable, fileMode, shownFiles, threadsAway, isSelected, canCommentOnGitlab,
  };
})();

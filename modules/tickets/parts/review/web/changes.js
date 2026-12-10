// The Changes tab: the ticket's branch at the level picked (compare.js), with the toolbar (changes-toolbar.js),
// the file tree (file-tree.js), each file (diff-file.js, diff-rows.js) with the review threads on their lines
// (thread-card.js), new comments (comment-form.js) and the review bar (review-bar.js). What it all shares, and how it
// stays fresh, is in changes-store.js. Drawn as components into the pane the ticket page makes for the tab, so a
// refresh never moves the tree's scroll, the diff's selection or what you're typing.

(() => {
  WB.fill('ticket.tabs', { id: 'changes', label: 'Changes', order: 10, opensFirst: (ws) => ws.localBranch || ws.remoteBranch || ws.merged });
  WB.resizable('tree', { min: 140, max: 0.35, measureFrom: 'left', element: () => WB.$('changes-tree') });

  const { html, useRef, useEffect, useResource, ErrorPanel, Skeleton, Icon } = WB.ui;
  const NO_FILES = { files: [] };
  const tick = () => new Promise((resolve) => { setTimeout(resolve); });

  // The tabs' panes come and go with the ticket page: each is drawn into once, and the drawing stopped when it goes.
  const mounted = {};
  function place(id, component) {
    const element = WB.$(id);
    if (mounted[id]?.element === element) return;
    mounted[id]?.stop();
    mounted[id] = element ? { element, stop: WB.ui.mount(element, component, {}, `the ${id.slice(3)} tab`) } : null;
  }

  // Watches what the tabs show while they're there; the fingerprint only while one of them is on screen.
  function useTicketData() {
    const C = WB.changes;
    const { key, ws } = C.ticket.value;
    const ready = !!(ws?.repo && (ws.localBranch || ws.remoteBranch || ws.merged));
    const onScreen = ready && ['changes', 'review'].includes(C.tab.value) && C.page.value === 'tickets';
    const changes = useResource(ready ? C.changes.value : null);
    const review = useResource(ready ? C.review.value : null);
    useResource(ready ? C.threads.value : null);
    useResource(onScreen ? C.fingerprintOf(key, WB.compare.query()) : null);
    return { key, ws, ready, changes, review };
  }

  function ChangesTab() {
    const C = WB.changes;
    const { key, ws, ready, changes, review } = useTicketData();
    WB.diffView.useWatch();
    const count = C.shownFiles().length;
    const needs = WB.threads.needsYou().length;
    useEffect(() => WB.emit('tab-count', { tab: 'changes', count }), [key, count]);
    useEffect(() => WB.emit('tab-count', { tab: 'review', count: needs, urgent: true }), [key, needs]);

    if (!ws) return null;
    if (!ws.repo) return html`<p class="empty">Start work to pick this project's local clone.</p>`;
    if (!ready) return html`<p class="empty">No branch yet. <strong>Start work</strong> creates it.</p>`;
    const data = C.shown.value;
    if (data === undefined && changes.status !== 'failed') return html`<div class="files"><${Skeleton} kind="rows" /></div>`;

    let body;
    if (changes.data === undefined && changes.status === 'failed') {
      body = html`<${ErrorPanel} error=${changes.error} title="Couldn't read the branch's changes" retry=${() => C.changes.value.reload({ show: true })} />`;
    } else if (review.data === undefined) {
      body = review.status === 'failed'
        ? html`<${ErrorPanel} error=${review.error} title="Couldn't read your review" retry=${() => C.review.value.reload({ show: true })} />`
        : html`<${Skeleton} kind="rows" />`;
    } else {
      body = html`<${FileList} />`;
    }
    return html`
      <${C.Toolbar} data=${data || NO_FILES} />
      <div class="changes-body">
        <${WB.diffView.FileTree} />
        <div class="splitter tree-splitter" data-resize="tree" title="Drag to resize, double-click to reset"></div>
        <${Files}>${body}<//>
      </div>
      ${C.isMerged() ? null : html`<div class="review-bar" data-review-bar><${WB.threads.ReviewBar} /></div>`}`;
  }

  // Side by side needs room: the list of files says how wide it is.
  function Files({ children }) {
    const element = useRef(null);
    useEffect(() => {
      // Read after the observer's turn, so redrawing for a new width never runs inside it.
      const size = new ResizeObserver(([entry]) => {
        const width = entry.contentRect.width;
        setTimeout(() => { WB.diffView.filesWidth.value = width; });
      });
      size.observe(element.current);
      return () => size.disconnect();
    }, []);
    return html`<div class="files" id="changes-files" ref=${element}>${children}</div>`;
  }

  function FileList() {
    const C = WB.changes;
    const data = C.shown.value;
    const shown = C.shownFiles();
    const away = C.threadsAway();
    if (data.note) return html`<p class="empty">${data.note}</p>`;
    if (!shown.length) return html`<${Nothing} data=${data} />`;
    return html`
      ${away.length ? html`<div class="changes-notice"><${Icon} name="chat" /><span>${away.length} open comment${away.length === 1 ? ' isn\'t' : 's aren\'t'} on a line shown here
        (on the MR as a whole, or on other files).</span><button type="button" class="link-button" data-goto-review onClick=${() => C.showTab('review')}>See them in Review</button></div>` : null}
      ${WB.diffView.order().map((index) => html`<${WB.diffView.DiffFile} key=${data.files[index].path} file=${data.files[index]} index=${index} />`)}`;
  }

  function Nothing({ data }) {
    const level = WB.compare.level.value;
    const other = WB.changes.counts()?.all;
    if (level === 'all' || WB.changes.isMerged()) return html`<p class="empty">${WB.changes.isMerged() ? 'The merge request changed no files.' : `Nothing changed since it left ${data.target}.`}</p>`;
    return html`<p class="empty">${level === 'since' && !other ? 'Nothing to review yet.' : html`<${Icon} name="check" /> ${level === 'since' ? 'You have reviewed everything.' : 'Everything is committed.'}`}
      ${other ? html` <button type="button" class="link-button" data-show-all onClick=${() => WB.compare.set('all')}>Show all changes</button>` : null}</p>`;
  }

  function flash(element) {
    element.classList.add('flash');
    setTimeout(() => element.classList.remove('flash'), 1400);
  }

  // Shows a thread on the diff: switches to All changes when this level doesn't have its line, opens the file, and
  // brings the thread (or its line) into view.
  async function jumpTo(thread) {
    const C = WB.changes;
    C.showTab('changes');
    const has = () => C.shownFiles().find(({ file }) => file.path === thread.path || file.oldPath === thread.path);
    try {
      if (C.shown.value === undefined) await C.changes.value?.load();
      if (thread.path && WB.compare.level.value !== 'all' && (!has() || thread.side === 'old')) {
        WB.compare.set('all');
        await C.changes.value.load();
      }
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      return;
    }
    await tick();
    const found = has();
    if (!found) {
      WB.toast(thread.path ? `${WB.esc(thread.path)} isn't in the branch's changes any more.` : 'That comment is on the MR as a whole.');
      return;
    }
    const { file, index } = found;
    C.edit((s) => {
      s.collapsed = new Set([...s.collapsed].filter((path) => path !== file.path));
      s.expandedResolved = new Set(s.expandedResolved).add(thread.key);
    });
    await tick();
    const section = document.getElementById(`file-${index}`);
    if (!section) return;
    const target = section.querySelector(`[data-thread-key="${CSS.escape(thread.key)}"]`)
      || section.querySelector(`tr[data-${thread.side}="${thread.line}"]`) || section;
    target.scrollIntoView({ block: 'center' });
    flash(target);
  }

  // Once the ticket's workspace is in (its pane may be new, when you picked another ticket).
  const placeWhenReady = () => {
    if (WB.state.workspace && WB.state.workspace.key === WB.changes.ticket.value.key) place('ws-changes', ChangesTab);
  };
  WB.on('workspace-loaded', placeWhenReady);
  WB.on('tab-shown', placeWhenReady);
  Object.assign(WB.changes, { jumpTo, place, placeWhenReady, useTicketData });
})();

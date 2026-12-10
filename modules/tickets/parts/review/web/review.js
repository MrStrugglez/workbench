// The Review tab: every review thread on the ticket in one list, whichever channel it's on (threads.js), grouped by
// file, each with the code it's on, so you can read and answer them without hunting through the diff. Filters for
// what waits on you, your private threads with Claude, and your colleagues' on GitLab; a new comment on the MR as a
// whole; asking Claude for a self-review; and j/k, r, e, h and Enter to work through them from the keyboard (nothing
// reaches GitLab from a single key). The list is keyed by thread, so the card you're on keeps the focus; one that
// leaves the list (resolved under Needs you) hands it to the card that takes its place.

(() => {
  WB.fill('ticket.tabs', { id: 'review', label: 'Review', order: 20, paneClass: 'ws-review' });

  const { html, useState, useRef, useEffect, useResource, useAction, ActButton, ErrorPanel, Skeleton, Icon } = WB.ui;
  const FILTERS = [
    { id: 'needs', label: 'Needs you', test: (t) => t.needsYou },
    { id: 'local', label: 'Private', test: (t) => t.channel === 'local' },
    { id: 'gitlab', label: 'GitLab', test: (t) => t.channel === 'gitlab' },
    { id: 'all', label: 'All', test: () => true },
  ];
  const EMPTY = {
    needs: ['Nothing waits on you.', 'Your colleagues\' threads and Claude\'s answers are all handled.'],
    local: ['No private comments.', 'Hover a line on the Changes tab and press + to comment for Claude.'],
    gitlab: ['No GitLab threads open.', 'Your colleagues\' comments on the MR show here.'],
    all: ['No comments yet.', 'Hover a line on the Changes tab and press + to add one.'],
  };

  const counts = (threads) => Object.fromEntries(FILTERS.map((f) => [f.id, threads.filter((t) => f.test(t) && (f.id === 'needs' || !t.resolved)).length]));

  function ReviewTab() {
    const C = WB.changes;
    const { key, ws, ready, changes, review } = C.useTicketData();
    const everything = useResource(ready && C.isNarrow() && C.tab.value === 'review' ? C.everything.value : null);
    if (!ws) return null;
    if (!ws.repo) return html`<p class="empty">Start work to pick this project's local clone.</p>`;
    if (!ready) return html`<p class="empty">No branch yet, so nothing to review.</p>`;
    const diff = C.isNarrow() ? [everything, C.everything.value] : [changes, C.changes.value];
    const failed = [[review, C.review.value, 'Couldn\'t read your review'], [...diff, 'Couldn\'t read the branch\'s changes']]
      .find(([state]) => state.data === undefined && state.status === 'failed');
    if (failed) return html`<${ErrorPanel} error=${failed[0].error} title=${failed[2]} retry=${() => failed[1].reload({ show: true })} />`;
    const files = C.everythingFiles();
    if (review.data === undefined || !files) return html`<div class="review-list"><${Skeleton} kind="cards" /></div>`;
    return html`<${ReviewBody} key=${key} files=${files} />`;
  }

  function ReviewBody({ files }) {
    const C = WB.changes;
    const ws = C.ticket.value.ws;
    const threads = WB.threads.all();
    const count = counts(threads);
    const [picked, setFilter] = useState(null);
    const [showResolved, setShowResolved] = useState(false);
    const [writing, setWriting] = useState(false);
    const toolbar = useRef(null);
    const lastIndex = useRef(null);
    const threadsIn = !C.threads.value || C.threads.value.state.value.status !== 'waiting';
    const filterId = picked || (count.needs ? 'needs' : 'all');
    const filter = FILTERS.find((f) => f.id === filterId);
    const shown = threads.filter((t) => filter.test(t) && (showResolved || !t.resolved));
    const hiddenResolved = threads.filter((t) => filter.test(t) && t.resolved).length;

    // The first filter is picked once everything's in, and stays until you pick another.
    useEffect(() => {
      if (!picked && threadsIn) setFilter(filterId);
    }, [threadsIn]);
    useEffect(() => {
      const pane = toolbar.current.parentElement;
      const onKey = (event) => keys(event, pane, lastIndex);
      const byPointer = () => { lastIndex.current = null; };
      pane.addEventListener('keydown', onKey);
      pane.addEventListener('pointerdown', byPointer);
      return () => {
        pane.removeEventListener('keydown', onKey);
        pane.removeEventListener('pointerdown', byPointer);
      };
    }, []);
    // A card you were on from the keyboard that left the list: the focus goes to the one now in its place.
    useEffect(() => {
      if (lastIndex.current == null || C.tab.value !== 'review' || (document.activeElement && document.activeElement !== document.body)) return;
      const cards = [...toolbar.current.parentElement.querySelectorAll('.review-list [data-thread-key]')];
      cards[Math.min(lastIndex.current, cards.length - 1)]?.focus({ preventScroll: true });
    });

    const [title, hint] = EMPTY[filterId];
    return html`
      <div class="review-toolbar" ref=${toolbar}>
        <div class="seg review-filters" role="tablist" aria-label="Show">
          ${FILTERS.map((f) => html`<button type="button" role="tab" key=${f.id} data-filter=${f.id} onClick=${() => setFilter(f.id)}
              class=${`${f.id === filterId ? 'on' : ''}${f.id === 'needs' && count.needs ? ' has-needs' : ''}`}>
            ${f.id === 'local' ? html`<${Icon} name="lock" />` : f.id === 'gitlab' ? html`<${Icon} name="globe" />` : null}${f.label}${count[f.id] ? html` <span class="seg-count">${count[f.id]}</span>` : null}</button>`)}
        </div>
        <label class=${`small check-label${hiddenResolved ? '' : ' muted'}`}><input type="checkbox" data-show-resolved checked=${showResolved} disabled=${!hiddenResolved}
          onChange=${(event) => setShowResolved(event.currentTarget.checked)} /> Show resolved (${hiddenResolved})</label>
        <div class="spacer"></div>
        ${ws.mr ? html`<button type="button" class="button small" data-new-gitlab title=${`A comment on !${ws.mr.iid} as a whole, as you`}
            onClick=${() => (writing ? toolbar.current.parentElement.querySelector('[data-gitlab-new]')?.focus() : setWriting(true))}><${Icon} name="globe" /> Comment on !${ws.mr.iid}</button>` : null}
        ${ws.checkedOut && files.length ? html`<${ActButton} class="button small" icon="sparkle" task=${C.askSelfReview} busy="Asking…"
            title="Claude looks over the whole branch without editing; its findings come back here as Private suggestions">Ask Claude to review<//>` : null}
      </div>
      ${writing ? html`<${NewGitlabComment} mr=${ws.mr} close=${() => setWriting(false)} />` : null}
      <div class="review-list">${shown.length ? html`<${Groups} threads=${shown} files=${files} />`
        : html`<div class="review-empty">${filterId === 'needs' ? html`<${Icon} name="check" />` : null}<strong>${title}</strong><span class="muted">${hint}</span></div>`}</div>
      <div class="review-keys muted small">${shown.length ? html`<kbd>j</kbd> <kbd>k</kbd> move · <kbd>r</kbd> reply · <kbd>e</kbd> resolve a private thread · <kbd>h</kbd> hand to Claude · <kbd>↵</kbd> show in the diff` : null}</div>
      <div class="review-bar" data-review-bar><${WB.threads.ReviewBar} /></div>`;
  }

  // By file in the diff's order, the MR as a whole first; inside a file, by line.
  function Groups({ threads, files }) {
    const byPath = new Map();
    for (const thread of threads) {
      const key = thread.path || '';
      if (!byPath.has(key)) byPath.set(key, []);
      byPath.get(key).push(thread);
    }
    const order = files.map((f) => f.path);
    const rank = (path) => (path === '' ? -1 : order.includes(path) ? order.indexOf(path) : order.length);
    return [...byPath.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map((path) => {
      const list = byPath.get(path).sort((a, b) => (a.line || 0) - (b.line || 0) || String(a.at).localeCompare(String(b.at)));
      const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
      return html`<section class="review-group" key=${path || 'the MR'}>
        <h3 class="review-file">${path ? html`<${Icon} name="folder" /><span class="muted">${folder}</span>${path.slice(folder.length)}` : html`<${Icon} name="chat" />On the merge request`}
          ${path && !order.includes(path) ? html`<span class="chip small">Not in the branch's changes now</span>` : null}</h3>
        ${list.map((thread) => html`<${Card} key=${thread.key} thread=${thread} />`)}
      </section>`;
    });
  }

  function Card({ thread }) {
    const { Thread } = WB.threads;
    if (!thread.path) return html`<${Thread} thread=${thread} />`;
    const D = WB.diffView;
    const context = D.contextOf(thread);
    const code = context ? html`<div class="code-context" data-jump role="button" title="Show it in the diff" onClick=${() => WB.changes.jumpTo(thread)}><${D.ContextRows} context=${context} thread=${thread} /></div>`
      : thread.snippet.length ? html`<div class="code-context outdated-context"><span class="muted small">Outdated: the code it was on has changed.</span><pre>${thread.snippet.join('\n')}</pre></div>` : null;
    return html`<${Thread} thread=${thread} where=${true} context=${code} />`;
  }

  function NewGitlabComment({ mr, close }) {
    const C = WB.changes;
    const { RunButton, ActError, ChannelTag } = WB.threads;
    const input = useRef(null);
    const key = C.ticket.value.key;
    const post = useAction(async () => {
      const body = input.current.value.trim();
      if (!body) return input.current.focus();
      await WB.api('/api/gitlab/comment', C.bodyFor(key, { body }));
      WB.toast(`Posted on !${mr.iid}.`);
      return true;
    }, { then: [C.threads.value] });
    useEffect(() => input.current.focus(), []);
    return html`<div class="thread ch-gitlab composer-card">
      <div class="thread-head"><${ChannelTag} channel="gitlab" /><strong>New comment on !${mr.iid}</strong><span class="muted small">as you: your colleagues will see it</span></div>
      <textarea ref=${input} class="comment-input" data-gitlab-new rows="4" placeholder="Comment on the merge request as a whole"></textarea>
      <div class="form-actions"><div class="spacer"></div>
        <button type="button" class="button small" data-cancel-new onClick=${close}>Cancel</button>
        <${RunButton} action=${{ ...post, run: async () => { if (await post.run()) close(); } }} class="button small primary post-gitlab" data-post-new busy="Posting…">Post to GitLab<//>
      </div>
      <${ActError} action=${post} />
    </div>`;
  }

  // Working through the list from the keyboard, whenever you're not typing.
  function keys(event, pane, lastIndex) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && event.target.matches('[data-gitlab-new]')) {
      event.preventDefault();
      pane.querySelector('[data-post-new]')?.focus();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.closest('textarea, input, select, .dd-button')) return;
    const cards = [...pane.querySelectorAll('.review-list [data-thread-key]')];
    if (!cards.length) return;
    const current = event.target.closest('[data-thread-key]');
    const at = cards.indexOf(current);
    const press = (selector) => current?.querySelector(selector)?.click();
    if (event.key === 'j' || event.key === 'k') {
      const index = event.key === 'j' ? Math.min(cards.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
      cards[index].focus({ preventScroll: true });
      cards[index].scrollIntoView({ block: 'nearest' });
      lastIndex.current = index;
      event.preventDefault();
      return;
    }
    if (event.key === 'r') press('[data-reply]');
    else if (event.key === 'e') press('[data-resolve], [data-keep]');
    else if (event.key === 'h') press('[data-hand]');
    else if (event.key === 'Enter' && current && !event.target.closest('button, a')) press('[data-jump]');
    else return;
    if (at >= 0) lastIndex.current = at;
    event.preventDefault();
  }

  const placeWhenReady = () => {
    if (WB.state.workspace && WB.state.workspace.key === WB.changes.ticket.value.key) WB.changes.place('ws-review', ReviewTab);
  };
  WB.on('workspace-loaded', placeWhenReady);
  WB.on('tab-shown', placeWhenReady);
})();

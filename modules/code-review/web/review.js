// The Review tab: every review thread on the ticket in one list, whichever channel it's on (threads.js), grouped by
// file, each with the code it's on, so you can read and answer them without hunting through the diff. Filters for
// what waits on you, your private threads with Claude, and your colleagues' on GitLab; a new comment on the MR as a
// whole; asking Claude for a self-review; and j/k, r, e, h and Enter to work through them from the keyboard (nothing
// reaches GitLab from a single key). Under the toolbar, the review.top slot ({ id, order, render(element, ticket, ws) }).

(() => {
  WB.fill('ticket.tabs', { id: 'review', label: 'Review', order: 20, paneClass: 'ws-review' });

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

  const state = { key: null, filter: null, showResolved: false, writing: false, draft: '' };
  const pane = () => WB.$('ws-review');
  const ticketBody = (extra) => WB.ticketBody(WB.selectedTicket(), extra);

  function counts(threads) {
    return Object.fromEntries(FILTERS.map((f) => [f.id, threads.filter((t) => f.test(t) && (f.id === 'needs' || !t.resolved)).length]));
  }

  function render() {
    const element = pane();
    if (!element || element.hidden) return;
    const ws = WB.state.workspace;
    const view = WB.changes.view;
    if (state.key !== ws?.key) Object.assign(state, { key: ws?.key, filter: null, showResolved: false, writing: false, draft: '' });
    const typed = element.querySelector('[data-gitlab-new]');
    if (typed && state.writing) state.draft = typed.value;
    if (view.data?.failed && view.key === ws?.key) {
      element.innerHTML = `<p class="empty"><span class="error-text">${WB.esc(view.data.note)}</span> <button type="button" class="button small" data-retry>Try again</button></p>`;
      return;
    }
    if (!view.data || view.key !== ws?.key || !WB.changes.everythingFiles()) {
      element.innerHTML = `<p class="empty">${ws && !ws.localBranch && !ws.remoteBranch ? 'No branch yet, so nothing to review.' : '<span class="spinner"></span> Reading the review…'}</p>`;
      return;
    }

    const threads = WB.threads.all();
    const count = counts(threads);
    if (!state.filter) state.filter = count.needs ? 'needs' : 'all';
    const filter = FILTERS.find((f) => f.id === state.filter);
    const shown = threads.filter((t) => filter.test(t) && (state.showResolved || !t.resolved));
    const hiddenResolved = threads.filter((t) => filter.test(t) && t.resolved).length;
    const scrollTop = WB.$('workspace').scrollTop;

    element.innerHTML = `
      <div class="review-toolbar">
        <div class="seg review-filters" role="tablist" aria-label="Show">
          ${FILTERS.map((f) => `<button type="button" role="tab" data-filter="${f.id}" class="${f.id === state.filter ? 'on' : ''}${f.id === 'needs' && count.needs ? ' has-needs' : ''}">
            ${f.id === 'local' ? WB.icon('lock') : f.id === 'gitlab' ? WB.icon('globe') : ''}${f.label}${count[f.id] ? ` <span class="seg-count">${count[f.id]}</span>` : ''}</button>`).join('')}
        </div>
        <label class="small check-label${hiddenResolved ? '' : ' muted'}"><input type="checkbox" data-show-resolved${state.showResolved ? ' checked' : ''}${hiddenResolved ? '' : ' disabled'}> Show resolved (${hiddenResolved})</label>
        <div class="spacer"></div>
        ${ws.mr ? `<button class="button small" data-new-gitlab title="A comment on !${ws.mr.iid} as a whole, as you">${WB.icon('globe')} Comment on !${ws.mr.iid}</button>` : ''}
        ${ws.checkedOut && WB.changes.everythingFiles().length ? `<button class="button small" data-self-review title="Claude looks over the whole branch without editing; its findings come back here as Private suggestions">${WB.icon('sparkle')} Ask Claude to review</button>` : ''}
      </div>
      <div class="review-top" data-review-top></div>
      ${state.writing ? newGitlabComment(ws.mr) : ''}
      <div class="review-list">${shown.length ? groups(shown) : empty()}</div>
      <div class="review-keys muted small">${shown.length ? '<kbd>j</kbd> <kbd>k</kbd> move · <kbd>r</kbd> reply · <kbd>e</kbd> resolve a private thread · <kbd>h</kbd> hand to Claude · <kbd>↵</kbd> show in the diff' : ''}</div>
      <div class="review-bar" data-review-bar>${WB.threads.bar()}</div>
    `;
    WB.renderSlot('review.top', element.querySelector('[data-review-top]'), WB.selectedTicket(), ws);
    WB.$('workspace').scrollTop = scrollTop;
  }

  function empty() {
    const [title, hint] = EMPTY[state.filter];
    return `<div class="review-empty">${state.filter === 'needs' ? WB.icon('check') : ''}<strong>${title}</strong><span class="muted">${hint}</span></div>`;
  }

  // By file in the diff's order, the MR as a whole first; inside a file, by line.
  function groups(threads) {
    const byPath = new Map();
    for (const thread of threads) {
      const key = thread.path || '';
      if (!byPath.has(key)) byPath.set(key, []);
      byPath.get(key).push(thread);
    }
    const order = WB.changes.everythingFiles().map((f) => f.path);
    const rank = (path) => (path === '' ? -1 : order.includes(path) ? order.indexOf(path) : order.length);
    return [...byPath.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map((path) => {
      const list = byPath.get(path).sort((a, b) => (a.line || 0) - (b.line || 0) || String(a.at).localeCompare(String(b.at)));
      const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
      return `<section class="review-group">
        <h3 class="review-file">${path ? `${WB.icon('folder')}<span class="muted">${WB.esc(folder)}</span>${WB.esc(path.slice(folder.length))}` : `${WB.icon('chat')}On the merge request`}
          ${path && !order.includes(path) ? '<span class="chip small">Not in the branch\'s changes now</span>' : ''}</h3>
        ${list.map(card).join('')}
      </section>`;
    }).join('');
  }

  function card(thread) {
    if (!thread.path) return WB.threads.render(thread);
    const rows = WB.diffView.contextRows(thread);
    const context = rows ? `<div class="code-context" data-jump role="button" title="Show it in the diff">${rows}</div>`
      : thread.snippet.length ? `<div class="code-context outdated-context"><span class="muted small">Outdated: the code it was on has changed.</span><pre>${WB.esc(thread.snippet.join('\n'))}</pre></div>` : '';
    return WB.threads.render(thread, { where: true, context });
  }

  function newGitlabComment(mr) {
    return `<div class="thread ch-gitlab composer-card">
      <div class="thread-head">${WB.threads.channelTag('gitlab')}<strong>New comment on !${mr.iid}</strong><span class="muted small">as you: your colleagues will see it</span></div>
      <textarea class="comment-input" data-gitlab-new rows="4" placeholder="Comment on the merge request as a whole">${WB.esc(state.draft)}</textarea>
      <div class="form-actions"><div class="spacer"></div>
        <button class="button small" data-cancel-new>Cancel</button>
        <button class="button small primary post-gitlab" data-post-new>Post to GitLab</button>
      </div>
    </div>`;
  }

  async function postNew(button) {
    const input = pane().querySelector('[data-gitlab-new]');
    const body = input.value.trim();
    if (!body) return input.focus();
    button.disabled = true;
    button.textContent = 'Posting…';
    try {
      await WB.api('/api/gitlab/comment', ticketBody({ body }));
      Object.assign(state, { writing: false, draft: '' });
      WB.toast(`Posted on !${WB.state.workspace.mr.iid}.`);
      await WB.changes.refreshGitlab();
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      button.disabled = false;
      button.textContent = 'Post to GitLab';
    }
  }

  // Events

  async function onClick(event) {
    const target = event.target;
    if (await WB.threads.onClick(event)) return;
    const filter = target.closest('[data-filter]');
    if (filter) {
      state.filter = filter.dataset.filter;
      return render();
    }
    if (target.closest('[data-new-gitlab]')) {
      state.writing = true;
      render();
      return pane().querySelector('[data-gitlab-new]')?.focus();
    }
    if (target.closest('[data-cancel-new]')) {
      Object.assign(state, { writing: false, draft: '' });
      return render();
    }
    if (target.closest('[data-retry]')) return WB.changes.reload();
    if (target.closest('[data-post-new]')) return postNew(target.closest('[data-post-new]'));
    if (target.closest('[data-self-review]')) return WB.changes.askSelfReview(target.closest('[data-self-review]'));
    const thread = target.closest('[data-thread-key]');
    if (thread && !target.closest('button, a, input, textarea, label')) thread.focus({ preventScroll: true });
  }

  function onChange(event) {
    if (event.target.matches('[data-show-resolved]')) {
      state.showResolved = event.target.checked;
      render();
    }
  }

  // Working through the list from the keyboard, whenever you're not typing.
  function onKeyDown(event) {
    if (WB.threads.onKeyDown(event)) return;
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && event.target.matches('[data-gitlab-new]')) {
      event.preventDefault();
      return pane().querySelector('[data-post-new]').focus();
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.closest('textarea, input, select, .dd-button')) return;
    const cards = [...pane().querySelectorAll('.review-list [data-thread-key]')];
    if (!cards.length) return;
    const current = event.target.closest('[data-thread-key]');
    const at = cards.indexOf(current);
    const press = (selector) => current?.querySelector(selector)?.click();
    if (event.key === 'j' || event.key === 'k') {
      const next = cards[event.key === 'j' ? Math.min(cards.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1)];
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'r') press('[data-reply]');
    else if (event.key === 'e') press('[data-resolve], [data-keep]');
    else if (event.key === 'h') press('[data-hand]');
    else if (event.key === 'Enter' && current && !event.target.closest('button, a')) press('[data-jump]');
    else return;
    event.preventDefault();
  }

  WB.on('workspace-loaded', () => {
    const element = pane();
    if (element.dataset.wired) return;
    element.dataset.wired = '1';
    element.addEventListener('click', onClick);
    element.addEventListener('change', onChange);
    element.addEventListener('keydown', onKeyDown);
    element.addEventListener('input', WB.threads.onInput);
  });
  WB.on('tab-shown', (tab) => tab === 'review' && render());
  WB.on('changes-loaded', render);
  // Redrawing while you write a reply would lose it; the list catches up when you're done.
  WB.on('threads-changed', () => {
    if (!pane()?.contains(document.activeElement) || !document.activeElement.matches('textarea, input')) render();
  });
})();

// The Loose ends view: your unfinished work (uncommitted changes, commits not pushed, draft MRs), open MRs waiting
// for your review, and, folded away, worktrees of finished tickets and each clone's leftover branches to clean up. The first two parts count towards the
// sidebar badge, asked again every few minutes while the view is closed.

(() => {
  const BADGE_EVERY_MS = 5 * 60 * 1000;
  const MARKS = { uncommitted: '●', unpushed: '↑', draft: '✎', review: '◎', finished: '✓', branches: '⑂' };

  const state = { element: null, data: null, cleanupOpen: false };

  const shortProject = (project) => (project || '').split('/').pop();

  WB.fill('rail', { id: 'loose', label: 'Loose ends', icon: 'pulse', group: 'top', order: 20,
                    title: 'Loose ends: unfinished work, MRs waiting for your review, and old branches and worktrees to clean up' });

  async function load(refresh) {
    try {
      state.data = await WB.api(`/api/loose${refresh ? '?refresh=1' : ''}`);
      const { count } = state.data;
      WB.rail.count('loose', count, 'quiet', `${count} loose end${count === 1 ? '' : 's'}: unfinished work and reviews waiting for you`);
      render();
    } catch (error) {
      if (state.element) WB.$('loose-body').innerHTML = `<section class="dash-card"><p class="error-text">${WB.esc(error.message)}</p></section>`;
    }
  }

  function render() {
    if (!state.element || !state.data) return;
    const { mine, review, cleanup, clones, gitlabError, staleDays } = state.data;
    WB.$('loose-sub').textContent = `across ${clones} clone${clones === 1 ? '' : 's'}`;
    WB.$('loose-body').innerHTML = (gitlabError ? `<p class="loose-note">Couldn't ask GitLab, so some MRs and closed tickets may be missing: ${WB.esc(gitlabError)}</p>` : '')
      + card('Your unfinished work', mine, 'Everything is committed and pushed, and no MR of yours is a draft.')
      + card('Waiting for your review', review, 'Nobody is waiting on your review.')
      + (cleanup.length ? `<details class="dash-card loose-cleanup"${state.cleanupOpen ? ' open' : ''}>
          <summary>Clean up <span class="card-sub">worktrees of finished tickets, and branches merged, deleted on GitLab,
          or untouched for ${staleDays} days</span></summary>
          ${cleanup.map(rowHtml).join('')}</details>` : '');
  }

  function card(title, rows, calm) {
    return `<section class="dash-card"><h2>${title}<span class="card-sub">${rows.length || ''}</span></h2>
      ${rows.length ? rows.map(rowHtml).join('') : `<p class="dash-calm">${calm}</p>`}</section>`;
  }

  function rowHtml(row) {
    const ticket = row.ticket;
    const where = [WB.esc(shortProject(row.project)),
      row.branch ? `<span class="branch">${WB.esc(row.branch)}</span>` : '',
      row.author ? `by ${WB.esc(row.author)}` : '',
      ticket ? `#${ticket.iid} ${WB.esc(ticket.title)}` : '',
      row.at ? WB.esc(WB.timeAgo(row.at)) : ''].filter(Boolean).join(' · ');
    const tags = (row.draft ? ' <span class="badge draft">Draft</span>' : '') + (row.hint ? ` <span class="badge working">${WB.esc(row.hint)}</span>` : '');
    const actions = [
      ticket ? `<button class="button small" data-ticket="${ticket.projectId}-${ticket.iid}">Open ticket</button>` : '',
      row.removable ? `<button class="button small" data-remove="${WB.esc(row.folder)}">Remove worktree</button>` : '',
      row.kind === 'branches' ? `<button class="button small" data-delete-branches="${WB.esc(row.repo)}">Delete them</button>` : '',
      row.kind === 'uncommitted' ? `<button class="button small" data-folder="${WB.esc(row.folder)}" data-app="vscode">VS Code</button>` : '',
      row.folder ? `<button class="button small" data-folder="${WB.esc(row.folder)}" data-app="finder" title="${WB.esc(row.folder)}">Show folder</button>` : '',
      row.webUrl ? `<a class="button small" href="${WB.esc(row.webUrl)}" target="_blank" rel="noopener">${row.kind === 'review' ? 'Open on GitLab' : 'GitLab'}</a>` : '',
    ].join('');
    return `<div class="need loose-row kind-${row.kind}">
      <span class="need-mark" aria-hidden="true">${MARKS[row.kind]}</span>
      <div class="need-text"><div class="need-what">${WB.esc(row.what)}${tags}</div><div class="need-where">${where}</div></div>
      <div class="need-actions">${actions}</div>
    </div>`;
  }

  function removeWorktree(path) {
    WB.dialog({
      title: 'Remove the worktree?',
      body: `<p>Deletes <code>${WB.esc(path)}</code>. Its branch and commits stay.</p>
        <p class="muted small">Only when nothing there is uncommitted and Claude isn't working in it.</p>`,
      actions: [{
        label: 'Remove',
        busyLabel: 'Removing…',
        primary: true,
        run: async () => {
          await WB.api('/api/worktree/remove', { path });
          WB.toast('Removed the worktree.');
          WB.reloadProjects?.();
          await load(true);
        },
      }],
    });
  }

  // Only branches whose work is safe on GitLab are offered, and the server checks each again before deleting it.
  function deleteBranches(repo) {
    const row = state.data.cleanup.find((r) => r.kind === 'branches' && r.repo === repo);
    WB.dialog({
      title: `Delete ${row.what} in ${shortProject(row.project)}?`,
      body: `<p class="muted small">Local branches only. Each one's work is on GitLab (pushed, or in its merged MR) and none is checked out.</p>
        <pre class="code loose-branch-list">${row.branches.map(WB.esc).join('\n')}</pre>`,
      actions: [{
        label: 'Delete',
        busyLabel: 'Deleting…',
        primary: true,
        run: async () => {
          const { deleted, kept } = await WB.api('/api/loose/delete-branches', { repo, branches: row.branches });
          WB.toast(`Deleted ${deleted} branch${deleted === 1 ? '' : 'es'}${kept ? `; kept ${kept} that changed since` : ''}.`);
          await load(true);
        },
      }],
    });
  }

  function onClick(event) {
    const target = event.target;
    if (target.closest('summary')) {
      state.cleanupOpen = !target.closest('details').open;
      return;
    }
    if (target.closest('a')) return;
    const ticket = target.closest('[data-ticket]');
    const folder = target.closest('[data-folder]');
    const remove = target.closest('[data-remove]');
    const branches = target.closest('[data-delete-branches]');
    if (target.closest('#loose-refresh')) {
      load(true);
    } else if (branches) {
      deleteBranches(branches.dataset.deleteBranches);
    } else if (remove) {
      removeWorktree(remove.dataset.remove);
    } else if (folder) {
      WB.api('/api/folder/open', { path: folder.dataset.folder, app: folder.dataset.app }).catch((error) => WB.toast(WB.esc(error.message), 'error'));
    } else if (ticket) {
      const [projectId, iid] = ticket.dataset.ticket.split('-');
      WB.openTicket(projectId, iid);
    }
  }

  WB.registerView('loose', {
    mount(element) {
      state.element = element;
      element.innerHTML = `<div class="dash loose">
        <div class="card-head"><span class="card-sub" id="loose-sub"></span>
          <button class="button small" id="loose-refresh" title="Look at every clone and GitLab again">Check again</button></div>
        <div id="loose-body"><p class="dash-calm"><span class="spinner"></span> Looking through your clones…</p></div>
      </div>`;
      element.addEventListener('click', onClick);
      render();
      load(false);
    },
    unmount(element) {
      element.removeEventListener('click', onClick);
      state.element = null;
    },
  });

  WB.on('ready', () => {
    load(false);
    setInterval(() => { if (!state.element) load(false); }, BADGE_EVERY_MS);
  });
})();

// Settings → Repos, rows for the clones found: each clone, folded, with Workbench's worktrees of it and the one setup
// every ticket's new worktree in it gets (slot settings.rows.repos). Settings draws its parts as HTML (kit), so this
// answers HTML; the list is a resource, asked again when Settings opens and after every save, and kept on show
// meanwhile.

(() => {
  const worktrees = WB.resource('worktrees list', { url: '/api/worktrees' });

  function open(kit) {
    const drawn = () => Boolean(kit.page?.isConnected);

    // Asks for the list again and draws the page when it's in (if Settings is still open).
    const refresh = () => worktrees.reload()
      .catch((error) => WB.quiet(error, 'listing worktrees for Settings'))
      .finally(() => { if (drawn()) kit.render(); });

    function html() {
      const { data, status, stale, error } = worktrees.get();
      if (data === undefined) {
        if (status !== 'failed') return kit.loading;
        return `<h5 class="set-head">Clones found</h5>
          <div class="set-group">${kit.row("Couldn't list your clones", WB.esc(error?.message || 'No answer from the server.'),
            '<button class="button small" data-worktrees-retry>Try again</button>')}</div>`;
      }
      const { root, always, projects } = data;
      return `
        <h5 class="set-head">Clones found <span class="muted">${projects.length}</span></h5>
        <p class="set-note">Each ticket gets its own worktree in <code>${kit.short(root)}</code>, so your clone stays yours.</p>
        ${stale ? `<p class="set-note error-text">Couldn't list them again (${WB.esc(error?.message || 'no answer')}), so this is from before.
          <button class="link-button small" data-worktrees-retry>Retry</button></p>` : ''}
        <div class="set-group">
          ${projects.map((p) => repo(p, always)).join('') || `<div class="set-row muted small">None yet. Clones of ${WB.esc(kit.config().gitlabHostNow)} projects show here once their folder is added.</div>`}
        </div>`;
    }

    function repo(p, always) {
      const name = p.project.split('/').pop();
      const count = p.worktrees.length;
      return kit.folded(p.project, `<span class="set-text"><strong>${WB.esc(name)}</strong>
          <span title="${WB.esc(p.project)}">${kit.short(p.repo)}</span></span>
        ${count ? `<span class="set-tag">${count} worktree${count === 1 ? '' : 's'}</span>` : ''}`, `
        ${p.worktrees.map(worktree).join('')}
        <form class="set-setup" data-worktree-setup="${WB.esc(p.project)}">
          <strong>New worktree setup <span class="muted">· used by every ticket in ${WB.esc(name)}</span></strong>
          <label>Gitignored files to copy from your clone <span class="muted small">one per line, like config/env/*; ${always.map(WB.esc).join(', ')} always comes along</span>
            <textarea class="form-control mono" name="copy" rows="2" spellcheck="false">${WB.esc(p.copy.join('\n'))}</textarea></label>
          <label>Setup command <span class="muted small">run once in each new worktree</span>
            <input class="form-control mono" name="setup" value="${WB.esc(p.setup)}" placeholder="flutter pub get" spellcheck="false" autocomplete="off"></label>
          <div class="set-actions"><button class="button small primary">Save</button></div>
        </form>`);
    }

    function worktree(w) {
      const state = [w.branch ? `<span class="branch">${WB.esc(w.branch)}</span>` : '<span class="chip warn small">lent to your clone</span>',
        w.uncommitted ? `<span class="chip small">${w.uncommitted} uncommitted</span>` : '',
        w.setup && w.setup.state !== 'done' ? `<span class="chip small${w.setup.state === 'running' ? '' : ' bad'}">setup ${WB.esc(w.setup.state)}</span>` : ''].join(' ');
      const title = w.ticket ? `#${w.iid} ${WB.esc(w.title)}` : `${w.iid ? `#${w.iid} ` : ''}<span class="muted">ticket closed or not yours</span>`;
      return kit.row(title, `${state} <code title="${WB.esc(w.path)}">${kit.short(w.path)}</code>`,
        `<button class="button small" data-open-folder="${WB.esc(w.path)}">Open in VS Code</button>
         <button class="button small" data-remove-worktree="${WB.esc(w.path)}">Remove</button>`);
    }

    // Busy while it saves (Settings draws the page again once it has, and the list follows through saved()).
    function saveSetup(form) {
      const setup = { copy: form.elements.copy.value.split('\n'), setup: form.elements.setup.value };
      WB.act(form.querySelector('button'), async () => {
        if (await kit.save({ worktreeSetup: { ...kit.config().worktreeSetup, [form.dataset.worktreeSetup]: setup } })) {
          WB.toast('Saved. New worktrees in this repo get it from now on.');
        }
      });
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
            WB.emit('folders-changed');
            await refresh();
          },
        }],
      });
    }

    function submit(form) {
      if (!form.matches('[data-worktree-setup]')) return false;
      saveSetup(form);
      return true;
    }

    function click(button) {
      const { openFolder, removeWorktree: path } = button.dataset;
      if (openFolder) {
        WB.act(button, () => WB.api('/api/folder/open', { path: openFolder, app: 'vscode' }), { errorIn: { showError: kit.showError } });
      } else if (path) {
        removeWorktree(path);
      } else if (button.hasAttribute('data-worktrees-retry')) {
        WB.act(button, refresh);
      } else {
        return false;
      }
      return true;
    }

    refresh();
    // Any change (folders, the server, a setup) can change the list, so it's asked for again, the old one kept on show.
    return { html, submit, click, saved: refresh };
  }

  WB.fill('settings.rows.repos', { id: 'worktrees', order: 10, open });
})();

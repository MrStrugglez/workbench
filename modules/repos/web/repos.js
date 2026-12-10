// Settings → Repos: the GitLab server and your sign-in to it, the folders with your clones (and clones picked by
// hand), then the rows others add about the clones found (slot settings.rows.repos). A dot on the section when glab is
// missing or not signed in. Settings draws its parts as HTML (kit), so this answers HTML; the setup checklist is a
// resource, asked again each time Settings opens.

(() => {
  const setup = WB.resource('repos setup', { url: '/api/setup' });

  // What Settings shows about GitLab from the server's checklist: glab when it's missing, and the sign-in.
  const gitlabChecks = (found) => (found?.checks || []).filter((check) => check.id === 'gitlab' || (check.id === 'glab' && !check.ok));

  function open(kit) {
    const state = { checking: false, otherHost: false };
    const drawn = () => Boolean(kit.page?.isConnected);

    // Asks for the checklist again; the page is drawn again when it's in (if Settings is still open).
    function check() {
      state.checking = true;
      return setup.reload()
        .catch((error) => WB.quiet(error, 'checking GitLab for Settings'))
        .finally(() => {
          state.checking = false;
          if (drawn()) kit.render();
        });
    }

    function checksHtml() {
      const { row, loading } = kit;
      const { data, error, status } = setup.get();
      const again = `<button class="button small" data-recheck ${state.checking ? 'disabled aria-busy="true"' : ''}>${
        state.checking ? '<span class="spinner"></span>Checking…' : 'Check again'}</button>`;
      if (data === undefined) {
        if (status !== 'failed' || state.checking) return `<div class="set-row">${loading}</div>`;
        return row('<span class="set-light bad"></span>Couldn\'t check GitLab', WB.esc(error?.message || 'No answer from the server.'), again);
      }
      const stale = setup.get().stale ? `<div class="set-row muted small">Couldn't check again: ${WB.esc(error?.message || 'no answer')}. This is from before.</div>` : '';
      return stale + gitlabChecks(data).map((found) => row(`<span class="set-light ${found.ok ? 'ok' : 'bad'}"></span>${WB.esc(found.label)}`,
        `${WB.esc(found.detail)}${found.fix ? `<code class="set-command">${WB.esc(found.fix)}</code>` : ''}`,
        `${found.fix ? `<button class="button small" data-copy="${WB.esc(found.fix)}">Copy</button>` : ''}
         ${again}`)).join('');
    }

    function html() {
      const c = kit.config();
      const { row, select, reveal, remove, short } = kit;
      const hosts = [...new Set([...c.gitlabHosts, ...(c.gitlabHost ? [c.gitlabHost] : [])])];
      const roots = c.roots.map((root) => root.replace(/^~/, c.home));
      return `
        <h4>Repos</h4>
        <h5 class="set-head">GitLab</h5>
        <div class="set-group">
          ${row('Server', 'Tickets, merge requests and pipelines come from here, through glab signed in as you.',
            select('data-host', [['', `Automatic (${c.gitlabHostDetected})`], ...hosts.map((h) => [h, h]), ['other', 'Other…']],
              state.otherHost ? 'other' : c.gitlabHost || ''), 'label')}
          ${state.otherHost ? `<form class="set-row set-inline" data-host-form>
            <input type="text" name="host" placeholder="gitlab.example.com" value="${WB.esc(c.gitlabHost || '')}" autocomplete="off" spellcheck="false" required>
            <button class="button small primary">Use this server</button></form>` : ''}
          ${checksHtml()}
        </div>
        <h5 class="set-head">Folders with your clones</h5>
        <div class="set-group">
          ${roots.map((root, index) => row(`<code title="${WB.esc(root)}">${short(root)}</code>`, '',
            `${reveal(root)}${remove('remove-root', index, 'Stop looking here')}`)).join('')}
          ${c.repos.map((repo, index) => row(`<code title="${WB.esc(repo)}">${short(repo)}</code> <span class="set-tag">Added by hand</span>`, '',
            remove('remove-repo', index, 'Forget this clone'))).join('')}
          ${row(roots.length ? '' : 'No folders yet', roots.length ? '' : 'Add the one that holds your clones.',
            '<button class="button small" data-add-root>＋ Add folder…</button>')}
        </div>
        ${kit.rows('repos')}`;
    }

    function change(target) {
      if (!target.matches('[data-host]')) return false;
      state.otherHost = target.value === 'other';
      if (!state.otherHost) {
        kit.save({ gitlabHost: target.value });
        return true;
      }
      kit.render();
      kit.page.querySelector('[data-host-form] input').focus();
      return true;
    }

    function submit(form) {
      if (!form.matches('[data-host-form]')) return false;
      state.otherHost = false;
      WB.act(form.querySelector('button'), () => kit.save({ gitlabHost: form.elements.host.value }));
      return true;
    }

    function addRoot(button) {
      const c = kit.config();
      const home = (path) => path.replace(/^~/, c.home);
      WB.act(button, async () => {
        const folder = await kit.pick('Choose a folder that holds your git clones');
        if (folder && !c.roots.map(home).includes(folder)) {
          await kit.save({ roots: [...c.roots, folder.startsWith(`${c.home}/`) ? `~${folder.slice(c.home.length)}` : folder] });
        }
      });
    }

    // Removing a folder or a clone asks first, naming it: its clones drop out of Workbench (nothing on disk changes).
    function confirmRemove(title, path, what, changes) {
      WB.dialog({
        title,
        body: `<p><code>${WB.esc(path)}</code></p><p class="muted small">${what} Nothing on disk is deleted; add it again any time.</p>`,
        actions: [{
          label: 'Remove',
          busyLabel: 'Removing…',
          primary: true,
          run: async () => {
            if (!(await kit.save(changes()))) throw new Error("Couldn't save Settings: see the message in Settings.");
          },
        }],
      });
    }

    function click(button) {
      const c = kit.config();
      const { removeRoot, removeRepo } = button.dataset;
      if (button.hasAttribute('data-recheck')) {
        if (!state.checking) check();
        kit.render();
      } else if (removeRoot !== undefined) {
        const root = c.roots[Number(removeRoot)];
        confirmRemove('Stop looking in this folder?', root.replace(/^~/, c.home), 'Workbench stops finding the clones in it.',
          () => ({ roots: kit.config().roots.filter((other) => other !== root) }));
      } else if (removeRepo !== undefined) {
        const repo = c.repos[Number(removeRepo)];
        confirmRemove('Forget this clone?', repo, 'Workbench stops showing it, unless it sits in one of the folders above.',
          () => ({ repos: kit.config().repos.filter((other) => other !== repo) }));
      } else if (button.hasAttribute('data-add-root')) {
        addRoot(button);
      } else {
        return false;
      }
      return true;
    }

    function saved(changes) {
      if ('gitlabHost' in changes) check();
    }

    check();
    return { html, change, submit, click, saved, alert: () => gitlabChecks(setup.get().data).some((found) => !found.ok) };
  }

  WB.fill('settings.sections', { id: 'repos', label: 'Repos', icon: 'branch', order: 30, open });
})();

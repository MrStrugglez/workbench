// Settings → Repos: the GitLab server and your sign-in to it, the folders with your clones (and clones picked by
// hand), then the rows others add about the clones found (slot settings.rows.repos). A dot on the section when glab is
// missing or not signed in.

(() => {
  // What Settings shows about GitLab from the server's checklist: glab when it's missing, and the sign-in.
  const gitlabChecks = (setup) => (setup?.checks || []).filter((check) => check.id === 'gitlab' || (check.id === 'glab' && !check.ok));

  function open(kit) {
    const state = { setup: null, checking: false, otherHost: false };

    async function check() {
      state.checking = true;
      try {
        state.setup = await WB.api('/api/setup');
      } catch (error) {
        kit.showError(error);
      }
      state.checking = false;
      kit.render();
    }

    function html() {
      const c = kit.config();
      const { row, select, reveal, remove, short, loading } = kit;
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
          ${state.setup ? gitlabChecks(state.setup).map((found) => row(`<span class="set-light ${found.ok ? 'ok' : 'bad'}"></span>${WB.esc(found.label)}`,
            `${WB.esc(found.detail)}${found.fix ? `<code class="set-command">${WB.esc(found.fix)}</code>` : ''}`,
            `${found.fix ? `<button class="button small" data-copy="${WB.esc(found.fix)}">Copy</button>` : ''}
             <button class="button small" data-recheck ${state.checking ? 'disabled' : ''}>Check again</button>`)).join('')
            : `<div class="set-row">${loading}</div>`}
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
      kit.save({ gitlabHost: form.elements.host.value });
      return true;
    }

    async function addRoot(button) {
      const c = kit.config();
      button.disabled = true;
      const folder = await kit.pick('Choose a folder that holds your git clones');
      button.disabled = false;
      const home = (path) => path.replace(/^~/, c.home);
      if (folder && !c.roots.map(home).includes(folder)) {
        kit.save({ roots: [...c.roots, folder.startsWith(`${c.home}/`) ? `~${folder.slice(c.home.length)}` : folder] });
      }
    }

    function click(button) {
      const c = kit.config();
      const { removeRoot, removeRepo } = button.dataset;
      if (button.hasAttribute('data-recheck')) {
        state.checking = true;
        kit.render();
        check();
      } else if (removeRoot !== undefined) {
        kit.save({ roots: c.roots.filter((_, index) => index !== Number(removeRoot)) });
      } else if (removeRepo !== undefined) {
        kit.save({ repos: c.repos.filter((_, index) => index !== Number(removeRepo)) });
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
    return { html, change, submit, click, saved, alert: () => gitlabChecks(state.setup).some((found) => !found.ok) };
  }

  WB.fill('settings.sections', { id: 'repos', label: 'Repos', icon: 'branch', order: 30, open });
})();

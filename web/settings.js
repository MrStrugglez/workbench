// Settings, in sections down the left. Core's own:
//   Notifications  Mac notifications, after the rows modules add (slot settings.rows.notifications)
//   Chats          the mode new chats start in, the general chat folder, and (folded away) what each kind of chat
//                  is told (scope.js rewrites it)
//   Modules        each module with what it does and keeps, to turn on or off (used from the next restart), any that
//                  failed to load and why, and data left behind by modules that are off or gone, to move to the Trash
// and between them the sections modules add (slot settings.sections: { id, label, icon, order, open(kit) }).
//
// A section or row fill may have open(kit), called each time Settings opens, answering the part drawn in this window
// (a fill without it is the part itself): { html(), change(target), submit(form), click(button), saved(changes),
// alert() }, all optional but html. change, submit and click answer true when the event was theirs; saved hears
// every change saved; alert() true puts a dot on its section. `kit` is Settings' pieces: config() (GET /api/config),
// save(changes), pick(prompt), render(), showError(error), page, rows(section) (the html of a section's row fills,
// slot settings.rows.<section>), and row, toggle, folded, loading, reveal, remove, select, short to draw with.
// A saved change is also emitted as 'settings-saved' (changes) for the rest of the page.
// Nothing about this Mac is written into Workbench: folders and the GitLab server are worked out on each Mac.
// Also registers the service worker that lets Chrome install Workbench as its own app.

(() => {
  const CORE_SECTIONS = [
    { id: 'notifications', label: 'Notifications', icon: 'bell', order: 10 },
    { id: 'chats', label: 'Chats', icon: 'chat', order: 20 },
    { id: 'modules', label: 'Modules', icon: 'modules', order: 90 },
  ];
  const MODES = [['default', 'Your default mode'], ['auto', 'Auto'], ['acceptEdits', 'Accept edits'], ['plan', 'Plan']];

  // The macOS folder picker (opened by the server, since a page can't see real paths). Resolves to the chosen
  // folder, or null when cancelled.
  WB.pickFolder = async (prompt) => (await WB.api('/api/pick-folder', { prompt })).path;

  const sizeText = (bytes) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

  const shortPath = (path, home) => (home && path && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);

  async function openSettings(section = 'notifications') {
    let config;
    try {
      config = await WB.api('/api/config');
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      return;
    }
    // `open`: the folded parts left open, so they stay open when the page is drawn again.
    const view = { section, config, scopes: null, modules: null, loading: {}, open: new Set() };
    const sections = [...CORE_SECTIONS, ...WB.slotItems('settings.sections')].sort((a, b) => a.order - b.order);
    if (!sections.some((s) => s.id === view.section)) view.section = sections[0].id;
    const dialog = WB.dialog({ title: 'Settings', wide: true, bare: true, body: `<div class="settings">
      <nav class="settings-nav">${sections.map((s) => `<button type="button" data-section="${s.id}">${WB.icon(s.icon)}<span>${s.label}</span>
        <span class="settings-nav-alert" data-alert="${s.id}" hidden></span></button>`).join('')}
        <button type="button" class="settings-quit" data-quit title="Stops Workbench's server and closes the window">${WB.icon('power')}<span>Quit Workbench</span></button></nav>
      <div class="settings-page" data-page></div>
    </div>` });
    dialog.element.classList.add('settings-dialog');
    const page = dialog.element.querySelector('[data-page]');
    const short = (path) => WB.esc(shortPath(path, view.config.home));

    // Pieces: every setting is a row in a group, its name and a short line on the left, its control on the right.

    const row = (title, text, control, tag = 'div') => `<${tag} class="set-row">
      <span class="set-text"><strong>${title}</strong>${text ? `<span>${text}</span>` : ''}</span>
      <span class="set-control">${control}</span></${tag}>`;
    const toggle = (key, on, title, text) => row(title, text,
      `<input type="checkbox" data-toggle="${key}" ${on ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>`, 'label');
    const folded = (key, summary, body) => `<details class="set-fold" data-fold="${WB.esc(key)}"${view.open.has(key) ? ' open' : ''}>
      <summary>${summary}</summary>${body}</details>`;
    const loading = '<p class="muted small"><span class="spinner"></span> Loading…</p>';
    const reveal = (path) => `<button class="button small" data-reveal="${WB.esc(path)}">Show in Finder</button>`;
    const remove = (data, index, title) => `<button class="icon-button" data-${data}="${index}" title="${title}">${WB.icon('x')}</button>`;
    const select = (attr, options, chosen) => `<select ${attr}>${options.map(([value, label]) =>
      `<option value="${WB.esc(value)}"${value === chosen ? ' selected' : ''}>${WB.esc(label)}</option>`).join('')}</select>`;

    // The parts modules add, opened for this window: each section fill, and the row fills of every section.
    const kit = {
      config: () => view.config, save, pick, render, showError: (error) => dialog.showError(error), page,
      rows: (id) => filledRows(id), row, toggle, folded, loading, reveal, remove, select, short,
    };
    const opened = (slot, item) => ({ slot, item, part: item.open ? WB.callFill(slot, item, 'open', kit) || {} : item });
    const parts = {};
    for (const s of sections) {
      const own = s.open ? opened('settings.sections', s) : null;
      const rows = WB.slotItems(`settings.rows.${s.id}`).map((item) => opened(`settings.rows.${s.id}`, item));
      parts[s.id] = { own, all: own ? [own, ...rows] : rows };
    }
    // Runs one part's function; one that throws is reported like a failed listener, and the others still run.
    function callPart({ slot, item, part }, name, ...args) {
      try {
        return part[name]?.(...args);
      } catch (error) {
        WB.listenerFailed(`${slot} (${item.id})`, error);
        return undefined;
      }
    }
    const filledRows = (id) => (parts[id]?.all || []).filter((p) => p !== parts[id].own)
      .map((p) => callPart(p, 'html', kit) || '').join('');
    // Offers an event to the parts of the section on show; true when one took it.
    const offer = (name, target) => (parts[view.section]?.all || []).some((p) => callPart(p, name, target) === true);

    // Sections

    const pages = {
      notifications: () => `
        <h4>Notifications</h4>
        <div class="set-group">
          ${filledRows('notifications')}
          ${toggle('notify', localStorage.getItem('workbench.notify') !== 'off', 'Mac notifications',
            "When Claude finishes or needs you while Workbench isn't in front.")}
        </div>`,

      chats: () => {
        const c = view.config;
        const chosen = Boolean(c.generalFolder);
        return `
        <h4>Chats</h4>
        <div class="set-group">
          ${row('New chats start in', "Change one chat's mode from its header.",
            select('data-mode', MODES, WB.newChatMode()), 'label')}
          ${row(`General chat folder <span class="set-tag">${chosen ? 'Chosen' : 'Automatic'}</span>`,
            `Where chats in the Chat view start. Pick the folder with your clones so Claude sees every repo.
             <code title="${WB.esc(c.generalFolderNow)}">${short(c.generalFolderNow)}</code>`,
            `<button class="button small" data-pick-general>Change…</button>
             ${chosen ? '<button class="button small" data-general-auto>Use automatic</button>' : ''}${reveal(c.generalFolderNow)}`)}
        </div>
        ${folded('told', 'Advanced: what chats are told', toldList())}`;
      },

      modules: () => {
        if (!view.modules) return `<h4>Modules</h4>${loading}`;
        const { modules, restartNeeded, leftBehind } = view.modules;
        return `
        <h4>Modules</h4>
        <p class="set-note">Each part of Workbench beyond its core can be turned off, and what it keeps stays. A change is
          used from the next restart.</p>
        ${restartNeeded ? `<div class="set-group">${row('Restart to apply', 'Modules were turned on or off since the server started.',
          '<button class="button small primary" data-restart>Restart server</button>')}</div>` : ''}
        <div class="set-group">
          ${modules.map(moduleRow).join('') || `<div class="set-row muted small">None yet: Workbench's features are still built in,
            and move into modules one at a time.</div>`}
        </div>
        ${leftBehind.length ? `<h5 class="set-head">Left behind</h5>
          <p class="set-note">Data of modules that are off or gone. Nothing is deleted with a module; it stays until you move it to the Trash.</p>
          <div class="set-group">${leftBehind.map((item) => row(`<code>${WB.esc(item.path)}</code>`,
            `From ${WB.esc(item.title)}${item.installed ? ' (off)' : ' (removed)'} · ${sizeText(item.size)}`,
            `<button class="button small" data-trash="${WB.esc(item.module)}" data-trash-path="${WB.esc(item.path)}">Move to Trash</button>`)).join('')}</div>` : ''}`;
      },
    };

    // Modules → one module: its switch, what it does, why it isn't running, and what it keeps.
    function moduleRow(m) {
      const trouble = m.state === 'failed' ? `<span class="set-tag bad">Didn't load</span>`
        : m.state === 'blocked' ? '<span class="set-tag">Waiting on another</span>' : '';
      const keeps = m.keeps.length ? `<span>Keeps ${m.keeps.map((k) => `<code>${WB.esc(k.path)}</code> (${sizeText(k.size)})`).join(', ')}</span>` : '';
      const why = m.why ? `<span class="${m.state === 'failed' ? 'error-text' : ''}">${WB.esc(m.why)}</span>` : '';
      return `<label class="set-row">
        <span class="set-text"><strong>${WB.esc(m.title)} ${trouble}</strong><span>${WB.esc(m.about)}</span>${why}${keeps}</span>
        <span class="set-control"><input type="checkbox" data-module="${WB.esc(m.name)}" ${m.savedOn ? 'checked' : ''}><span class="switch" aria-hidden="true"></span></span>
      </label>`;
    }

    // Chats → Advanced: each part of what chats are told, to rewrite.
    function toldList() {
      if (!view.scopes) {
        loadScopes();
        return loading;
      }
      const { every, scopes } = view.scopes;
      const part = (key, label, text, edited, chip = '') => row(
        `${WB.esc(label)}${chip}${edited ? ' <span class="set-tag">Rewritten</span>' : ''}`, WB.esc(text),
        `<button class="button small" data-told="${WB.esc(key)}">Rewrite…</button>`);
      return `<p class="set-note">A chat is told what every chat is told, then its kind's part, then facts like its ticket.</p>
        <div class="set-group">
          ${part(every.part, every.label, every.purpose, every.edited)}
          ${scopes.map((s) => part(s.scope, s.label, s.purpose, s.edited, ` <span class="chip small">${WB.esc(s.access)}</span>`)).join('')}
        </div>`;
    }

    function render() {
      dialog.element.querySelectorAll('[data-section]').forEach((button) => button.classList.toggle('on', button.dataset.section === view.section));
      const scroll = page.scrollTop;
      const own = parts[view.section]?.own;
      page.innerHTML = own ? callPart(own, 'html', kit) || '' : pages[view.section]();
      page.scrollTop = scroll;
      for (const s of sections) {
        const alert = s.id === 'modules' ? view.modules?.modules.some((m) => m.state === 'failed')
          : parts[s.id].own && callPart(parts[s.id].own, 'alert');
        dialog.element.querySelector(`[data-alert="${s.id}"]`).hidden = !alert;
      }
    }

    async function save(changes) {
      dialog.showError(null);
      try {
        await WB.api('/api/config', changes);
        view.config = await WB.api('/api/config');
        for (const id of Object.keys(parts)) parts[id].all.forEach((p) => callPart(p, 'saved', changes));
        render();
        WB.emit('settings-saved', changes);
        return true;
      } catch (error) {
        dialog.showError(error);
        return false;
      }
    }

    // Loads part of what a section shows into view[key] (once at a time), then draws the page again.
    async function load(key, fetch, fallback) {
      if (view.loading[key]) return;
      view.loading[key] = true;
      try {
        view[key] = await fetch();
      } catch (error) {
        view[key] = fallback;
        dialog.showError(error);
      }
      view.loading[key] = false;
      render();
    }
    const loadScopes = () => load('scopes', WB.loadScopes, { every: { part: 'every', label: 'Every chat', purpose: '', told: '' }, scopes: [] });
    const loadModules = () => load('modules', () => WB.api('/api/modules'), { modules: [], restartNeeded: false, leftBehind: [] });

    // What else turns on or off with a module: what it needs (on), or what needs it (off), among those saved as on.
    function goingWith(name, on) {
      const { modules } = view.modules;
      const found = new Set();
      const stack = [name];
      while (stack.length) {
        const current = stack.pop();
        const next = on ? modules.find((m) => m.name === current)?.needs || []
          : modules.filter((m) => m.needs.includes(current)).map((m) => m.name);
        for (const other of next) {
          const module = modules.find((m) => m.name === other);
          if (module && module.savedOn !== on && !found.has(other)) {
            found.add(other);
            stack.push(other);
          }
        }
      }
      return [...found].map((other) => modules.find((m) => m.name === other).title);
    }

    async function switchModule(input) {
      const name = input.dataset.module;
      const on = input.checked;
      const others = goingWith(name, on);
      const apply = async () => {
        view.modules = await WB.api('/api/modules/switch', { name, on });
        render();
      };
      if (!others.length) return apply().catch((error) => { dialog.showError(error); render(); });
      const title = view.modules.modules.find((m) => m.name === name).title;
      WB.dialog({
        title: on ? `Turn on ${title}?` : `Turn off ${title}?`,
        body: `<p>${on ? `${WB.esc(title)} needs ${WB.esc(others.join(', '))}, so ${others.length === 1 ? 'it turns' : 'they turn'} on too.`
          : `${WB.esc(others.join(', '))} ${others.length === 1 ? 'needs' : 'need'} ${WB.esc(title)}, so ${others.length === 1 ? 'it turns' : 'they turn'} off too.`}</p>
          <p class="muted small">Nothing they keep is deleted. Used from the next restart.</p>`,
        actions: [{ label: on ? 'Turn them on' : 'Turn them off', primary: true, run: apply }],
      });
      return render();
    }

    function trashData(button) {
      const { trash: module, trashPath: path } = button.dataset;
      WB.dialog({
        title: 'Move it to the Trash?',
        body: `<p>Moves <code>${WB.esc(path)}</code> from Workbench's data folder to the Trash. You can put it back from there.</p>`,
        actions: [{
          label: 'Move to Trash',
          busyLabel: 'Moving…',
          primary: true,
          run: async () => {
            await WB.api('/api/modules/trash', { module, path });
            view.modules = null;
            await loadModules();
          },
        }],
      });
    }

    function editTold(part) {
      const { every, scopes } = view.scopes;
      const entry = part === every.part ? every : scopes.find((s) => s.scope === part);
      WB.editTold({ part, label: part === every.part ? every.label : `${entry.label} chats`, text: entry.told, edited: entry.edited },
        () => loadScopes());
    }

    async function pick(prompt) {
      try {
        return await WB.pickFolder(prompt);
      } catch (error) {
        dialog.showError(error);
        return null;
      }
    }

    // `toggle` doesn't bubble, so it's caught on the way down.
    dialog.element.addEventListener('toggle', (event) => {
      const key = event.target.dataset?.fold;
      if (key) view.open[event.target.open ? 'add' : 'delete'](key);
    }, true);

    dialog.element.addEventListener('change', (event) => {
      const { target } = event;
      if (target.dataset.module) return switchModule(target);
      if (offer('change', target)) return undefined;
      if (target.dataset.toggle === 'notify') localStorage.setItem('workbench.notify', target.checked ? 'on' : 'off');
      if (target.matches('[data-mode]')) WB.setNewChatMode(target.value);
      return undefined;
    });

    dialog.element.addEventListener('submit', (event) => {
      event.preventDefault();
      offer('submit', event.target);
    });

    dialog.element.addEventListener('click', async (event) => {
      const target = event.target.closest('button');
      if (!target) return;
      const c = view.config;
      if (target.dataset.section) {
        view.section = target.dataset.section;
        dialog.showError(null);
        return render();
      }
      if (target.dataset.reveal) return WB.api('/api/reveal', { path: target.dataset.reveal }).catch((error) => dialog.showError(error));
      if (target.dataset.copy) {
        await navigator.clipboard.writeText(target.dataset.copy);
        target.textContent = 'Copied';
        return undefined;
      }
      if (target.dataset.told) return editTold(target.dataset.told);
      if (target.hasAttribute('data-quit')) return quit(false);
      if (target.hasAttribute('data-restart')) return WB.restartServer();
      if (target.dataset.trash) return trashData(target);
      if (target.hasAttribute('data-general-auto')) return save({ generalFolder: '' });
      if (target.hasAttribute('data-pick-general')) {
        const folder = await pick('Choose where general chats start (the folder that holds your clones)');
        return folder ? save({ generalFolder: shortPath(folder, c.home) }) : undefined;
      }
      offer('click', target);
      return undefined;
    });

    render();
    loadModules();
  }
  WB.openSettings = openSettings;

  // Quitting stops the server and closes the window. It only asks first when Claude is working in a chat.
  async function quit(force) {
    if (window.workbenchApp) {
      window.webkit.messageHandlers.quit.postMessage(null);
      return;
    }
    try {
      await WB.api('/api/quit', { force });
    } catch (error) {
      if (force) return WB.toast(WB.esc(error.message), 'error');
      WB.dialog({
        title: 'Quit Workbench?',
        body: `<p>${WB.esc(error.message)}</p><p class="muted small">You can pick the chat up again after the next start.</p>`,
        actions: [{ label: 'Quit anyway', primary: true, run: () => quit(true) }],
      });
      return;
    }
    document.body.innerHTML = `<div class="stopped"><img src="icon-192.png" alt="" width="72" height="72">
      <h2>Workbench stopped</h2><p class="muted">Open Workbench.app to start it again.</p></div>`;
    window.close();
  }
  WB.quit = quit;

  WB.on('ready', () => {
    WB.$('open-settings').addEventListener('click', () => openSettings());
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
})();

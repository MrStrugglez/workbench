// Settings, in sections down the left. Core's own:
//   Notifications  Mac notifications, after the rows modules add (slot settings.rows.notifications)
//   Chats          the mode new chats start in, the rows modules add (slot settings.rows.chats), and (folded away)
//                  what each kind of chat is told (scope.js rewrites it)
//   Modules        each module with what it does and keeps, to turn on or off (used from the next restart), any that
//                  failed to load and why, and data left behind by modules that are off or gone, to move to the Trash
// and between them the sections modules add (slot settings.sections: { id, label, icon, order, open(kit) }).
//
// A section or row fill may have open(kit), called each time Settings opens, answering the part drawn in this window
// (a fill without it is the part itself): { html(), change(target), submit(form), click(button), saved(changes),
// alert() }, all optional but html. change, submit and click answer true when the event was theirs; saved hears
// every change saved; alert() true puts a dot on its section. `kit` is Settings' pieces: config() (GET /api/config),
// save(changes), pick(prompt), render() (draws the window again, at once), showError(error), page, rows(section)
// (the html of a section's row fills, slot settings.rows.<section>), and row, toggle, folded, loading, reveal, remove,
// select, short to draw with. Parts are opened once the settings are in; until then the window shows it's waiting.
// A saved change is also emitted as 'settings-saved' (changes) for the rest of the page. Opening Settings while it's
// open shows the one already open. The window is drawn by settings-pages.js.
// Nothing about this Mac is written into Workbench: folders and the GitLab server are worked out on each Mac.
// Also registers the service worker that lets Chrome install Workbench as its own app.

(() => {
  const { html, render } = WB.ui;
  const CORE_SECTIONS = [
    { id: 'notifications', label: 'Notifications', icon: 'bell', order: 10 },
    { id: 'chats', label: 'Chats', icon: 'chat', order: 20 },
    { id: 'modules', label: 'Modules', icon: 'modules', order: 90 },
  ];
  const config = WB.resource('core config', { url: '/api/config' });
  let opened = null;

  // A component in a WB.dialog's body, taken out when the dialog closes.
  WB.mountInDialog = (dialog, element, component, props, label) => {
    const stop = WB.ui.mount(element, component, props, label);
    dialog.onClose(stop);
    return stop;
  };

  // The macOS folder picker (opened by the server, since a page can't see real paths). Resolves to the chosen
  // folder, or null when cancelled.
  WB.pickFolder = async (prompt) => (await WB.api('/api/pick-folder', { prompt })).path;

  const shortPath = (path, home) => (home && path && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path);

  // Pieces for modules' parts: every setting is a row in a group, its name and a short line on the left, its control
  // on the right.
  function drawers(view) {
    const row = (title, text, control, tag = 'div') => `<${tag} class="set-row">
      <span class="set-text"><strong>${title}</strong>${text ? `<span>${text}</span>` : ''}</span>
      <span class="set-control">${control}</span></${tag}>`;
    return {
      row,
      toggle: (key, on, title, text) => row(title, text,
        `<input type="checkbox" data-toggle="${key}" ${on ? 'checked' : ''}><span class="switch" aria-hidden="true"></span>`, 'label'),
      folded: (key, summary, body) => `<details class="set-fold" data-fold="${WB.esc(key)}"${view.open.has(key) ? ' open' : ''}>
        <summary>${summary}</summary>${body}</details>`,
      loading: '<p class="muted small"><span class="spinner"></span> Loading…</p>',
      reveal: (path) => `<button class="button small" data-reveal="${WB.esc(path)}">Show in Finder</button>`,
      remove: (data, index, title) => `<button class="icon-button" data-${data}="${index}" title="${title}">${WB.icon('x')}</button>`,
      select: (attr, options, chosen) => `<select ${attr}>${options.map(([value, label]) =>
        `<option value="${WB.esc(value)}"${value === chosen ? ' selected' : ''}>${WB.esc(label)}</option>`).join('')}</select>`,
      short: (path) => WB.esc(shortPath(path, view.config?.home)),
    };
  }

  function openSettings(section = 'notifications') {
    if (opened?.dialog.element.isConnected) return opened.show(section);
    // `open`: the folded parts left open, so they stay open when the page is drawn again.
    const view = { section, config: null, failed: null, scopes: null, modules: null, modulesError: null, loading: {}, open: new Set() };
    const sections = [...CORE_SECTIONS, ...WB.slotItems('settings.sections')].sort((a, b) => a.order - b.order);
    if (!sections.some((s) => s.id === view.section)) view.section = sections[0].id;
    const dialog = WB.dialog({ title: 'Settings', wide: true, bare: true, body: '<div class="settings"></div>' });
    dialog.element.classList.add('settings-dialog');
    const root = dialog.element.querySelector('.settings');
    const parts = {};

    const kit = {
      config: () => view.config, save, pick, render: draw, showError: (error) => dialog.showError(error),
      get page() { return root.querySelector('[data-page]'); },
      rows: (id) => rowParts(id).map((p) => p.made).join(''), ...drawers(view),
    };

    // Runs one part's function; one that throws is reported like a failed listener, and the others still run.
    function callPart({ slot, item, part }, name, ...args) {
      try {
        return part[name]?.(...args);
      } catch (error) {
        WB.listenerFailed(`${slot} (${item.id})`, error);
        return undefined;
      }
    }

    // The parts modules add, opened for this window: each section fill, and the row fills of every section.
    function openParts() {
      const open = (slot, item) => ({ slot, item, part: item.open ? WB.callFill(slot, item, 'open', kit) || {} : item });
      for (const s of sections) {
        const own = s.open ? open('settings.sections', s) : null;
        const rows = WB.slotItems(`settings.rows.${s.id}`).map((item) => open(`settings.rows.${s.id}`, item));
        parts[s.id] = { own, all: own ? [own, ...rows] : rows };
      }
    }
    const rowParts = (id) => (parts[id]?.all || []).filter((p) => p !== parts[id].own)
      .map((p) => ({ key: p.item.id, made: callPart(p, 'html', kit) || '' }));
    // Offers an event to the parts of the section on show; true when one took it.
    const offer = (name, target) => (parts[view.section]?.all || []).some((p) => callPart(p, name, target) === true);

    function alerts() {
      const found = {};
      for (const s of sections) {
        found[s.id] = s.id === 'modules' ? view.modules?.modules.some((m) => m.state === 'failed')
          : parts[s.id]?.own && callPart(parts[s.id].own, 'alert');
      }
      return found;
    }

    // Draws the window again, at once (a part may look in kit.page straight after).
    function draw() {
      if (!root.isConnected) return;
      const own = view.config && parts[view.section]?.own;
      render(html`<${WB.settingsPages.Body} view=${view} sections=${sections} alerts=${alerts()}
        own=${own ? () => callPart(own, 'html', kit) || '' : null} rows=${rowParts} retry=${start}
        loadScopes=${loadScopes} retryModules=${loadModules} />`, root);
    }

    async function start() {
      view.failed = null;
      draw();
      try {
        view.config = await config.reload();
      } catch (error) {
        view.failed = error;
        return draw();
      }
      openParts();
      draw();
      return loadModules();
    }

    async function save(changes) {
      dialog.showError(null);
      try {
        await WB.api('/api/config', changes);
        view.config = await config.reload();
        for (const id of Object.keys(parts)) parts[id].all.forEach((p) => callPart(p, 'saved', changes));
        draw();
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
        view[`${key}Error`] = null;
      } catch (error) {
        view[key] = fallback;
        view[`${key}Error`] = error;
        dialog.showError(error);
      }
      view.loading[key] = false;
      draw();
    }
    const loadScopes = () => load('scopes', WB.loadScopes, { every: { part: 'every', label: 'Every chat', purpose: '', told: '' }, scopes: [] });
    const loadModules = () => load('modules', () => WB.api('/api/modules'), null);

    async function pick(prompt) {
      try {
        return await WB.pickFolder(prompt);
      } catch (error) {
        dialog.showError(error);
        return null;
      }
    }

    const actions = WB.settingsActions({ view, dialog, draw, loadModules, loadScopes });

    // `toggle` doesn't bubble, so it's caught on the way down.
    dialog.element.addEventListener('toggle', (event) => {
      const key = event.target.dataset?.fold;
      if (!key) return;
      const was = view.open.has(key);
      view.open[event.target.open ? 'add' : 'delete'](key);
      if (was !== event.target.open) draw();
    }, true);

    dialog.element.addEventListener('change', (event) => {
      const { target } = event;
      if (target.dataset.module) return actions.switchModule(target);
      if (offer('change', target)) return undefined;
      if (target.dataset.toggle === 'notify') localStorage.setItem('workbench.notify', target.checked ? 'on' : 'off');
      if (target.matches('[data-mode]')) WB.setNewChatMode(target.value);
      return undefined;
    });

    dialog.element.addEventListener('submit', (event) => {
      event.preventDefault();
      offer('submit', event.target);
    });

    dialog.element.addEventListener('click', (event) => {
      const target = event.target.closest('button');
      if (!target) return undefined;
      if (target.dataset.section) return show(target.dataset.section);
      if (actions.click(target)) return undefined;
      offer('click', target);
      return undefined;
    });

    function show(next) {
      if (sections.some((s) => s.id === next) && next !== view.section) {
        view.section = next;
        dialog.showError(null);
        draw();
      }
      root.querySelector('.settings-nav button.on')?.focus();
    }

    // Closed: the window's components go too.
    const closing = new MutationObserver(() => {
      if (dialog.element.isConnected) return;
      closing.disconnect();
      render(null, root);
    });
    closing.observe(document.body, { childList: true });
    opened = { dialog, show };
    start();
    return undefined;
  }
  WB.openSettings = openSettings;

  WB.on('ready', () => {
    WB.$('open-settings').addEventListener('click', () => openSettings());
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch((error) => WB.quiet(error, 'installing the service worker'));
  });
})();

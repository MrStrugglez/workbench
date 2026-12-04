// The Workbench control centre: a chat that changes Workbench itself (the chat panel moves here while this view is
// open), what has changed and how to apply it (reload the page, restart the server, rebuild the app), checks to run
// first (Workbench's own tests, and a syntax check of the page's scripts), and the server's log.

(() => {
  const INFO_EVERY_MS = 3000;
  const LOG_EVERY_MS = 5000;
  const BADGE_EVERY_MS = 15000;
  const pageLoadedAt = Date.now();
  const timers = [];
  // The last result of each check, kept while you look at other views: { running, result, error }.
  const checks = { tests: {}, page: {} };

  WB.reloadWorkbench = loadInfo;

  WB.fill('rail', { id: 'workbench', label: 'Workbench', icon: 'wrench', group: 'bottom', title: 'Workbench: change this app' });
  WB.fill('chat.places', {
    id: 'workbench', view: 'workbench', label: 'Workbench', about: 'Workbench itself', icon: 'workbench',
    placeholder: 'Ask Claude to change Workbench',
    empty: () => `<div class="chat-empty"><p><strong>Change Workbench</strong></p>
      <p class="muted small">Ask for a change below. Claude works in Workbench's own folder; when it's done, use Reload or Restart
      on the left to see it.</p></div>`,
  });

  async function loadInfo() {
    try {
      const info = await WB.api('/api/workbench');
      WB.state.workbench = info;
      renderChanges(info);
      updateBadge(info);
      WB.emit('place-loaded', { scope: 'workbench', info });
    } catch {
    }
  }

  const pending = (info) => ({ page: info.changed.web > pageLoadedAt, server: info.changed.server, app: info.changed.app });

  function updateBadge(info) {
    const changes = pending(info);
    WB.rail.mark('workbench', 'has-changes', changes.page || changes.server || changes.app);
  }

  function renderChanges(info) {
    const host = WB.$('wb-changes');
    if (!host) return;
    const changes = pending(info);
    const row = (changed, name, upToDate, changedText, action, label, note) => `<div class="apply-row${changed ? ' changed' : ''}">
      <div class="apply-text"><strong>${name}</strong><span class="muted small">${changed ? changedText : upToDate}</span></div>
      <button class="button small${changed ? ' primary' : ''}" data-apply="${action}" title="${WB.esc(note)}">${label}</button></div>`;
    host.innerHTML = row(changes.page, 'Page', 'Up to date', 'Changed since this page loaded', 'reload', 'Reload page', 'Loads the new page files (Cmd+R does the same)')
      + row(changes.server, 'Server', `Running since ${new Date(info.startedAt).toLocaleTimeString([], { timeStyle: 'short' })}`,
        'Server code changed: restart to use it', 'restart', 'Restart server', 'Restarts the server; chats pick up again afterwards')
      + row(changes.app, 'Mac app', 'Up to date', 'App code changed: rebuild, then reopen Workbench', 'rebuild', 'Rebuild app', 'Builds Workbench.app again');
    WB.$('wb-root').textContent = info.root;
  }

  async function loadLog() {
    const host = WB.$('wb-log');
    if (!host) return;
    try {
      const { log } = await WB.api('/api/workbench/log?lines=200');
      const atBottom = host.scrollHeight - host.scrollTop - host.clientHeight < 30;
      host.textContent = log || 'Nothing logged yet.';
      if (atBottom) host.scrollTop = host.scrollHeight;
    } catch {
    }
  }

  // Applying changes. Restarting is also how Settings → Modules applies a module turned on or off.

  WB.restartServer = () => restart(false);

  async function restart(force) {
    try {
      await WB.api('/api/workbench/restart', { force });
    } catch (error) {
      if (force) return WB.toast(WB.esc(error.message), 'error');
      WB.dialog({
        title: 'Restart the server?',
        body: `<p>${WB.esc(error.message)}</p>`,
        actions: [{ label: 'Restart anyway', primary: true, run: () => restart(true) }],
      });
      return;
    }
    const cover = document.createElement('div');
    cover.className = 'restarting';
    cover.innerHTML = '<div><span class="spinner"></span> Restarting the server…</div>';
    document.body.append(cover);
    const before = WB.state.workbench?.startedAt;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      try {
        const info = await WB.api('/api/workbench');
        if (info.startedAt !== before) return location.reload();
      } catch {
      }
    }
    cover.innerHTML = "<div>The server didn't come back. Quit and reopen Workbench, and check the log.</div>";
  }

  async function rebuild(button) {
    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> Building…';
    try {
      const result = await WB.api('/api/workbench/rebuild', {});
      WB.dialog({
        title: result.ok ? 'App rebuilt' : 'The build failed',
        body: `${result.ok ? '<p>Quit Workbench and open it again to use the new app.</p>' : ''}<pre class="build-output">${WB.esc(result.output)}</pre>`,
        actions: [],
        wide: true,
      });
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
    loadInfo();
  }

  // Checks before applying

  const CHECKS = {
    tests: { name: 'Tests', label: 'Run tests', idle: 'Runs the tests in tests/', url: '/api/workbench/tests' },
    page: { name: 'Page scripts', label: 'Check page', idle: 'Checks the syntax of every script in web/', url: '/api/workbench/check-page' },
  };

  function checkRow(which) {
    const { name, label, idle } = CHECKS[which];
    const { running, result, error } = checks[which];
    const text = error || result?.summary || idle;
    const tone = error || (result && !result.ok) ? 'error-text' : result ? 'ok-text' : 'muted';
    const details = result?.output && !running ? `<div class="check-details"><pre class="build-output">${WB.esc(result.output)}</pre></div>` : '';
    return `<div class="apply-row"><div class="apply-text"><strong>${name}</strong>
        <span class="small ${tone}">${running ? '<span class="spinner"></span> Checking…' : WB.esc(text)}</span></div>
      <button class="button small" data-check="${which}"${running ? ' disabled' : ''}>${label}</button></div>${details}`;
  }

  function renderChecks() {
    const host = WB.$('wb-checks');
    if (!host) return;
    host.innerHTML = checkRow('tests') + checkRow('page');
  }

  async function runCheck(which) {
    const check = checks[which];
    if (check.running) return;
    Object.assign(check, { running: true, error: null });
    renderChecks();
    try {
      check.result = await WB.api(CHECKS[which].url, {});
    } catch (error) {
      check.error = error.message;
    }
    check.running = false;
    renderChecks();
  }

  function onClick(event) {
    const check = event.target.closest('[data-check]');
    if (check) return runCheck(check.dataset.check);
    const button = event.target.closest('[data-apply]');
    if (!button) return;
    if (button.dataset.apply === 'reload') location.reload();
    if (button.dataset.apply === 'restart') restart(false);
    if (button.dataset.apply === 'rebuild') rebuild(button);
  }

  WB.on('place-chat-started', (scope) => {
    if (scope === 'workbench') loadInfo();
  });

  WB.registerView('workbench', {
    mount(element) {
      element.innerHTML = `<div class="control">
        <div class="control-side">
          <section class="dash-card">
            <h2>Apply changes</h2>
            <div id="wb-changes"><p class="muted small"><span class="spinner"></span> Checking…</p></div>
            <p class="muted small control-root">Folder: <code id="wb-root"></code></p>
          </section>
          <section class="dash-card">
            <h2>Check first</h2>
            <div id="wb-checks" class="check-rows"></div>
          </section>
          <section class="dash-card control-log-card">
            <h2>Server log</h2>
            <pre class="server-log" id="wb-log">Loading…</pre>
          </section>
        </div>
        <div class="control-chat" id="wb-chat-slot"></div>
      </div>`;
      element.addEventListener('click', onClick);
      WB.borrowChat(WB.$('wb-chat-slot'), 'workbench');
      renderChecks();
      loadInfo();
      loadLog();
      timers.push(setInterval(loadInfo, INFO_EVERY_MS), setInterval(loadLog, LOG_EVERY_MS));
    },
    unmount(element) {
      timers.splice(0).forEach(clearInterval);
      element.removeEventListener('click', onClick);
      WB.returnChat();
    },
  });

  // Elsewhere in the app, the rail's Workbench icon shows a dot when changes are waiting to be applied.
  setInterval(() => {
    if (!document.hidden && WB.state.view !== 'workbench') loadInfo();
  }, BADGE_EVERY_MS);
})();

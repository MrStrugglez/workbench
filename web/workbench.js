// The Workbench control centre: a chat that changes Workbench itself (the chat panel moves here while this view is
// open), what has changed and how to apply it (reload the page, restart the server, rebuild the app), the modules that
// didn't load, the changed files by part (core or a module) with what each still needs, checks to run
// first (Workbench's own tests, and a syntax check of the page's scripts), and the server's log.
// Workbench's state is the 'core workbench' resource: asked every few seconds while this view is open, every 15
// elsewhere (for the rail's dot), and at once when a Workbench chat finishes a turn, since that's when files changed.

(() => {
  const { html, useEffect, useAction } = WB.ui;
  const pageLoadedAt = Date.now();

  const info = WB.resource('core workbench', {
    url: '/api/workbench',
    every: () => (WB.state.view === 'workbench' ? 3000 : 15000),
  });
  const serverLog = WB.resource('core workbench log', { url: '/api/workbench/log?lines=200', every: 5000 });
  WB.reloadWorkbench = () => info.reload().catch((error) => WB.quiet(error, 'checking Workbench'));

  WB.fill('rail', { id: 'workbench', label: 'Workbench', icon: 'wrench', group: 'bottom', title: 'Workbench: change this app' });
  WB.fill('chat.places', {
    id: 'workbench', view: 'workbench', label: 'Workbench', about: 'Workbench itself', icon: 'workbench',
    placeholder: 'Ask Claude to change Workbench',
    empty: () => `<div class="chat-empty"><p><strong>Change Workbench</strong></p>
      <p class="muted small">Ask for a change below. Claude works in Workbench's own folder; when it's done, use Reload or Restart
      on the left to see it.</p></div>`,
  });

  const pending = (data) => ({
    page: data.changed.web > pageLoadedAt, server: data.changed.server || data.modules.restartNeeded, app: data.changed.app,
  });

  // Every change: the place's chats for the chat panel, and the rail's dot when changes are waiting to be applied.
  function heard(state) {
    if (state.status !== 'ready' || state.data === WB.state.workbench) return;
    WB.state.workbench = state.data;
    const changes = pending(state.data);
    WB.ui.untracked(() => {
      WB.rail.mark('workbench', 'has-changes', changes.page || changes.server || changes.app);
      WB.emit('place-loaded', { scope: 'workbench', info: state.data });
    });
  }

  // Applying changes. Restarting is also how Settings → Modules applies a module turned on or off.

  WB.restartServer = () => restart(false);

  function Cover({ failed }) {
    return html`<div>${failed ? "The server didn't come back. Quit and reopen Workbench, and check the log."
      : html`<span class="spinner"></span> Restarting the server…`}</div>`;
  }

  async function restart(force) {
    try {
      await WB.api('/api/workbench/restart', { force });
    } catch (error) {
      if (force) throw error;
      WB.dialog({
        title: 'Restart the server?',
        body: `<p>${WB.esc(error.message)}</p>`,
        actions: [{ label: 'Restart anyway', primary: true, run: () => restart(true) }],
      });
      return;
    }
    const cover = document.createElement('div');
    cover.className = 'restarting';
    document.body.append(cover);
    WB.ui.render(html`<${Cover} />`, cover);
    const before = WB.state.workbench?.startedAt;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      try {
        const now = await WB.api('/api/workbench');
        if (now.startedAt !== before) return location.reload();
      } catch (error) {
        WB.quiet(error, 'waiting for the server to come back');
      }
    }
    WB.ui.render(html`<${Cover} failed />`, cover);
  }

  const run = (task) => task().catch((error) => WB.toast(WB.esc(error.message), 'error'));

  function ApplyRow({ changed, name, upToDate, changedText, label, note, onClick, busy }) {
    return html`<div class=${`apply-row${changed ? ' changed' : ''}`}>
      <div class="apply-text"><strong>${name}</strong><span class="muted small">${changed ? changedText : upToDate}</span></div>
      <button class=${`button small${changed ? ' primary' : ''}`} title=${note} disabled=${busy} aria-busy=${busy ? 'true' : null}
        onClick=${onClick}>${busy ? html`<span class="spinner"></span>` : null}${label}</button></div>`;
  }

  function Modules({ modules: { on, trouble } }) {
    const failed = trouble.filter((m) => m.state === 'failed').length;
    const summary = failed ? `${failed} didn't load` : trouble.length ? `${on} on, ${trouble.length} waiting on one that's off` : `${on} on, all loaded`;
    return html`<div class="control-modules"><div class="apply-row"><div class="apply-text"><strong>Modules</strong>
        <span class=${`small ${failed ? 'error-text' : 'muted'}`}>${summary}</span></div>
      <button class="button small" title="Settings → Modules" onClick=${() => WB.openSettings('modules')}>Modules…</button></div>
      ${trouble.map((m) => html`<div class="module-trouble" key=${m.name || m.title}>
        <span class=${`set-tag${m.state === 'failed' ? ' bad' : ''}`}>${m.state === 'failed' ? "Didn't load" : 'Blocked'}</span>
        <div><strong>${m.title}</strong><span class=${`small ${m.state === 'failed' ? 'error-text' : 'muted'}`}>${m.why}</span></div></div>`)}</div>`;
  }

  function Apply({ data }) {
    const changes = pending(data);
    const rebuild = useAction(() => WB.api('/api/workbench/rebuild', {}), { then: [info] });
    const build = async () => {
      const result = await rebuild.run();
      if (!result) return;
      WB.dialog({
        title: result.ok ? 'App rebuilt' : 'The build failed',
        body: `${result.ok ? '<p>Quit Workbench and open it again to use the new app.</p>' : ''}<pre class="build-output">${WB.esc(result.output)}</pre>`,
        actions: [],
        wide: true,
      });
    };
    useEffect(() => {
      if (rebuild.error) WB.toast(WB.esc(rebuild.error.message), 'error');
    }, [rebuild.error]);
    const started = new Date(data.startedAt).toLocaleTimeString([], { timeStyle: 'short' });
    return html`<div>
        <${ApplyRow} changed=${changes.page} name="Page" upToDate="Up to date" changedText="Changed since this page loaded"
          label="Reload page" note="Loads the new page files (Cmd+R does the same)" onClick=${() => location.reload()} />
        <${ApplyRow} changed=${changes.server} name="Server" upToDate=${`Running since ${started}`}
          changedText=${data.changed.server ? 'Server code changed: restart to use it' : 'Modules switched in Settings: restart to use them'}
          label="Restart server" note="Restarts the server; chats pick up again afterwards" onClick=${() => run(() => restart(false))} />
        <${ApplyRow} changed=${changes.app} name="Mac app" upToDate="Up to date" changedText="App code changed: rebuild, then reopen Workbench"
          label=${rebuild.busy ? 'Building…' : 'Rebuild app'} note="Builds Workbench.app again" onClick=${build} busy=${rebuild.busy} />
      </div>
      <${Modules} modules=${data.modules} />
      <p class="muted small control-root">Folder: <code>${data.root}</code></p>`;
  }

  WB.workbenchParts = { info, serverLog, pageLoadedAt, heard, Apply };
})();

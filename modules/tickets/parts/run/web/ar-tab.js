// A ticket's Run tab, where its app and tasks run and are watched, from the folder its branch is checked out in: the
// head (Run with its configuration and device, ar-pick.js, or the app starting or running, ar-live.js, each with the
// Log button for the log's drawer, ar-drawer.js), then the Tasks on the left (ar-tasks.js) and the device beside them
// (ar-screen.js). It fills the window under the tabs. A start or task watched here that fails opens the log. It's drawn into the tab's pane while the tab is shown, and
// A.onRunTab says whether it is (the bar above the title hides then). With the focus in it, r hot reloads and
// Shift R hot restarts, as in `flutter run`.

(() => {
  const { html, signal, useRef, useEffect, useResource, Skeleton, ErrorPanel, Empty } = WB.ui;
  const A = WB.appRun;
  const onRunTab = signal(false);

  WB.fill('ticket.tabs', { id: 'run', label: 'Run', order: 15 });

  let drawnIn = null;

  function stop() {
    if (!drawnIn) return;
    WB.ui.render(null, drawnIn);
    drawnIn = null;
  }

  function show() {
    const pane = WB.$('ws-run');
    const ticket = WB.selectedTicket?.();
    const ws = WB.state.workspace;
    if (drawnIn && drawnIn !== pane) stop();
    if (!pane || pane.hidden || !ticket || !ws) return;
    drawnIn = pane;
    WB.ui.mount(pane, RunTab, { ticket, ws }, 'the Run tab');
  }

  WB.on('tab-shown', (tab) => {
    onRunTab.value = tab === 'run';
    if (tab === 'run') show();
    else stop();
  });
  WB.on('workspace-loaded', () => { if (drawnIn) show(); });
  WB.on('ticket-selected', () => { onRunTab.value = false; });

  function RunTab({ ticket, ws }) {
    if (!ws.checkedOut || !ws.folder) {
      return html`<div class="ar-tab-note"><${Empty} text="Check out the ticket's branch to run its app here." /></div>`;
    }
    return html`<${RunPage} key=${ws.folder} ticket=${ticket} folder=${ws.folder} />`;
  }

  // A run seen here that ends in failure opens the log on it: that's where the reason is.
  function useOpenOnFailure(folder, runs) {
    const was = useRef({});
    useEffect(() => {
      const before = was.current;
      const failed = runs.find((r) => r.state === 'failed' && A.isLive(before[r.id]));
      if (failed) A.openLog(folder, failed.id);
      was.current = Object.fromEntries(runs.map((r) => [r.id, r]));
    }, [runs.map((r) => r.state).join()]);
  }

  function RunPage({ ticket, folder }) {
    const options = useResource(A.options(folder));
    const found = useResource(A.devices(folder));
    const data = useResource(A.run).data;
    const opts = options.data;
    const runs = A.runsIn(data, opts?.folder);
    useOpenOnFailure(opts?.folder, runs);
    if (!opts) {
      return html`<div class="ar-tab-note">${options.status === 'failed'
        ? html`<${ErrorPanel} error=${options.error} title="Couldn't read this folder's launch configurations" retry=${() => A.options(folder).reload()} />`
        : html`<${Skeleton} kind="text" />`}</div>`;
    }
    if (!opts.configs.length && !opts.tasks.length && !opts.tasksError) {
      return html`<div class="ar-tab-note"><${Empty} text="This folder has no Flutter launch configuration in .vscode/launch.json, and no tasks." /></div>`;
    }
    const now = data?.app;
    const mine = A.appIn(data, opts.folder);
    const live = A.isLive(mine);
    const tone = live ? mine.state : mine?.state === 'failed' ? 'failed' : 'idle';
    const choice = A.choiceFor(ticket.project, opts, found.data?.devices);
    return html`<section class="ar-tab" aria-label="Run the app" onKeyDown=${A.keys}>
      <header class=${`ar-launch ar-${tone}`}>
        ${!opts.configs.length ? html`<div class="ar-head"><span class="muted">No Flutter launch configuration in .vscode/launch.json: only its tasks run here.</span>
            <span class="ar-end"><${A.LogToggle} folder=${opts.folder} /></span></div>`
          : live ? html`<div class="ar-head"><${A.Live} now=${mine} folder=${opts.folder} /></div>`
            : html`<${A.Picker} ticket=${ticket} opts=${opts} found=${found} now=${now} />`}
      </header>
      <div class="ar-cols">
        <${A.TaskList} ticket=${ticket} opts=${opts} runs=${runs} choice=${choice} />
        <${A.Screen} now=${mine} />
      </div>
    </section>`;
  }

  Object.assign(A, { onRunTab, RunTab });
})();

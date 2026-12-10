// The slim Run bar at the top of a ticket's page (slot ticket.top, above the title), only while something of the
// folder its branch is checked out in runs, or after its app failed (until you close it or run again), and not on the
// Run tab itself. One line, tinted with the run's tone (blue while the app starts, green while it runs, red when it
// failed): how the app is doing with hot reload, hot restart and stop, the tasks running, Log (the log's drawer) and Open, for the Run tab.
// It also counts what runs on the Run tab's label. r hot reloads and Shift R hot restarts with the focus in it.

(() => {
  const { html, signal, useEffect, useResource, Icon } = WB.ui;
  const A = WB.appRun;
  const closed = signal(null);  // the failed run whose bar was closed

  function Band({ ws }) {
    if (!ws?.checkedOut || !ws.folder) return null;
    return html`<${RunBar} key=${ws.folder} folder=${ws.folder} />`;
  }

  function RunBar({ folder }) {
    const data = useResource(A.run).data;
    const where = useResource(A.options(folder)).data?.folder || folder;  // as the server spells it
    const app = A.appIn(data, where);
    const tasks = A.runsIn(data, where).filter((r) => r.kind === 'task' && A.isLive(r));
    const failed = app?.state === 'failed' && closed.value !== app.id;
    const count = tasks.length + (A.isLive(app) ? 1 : 0);
    useEffect(() => { WB.emit('tab-count', { tab: 'run', count }); }, [count]);
    if (A.onRunTab.value || (!count && !failed)) return null;
    const tone = A.isLive(app) ? app.state : failed ? 'failed' : 'running';
    return html`<section class=${`ar-band ar-${tone}`} aria-label="Running" onKeyDown=${A.keys}>
      <div class="ar-head">
        ${A.isLive(app) ? html`<${A.Live} now=${app} />` : failed ? html`<${Failed} app=${app} />` : null}
        ${tasks.map((task) => html`<span key=${task.id} class="ar-task" title=${task.label}><span class="spinner"></span>
          ${A.taskName(task.step || task.label)}…${task.by === 'claude' ? html` <${Icon} name="sparkle" />` : null}</span>`)}
        <span class="ar-band-end">
          <${A.LogToggle} folder=${where} />
          <button type="button" class="link-button small" onClick=${() => WB.showWorkspaceTab('run')}>Open Run</button>
          ${failed && !A.isLive(app) ? html`<button type="button" class="icon-button ar-band-x" aria-label="Close" title="Close"
            onClick=${() => { closed.value = app.id; }}><${Icon} name="x" /></button>` : null}
        </span>
      </div>
    </section>`;
  }

  function Failed({ app }) {
    return html`<span class="ar-headline ar-bad">✕ The app failed${app.failedStep ? ` while ${app.failedStep.toLowerCase()}` : ''}</span>
      <span class="ar-what">${app.error || ''}</span>`;
  }

  WB.fill('ticket.top', { id: 'app-run', order: 10, component: Band });
})();

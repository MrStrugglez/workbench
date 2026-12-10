// The Workbench view (workbench.js has its state and Apply changes): what changed by part, the checks to run first,
// the server's log, and the chat panel beside them. A check's last result stays while you look at other views.

(() => {
  const { html, signal, useEffect, useLayoutEffect, useRef, useResource, useAction, Loaded } = WB.ui;
  const { info, serverLog, pageLoadedAt, Apply } = WB.workbenchParts;

  // What changed: uncommitted files and those still waiting to be applied, grouped by part, newest first.

  const APPLY = { reload: 'Reload', restart: 'Restart', rebuild: 'Rebuild' };
  const GIT = { M: 'edited', A: 'new', '??': 'new', D: 'deleted', R: 'renamed', '': 'committed' };

  function waiting(file, data) {
    const since = { reload: pageLoadedAt, restart: data.startedAt, rebuild: data.appBuiltAt }[file.apply];
    return since !== undefined && file.changedAt > since;
  }

  function partTitle(part) {
    if (part === 'core') return 'Core';
    return (window.WB_MODULES || []).find((m) => m.name === part)?.title || part;
  }

  function FileRow({ file, data }) {
    const name = file.part === 'core' ? file.path : file.path.split('/').slice(2).join('/');
    return html`<div class="changed-file"><a class="file-link" href="#" data-file=${file.path} title=${file.path}>${name}</a>
      <span class="small muted">${GIT[file.git] || file.git}</span>
      ${waiting(file, data) ? html`<span class="set-tag warn" title=${`Not in use until you ${APPLY[file.apply].toLowerCase()}`}>${APPLY[file.apply]}</span>` : null}</div>`;
  }

  const shownFiles = (data) => data.files.filter((file) => file.git || waiting(file, data));

  function Files({ data }) {
    const shown = shownFiles(data);
    const parts = [...new Set(shown.map((file) => file.part))].sort((a, b) => (a === 'core' ? -1 : b === 'core' ? 1 : a.localeCompare(b)));
    if (!shown.length) return html`<p class="muted small">Nothing uncommitted, and nothing waiting to be applied.</p>`;
    return html`<div class="changed-files" data-file-root=${data.root}>
      ${parts.map((part) => html`<div class="changed-part" key=${part}>
        <h3>${partTitle(part)}${part === 'core' ? null : html` <span class="muted small">module</span>`}</h3>
        ${shown.filter((file) => file.part === part).map((file) => html`<${FileRow} key=${file.path} file=${file} data=${data} />`)}</div>`)}
      ${data.more ? html`<p class="muted small">And ${data.more} more.</p>` : null}</div>`;
  }

  function ChangedCard() {
    const state = useResource(info);
    const uncommitted = state.data ? shownFiles(state.data).filter((file) => file.git).length : 0;
    return html`<section class="card">
      <h2>What changed <span class="muted small">${uncommitted ? `${uncommitted} uncommitted` : ''}</span></h2>
      <${Loaded} resource=${info} skeleton="rows" failed="Couldn't check what changed">${(data) => html`<${Files} data=${data} />`}<//>
    </section>`;
  }

  // Checks before applying: each one's last result ({ result } or { error }), kept between visits.

  const CHECKS = {
    tests: { name: 'Tests', label: 'Run tests', idle: 'Runs the tests in tests/', url: '/api/workbench/tests' },
    page: { name: 'Page scripts', label: 'Check page', idle: 'Checks the syntax of every script in web/', url: '/api/workbench/check-page' },
  };
  const results = { tests: signal({}), page: signal({}) };

  function CheckRow({ which }) {
    const { name, label, idle, url } = CHECKS[which];
    const last = results[which];
    const check = useAction(async () => {
      last.value = {};
      try {
        last.value = { result: await WB.api(url, {}) };
      } catch (error) {
        last.value = { error };
        throw error;
      }
    }, { key: `workbench check ${which}` });
    const { result, error } = last.value;
    const text = error?.message || result?.summary || idle;
    const tone = error || (result && !result.ok) ? 'error-text' : result ? 'ok-text' : 'muted';
    return html`<div class="apply-row"><div class="apply-text"><strong>${name}</strong>
        <span class=${`small ${tone}`}>${check.busy ? html`<span class="spinner"></span> Checking…` : text}</span></div>
      <button class="button small" disabled=${check.busy} aria-busy=${check.busy ? 'true' : null} onClick=${() => check.run()}>${label}</button></div>
      ${result?.output && !check.busy ? html`<div class="check-details"><pre class="build-output">${result.output}</pre></div>` : null}`;
  }

  // The server's log, kept at its end while you're there.
  function ServerLog() {
    const element = useRef(null);
    const atBottom = useRef(true);
    useLayoutEffect(() => {
      if (atBottom.current && element.current) element.current.scrollTop = element.current.scrollHeight;
    });
    const scrolled = (event) => {
      const box = event.currentTarget;
      atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    };
    return html`<${Loaded} resource=${serverLog} skeleton="text" failed="Couldn't read the server's log" class="control-log">
      ${(data) => html`<pre class="server-log" ref=${element} onScroll=${scrolled}>${data.log || 'Nothing logged yet.'}</pre>`}<//>`;
  }

  function WorkbenchView() {
    const slot = useRef(null);
    useEffect(() => {
      WB.borrowChat(slot.current, 'workbench');
      return () => WB.returnChat();
    }, []);
    return html`<div class="control">
      <div class="control-side">
        <section class="card">
          <h2>Apply changes</h2>
          <${Loaded} resource=${info} skeleton="rows" failed="Couldn't check Workbench">${(data) => html`<${Apply} data=${data} />`}<//>
        </section>
        <${ChangedCard} />
        <section class="card">
          <h2>Check first</h2>
          <div class="check-rows"><${CheckRow} which="tests" /><${CheckRow} which="page" /></div>
        </section>
        <section class="card control-log-card">
          <h2>Server log</h2>
          <${ServerLog} />
        </section>
      </div>
      <div class="control-chat" ref=${slot}></div>
    </div>`;
  }

  WB.registerView('workbench', { component: WorkbenchView });

  WB.on('place-chat-started', (scope) => {
    if (scope === 'workbench') WB.reloadWorkbench();
  });

  // A Workbench chat that finishes a turn has changed files: check again at once.
  let busy = new Set();
  WB.on('chats-loaded', (chats) => {
    const now = new Set(chats.filter((c) => c.scope === 'workbench' && (c.state === 'working' || c.state === 'starting')).map((c) => c.id));
    const finished = [...busy].some((id) => !now.has(id));
    busy = now;
    if (finished) WB.reloadWorkbench();
  });
  WB.on('ready', () => info.watch(WB.workbenchParts.heard));
})();

// A ticket's Pipeline tab: the branch's latest pipeline (its MR's too) drawn by pipeline-graph.js, its runs as a strip
// of chips to pick from, asked again every few seconds while the one shown runs. It's drawn into the tab's pane when
// the tab is shown and taken out when another is, so nothing is asked for while it's hidden. The pipeline words in
// the ticket's header open this tab.

(() => {
  const { html, h, useState, useRef, useResource, useEvent, useEvery, Loaded, ErrorPanel, Icon } = WB.ui;
  const G = () => WB.pipelineGraph;
  const quietly = (what) => (error) => WB.quiet(error, what);

  WB.fill('ticket.tabs', { id: 'pipeline', label: 'Pipeline', order: 30 });

  // The header's pipeline words (drawn by the tickets module) become a way here.
  WB.fill('ticket.header', {
    id: 'pipeline-link',
    order: 90,
    render(element) {
      for (const words of element.closest('#workspace')?.querySelectorAll('.ticket-pipeline') || []) {
        words.classList.add('ci-pill-link');
        words.title = 'Open the Pipeline tab';
      }
    },
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('#workspace .ci-pill-link, #workspace .ticket-pipeline')) WB.showWorkspaceTab?.('pipeline');
  });

  // The pane drawn into, while the tab is shown.
  let drawnIn = null;

  function stop() {
    if (!drawnIn) return;
    WB.ui.render(null, drawnIn);
    drawnIn = null;
  }

  function show() {
    const pane = WB.$('ws-pipeline');
    const ticket = WB.selectedTicket?.();
    const ws = WB.state.workspace;
    if (drawnIn && drawnIn !== pane) stop();
    if (!pane || pane.hidden || !ticket || !ws) return;
    drawnIn = pane;
    WB.ui.mount(pane, PipelineTab, { key: ws.key, ticket, ws }, 'the Pipeline tab');
  }

  WB.on('tab-shown', (tab) => (tab === 'pipeline' ? show() : stop()));
  WB.on('workspace-loaded', () => { if (drawnIn) show(); });

  function PipelineTab({ ticket, ws }) {
    const branch = WB.pipelines.branch(ticket.project, ws.branch, ws.mr?.iid);
    const [picked, setPicked] = useState(null);
    const self = useRef(null);
    useEvent('pipeline-changed', () => {
      branch.reload().catch(quietly('asking for the branch pipelines again'));
      if (picked) WB.pipelines.one(ticket.project, picked).reload().catch(quietly('asking for the pipeline again'));
    });
    // A workspace redrawn without saying so leaves this pane behind: then it stops.
    useEvery(5000, () => { if (self.current && !self.current.isConnected) stop(); });
    const runHere = () => WB.pipelineRun.open({ project: ticket.project, ref: ws.branch, started: () => {
      setPicked(null);
      branch.reload().catch(quietly('asking for the branch pipelines again'));
    } });
    return html`<span ref=${self} hidden></span><${Loaded} resource=${branch} class="ci-tab" skeleton="cards" failed="Couldn't load this branch's pipelines">${(data) =>
      html`<${Runs} data=${data} project=${ticket.project} ws=${ws} branch=${branch} picked=${picked} setPicked=${setPicked} runHere=${runHere} />`}<//>`;
  }

  WB.pipelineTab = { Screen: PipelineTab };

  function Runs({ data, project, ws, branch, picked, setPicked, runHere }) {
    const newest = data.shown?.pipeline.id;
    const chosen = picked && picked !== newest ? WB.pipelines.one(project, picked) : null;
    const chosenState = useResource(chosen);
    const last = useRef(null);
    if (!data.shown) {
      return html`<div class="ci-calm"><p>No pipeline has run on <${G().RefChip} name=${ws.branch} /> yet.</p>
        <p class="small">One starts when the branch is pushed, if the project has CI.</p>
        ${ws.remoteBranch || ws.mr ? html`<p><button class="button" onClick=${runHere}><${Icon} name="plus" />Run pipeline</button></p>` : null}</div>`;
    }
    let body;
    if (!chosen) {
      body = { detail: data.shown, resource: branch, edit: (fn) => branch.change((d) => ({ ...d, shown: fn(d.shown) })) };
    } else if (chosenState.data) {
      body = { detail: chosenState.data, resource: chosen, edit: (fn) => chosen.change(fn) };
    }
    if (body) last.current = body;
    const shownId = chosen ? picked : newest;
    const detail = body?.detail || last.current?.detail;
    const runs = data.runs.some((run) => run.id === detail?.pipeline.id) || !detail ? data.runs : [detail.pipeline, ...data.runs];
    return html`<div class="ci-runs-strip"><span class="ci-runs-label">Runs on this branch</span>${runs.map((run) =>
        html`<${Chip} key=${run.id} run=${run} on=${run.id === shownId} pick=${() => setPicked(run.id === newest ? null : run.id)} project=${project} />`)}
        <div class="spacer"></div><button class="button small" title="Start a new pipeline on this branch, with variables if you like" onClick=${runHere}><${Icon} name="plus" />Run pipeline</button></div>
      ${!body && chosenState.status === 'failed'
        ? html`<${ErrorPanel} error=${chosenState.error} title="Couldn't load that run" retry=${() => chosen.reload({ show: true })} />`
        : html`<div class=${`ci-tab-body${body ? '' : ' ci-loading'}`}>${detail
          ? h(G().Pipeline, { detail, resource: (body || last.current).resource, edit: (body || last.current).edit, showTicket: false }) : null}</div>`}`;
  }

  function Chip({ run, on, pick, project }) {
    const { label } = G().status(run.status);
    return html`<button class=${`ci-runchip${on ? ' on' : ''}`} data-ci-run=${run.id} title=${`#${run.id}${run.mr ? ` (MR !${run.mr})` : ''} · ${label} · ${WB.timeAgo(run.at)}`}
      onClick=${() => { if (!on) pick(); }} onMouseEnter=${() => WB.pipelines.soon(project, run.id)}>
      <${G().StatusIcon} value=${run.status} size="lg" /><span><b>#${run.id}</b><small><${G().Ticking} draw=${() => WB.timeAgo(run.at).replace(/ ago$/, '')} />${run.mr ? ` · !${run.mr}` : ''}</small></span></button>`;
  }
})();

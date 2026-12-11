// "Earlier on this branch": the branch's other pipelines as rows, by day, newest first. A failed one says why, asked for once it's
// drawn and kept (a finished job's log doesn't change). A row opens that pipeline in full, in place.
//   <Earlier runs project pick />   pick(run, row element)

(() => {
  const { html, useResource, Ago } = WB.ui;
  const P = WB.pipelines;
  const G = WB.pipelineGraph;
  const { status, duration, StatusIcon, Avatar, Stagebar } = G;
  const DAY_MS = 86400000;

  function dayOf(at, now = new Date()) {
    const day = new Date(at);
    const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const ago = Math.round((start(now) - start(day)) / DAY_MS);
    if (ago <= 0) return 'Today';
    if (ago === 1) return 'Yesterday';
    return day.toLocaleDateString(undefined, ago < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' });
  }

  function Why({ project, run }) {
    const state = useResource(P.ticket.why(project, run.id));
    return state.data?.why ? html`<span class="ci-row-why" title=${state.data.why}>${state.data.why}</span>` : null;
  }

  function Row({ run, project, pick }) {
    const { kind } = status(run.status);
    const keys = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pick(run);
      }
    };
    return html`<div class=${`ci-row cie-row ci-s-${kind}`} role="button" tabindex="0" data-ci-run=${run.id} onClick=${() => pick(run)} onKeyDown=${keys}>
      <${StatusIcon} value=${run.status} size="lg" />
      <div class="ci-row-main"><span class="ci-row-title" title=${run.title}>${run.title || `Pipeline ${run.id}`}</span>
        <span class="ci-meta"><span class="ci-num">#${run.id}</span><span class="ci-sha">${(run.sha || '').slice(0, 7)}</span>
          ${run.status === 'failed' ? html`<${Why} project=${project} run=${run} />` : run.status === 'manual' ? html` <span class="ci-row-wait">a manual job waits</span>` : null}</span></div>
      <div class="ci-row-stages">${run.stages?.length ? html`<${Stagebar} stages=${run.stages} />` : null}</div>
      <div class="ci-who">${run.user ? html`<${Avatar} name=${run.user} username=${run.username} /><span>${G.who(run.user, run.username)}</span>` : null}</div>
      <div class="ci-dur">${duration(run.duration)}</div>
      <div class="ci-when"><${Ago} at=${run.at} /></div></div>`;
  }

  function Earlier({ runs, project, pick }) {
    if (!runs.length) return null;
    let day = null;
    const rows = [];
    for (const run of runs) {
      const now = dayOf(run.at);
      if (now !== day) rows.push(html`<div class="ci-day" key=${`day ${now}`}>${now}</div>`);
      day = now;
      rows.push(html`<${Row} key=${run.id} run=${run} project=${project} pick=${pick} />`);
    }
    return html`<h2 class="cie-h">Earlier on this branch</h2><div class="ci-list cie-list">${rows}</div>`;
  }

  Object.assign(P.ticket, { Earlier, dayOf });
})();

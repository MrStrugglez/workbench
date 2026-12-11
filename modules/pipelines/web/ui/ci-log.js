// A job's log in the side panel, over the chat (specs/pipelines.md, "In the log"): the job's state and facts, Retry or Cancel (public,
// asking first when it deploys) and its GitLab link, the first error with 💪, then the log itself (job-drawer.js: sections, Go to error,
// Find, Copy, failing tests, artifacts). Esc clears Find first, then closes it; closing gives the focus back to the job.
//   WB.pipelines.ticket.openLog({ project, job })

(() => {
  const { html, useRef, useState, useResource, useEscape, StaleNote, GitLabLink, PublicButton, Arm } = WB.ui;
  const P = WB.pipelines;
  const G = WB.pipelineGraph;
  const { isRunning, duration, StatusIcon, Pill } = G;
  const FINAL = ['success', 'failed', 'canceled', 'skipped'];

  const openLog = ({ project, job }) => WB.sidePanel.open({ label: `The log of ${job.name}`, class: 'jd-panel cil-panel', component: LogPanel, props: { project, id: Number(job.id) } });

  function Acts({ job, project, off }) {
    const settled = P.ticket.useSettled(`${job.id} ${job.status}`);
    const action = isRunning(job.status) && job.status !== 'created' ? 'cancel' : FINAL.includes(job.status) && job.status !== 'skipped' ? 'retry' : null;
    const word = action === 'cancel' ? 'Cancel' : 'Retry';
    const press = settled((event) => (job.deploys ? P.ticket.askDeploy({ project, job, action, from: event.currentTarget }) : null));
    return html`<div class="cil-acts">
      ${!action ? null : job.deploys ? html`<button type="button" class="button public" disabled=${Boolean(off)} onClick=${press}>${word}</button>`
        : html`<${PublicButton} class=${action === 'cancel' ? 'is-outlined' : ''} busy=${`${word === 'Cancel' ? 'Cancelling' : 'Retrying'}…`} disabled=${Boolean(off)}
          task=${settled(() => P.ticket.act({ project, kind: 'job', id: job.id, action }).then(() => { if (action === 'retry') WB.sidePanel.close(); }))}>${word}<//>`}
      ${job.webUrl ? html`<${GitLabLink} href=${job.webUrl} name=${`#${job.id}`} />` : null}</div>`;
  }

  function Head({ data, project, off, ask, chatOff }) {
    const { job } = data;
    const soft = job.status === 'failed' && job.allowFailure;
    return html`<div class=${`cil-head ci-s-${G.status(job.status, soft).kind}`}><${StatusIcon} value=${job.status} size="xl" soft=${soft} />
      <div class="cil-title"><h2><span class="cil-name" title=${job.name}>${job.name}</span><${Pill} value=${job.status} soft=${soft} /></h2>
        <div class="cil-facts">${job.stage ? html`<span>stage <b>${job.stage}</b></span>` : null}${job.duration ? html`<span>ran <b>${duration(job.duration)}</b></span>` : null}
          ${job.runner ? html`<span>runner <b>${job.runner}</b></span>` : null}</div></div>
      <${Acts} job=${{ ...job, deploys: data.deploys }} project=${project} off=${off} /></div>
      ${job.status === 'failed' && data.why ? html`<div class="cil-error"><div><b>First error</b><code>${data.why}</code></div>
        <${Arm} job="fix" about=${`${job.name} failed`} line=${chatOff || 'Claude finds out why and fixes it if the cause is in this branch. Nothing is committed or pushed.'}
          disabled=${Boolean(chatOff)} task=${() => ask('error', { line: data.why })} /></div>` : null}`;
  }

  function LogPanel({ project, id, deploys }) {
    const resource = P.job(project, id);
    const state = useResource(resource);
    P.ticket.useReload(() => resource.reload());
    const [, setTick] = useState(0);
    const log = useRef(null);
    const self = useRef(null);
    useEscape(WB.ESCAPE.sidePanel - 1, () => {
      const find = self.current?.querySelector('.jd-find input');
      if (!find?.value) return false;
      find.value = '';
      find.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    });
    const ask = async (what, extra = {}) => {
      if (state.data && await P.ticket.ask(project, state.data.job, what, extra)) WB.sidePanel.close();
    };
    const ticket = WB.tickets?.selectedKey?.peek();
    const chatOff = ticket && WB.tickets?.chatLook?.(ticket) === 'working' ? 'Claude is working on this ticket' : null;
    const off = state.stale ? "GitLab can't be reached" : null;
    const { Extra, Log } = WB.jobDrawer;
    return html`<div class="cil" ref=${self}>
      ${state.data ? html`<${Head} data=${{ ...state.data, deploys: deploys ?? state.data.deploys }} project=${project} off=${off} ask=${ask} chatOff=${chatOff} />`
        : html`<div class="cil-head"><p class="muted"><span class="spinner"></span> Loading the job…</p></div>`}
      <div class="jd-body">
        ${state.stale ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => resource.reload({ show: true })} />` : null}
        ${state.data ? html`<${Extra} data=${state.data} ask=${ask} />` : null}
        <${Log} project=${project} id=${id} data=${state.data} logRef=${log} ask=${ask} changed=${() => setTick((n) => n + 1)} />
      </div></div>`;
  }

  P.ticket.openLog = openLog;
})();

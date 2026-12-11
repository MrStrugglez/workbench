// Tasks' recent runs (docs/ticket-revamp/specs/tasks.md, "Finding and running"): the last run of up to three tasks, newest first; a live one
// with its step, time left and chips, Log and Stop; one that ended with its result, See why or Log, and Run again. A row opens its log.

(() => {
  const { html, useResource, Chips, Icon } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const U = T.tasksUi;
  const W = WB.tasksWords;
  const fail = (error) => WB.toast(WB.esc(error.message), 'error');

  function Row({ ticket, run, usual, runTask }) {
    const live = S.live(run);
    const settled = U.useSettled(`${run.id} ${run.state}`);
    const open = () => S.openLog(ticket, run.id);
    const stop = settled(() => S.stop(ticket, run).catch(fail));
    const again = settled((event) => runTask(run.label, event.currentTarget));
    const bad = run.state === 'failed';
    return html`<div class=${`tk-rr is-${run.state}`} onClick=${(event) => { if (!event.target.closest('button')) open(); }}>
      <${U.Mark} state=${run.state} />
      <b class="tk-rr-name">${run.label}</b>
      <span class="tk-rr-what">${live ? html`<span>${W.going(run, usual)}</span><${Chips} label="Steps" items=${W.chips(run)} />` : W.ended(run)}
        ${run.by === 'claude' ? html`<span class="muted"> · by Claude</span>` : null}</span>
      <span class="tk-rr-go">${live
        ? html`<button type="button" class="button small" onClick=${open}>Log</button>
            <button type="button" class="button small tk-stop" onClick=${stop}><${Icon} name="stop" />Stop</button>`
        : html`<button type="button" class="button small" onClick=${open}>${bad ? 'See why' : 'Log'}</button>
            <button type="button" class="button small" onClick=${again}><${U.Play} />Run again</button>`}</span></div>`;
  }

  function Recent({ ticket, usual, runTask }) {
    const data = useResource(S.runs(ticket)).data;
    const runs = (data?.recent || []).map((id) => data.runs.find((run) => run.id === id)).filter(Boolean);
    if (!runs.length) return null;
    return html`<div class="tk-recent" aria-label="Recent runs">
      ${runs.map((run) => html`<${Row} key=${run.id} ticket=${ticket} run=${run} usual=${usual} runTask=${runTask} />`)}</div>`;
  }

  U.Recent = Recent;
})();

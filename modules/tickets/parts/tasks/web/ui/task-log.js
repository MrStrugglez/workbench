// The task log, a side panel over the chat (docs/ticket-revamp/specs/tasks.md, "The log"): a tab per run of the ticket, newest first, up to
// eight, its top edge in the run's colour; the run's facts and chips; Run all again, Run again or Stop; and its steps. A failed run opens at
// its error; a live step's output follows its end until you scroll up. A run that starts takes the panel, unless you're reading another that
// failed. Escape closes the question, then the panel, and the focus goes back to what opened it.
//   S.openLog(ticket, runId), S.logOpen()

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useState, useResource, Chips, Icon } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const U = T.tasksUi;
  const W = WB.tasksWords;
  const NEAR_END_PX = 40;
  const fail = (error) => WB.toast(WB.esc(error.message), 'error');

  // Which run: the one it was opened for; a newer run of the ticket takes the panel unless you're reading back in one that failed.
  function useShown(ticket, first, opened, reading) {
    const runs = useResource(S.runs(ticket)).data?.runs || [];
    const [id, setId] = useState(first);
    // Opened again on a run (Run again pressed in it, a button elsewhere): that run, whatever was shown.
    useEffect(() => setId(first), [opened]);
    const newest = runs[0];
    const shown = runs.find((run) => run.id === id) || null;
    useEffect(() => {
      if (newest && newest.id !== id && newest.started > (shown?.started || 0) && !(shown?.state === 'failed' && reading.current)) setId(newest.id);
    }, [newest?.id]);
    return { runs, run: shown, show: setId };
  }

  const opensAlone = (run) => {
    const steps = run.steps || [];
    const at = steps.findIndex((step) => step.state === 'bad' || step.state === 'run');
    return at >= 0 ? at : steps.length === 1 ? 0 : -1;
  };

  function Facts({ ticket, run, runAgain }) {
    const settled = U.useSettled(`${run.id} ${run.state}`);
    const live = S.live(run);
    const took = run.ended ? `, took ${W.time((run.ended - run.started) / 1000)}` : '';
    const where = run.place === 'clone' ? 'in your clone' : `in #${run.iid}'s worktree`;
    return html`<header class="tk-facts">
      <div><h2>${run.label}</h2>
        <div class="muted">${live ? W.going(run, S.screen(ticket).state.value.data?.usual) : `${W.ended(run)}${took}`}, <span title=${run.folder}>${where}</span>${run.by === 'claude' ? ', by Claude' : ''}</div>
        ${(run.steps || []).length > 1 ? html`<${Chips} label="Steps" items=${W.chips(run)} />` : null}</div>
      ${live ? html`<button type="button" class="button tk-stop" onClick=${settled(() => S.stop(ticket, run).catch(fail))}><${Icon} name="stop" />Stop</button>`
        : html`<button type="button" class="button" data-again="all" onClick=${settled((event) => runAgain(event.currentTarget))}><${U.Play} />${run.state === 'failed' && run.steps.length > 1 ? 'Run all again' : 'Run again'}</button>`}</header>`;
  }

  function LogPanel({ ticket, first, opened }) {
    const reading = useRef(false);
    const { runs, run, show } = useShown(ticket, first, opened, reading);
    const running = U.useRunning(ticket);
    const again = useResource(S.again(ticket, run || { id: first, state: 'gone' })).data;
    const [open, setOpen] = useState({});
    const box = useRef(null);
    const following = useRef(true);
    const handed = run?.handed && !runs.some((each) => each.label === run.label && each.started > run.started);
    const runAgain = (anchor, from) => running.runTask(run.label, anchor, from == null ? {} : { again: run.id, from });

    // Opening a failed run scrolls to its error; a live one stays at its end.
    useLayoutEffect(() => {
      following.current = run?.state !== 'failed';
      reading.current = false;
      const at = run ? opensAlone(run) : -1;
      requestAnimationFrame(() => {
        const element = box.current?.querySelector(run?.state === 'failed' ? '.tk-err' : `[data-step="${at}"]`);
        if (run?.state === 'failed' && element) element.scrollIntoView({ block: 'start' });
        else if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
      });
    }, [run?.id, run?.state]);
    useLayoutEffect(() => { if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight; });
    const scrolled = () => {
      const element = box.current;
      const near = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END_PX;
      following.current = near && S.live(run);
      reading.current = !near;
    };
    if (!run) return html`<div class="tk-log"><p class="muted tk-none">This run is no longer kept.</p></div>`;
    const alone = opensAlone(run);
    const isOpen = (n) => open[`${run.id} ${n}`] ?? n === alone;
    return html`<div class=${`tk-log is-${run.state}`}>
      <div class="tk-runs" role="tablist" aria-label="Runs">${runs.map((each) => html`<button type="button" role="tab" key=${each.id}
          aria-selected=${each.id === run.id ? 'true' : 'false'} class=${`tk-rt${each.id === run.id ? ' on' : ''}`} title=${each.label} onClick=${() => show(each.id)}>
        <${U.Mark} state=${each.state} /><span>${W.tabName(each.label)}</span></button>`)}
        <span class="spacer"></span><button type="button" class="button small tk-close" onClick=${() => WB.sidePanel.close()}>Close</button></div>
      <${Facts} ticket=${ticket} run=${run} runAgain=${runAgain} />
      <ol class="tk-steps" ref=${box} onScroll=${scrolled}>${(run.steps || []).map((step, n) => html`<${U.LogStep} key=${`${run.id} ${n}`} ticket=${ticket} run=${run} n=${n}
          step=${step} open=${isOpen(n)} toggle=${() => setOpen({ ...open, [`${run.id} ${n}`]: !isOpen(n) })} again=${again} handed=${handed} runAgain=${runAgain} />`)}</ol>
      ${again?.why && run.steps.length > 1 ? html`<p class="muted small tk-why">${again.why}, so it can only run again from the start.</p>` : null}
      ${running.asking ? html`<${U.Ask} question=${running.asking.question} anchor=${running.asking.anchor} yes=${running.yes} no=${running.no} />` : null}</div>`;
  }

  S.openLog = (ticket, runId) => {
    WB.sidePanel.open({ label: 'Task log', class: 'tk-log-panel', component: LogPanel, props: { ticket, first: runId, opened: Date.now() } });
  };
  S.logOpen = () => WB.sidePanel.shown.peek()?.class === 'tk-log-panel';
})();

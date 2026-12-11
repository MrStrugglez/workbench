// The ticket's Pipelines screen (specs/pipelines.md): the newest pipeline in full, then "Earlier on this branch". An earlier one opens
// in full in place; Esc or "This branch's pipelines" goes back, to the same place with the focus on its row. While GitLab can't be
// reached the last known pipelines show dimmed, with their time, and nothing that changes GitLab can be pressed.
//   <WB.pipelines.ticket.Screen ticket ws />

(() => {
  const { html, useState, useRef, useEffect, useLayoutEffect, useResource, useEscape, Loaded, ErrorPanel, StaleNote, Icon, PublicButton } = WB.ui;
  const P = WB.pipelines;
  const OFFLINE = "GitLab can't be reached";

  const goGit = () => (WB.tickets?.frame?.can('git') ? () => WB.tickets?.frame.show('git') : null);
  const ToGit = () => (goGit() ? html`<button type="button" class="button" onClick=${goGit()}>Go to Git</button>` : null);

  function chatOf(key, ws) {
    if (!ws.folder) return { off: "The branch isn't checked out anywhere" };
    return { off: WB.tickets?.chatLook?.(key) === 'working' ? 'Claude is working on this ticket' : null };
  }

  function RunButton({ project, ws, off }) {
    if (!ws.remoteBranch) return null;
    return html`<button type="button" class="button public cis-run" disabled=${Boolean(off)} title=${off || 'Starts a pipeline on this branch as it is on GitLab'}
      onClick=${() => P.ticket.askRun({ project, ref: ws.branch })}><${Icon} name="globe" />Run pipeline</button>`;
  }

  function Calm({ text, children }) {
    return html`<div class="cis-calm"><p>${text}</p>${children ? html`<p class="cis-calm-acts">${children}</p>` : null}</div>`;
  }

  function Shown({ detail, project, ws, newest, off, chat }) {
    return html`<${P.ticket.Head} detail=${detail} project=${project} newest=${newest} toPush=${newest ? ws.unpushedCommits?.length || 0 : 0} off=${off} goGit=${goGit()} />
      <${P.ticket.Failed} detail=${detail} project=${project} chat=${off ? { off } : chat} />
      <${P.ticket.Graph} detail=${detail} project=${project} off=${off} />`;
  }

  function Picked({ id, ticket, project, ws, off, chat, back }) {
    const resource = P.ticket.pickedOf(ticket, ws, id);
    P.ticket.useReload(() => resource.reload());
    const top = useRef(null);
    useEscape(WB.ESCAPE.screen - 1, () => { back(); return true; });
    useLayoutEffect(() => { top.current?.focus({ preventScroll: true }); }, []);
    return html`<div class="cis-crumb"><button type="button" class="link-button" ref=${top} onClick=${back}><${Icon} name="back" />This branch's pipelines</button></div>
      <${Loaded} resource=${resource} skeleton="cards" failed="Couldn't load that pipeline">${(data) => (data.shown ? html`<${Shown} detail=${data.shown}
        project=${project} ws=${ws} newest=${false} off=${off} chat=${chat} />` : null)}<//>`;
  }

  function Branch({ data, state, ticket, ws, resource }) {
    const project = ticket.project;
    const [picked, setPicked] = useState(null);
    const place = useRef({ scroll: 0, row: null });
    const off = state.stale ? OFFLINE : null;
    const chat = chatOf(WB.ticketKey(ticket), ws);
    const box = useRef(null);
    WB.pipelineGraph.setMe(data.me);

    const scroller = () => box.current?.closest('.tf-body') || document.scrollingElement;
    const pick = (run) => {
      place.current = { scroll: scroller().scrollTop, row: run.id };
      setPicked(run.id);
    };
    const back = () => setPicked(null);
    useLayoutEffect(() => {
      if (picked) {
        scroller().scrollTop = 0;
        return;
      }
      if (!place.current.row) return;
      scroller().scrollTop = place.current.scroll;
      box.current?.querySelector(`[data-ci-run="${place.current.row}"]`)?.focus({ preventScroll: true });
    }, [picked]);

    if (!data.any) return html`<${Calm} text="This project has no pipelines." />`;
    if (!data.runs.length || !data.shown) {
      return html`<${Calm} text="No pipeline yet. One starts when you push the branch."><${RunButton} project=${project} ws=${ws} off=${off} /><${ToGit} /><//>`;
    }
    const earlier = data.runs.filter((run) => run.id !== data.shown.pipeline.id);
    return html`<div class=${`cis-body${off ? ' cis-stale' : ''}`} ref=${box}>
      ${off ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${() => resource.reload({ show: true })} />` : null}
      ${picked ? html`<${Picked} id=${picked} ticket=${ticket} project=${project} ws=${ws} off=${off} chat=${chat} back=${back} />` : html`
        <div class="cis-top"><h2>Latest pipeline</h2><${RunButton} project=${project} ws=${ws} off=${off} /></div>
        <${Shown} detail=${data.shown} project=${project} ws=${ws} newest=${true} off=${off} chat=${chat} />
        <${P.ticket.Earlier} runs=${earlier} project=${project} pick=${pick} />`}</div>`;
  }

  function Screen({ ticket, ws }) {
    const resource = P.ticket.branchOf(ticket, ws);
    useNoticePush(resource, ws);
    const state = useResource(resource);
    if (!ws) return null;
    if (!resource) return html`<div class="cis"><${Calm} text="No pipeline yet. One starts when you push the branch."><${ToGit} /><//></div>`;
    return html`<div class="cis">${state.data ? html`<${Branch} data=${state.data} state=${state} ticket=${ticket} ws=${ws} resource=${resource} />`
      : state.status === 'failed' ? html`<${ErrorPanel} error=${state.error} title="Couldn't load this branch's pipelines" retry=${() => resource.reload({ show: true })} />`
        : html`<${Loaded} resource=${resource} skeleton="cards">${() => null}<//>`}</div>`;
  }

  // After a push the pipeline is asked for at once, and again whenever one changes here.
  function useNoticePush(resource, ws) {
    const pushed = useRef(null);
    const count = ws?.unpushedCommits?.length || 0;
    useEffect(() => {
      if (resource && pushed.current !== null && count < pushed.current) resource.reload().catch((error) => WB.quiet(error, 'asking for the pipelines after a push'));
      pushed.current = count;
    }, [count, resource]);
    P.ticket.useReload(() => resource?.reload());
    // Changed elsewhere (the merge request's box, a refusal): asked again too. Writes from here were asked for already.
    WB.ui.useEvent('pipeline-changed', (info) => { if (!info?.reloaded) resource?.reload().catch((error) => WB.quiet(error, 'asking for the pipelines again')); });
  }

  P.ticket.Screen = Screen;
})();

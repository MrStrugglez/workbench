// The Pipelines tab and screen on the new ticket page: the branch's latest pipeline, its stages as chips. The screen is the old
// page's tab, until phase 9 builds its own.

(() => {
  const { html, useResource, Chips } = WB.ui;
  const FACTS = { success: ['Passed', 'ok'], failed: ['Failed', 'bad'], canceled: ['Canceled', null], skipped: ['Skipped', null], manual: ['Waiting for you', 'warn'] };
  const CHIPS = { success: 'done', failed: 'bad', canceled: 'off', skipped: 'off' };

  function useTab({ ticket, ws }) {
    const branch = ws && (ws.remoteBranch || ws.mr) && !ws.merged ? WB.pipelines.branch(ticket.project, ws.branch, ws.mr?.iid) : null;
    const state = useResource(branch);
    if (!ws) return {};
    const off = WB.tickets?.offUntilStarted(ws);
    const pipeline = state?.data?.shown?.pipeline;
    if (!pipeline) return { fact: branch && !state?.data ? null : 'None yet', detail: branch ? null : 'starts on push', off };
    const running = WB.pipelineGraph.isRunning(pipeline.status);
    const [fact, tone] = running ? ['Running', 'busy'] : FACTS[pipeline.status] || [pipeline.status, null];
    const stages = state.data.shown.stages || pipeline.stages || [];
    const chips = stages.map((stage) => ({ name: stage.name, says: WB.pipelineGraph.status(stage.status).label.toLowerCase(),
      state: CHIPS[stage.status] || (stage.status === 'running' ? 'run' : 'wait') }));
    return { fact, tone, detail: chips.length ? html`<${Chips} label="Stages" items=${chips} />` : null, at: state.stale ? state.at : null };
  }

  WB.fill('ticket.panels', { id: 'pipelines', order: 50, label: 'Pipelines', press: 'p', was: ['pipeline'], screen: WB.pipelineTab.Screen, useTab });
})();

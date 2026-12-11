// The Pipelines tab and screen on the new ticket page: the newest pipeline's state, its stages as chips; the screen is ci-screen.js.

(() => {
  const { html, useResource, Chips } = WB.ui;
  const P = WB.pipelines;
  const FACTS = { success: ['Passed', 'ok'], failed: ['Failed', 'bad'], canceled: ['Canceled', null], skipped: ['Skipped', null], manual: ['Waiting for you', 'warn'] };

  function useTab({ ticket, ws }) {
    const branch = P.ticket.branchOf(ticket, ws);
    const state = useResource(branch);
    if (!ws) return {};
    const off = WB.tickets?.offUntilStarted(ws);
    const pipeline = state?.data?.shown?.pipeline;
    if (!pipeline) return { fact: branch && !state?.data ? null : 'None yet', detail: branch ? null : 'starts on push', off };
    const running = WB.pipelineGraph.isRunning(pipeline.status);
    const [fact, tone] = running ? ['Running', 'busy'] : FACTS[pipeline.status] || [pipeline.status, null];
    const chips = P.ticket.chipsOf(state.data.shown.stages || []);
    return { fact, tone, detail: chips.length ? html`<${Chips} label="Stages" items=${chips} />` : null, at: state.stale ? state.at : null };
  }

  WB.fill('ticket.panels', { id: 'pipelines', order: 50, label: 'Pipelines', press: 'p', was: ['pipeline'], screen: P.ticket.Screen, useTab });
})();

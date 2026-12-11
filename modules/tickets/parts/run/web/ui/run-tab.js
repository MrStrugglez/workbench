// Run's tab in the ticket's top bar and its keys (docs/ticket-revamp/specs/run.md, "The tab in the top bar", rule 25): what runs and where,
// and beside it Reload, the log and a screenshot while the app runs. R and ⇧R reload and restart from anywhere on the ticket's page, L opens
// or closes the log, S takes a screenshot on the Run screen. The tab is never off while a run is live, so it can always be stopped.

(() => {
  const { html, useResource, Icon } = WB.ui;
  const T = WB.tickets;
  const R = T.runApp;
  const W = WB.runWords;
  const D = WB.devices;
  const F = T.frame;

  function useTab({ ticket, ws }) {
    const run = R.mineOf(useResource(R.runs).data, ticket);
    const facts = W.tab(run, ws);
    if (!ws || W.live(run)) return facts;
    return { ...facts, off: facts.off || T.offUntilStarted(ws) };
  }

  const fail = (error) => WB.toast(WB.esc(error.message), 'error');

  function Beside({ ticket }) {
    const run = R.mineOf(useResource(R.runs).data, ticket);
    const settled = D.useSettled(`${run?.id} ${run?.state}`);
    if (!W.live(run)) return null;
    return html`<span class="rn-beside">
      ${W.canReload(run) ? html`<button type="button" class="button small" title="Hot reload (R)" onClick=${settled(() => R.send(run, 'reload').catch(fail))}><${Icon} name="refresh" />Reload</button>` : null}
      <button type="button" class="icon-button" title="The app's log (L)" aria-label="The app's log" onClick=${() => R.openLog(run)}><${Icon} name="menu" /></button>
      ${W.canShoot(run) ? html`<button type="button" class="icon-button" title="Copy a screenshot (S on the Run screen)" aria-label="Copy a screenshot"
        onClick=${settled(() => D.shot({ id: run.device }))}><${Icon} name="camera" /></button>` : null}</span>`;
  }

  // This ticket's run, for the keys.
  const mine = () => {
    const at = F.at.peek();
    return at ? R.mineOf(R.runs.state.peek().data, at) : null;
  };
  const send = (what) => {
    const run = mine();
    if (W.canReload(run)) R.send(run, what).catch(fail);
  };
  const log = () => {
    if (R.logOpen()) WB.sidePanel.close();
    else if (mine()) R.openLog(mine());
  };
  const shot = () => {
    const run = mine();
    if (F.panel.peek()?.id === 'run' && W.canShoot(run)) D.shot({ id: run.device });
  };

  WB.fill('ticket.panels', { id: 'run', order: 40, label: 'Run', press: 'd', size: 'full', screen: R.Screen, beside: Beside, useTab });
  WB.fill('ticket.keys', { id: 'run', order: 60, keys: [
    { press: 'r', show: 'R', beside: true, label: 'Hot reload', run: () => send('reload') },
    { press: 'R', show: '⇧R', beside: true, label: 'Hot restart', run: () => send('restart') },
    { press: 'l', show: 'L', beside: true, label: "The app's log", run: log },
    { press: 's', show: 'S', label: 'Screenshot, on the Run screen', run: shot },
  ] });
})();

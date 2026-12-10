// Your own review of each ticket's open MR, worked out by the server (/api/review-states) into WB.state.reviewStates,
// which the ticket list and the Dashboard draw as badges ('review-states-loaded' says they changed). Worked out again
// when the tickets load, and for just one ticket after a change to its review or when its page loads. It's slow (a
// diff per ticket), so the Dashboard, through its dashboard.ticketRow slot, reuses states less than a minute old.
// The badges are extras: a failure to work them out keeps the ones there are, and is only logged.

(() => {
  const SOON_MS = 800;
  const FRESH_MS = 60000;
  const every = WB.resource('code-review review-states', { url: '/api/review-states' });
  const one = (key) => WB.resource(`code-review review-states ${key}`, { url: `/api/review-states?ticket=${encodeURIComponent(key)}` });
  let loadedAt = 0;
  let soon = null;

  function show(states) {
    if (JSON.stringify(states) === JSON.stringify(WB.state.reviewStates)) return;
    WB.state.reviewStates = states;
    WB.emit('review-states-loaded', states);
  }

  async function loadAll() {
    loadedAt = Date.now();
    try {
      show(await every.reload());
    } catch (error) {
      WB.quiet(error, 'working out your reviews\' states');
    }
  }

  // Just one ticket's, in place of what it had.
  async function loadOne(key) {
    try {
      const found = await one(key).reload();
      const states = { ...WB.state.reviewStates };
      delete states[key];
      show(Object.assign(states, found));
    } catch (error) {
      WB.quiet(error, `working out ${key}'s review state`);
    }
  }

  // A burst of review clicks works the ticket's state out once.
  function loadSoon(key) {
    clearTimeout(soon);
    soon = setTimeout(() => loadOne(key), SOON_MS);
  }

  WB.fill('dashboard.ticketRow', {
    id: 'review-states', order: 5,
    load: () => (Date.now() - loadedAt > FRESH_MS ? loadAll() : null),
  });
  WB.on('tickets-loaded', loadAll);
  WB.on('review-changed', (key) => key && loadSoon(key));
  WB.on('workspace-loaded', (ws) => loadSoon(ws.key));
})();

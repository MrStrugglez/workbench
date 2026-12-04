// Your own review of each ticket's open MR, worked out by the server (/api/review-states) into WB.state.reviewStates,
// which the ticket list and the Dashboard draw as badges. Worked out again when the tickets load, and for just one
// ticket after a change to its review or when its page loads. It's slow (a diff per ticket), so the Dashboard, through
// its dashboard.ticketRow slot, reuses states less than a minute old.

(() => {
  const SOON_MS = 800;
  const FRESH_MS = 60000;
  let loadedAt = 0;
  let soon = null;

  // `only` works out just that ticket's, rather than every ticket with an MR.
  async function load(only) {
    if (typeof only !== 'string') loadedAt = Date.now();
    try {
      const found = await WB.api(`/api/review-states${typeof only === 'string' ? `?ticket=${encodeURIComponent(only)}` : ''}`);
      const states = typeof only === 'string' ? { ...WB.state.reviewStates } : found;
      if (typeof only === 'string') {
        delete states[only];
        Object.assign(states, found);
      }
      const changed = JSON.stringify(states) !== JSON.stringify(WB.state.reviewStates);
      WB.state.reviewStates = states;
      if (changed) WB.emit('review-states-loaded', states);
    } catch {
    }
  }

  // A burst of review clicks works the ticket's state out once.
  function loadSoon(key) {
    clearTimeout(soon);
    soon = setTimeout(() => load(key), SOON_MS);
  }

  WB.fill('dashboard.ticketRow', {
    id: 'review-states', order: 5,
    load: () => (Date.now() - loadedAt > FRESH_MS ? load() : null),
  });
  WB.on('tickets-loaded', () => load());
  WB.on('review-changed', (key) => key && loadSoon(key));
  WB.on('workspace-loaded', (ws) => loadSoon(ws.key));
})();

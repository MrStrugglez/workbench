// The Dashboard's data and what its parts share (WB.dashboard): the dashboard (what needs you, usage, ticket stages,
// asked every fifteen seconds while it's open), the agents (every three) and what the dashboard.ticketRow fills add to
// each ticket line (their loads, run with each dashboard ask). Each card draws from these on its own, with its own
// waiting, failure and empty states.

(() => {
  const AGENTS_WINDOW_MS = 3 * 3600 * 1000;
  const DASHBOARD_EVERY_MS = 15000;

  const data = () => WB.resource('dashboard data', { url: '/api/dashboard', every: DASHBOARD_EVERY_MS });

  const agents = () => WB.resource('dashboard agents', { url: `/api/dashboard/agents?window=${AGENTS_WINDOW_MS}`, every: 3000 });

  // The fills' loads are extra: the lines draw without them, and one that fails is only logged. The answer is when
  // they all settled, so the ticket lines draw again once, not once per fill.
  const settle = (item) => Promise.resolve(WB.callFill('dashboard.ticketRow', item, 'load'))
    .catch((error) => WB.quiet(error, `dashboard.ticketRow (${item.id})`));
  const rows = () => WB.resource('dashboard rows', {
    every: DASHBOARD_EVERY_MS,
    load: async () => {
      await Promise.all(WB.slotItems('dashboard.ticketRow').filter((item) => item.load).map(settle));
      return Date.now();
    },
  });

  // Formatting

  function duration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))}s`;
    if (minutes < 60) return `${minutes}m`;
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  const money = (value) => (value >= 100 ? `$${Math.round(value)}` : `$${value.toFixed(2)}`);
  const tokens = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
  const ticketLabel = (key) => {
    const ticket = WB.state.tickets?.find((t) => WB.ticketKey(t) === key);
    return ticket ? `#${ticket.iid} ${ticket.title}` : null;
  };

  // A chat's place (its view) or a ticket's key (<project>-<iid>), opened at the tab given.
  function open(target, tab) {
    if (!target) return;
    const place = WB.CHAT_PLACES[target];
    if (place) {
      location.hash = `#${place.view}`;
      return;
    }
    const [projectId, iid] = target.split('-');
    WB.openTicket(projectId, iid, tab);
  }

  // The parts the view puts together; each file adds its own.
  WB.dashboard = { data, agents, rows, duration, money, tokens, ticketLabel, open };
})();

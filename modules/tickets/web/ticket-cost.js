// Claude's cost per ticket (wb_ticket_cost): the API-price cost and active time of the ticket's Workbench chats and
// their subagents, in the ticket header (T.CostText) and on the Dashboard's ticket rows (dashboard.ticketRow).
// The new page's Tokens tab reads T.useCost(ticket, ws), T.costToday and T.costWords.
// Each ticket's is the resource 'tickets cost <key>', asked again when its workspace changes (a chat turn, say).

(() => {
  const { html, useEffect, useResource } = WB.ui;
  const T = WB.tickets;
  const costs = WB.resource('tickets costs', { url: '/api/flow/ticket-costs' });

  function duration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `${Math.max(minutes, ms > 0 ? 1 : 0)}m`;
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  const money = (value) => (value >= 100 ? `$${Math.round(value)}` : `$${value.toFixed(2)}`);
  const tokens = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const title = (cost) => `Claude on this ticket: ${money(cost.cost)} at API prices, ${duration(cost.activeMs)} working, `
    + `${tokens(cost.output)} tokens written, ${tokens(cost.input)} read new, ${tokens(cost.cacheRead)} from cache; `
    + `${plural(cost.chats, 'chat')}${cost.subagents ? ` and ${plural(cost.subagents, 'subagent')}` : ''}`;
  const text = (cost) => `${money(cost.cost)} · ${duration(cost.activeMs)}`;

  const costOf = (ticket) => WB.resource(`tickets cost ${WB.ticketKey(ticket)}`, {
    url: `/api/flow/ticket-cost?projectId=${ticket.projectId}&iid=${ticket.iid}`,
  });

  function useCost(ticket, ws) {
    const resource = costOf(ticket);
    useEffect(() => { resource.load().catch((error) => WB.quiet(error, "reading the ticket's cost")); }, [resource, ws]);
    return useResource(resource);
  }

  // Drawn from what's known at once, so it never blinks; nothing when Claude hasn't worked on the ticket.
  function CostText({ ticket, ws }) {
    const cost = useCost(ticket, ws).data;
    if (!cost?.replies) return null;
    return html`<span class="tc-cost" title=${title(cost)}>${text(cost)}</span>`;
  }

  const costToday = WB.resource('tickets cost-today', { url: '/api/flow/cost-today', fresh: 15000 });
  Object.assign(T, { CostText, useCost, costToday, costWords: { money, tokens, duration } });

  WB.fill('dashboard.ticketRow', {
    id: 'cost', order: 30,
    async load() { await costs.reload(); },
    html(key) {
      const cost = costs.get().data?.[key];
      return cost?.replies ? `<span class="tc-cost" title="${WB.esc(title(cost))}">${WB.esc(text(cost))}</span>` : '';
    },
  });
})();

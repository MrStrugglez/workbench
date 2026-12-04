// Claude's cost per ticket (wb_ticket_cost): the API-price cost and active time of the ticket's Workbench chats and
// their subagents, in the ticket header (slot ticket.header) and on the Dashboard's ticket rows (dashboard.ticketRow).

(() => {
  let costs = {};

  function duration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `${Math.max(minutes, ms > 0 ? 1 : 0)}m`;
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  const money = (value) => (value >= 100 ? `$${Math.round(value)}` : `$${value.toFixed(2)}`);
  const tokens = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function costHtml(cost) {
    if (!cost?.replies) return '';
    const title = `Claude on this ticket: ${money(cost.cost)} at API prices, ${duration(cost.activeMs)} working, `
      + `${tokens(cost.output)} tokens written, ${tokens(cost.input)} read new, ${tokens(cost.cacheRead)} from cache; `
      + `${plural(cost.chats, 'chat')}${cost.subagents ? ` and ${plural(cost.subagents, 'subagent')}` : ''}`;
    return `<span class="tc-cost" title="${WB.esc(title)}">${money(cost.cost)} · ${duration(cost.activeMs)}</span>`;
  }

  WB.fill('ticket.header', {
    id: 'cost', order: 30,
    render(element, ticket) {
      WB.api(`/api/flow/ticket-cost?projectId=${ticket.projectId}&iid=${ticket.iid}`)
        .then((cost) => { element.innerHTML = costHtml(cost); }).catch(() => {});
    },
  });

  WB.fill('dashboard.ticketRow', {
    id: 'cost', order: 30,
    async load() { costs = await WB.api('/api/flow/ticket-costs'); },
    html: (key) => costHtml(costs[key]),
  });
})();

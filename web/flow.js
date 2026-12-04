// Two small extras shared through WB.flow. The quiet age on each Board card: how long the ticket has sat in its column
// (wb_flow), asked once the board has drawn and tinted amber after OLD_DAYS. Claude's cost per ticket (wb_ticket_cost):
// the API-price cost and active time of the ticket's Workbench chats and their subagents, for the Dashboard's ticket
// rows and the ticket header.

(() => {
  const HOUR_MS = 3600 * 1000;
  const DAY_MS = 24 * HOUR_MS;
  const OLD_DAYS = 7;

  // Board ages

  async function boardAges(project) {
    const data = await WB.api(`/api/flow/board?project=${encodeURIComponent(project)}`);
    return { now: data.now, byIid: new Map(data.tickets.map((t) => [t.iid, t])) };
  }

  // Nothing while unknown, or when the card has just been moved here.
  function ageHtml(ages, ticket) {
    const found = ages?.byIid.get(ticket.iid);
    if (!found?.since || found.column !== ticket.column) return '';
    const age = Math.max(0, ages.now - found.since);
    const text = age < HOUR_MS ? 'today' : age < DAY_MS ? `${Math.floor(age / HOUR_MS)}h` : `${Math.floor(age / DAY_MS)}d`;
    const since = new Date(found.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    const title = `In ${ticket.column === 'open' ? 'Open' : ticket.column} since ${since}`;
    return `<span class="fl-age${age >= OLD_DAYS * DAY_MS ? ' old' : ''}" title="${WB.esc(title)}">${text}</span>`;
  }

  // Cost per ticket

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
    return `<span class="fl-cost" title="${WB.esc(title)}">${money(cost.cost)} · ${duration(cost.activeMs)}</span>`;
  }

  const ticketCost = (projectId, iid) => WB.api(`/api/flow/ticket-cost?projectId=${projectId}&iid=${iid}`);
  const ticketCosts = () => WB.api('/api/flow/ticket-costs');

  WB.flow = { boardAges, ageHtml, costHtml, ticketCost, ticketCosts };
})();

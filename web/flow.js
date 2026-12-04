// The quiet age on each Board card, shared through WB.flow: how long the ticket has sat in its column (wb_flow), asked
// once the board has drawn and tinted amber after OLD_DAYS.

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

  WB.flow = { boardAges, ageHtml };
})();

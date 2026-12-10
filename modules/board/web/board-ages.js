// The quiet age on each Board card: how long the ticket has sat in its column (wb_board_ages), asked once the board
// has drawn, and tinted amber after OLD_DAYS. It's extra: while unknown, or if asking failed, cards simply have none.
//   WB.boardAges.resource(project)   the ages, as a WB.resource ('board ages <project>')
//   <${WB.boardAges.Age} ages=${…} ticket=${…} />, or WB.boardAges.html(ages, ticket) as a string; load(project) asks

(() => {
  const { html } = WB.ui;
  const HOUR_MS = 3600 * 1000;
  const DAY_MS = 24 * HOUR_MS;
  const OLD_DAYS = 7;

  async function ask(project, abort) {
    const data = await WB.api(`/api/flow/board?project=${encodeURIComponent(project)}`, undefined, { signal: abort });
    // A plain object, not a Map: resources tell changes apart by their JSON.
    return { now: data.now, byIid: Object.fromEntries(data.tickets.map((t) => [t.iid, t])) };
  }

  // Kept fresh with the board, which asks every minute.
  const resource = (project) => WB.resource(`board ages ${project}`, { load: (abort) => ask(project, abort), every: 60000, fresh: 60000 });

  const load = (project) => resource(project).load();

  // Nothing while unknown, or when the card has just been moved here.
  function age(ages, ticket) {
    const found = ages?.byIid?.[ticket.iid];
    if (!found?.since || found.column !== ticket.column) return null;
    const ms = Math.max(0, ages.now - found.since);
    const text = ms < HOUR_MS ? 'today' : ms < DAY_MS ? `${Math.floor(ms / HOUR_MS)}h` : `${Math.floor(ms / DAY_MS)}d`;
    const since = new Date(found.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    return { text, old: ms >= OLD_DAYS * DAY_MS, title: `In ${ticket.column === 'open' ? 'Open' : ticket.column} since ${since}` };
  }

  function Age({ ages, ticket }) {
    const found = age(ages, ticket);
    return found && html`<span class=${`bv-age${found.old ? ' bv-old' : ''}`} title=${found.title}>${found.text}</span>`;
  }

  function ageHtml(ages, ticket) {
    const found = age(ages, ticket);
    return found ? `<span class="bv-age${found.old ? ' bv-old' : ''}" title="${WB.esc(found.title)}">${found.text}</span>` : '';
  }

  WB.boardAges = { load, resource, html: ageHtml, Age };
})();

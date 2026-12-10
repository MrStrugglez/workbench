// The dashboard: a strip of headline numbers (needs you, in review, Claude's time and spend today), what needs you,
// every agent (and subagent) with what it is doing now and a strip of its last hour, token usage with breakdowns, and
// where your tickets stand. It watches its data only while open (dashboard-data.js); each card is its own file.
//
// It offers dashboard.ticketRow: { id, order, load?() → promise, html?(ticketKey, { stage }) → string }, what a fill adds
// to each ticket's line (its badges, its cost); load runs with each refresh and the lines draw again once they've all
// settled. What needs you besides the chats' prompts comes from the server's dashboard.attention slot.

(() => {
  const { html, useState, useResource, useEvent, Loaded, Html, Ago } = WB.ui;
  const STAGES = [['todo', 'To do'], ['working', 'In progress'], ['review', 'Your review'], ['awaiting', 'With reviewers'], ['merged', 'Merged']];

  // The rail's Dashboard link counts the chats waiting for you.
  WB.on('chats-loaded', (chats) => {
    const waiting = chats.filter((c) => c.waiting > 0).length;
    WB.rail.count('dashboard', waiting, 'needs-you', `${waiting} chat${waiting === 1 ? ' needs' : 's need'} you`);
  });

  // Tickets by stage, each line with what the dashboard.ticketRow fills add (the ticket list's badges, say). With
  // reviewers is the last step Workbench takes a ticket to, so it's tinted green as in the ticket list.

  const stageOf = (s) => (s.stage === 'review' && WB.state.reviewStates[s.ticket]?.state === 'awaiting' ? 'awaiting' : s.stage);

  function TicketLine({ line, stage }) {
    const extras = WB.slotItems('dashboard.ticketRow').filter((item) => item.html)
      .map((item) => WB.callFill('dashboard.ticketRow', item, 'html', line.ticket, { stage }) || '').join('');
    return html`<button type="button" class=${`ticket-line st-${stage}`} data-open=${line.ticket} data-tab=${stage === 'todo' ? 'ticket' : 'changes'}
        title=${`#${line.iid} ${line.title} · ${line.project}`} onClick=${() => WB.dashboard.open(line.ticket, stage === 'todo' ? 'ticket' : 'changes')}>
      <span class="ticket-iid">#${line.iid}</span><span class="ticket-name">${line.title}</span>
      <${Html} tag="span" class="dash-fills" html=${extras} />
      <span class="ticket-when muted"><${Ago} at=${line.updatedAt} /></span>
    </button>`;
  }

  function Stages({ stages }) {
    return STAGES.map(([stage, title]) => {
      const lines = stages.filter((s) => stageOf(s) === stage);
      if (!lines.length) return null;
      return html`<div class="stage-group" key=${stage}><div class=${`stage-title stage-${stage}`}>${title}<span>${lines.length}</span></div>
        ${lines.map((line) => html`<${TicketLine} key=${line.ticket} line=${line} stage=${stage} />`)}</div>`;
    });
  }

  function TicketsCard() {
    useResource(WB.dashboard.rows());
    return html`<section class="card">
      <h2>Your tickets</h2>
      <${Loaded} resource=${WB.dashboard.data()} skeleton="rows" failed="Couldn't load your tickets"
          empty=${(data) => !data.stages.some((s) => STAGES.some(([stage]) => stage === stageOf(s))) && 'No tickets assigned to you.'}>
        ${(data) => html`<${Stages} stages=${data.stages} />`}
      <//>
    </section>`;
  }

  // What needs you is asked for every fifteen seconds; a prompt asked or answered shows at once.
  let waitingKey = '';
  function useWaitingPrompts() {
    useEvent('chats-loaded', (chats) => {
      const key = chats.filter((c) => c.waiting > 0).map((c) => `${c.id}:${c.waiting}`).join(',');
      if (key === waitingKey) return;
      waitingKey = key;
      WB.dashboard.data().reload().catch((error) => WB.quiet(error, 'the dashboard'));
    });
  }

  // Ticket names, review states and chat badges come from the page's shared data: the cards draw again when it changes.
  function useSharedData() {
    const [, setSeen] = useState(0);
    const again = () => setSeen((n) => n + 1);
    useEvent('chats-loaded', again);
    useEvent('review-states-loaded', again);
    useEvent('tickets-loaded', again);
  }

  function Dashboard() {
    useWaitingPrompts();
    useSharedData();
    const { Kpis, NeedsCard, AgentsCard, UsageCard } = WB.dashboard;
    return html`<div class="dash">
      <${Kpis} />
      <div class="dash-grid">
        <div class="dash-col">
          <${NeedsCard} />
          <${AgentsCard} />
          <${TicketsCard} />
        </div>
        <div class="dash-col">
          <${UsageCard} />
        </div>
      </div>
    </div>`;
  }

  WB.registerView('dashboard', { component: Dashboard });
})();

// The new ticket page's own tabs but My tickets: the ticket and Tokens.

(() => {
  const { html, Loaded } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const F = T.frame;
  const NOT_STARTED = 'Start the ticket first';
  const started = (ws) => !ws || ws.localBranch || ws.remoteBranch || ws.merged;
  T.offUntilStarted = (ws) => (started(ws) ? null : NOT_STARTED);

  // The ticket

  WB.fill('ticket.panels', {
    id: 'ticket', order: 10, label: 'Ticket', press: 'i', always: true, was: ['ticket'], plain: true, screen: T.TicketPage, tab: T.TicketTab, useTab: T.useTicketTab,
  });

  // Tokens

  const { money, tokens, duration } = T.costWords;
  const used = (cost) => cost.output + cost.input + cost.cacheRead;

  function useTokensTab({ ticket, ws }) {
    const state = T.useCost(ticket, ws);
    if (!state.data) return {};
    return { fact: money(state.data.cost), detail: state.data.replies ? tokens(used(state.data)) : 'not used', at: state.stale ? state.at : null };
  }

  function TokensScreen({ ticket, ws }) {
    const cost = T.useCost(ticket, ws).data;
    return html`<div class="tf-tokens">
      ${cost ? html`<h2>${money(cost.cost)} on this ticket</h2>
        <p class="muted">${cost.replies ? `${tokens(used(cost))} tokens, ${duration(cost.activeMs)} of work` : "Claude hasn't worked on it yet"}</p>` : null}
      <${Loaded} resource=${T.costToday} skeleton="rows" failed="Couldn't read today's cost" empty=${(today) => !today.rows.length && 'Nothing used today.'}>
        ${(today) => html`<h3>Today: ${money(today.cost)}</h3>${today.rows.map(([name, value]) => html`<div class="tf-cost" key=${name}><span>${name}</span>
          <i><b style=${{ width: `${Math.max(2, Math.round((value / today.rows[0][1]) * 100))}%` }}></b></i><span>${money(value)}</span></div>`)}`}<//>
    </div>`;
  }

  WB.fill('ticket.panels', { id: 'tokens', order: 90, label: 'Tokens', press: 'u', size: 'side', always: true, screen: TokensScreen, useTab: useTokensTab });

  // How much of the width the open sidebar may take: code keeps CODE_PX beside the tree, the map and the chat.
  const CODE_PX = 600;
  const BESIDE_CODE_PX = 284;
  T.roomFor = (px) => {
    const chat = document.body.classList.contains('hide-chat') ? 0 : WB.$('chat').offsetWidth;
    return window.innerWidth - 60 - px - chat - BESIDE_CODE_PX >= CODE_PX;
  };

  WB.fill('palette.actions', {
    id: 'ticket-screens', order: 30,
    items: () => F.panels().map((panel) => ({ id: `ticket-screen-${panel.id}`, label: `Open ${panel.label}`, hint: 'On this ticket', icon: 'tickets',
                                              run: () => F.open(panel.id) })).filter(() => WB.state.view === 'tickets'),
  });
})();

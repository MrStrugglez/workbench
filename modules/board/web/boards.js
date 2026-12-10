// The Board view: a project's board with everyone's open tickets, to see how work is moving and pick up tickets
// nobody has yet. Drag a card to another column to move it (its column label swaps, as on GitLab), or onto Closed (or
// press its ×) to close it. New ticket drafts one with Claude. Every project shows its own board, read from GitLab
// every minute while it's open (not while a card is being moved or picked up). Once the board has drawn, each card's
// age in its column arrives (WB.boardAges). New ticket and closing come from the board.writes slot (tickets fills it);
// a change to one of your tickets is told with 'tickets-changed'. The columns and cards are board-cards.js.

(() => {
  const { html, signal, useState, useResource, useEffect, Loaded, ErrorPanel, Empty, Skeleton, Icon } = WB.ui;
  const { Columns, keyOf } = WB.boardCards;
  const PROJECT_KEY = 'workbench.boardProject';
  const REFRESH_MS = 60000;
  const WHO = [['all', 'Everyone'], ['mine', 'Mine'], ['free', 'Unassigned']];

  // Kept between visits: the project you picked, whose tickets, the filter, and the cards being moved or picked up.
  const chosen = signal(localStorage.getItem(PROJECT_KEY));
  const who = signal('all');
  const filter = signal('');  // as typed
  const busy = signal(new Set());

  const setBusy = (key, on) => {
    const next = new Set(busy.value);
    if (on) next.add(key);
    else next.delete(key);
    busy.value = next;
  };

  const projects = () => WB.resource('board projects', { url: '/api/boards/projects', fresh: 300000 });

  // While a card is busy the poll keeps what it has: its answer could undo the move under way.
  function board(project) {
    const key = `board tickets ${project}`;
    return WB.resource(key, {
      every: REFRESH_MS,
      load: (abort) => {
        const have = WB.resource(key).get().data;
        if (busy.value.size && have) return Promise.resolve(have);
        return WB.api(`/api/boards/tickets?project=${encodeURIComponent(project)}`, undefined, { signal: abort });
      },
    });
  }

  const reloadQuietly = (resource) => resource.reload().catch((error) => WB.quiet(error, 'the board'));
  const changeTicket = (key, change) => (data) => ({ ...data, issues: data.issues.map((t) => (keyOf(t) === key ? { ...t, ...change } : t)) });

  // Tickets' New ticket and close, when something fills board.writes.
  const writes = () => WB.slotItems('board.writes')[0];

  // Actions: a move shows at once and goes back if GitLab says no; picking up waits for GitLab. Either way the card is
  // busy meanwhile, and a failure is a toast (a card has nowhere else to say it) and a fresh look at the board.

  async function move(tickets, ticket, column) {
    if (ticket.column === column) return;
    if (column === 'closed') {
      close(tickets, ticket);
      return;
    }
    const key = keyOf(ticket);
    setBusy(key, true);
    const undo = tickets.change(changeTicket(key, { column }));
    const done = await WB.act(null, async () => {
      await WB.api('/api/board/move', { projectId: ticket.projectId, iid: ticket.iid, column });
      return true;
    });
    setBusy(key, false);
    if (!done) {
      undo();
      reloadQuietly(tickets);
    } else if (ticket.mine) {
      WB.emit('tickets-changed');
    }
  }

  async function take(tickets, ticket) {
    const key = keyOf(ticket);
    setBusy(key, true);
    const done = await WB.act(null, async () => {
      await WB.api('/api/boards/take', { projectId: ticket.projectId, iid: ticket.iid });
      return true;
    });
    setBusy(key, false);
    if (!done) {
      reloadQuietly(tickets);
      return;
    }
    tickets.change(changeTicket(key, { mine: true, assignees: [{ name: 'You' }] }));
    WB.toast(`#${ticket.iid} is yours. <a href="#t/${ticket.projectId}/${ticket.iid}">Open it</a>`);
    WB.emit('tickets-changed');
  }

  function close(tickets, ticket) {
    if (!writes()) return;
    WB.callFill('board.writes', writes(), 'closeTicket', ticket, () => {
      tickets.change((data) => ({ ...data, issues: data.issues.filter((t) => keyOf(t) !== keyOf(ticket)) }));
      if (ticket.mine) WB.emit('tickets-changed');
    });
  }

  function open(ticket) {
    if (ticket.mine) WB.openTicket(ticket.projectId, ticket.iid);
    else window.open(ticket.webUrl, '_blank', 'noopener');
  }

  function shown(ticket) {
    const words = filter.value.trim().toLowerCase();
    return (who.value === 'all' || (who.value === 'mine' ? ticket.mine : !ticket.assignees.length))
      && (!words || `#${ticket.iid} ${ticket.title} ${ticket.assignees.map((a) => a.name).join(' ')}`.toLowerCase().includes(words));
  }

  // A project shows by its name, with its group when another project has the same name.
  function projectLabel(list, path) {
    const name = path.split('/').pop();
    const twins = list.filter((p) => p.split('/').pop().toLowerCase() === name.toLowerCase());
    return twins.length > 1 ? `${name} · ${path.split('/').slice(0, -1).join('/')}` : name;
  }

  // The bar is there whatever happened, so the refresh button always is.
  function Bar({ list, project, tickets, data }) {
    const pick = (event) => {
      chosen.value = event.currentTarget.value;
      localStorage.setItem(PROJECT_KEY, chosen.value);
    };
    const refresh = () => {
      if (projects().get().status === 'failed') reloadQuietly(projects());
      if (tickets) tickets.reload({ show: true }).catch((error) => WB.quiet(error, 'the board'));
    };
    const fill = writes();
    const free = data ? data.issues.filter((t) => !t.assignees.length).length : 0;
    return html`<div class="bv-bar">
      <span class="bv-pick"><select class="bv-project" data-project title="Project" value=${project || ''} disabled=${!list.length} onChange=${pick}>
        ${list.map((p) => html`<option key=${p} value=${p}>${projectLabel(list, p)}</option>`)}
      </select></span>
      <div class="seg" data-who>
        ${WHO.map(([key, label]) => html`<button type="button" key=${key} data-who=${key} class=${who.value === key ? 'on' : ''}
          onClick=${() => { who.value = key; }}>${label}</button>`)}
      </div>
      <input type="search" class="bv-filter" data-filter placeholder="Filter" autocomplete="off" value=${filter.value}
        onInput=${(event) => { filter.value = event.currentTarget.value; }} />
      <span class="spacer"></span>
      <span class="muted small" data-summary>${data ? `${data.issues.length} open · ${free} unassigned` : ''}</span>
      ${fill ? html`<button type="button" class="button small primary" data-new-ticket disabled=${!project}
          onClick=${() => WB.callFill('board.writes', fill, 'newTicket', project, data?.columns || [], () => reloadQuietly(tickets))}>
          <${Icon} name="plus" /> New ticket</button>` : null}
      <button type="button" class="icon-button" data-refresh title="Reload the board from GitLab" onClick=${refresh}><${Icon} name="refresh" /></button>
    </div>`;
  }


  function Body({ projectsState, project, tickets, ages }) {
    if (projectsState.status === 'failed') {
      return html`<${ErrorPanel} error=${projectsState.error} title="Couldn't list the projects" retry=${() => projects().reload({ show: true })} />`;
    }
    if (!projectsState.data) return html`<${Skeleton} kind="cards" />`;
    if (!project) return html`<${Empty} text="No projects yet: tickets assigned to you and your clones show up here." />`;
    const on = { move: (t, column) => move(tickets, t, column), take: (t) => take(tickets, t), close: (t) => close(tickets, t), open };
    return html`<${Loaded} resource=${tickets} skeleton="cards" class="bv-body" failed="Couldn't read the board">
      ${(data) => html`<${Columns} data=${data} ages=${ages} shown=${shown} busy=${busy.value} writes=${Boolean(writes())} on=${on} />`}
    <//>`;
  }

  function BoardPage() {
    const projectsState = useResource(projects());
    const list = projectsState.data || [];
    // The project: the one you picked, else the open ticket's when you came, else the first.
    const [selected] = useState(() => WB.selectedTicket?.()?.project);
    const project = [chosen.value, selected, list[0]].find((p) => p && list.includes(p)) || null;
    const tickets = project ? board(project) : null;
    const data = useResource(tickets).data;
    // Ages are asked once the board is there, so they never hold it up; without them, cards have none.
    const agesState = useResource(data && project ? WB.boardAges.resource(project) : null);
    useEffect(() => { if (agesState.error) WB.quiet(agesState.error, 'board ages'); }, [agesState.error]);
    return html`<div class="bv">
      <${Bar} list=${list} project=${project} tickets=${tickets} data=${data} />
      <div class="bv-main"><${Body} projectsState=${projectsState} project=${project} tickets=${tickets} ages=${agesState.data} /></div>
    </div>`;
  }

  WB.registerView('board', { component: BoardPage });
})();

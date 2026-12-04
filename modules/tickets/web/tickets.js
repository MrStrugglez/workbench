// The Tickets view: its layout (the list, the ticket, the chat beside them) and its bar, the ticket list (every open
// ticket assigned to you on GitLab, in every project, with its MR and whether a Claude chat on it is working or waiting
// for you), and which ticket is selected (#t/<project id>/<iid>).

(() => {
  const TICKETS_REFRESH_MS = 120000;
  const MR_STATES = {
    opened: { label: 'Open', className: 'open' },
    merged: { label: 'Merged', className: 'merged' },
    closed: { label: 'Closed', className: 'closed' },
  };

  let filter = '';
  WB.state.selectedKey = null;

  // The home view; its layout (the list, the ticket, the chat) is made here and keeps running while hidden.
  // #tickets goes back to the ticket you were on.
  const layout = document.createElement('div');
  layout.className = 'layout view-pane';
  layout.dataset.pane = 'tickets';
  layout.innerHTML = `<nav id="ticket-list" class="ticket-list"><p class="empty">Loading tickets…</p></nav>
    <div class="splitter list-splitter" data-resize="list" title="Drag to resize · double-click to hide (the menu button shows it again)"></div>
    <main id="workspace" class="ticket-page"><p class="empty">Loading…</p></main>
    <div class="splitter chat-splitter" data-resize="chat" title="Drag to resize · double-click to hide (the chat button shows it again)"></div>`;
  document.querySelector('.app-body').append(layout);
  WB.resizable('list', { min: 200, max: 0.4, measureFrom: 'left', element: () => WB.$('ticket-list'), hides: true });

  WB.fill('bar', {
    id: 'tickets', order: 0,
    render(element) {
      element.innerHTML = `<button id="toggle-list" class="icon-button" data-for-view="tickets" title="Show or hide the ticket list">${WB.icon('menu')}</button>
        <input id="ticket-filter" data-for-view="tickets" type="search" placeholder="Filter tickets" autocomplete="off">
        <span id="tickets-status" class="muted small" data-for-view="tickets"></span>`;
      WB.$('toggle-list').addEventListener('click', () => WB.togglePanel('list'));
    },
  });
  WB.fill('bar', {
    id: 'tickets-end', order: 0, end: true,
    render(element) {
      element.innerHTML = `<button id="tickets-refresh" class="icon-button" data-for-view="tickets" title="Reload your tickets from GitLab">${WB.icon('refresh')}</button>
        <button id="toggle-chat" class="icon-button" data-for-view="tickets" title="Show or hide the chat">${WB.icon('chat')}</button>`;
      WB.$('toggle-chat').addEventListener('click', () => WB.togglePanel('chat'));
    },
  });

  WB.selectedTicket = () => WB.state.tickets?.find((t) => WB.ticketKey(t) === WB.state.selectedKey) || null;

  function route() {
    const match = /^#t\/(\d+)\/(\d+)$/.exec(location.hash);
    const key = match ? `${match[1]}-${match[2]}` : null;
    if (key && key !== WB.state.selectedKey) {
      WB.state.selectedKey = key;
      WB.emit('ticket-selected', key);
    }
  }
  window.addEventListener('hashchange', route);

  // Selecting a ticket changes the address only while Tickets is the view on screen; from another view it only
  // becomes the ticket Tickets opens on.
  function select(ticket) {
    const hash = `#t/${ticket.projectId}/${ticket.iid}`;
    WB.state.lastTicketHash = hash;
    if (!WB.state.view || WB.state.view === 'tickets') {
      location.hash = hash;
      return;
    }
    WB.state.selectedKey = WB.ticketKey(ticket);
    WB.emit('ticket-selected', WB.state.selectedKey);
  }

  WB.fill('rail', { id: 'tickets', label: 'Tickets', icon: 'tickets', group: 'work', order: 20, title: 'Tickets: work, review and ship',
                    heading: '', hash: ['t/'], home: true, keepAlive: true, restore: () => WB.state.lastTicketHash });

  function rememberTicket() {
    if (location.hash.startsWith('#t/')) WB.state.lastTicketHash = location.hash;
  }
  window.addEventListener('hashchange', rememberTicket);

  WB.mrBadge = (mr) => {
    if (!mr) return '<span class="badge none">No MR</span>';
    const state = MR_STATES[mr.state] || { label: mr.state, className: 'none' };
    return `<span class="badge ${mr.draft ? 'draft' : state.className}">!${mr.iid} ${mr.draft ? 'Draft' : state.label}</span>`;
  };

  WB.chatBadge = (key) => {
    const chats = WB.state.chats.filter((chat) => chat.ticket === key);
    if (chats.some((chat) => chat.waiting > 0)) return '<span class="badge needs-you">Needs you</span>';
    if (chats.some((chat) => chat.state === 'working' || chat.state === 'starting')) return '<span class="badge working"><span class="spinner"></span>Working</span>';
    return '';
  };

  async function loadTickets(refresh) {
    WB.$('tickets-status').textContent = refresh ? 'Refreshing…' : 'Loading…';
    WB.$('tickets-refresh').disabled = true;
    try {
      WB.state.tickets = await WB.api(`/api/tickets${refresh ? '?refresh=1' : ''}`);
      WB.$('tickets-status').textContent = `${WB.state.tickets.length} open, assigned to you`;
    } catch (error) {
      WB.$('tickets-refresh').disabled = false;
      return showLoadError(error);
    }
    WB.$('tickets-refresh').disabled = false;

    if (!WB.selectedTicket() && WB.state.tickets.length) {
      WB.state.selectedKey = null;
      select(WB.state.tickets[0]);
    }
    render();
    const count = WB.state.tickets.length;
    WB.rail.count('tickets', count, 'quiet', `${count} open ticket${count === 1 ? '' : 's'} assigned to you`);
    WB.emit('tickets-loaded');
  }
  WB.reloadTickets = () => loadTickets(true);

  WB.fill('palette.sources', {
    id: 'tickets', order: 30,
    items: () => (WB.state.tickets || []).map((ticket) => ({
      id: `ticket:${WB.ticketKey(ticket)}`, group: 'Tickets', icon: 'tickets', label: `#${ticket.iid} ${ticket.title}`,
      hint: ticket.project.split('/').pop(), words: ticket.project, ticket,
      run: () => WB.openTicket(ticket.projectId, ticket.iid),
    })),
  });
  WB.fill('palette.actions', {
    id: 'reload-tickets', order: 10,
    items: () => [{ id: 'reload-tickets', label: 'Reload tickets', hint: 'From GitLab', icon: 'refresh', run: () => WB.reloadTickets() }],
  });

  // The list only shows what GitLab just returned. When it can't be loaded, everything clears and the page says
  // why and what to do: log glab in again, or connect the VPN.
  function showLoadError(error) {
    WB.state.tickets = null;
    WB.state.workspace = null;
    WB.$('tickets-status').textContent = '';
    WB.$('ticket-list').innerHTML = '<p class="empty">No tickets.</p>';
    const title = { login: 'Log in to GitLab', network: "Can't reach GitLab", missing: 'Install glab' }[error.kind] || "Couldn't load your tickets";
    WB.$('workspace').innerHTML = `<div class="load-error">
      <h2>${WB.esc(title)}</h2>
      <p>${WB.esc(error.message)}</p>
      ${error.command ? `<div class="load-command"><code>${WB.esc(error.command)}</code><button class="button small" data-copy>Copy</button></div>
        <p class="muted small">Run it in a terminal, then try again.</p>` : ''}
      <button class="button primary" data-retry>Try again</button>
    </div>`;
    WB.$('workspace').querySelector('[data-retry]').addEventListener('click', () => loadTickets(true));
    WB.$('workspace').querySelector('[data-copy]')?.addEventListener('click', async (event) => {
      await navigator.clipboard.writeText(error.command);
      event.target.textContent = 'Copied';
    });
  }

  // Each ticket's chat badge: drawn again when a chat starts, stops, or starts or stops waiting for you.
  let chatsSeen = '';
  function onChats(chats) {
    const seen = JSON.stringify(chats.map((c) => [c.id, c.state, c.waiting]));
    if (seen === chatsSeen) return;
    chatsSeen = seen;
    render();
  }

  function render() {
    if (!WB.state.tickets) return;
    const needle = filter.trim().toLowerCase();
    const visible = WB.state.tickets.filter((t) => !needle || `#${t.iid} ${t.title} ${t.project}`.toLowerCase().includes(needle));
    if (!visible.length) {
      WB.$('ticket-list').innerHTML = `<p class="empty">${WB.state.tickets.length ? 'No tickets match.' : 'No open tickets assigned to you.'}</p>`;
      return;
    }

    const byProject = new Map();
    for (const ticket of visible) {
      if (!byProject.has(ticket.project)) byProject.set(ticket.project, []);
      byProject.get(ticket.project).push(ticket);
    }
    WB.$('ticket-list').innerHTML = [...byProject].map(([project, tickets]) => `
      <div class="ticket-project">
        <div class="project-name" title="${WB.esc(project)}">${WB.esc(project.split('/').pop())}</div>
        ${renderBranchSelect(project)}
      </div>
      ${tickets.map(renderItem).join('')}
    `).join('');
  }

  // The branch the project's clone is on, switchable right here (same checks as Start work: no uncommitted
  // changes, and Claude not working in that clone). A branch in a ticket's worktree is moved here (lent) instead.
  function renderBranchSelect(project) {
    const clone = projects.find((p) => p.project === project);
    if (!clone) return '';
    const branches = clone.current && !clone.branches.includes(clone.current) ? [clone.current, ...clone.branches] : clone.branches;
    const inWorktree = new Set(clone.worktrees.map((w) => w.branch));
    return `<label class="branch-picker" title="${WB.esc(clone.repo)}: the branch checked out. Pick another to switch.">
      <span class="branch-icon">${WB.icon('branch')}</span>
      <select class="branch-select" data-project="${WB.esc(project)}">
        ${clone.current ? '' : '<option selected>(detached HEAD)</option>'}
        ${branches.map((b) => `<option value="${WB.esc(b)}"${b === clone.current ? ' selected' : ''}>${WB.esc(b)}${inWorktree.has(b) ? ' · in a worktree' : ''}</option>`).join('')}
      </select>
    </label>`;
  }

  // Where the ticket's branch is checked out: 'worktree', 'clone' or null.
  function placeOf(ticket) {
    const clone = projects.find((p) => p.project === ticket.project);
    if (!clone) return null;
    const mr = ticket.mergeRequests.find((m) => m.state === 'opened');
    const isTicketBranch = (branch) => !!branch && (branch === mr?.sourceBranch || branch.startsWith(`${ticket.iid}-`));
    if (clone.worktrees.some((w) => isTicketBranch(w.branch))) return 'worktree';
    return isTicketBranch(clone.current) ? 'clone' : null;
  }

  WB.ticketPlaceIcon = placeIcon;
  function placeIcon(ticket) {
    const place = placeOf(ticket);
    if (place === 'worktree') return `<span class="ticket-place" title="Its branch is in its own worktree">${WB.icon('worktree')}</span>`;
    if (place === 'clone') return `<span class="ticket-place" title="Its branch is checked out in your clone">${WB.icon('branch')}</span>`;
    return '';
  }

  let projects = [];
  async function loadProjects() {
    try {
      projects = await WB.api('/api/projects');
      render();
    } catch {
    }
  }
  WB.reloadProjects = loadProjects;
  WB.on('settings-saved', (changes) => {
    loadProjects();
    if ('gitlabHost' in changes) WB.reloadTickets();
  });
  // A clone's branches or worktrees changed outside the ticket list (a worktree removed in Settings, say).
  WB.on('folders-changed', loadProjects);
  WB.on('tickets-changed', () => WB.reloadTickets());

  function switchBranch(select) {
    const clone = projects.find((p) => p.project === select.dataset.project);
    if (!clone?.worktrees.some((w) => w.branch === select.value)) return checkout(select);
    const branch = select.value;
    WB.dialog({
      title: 'Move the branch into your clone?',
      body: `<p><span class="branch">${WB.esc(branch)}</span> is in a ticket's worktree. Move it into
        <code>${WB.esc(clone.repo.split('/').pop())}</code> to build and run it there?</p>
        <p class="muted small">The worktree's chats wait until you press Hand back to Claude on the ticket. Both need their work committed first.</p>`,
      actions: [{ label: 'Move it here', primary: true, run: () => checkout(select) }],
    });
    render();
  }

  async function checkout(select) {
    const project = select.dataset.project;
    const branch = select.value;
    select.disabled = true;
    try {
      const result = await WB.api('/api/checkout', { project, branch });
      WB.toast(result.lent ? `Moved <code>${WB.esc(branch)}</code> into ${WB.esc(project.split('/').pop())}. Hand it back from its ticket when you're done.`
        : `Switched ${WB.esc(project.split('/').pop())} to <code>${WB.esc(branch)}</code>.`);
    } catch (error) {
      WB.dialog({
        title: "Couldn't switch branch",
        body: `<p>${WB.esc(error.message)}</p>${error.details?.length ? `<ul class="ticket-commits">${error.details.map((d) => `<li><code>${WB.esc(d)}</code></li>`).join('')}</ul>` : ''}`,
        actions: [],
      });
    }
    await loadProjects();
    if (WB.state.workspace) WB.reloadWorkspace();
  }

  // Your own review of the MR, from WB.state.reviewStates (filled by whatever works them out; empty without it): done
  // (every file reviewed, with what's left before colleagues can look), or done and pushed and out of draft, so it's
  // waiting on them.
  WB.reviewBadge = reviewBadge;
  function reviewBadge(review) {
    if (!review) return '';
    if (review.state === 'awaiting') {
      return `<span class="badge awaiting" title="You've reviewed every file, it's all pushed and the MR is ready: waiting on your colleagues' review">✓ Awaiting review</span>`;
    }
    return `<span class="badge approved" title="You've reviewed every file. Still to do: ${WB.esc(review.left.join(' and '))}">✓ Reviewed · ${WB.esc(review.left[0])}</span>`;
  }

  // On the Dashboard's ticket lines: the same badges as the list, and the pipeline of the open MR when it isn't green.
  const PIPELINE_TAGS = { failed: ['bad', '✕ Pipeline'], running: ['busy', '● Pipeline'], pending: ['busy', '● Pipeline'] };
  WB.fill('dashboard.ticketRow', {
    id: 'tickets', order: 10,
    html(key, { stage }) {
      const ticket = WB.state.tickets?.find((t) => WB.ticketKey(t) === key);
      const open = ticket?.mergeRequests.find((m) => m.state === 'opened');
      const mr = open || ticket?.mergeRequests[0];
      const [tone, label] = PIPELINE_TAGS[open?.pipeline] || [];
      return (ticket ? placeIcon(ticket) : '') + WB.chatBadge(key)
        + (stage === 'review' ? reviewBadge(WB.state.reviewStates[key]) : '')
        + (stage === 'awaiting' ? `<span class="ticket-done" title="Waiting on your colleagues' review">${WB.icon('check')}</span>` : '')
        + (label ? `<span class="ticket-pipeline ${tone}">${label}</span>` : '')
        + (mr ? WB.mrBadge(mr) : '');
    },
  });

  // Every card has the same shape and height; its state shows as a coloured edge. With your colleagues for review is
  // the last step Workbench takes a ticket to, so that card is tinted green and carries a check instead of a badge.
  function cardState(mr, review) {
    if (mr?.state === 'merged') return 'merged';
    return review?.state || '';
  }

  function renderItem(ticket) {
    const key = WB.ticketKey(ticket);
    const mr = ticket.mergeRequests.find((m) => m.state === 'opened') || ticket.mergeRequests[0];
    const review = mr?.state === 'opened' ? WB.state.reviewStates[key] : null;
    const state = cardState(mr, review);
    const done = state === 'awaiting';
    return `<a href="#t/${ticket.projectId}/${ticket.iid}" class="ticket-card${state ? ` st-${state}` : ''}${WB.state.selectedKey === key ? ' on' : ''}" title="#${ticket.iid} ${WB.esc(ticket.title)}">
      <div class="ticket-title">
        <span class="ticket-name-line"><span class="muted">#${ticket.iid}</span> ${WB.esc(ticket.title)}</span>
        ${placeIcon(ticket)}
        ${done ? `<span class="ticket-done" title="You've reviewed every file, it's all pushed and the MR is ready: waiting on your colleagues' review">${WB.icon('check')}</span>` : ''}
      </div>
      <div class="ticket-meta">
        ${WB.mrBadge(mr)}
        ${done ? '<span class="ticket-done-text">With reviewers</span>' : reviewBadge(review)}
        ${WB.chatBadge(key)}
        <span class="ticket-when muted">${WB.esc(WB.timeAgo(ticket.updatedAt))}</span>
      </div>
    </a>`;
  }

  WB.on('ready', () => {
    WB.$('ticket-filter').addEventListener('input', (event) => {
      filter = event.target.value;
      render();
    });
    WB.$('tickets-refresh').addEventListener('click', () => loadTickets(true));
    WB.$('ticket-list').addEventListener('change', (event) => {
      if (event.target.classList.contains('branch-select')) switchBranch(event.target);
    });
    rememberTicket();
    route();
    loadTickets(true);
    setInterval(() => {
      if (!document.hidden) loadTickets(true);
    }, TICKETS_REFRESH_MS);
  });
  WB.on('ticket-selected', render);
  WB.on('chats-loaded', onChats);
  WB.on('tickets-loaded', loadProjects);
  WB.on('review-states-loaded', render);
  WB.on('workspace-loaded', (ws) => {
    const clone = projects.find((p) => p.repo === ws.repo);
    const inWorktree = !!clone?.worktrees.some((w) => w.branch === ws.branch);
    if (ws.repo && (!clone || clone.current !== ws.currentBranch || inWorktree !== (ws.place === 'worktree'))) loadProjects();
  });
})();

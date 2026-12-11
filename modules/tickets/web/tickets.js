// The Tickets view: its layout (the list, the ticket, the chat beside them) and its bar, your tickets (every open ticket
// assigned to you on GitLab, in every project, with its MR) and your clones as resources, and which ticket is selected
// (#t/<project id>/<iid>). What the module's other scripts share is on WB.tickets:
//   list, projects (resources)   selectedKey, filter, chats, reviews (signals)   answered(key, options, heard)
//   newPage, switchPage()        whether the new ticket page is on (docs/ticket-revamp), kept in this browser
//   dialog(options, Part, props) a dialog with a component inside, taken out when it closes   placeOf(ticket, clones)

(() => {
  const { html, signal, mount, useResource, useAction, Icon } = WB.ui;
  const REFRESH_MS = 120000;
  const MR_STATES = {
    opened: { label: 'Open', className: 'open' },
    merged: { label: 'Merged', className: 'merged' },
    closed: { label: 'Closed', className: 'closed' },
  };

  // A resource whose every answer (changed or not, once it's in, never one it dropped) is heard by `heard`: the old
  // *-loaded events fire on each, as other modules expect.
  function answered(key, options, heard) {
    const resource = WB.resource(key, {
      ...options,
      load: (abort) => options.load(abort).then((data) => {
        setTimeout(() => {
          const now = resource.get();
          if (!now.stale && JSON.stringify(now.data) === JSON.stringify(data)) heard(now.data);
        });
        return data;
      }),
    });
    return resource;
  }

  // The new page or the old: chosen once per load. The new one unless you chose the old (a kept '0').
  // ?new-ticket-page=1 (or 0) in the address sets it.
  const PAGE_KEY = 'workbench.tickets.new-page';
  const asked = new URLSearchParams(location.search).get('new-ticket-page');
  if (asked !== null) localStorage.setItem(PAGE_KEY, asked);
  const newPage = localStorage.getItem(PAGE_KEY) !== '0';
  function switchPage() {
    localStorage.setItem(PAGE_KEY, newPage ? '0' : '1');
    history.replaceState(history.state, '', location.pathname + location.hash);
    location.reload();
  }

  const T = WB.tickets = {
    newPage,
    switchPage,
    answered,
    selectedKey: signal(null),
    filter: signal(''),
    chats: signal(WB.state.chats),
    reviews: signal(WB.state.reviewStates),
    mrStates: MR_STATES,
  };
  T.list = answered('tickets list', {
    // The new page's comes after what it knows of them all (state/my-tickets.js), which keeps it fresh.
    load: (abort) => (newPage ? T.mineReady().then(() => WB.api('/api/tickets', undefined, { signal: abort }))
      : WB.api('/api/tickets?refresh=1', undefined, { signal: abort })),
    every: newPage ? undefined : REFRESH_MS,
    fresh: REFRESH_MS,
  }, ticketsAnswered);
  T.projects = WB.resource('tickets projects', { url: '/api/projects', fresh: REFRESH_MS });
  WB.state.selectedKey = null;

  // The home view; its layout (the list, the ticket, the chat) is made here and keeps running while hidden.
  // #tickets goes back to the ticket you were on.
  const part = (tag, className, attributes = {}) => Object.assign(document.createElement(tag), { className }, attributes);
  const layout = part('div', `layout view-pane${newPage ? ' tf-layout' : ''}`);
  layout.dataset.pane = 'tickets';
  const listPane = part('nav', 'ticket-list', { id: 'ticket-list' });
  const workspacePane = part('main', 'ticket-page', { id: 'workspace' });
  const splitter = (name, title) => {
    const element = part('div', `splitter ${name}-splitter`, { title });
    element.dataset.resize = name;
    return element;
  };
  if (!newPage) layout.append(listPane, splitter('list', 'Drag to resize · double-click to hide (the menu button shows it again)'));
  layout.append(workspacePane, splitter('chat', 'Drag to resize · double-click to hide (the chat button shows it again)'));
  document.querySelector('.app-body').append(layout);
  WB.resizable('list', { min: 200, max: 0.4, measureFrom: 'left', element: () => WB.$('ticket-list'), hides: true });

  function BarStart() {
    const state = useResource(T.list);
    const status = state.status === 'waiting' ? 'Loading…' : state.refreshing ? 'Refreshing…'
      : state.data ? `${state.data.length} open, assigned to you` : '';
    return html`<button id="toggle-list" class="icon-button" data-for-view="tickets" title="Show or hide the ticket list"
        onClick=${() => WB.togglePanel('list')}><${Icon} name="menu" /></button>
      <input id="ticket-filter" data-for-view="tickets" type="search" placeholder="Filter tickets" autocomplete="off"
        onInput=${(event) => { T.filter.value = event.target.value; }} />
      <span id="tickets-status" class="muted small" data-for-view="tickets">${status}</span>`;
  }

  function BarEnd() {
    const refresh = useAction(() => WB.reloadTickets());
    return html`<button class="button small" data-for-view="tickets" title="Its list has a way back to this page." onClick=${switchPage}>Use the new page</button>
      <button id="tickets-refresh" class="icon-button" data-for-view="tickets" title="Reload your tickets from GitLab"
        aria-busy=${refresh.busy ? 'true' : null} disabled=${refresh.busy} onClick=${() => refresh.run()}>
        ${refresh.busy ? html`<span class="spinner"></span>` : html`<${Icon} name="refresh" />`}</button>
      <button id="toggle-chat" class="icon-button" data-for-view="tickets" title="Show or hide the chat"
        onClick=${() => WB.togglePanel('chat')}><${Icon} name="chat" /></button>`;
  }

  if (!newPage) {
    WB.fill('bar', { id: 'tickets', order: 0, render: (element) => mount(element, BarStart, {}, 'the tickets bar') });
    WB.fill('bar', { id: 'tickets-end', order: 0, end: true, render: (element) => mount(element, BarEnd, {}, 'the tickets bar') });
  }

  // On the new page a ticket that leaves the list while it's open stays open.
  WB.selectedTicket = () => WB.state.tickets?.find((t) => WB.ticketKey(t) === WB.state.selectedKey)
    || (newPage && T.ticketOf(WB.state.selectedKey)) || null;

  function choose(key) {
    WB.state.selectedKey = key;
    T.selectedKey.value = key;
    WB.emit('ticket-selected', key);
  }

  function route() {
    const key = T.address.read(location.hash)?.key;
    if (key && key !== WB.state.selectedKey) choose(key);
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
    choose(WB.ticketKey(ticket));
  }

  WB.fill('rail', { id: 'tickets', label: 'Tickets', icon: 'tickets', group: 'work', order: 20, title: 'Tickets: work, review and ship',
                    heading: '', hash: ['t/'], home: true, keepAlive: true, restore: () => WB.state.lastTicketHash,
                    wholeWindow: newPage, roomFor: newPage ? (px) => T.roomFor(px) : undefined });

  function rememberTicket() {
    if (location.hash.startsWith('#t/')) WB.state.lastTicketHash = location.hash;
  }
  window.addEventListener('hashchange', rememberTicket);

  // Each answer of the list: the old mirror and event, the rail's count, and a ticket to show when none is.
  function ticketsAnswered(tickets) {
    WB.state.tickets = tickets;
    if (!WB.selectedTicket() && tickets.length) {
      WB.state.selectedKey = null;
      select(tickets[0]);
    }
    const count = tickets.length;
    WB.rail.count('tickets', count, 'quiet', `${count} open ticket${count === 1 ? '' : 's'} assigned to you`);
    T.projects.reload().catch((error) => WB.quiet(error, 'listing your clones'));
    WB.emit('tickets-loaded');
  }

  // What someone who asked GitLab about one MR more lately than the list did (the MR health band, say) heard about it:
  // put into the list at once, so its card and the Dashboard needn't wait for the list's next refresh.
  T.noteMr = (webUrl, changes) => {
    const tickets = T.list.get().data;
    if (!tickets) return;
    const patch = (mr) => (mr.webUrl === webUrl && Object.keys(changes).some((k) => mr[k] !== changes[k]) ? { ...mr, ...changes } : mr);
    let changed = false;
    const next = tickets.map((ticket) => {
      const mrs = ticket.mergeRequests.map(patch);
      if (mrs.every((mr, i) => mr === ticket.mergeRequests[i])) return ticket;
      changed = true;
      return { ...ticket, mergeRequests: mrs };
    });
    if (!changed) return;
    T.list.set(next);
    WB.state.tickets = next;
    WB.emit('tickets-loaded');
  };

  // Never fails: a failed reload is the list's stale note (or, with nothing loaded yet, its error panel).
  WB.reloadTickets = () => (newPage ? T.askMine('refresh').then(() => T.list.load()) : T.list.reload({ show: true })).then(() => undefined, () => undefined);
  WB.reloadProjects = () => T.projects.reload().then(() => undefined, (error) => WB.quiet(error, 'listing your clones'));

  WB.fill('palette.sources', {
    id: 'tickets', order: 30,
    items: () => (WB.state.tickets || []).map((ticket) => ({
      id: `ticket:${WB.ticketKey(ticket)}`, group: 'Tickets', icon: 'tickets', label: `#${ticket.iid} ${ticket.title}`,
      hint: T.paletteHint?.(ticket) || ticket.project.split('/').pop(), words: ticket.project, ticket,
      run: () => WB.openTicket(ticket.projectId, ticket.iid),
    })),
  });
  WB.fill('palette.actions', {
    id: 'reload-tickets', order: 10,
    items: () => [
      { id: 'reload-tickets', label: 'Reload tickets', hint: 'From GitLab', icon: 'refresh', run: () => WB.reloadTickets() },
      { id: 'switch-ticket-page', label: newPage ? 'Use the old ticket page' : 'Use the new ticket page', hint: 'Loads the page again', icon: 'tickets', run: switchPage },
    ],
  });

  // Each ticket's chat badge follows a chat starting, stopping, or starting or stopping waiting for you.
  let chatsSeen = '';
  WB.on('chats-loaded', (chats) => {
    const seen = JSON.stringify(chats.map((c) => [c.id, c.ticket, c.state, c.waiting]));
    if (seen === chatsSeen) return;
    chatsSeen = seen;
    T.chats.value = chats;
  });
  WB.on('review-states-loaded', (states) => { T.reviews.value = states; });

  // What stops an open MR merging, by GitLab's detailed_merge_status: [badge words, sentence, tone]. One table for the
  // list's cards, the Dashboard's rows and whatever shows the MR's health.
  T.MR_BLOCKERS = {
    conflict: ['Conflicts', (mr) => `Has merge conflicts with ${mr.targetBranch}`, 'bad'],
    need_rebase: ['Needs rebase', (mr) => `Must be rebased onto ${mr.targetBranch}`, 'bad'],
    requested_changes: ['Changes requested', () => 'A reviewer requested changes', 'bad'],
    ci_must_pass: ['Pipeline failed', () => 'The pipeline must pass', 'bad'],
    discussions_not_resolved: ['Open threads', () => 'Has unresolved threads', 'warn'],
    not_approved: ['Needs approval', () => 'Needs approval', 'warn'],
    draft_status: ['Draft', () => 'Still a draft', 'draft'],
    blocked_status: ['Blocked by MR', () => 'Waits on another MR merging', 'warn'],
    external_status_checks: ['Status checks', () => 'External status checks must pass', 'warn'],
    jira_association_missing: ['No Jira key', () => 'Needs a Jira issue key', 'warn'],
    locked_paths: ['Locked files', () => 'Touches locked files', 'warn'],
    locked_lfs_files: ['Locked files', () => 'Touches locked LFS files', 'warn'],
    commits_status: ['No commits yet', () => 'Has no commits yet', 'none'],
    merge_time: ['Merge time', () => 'Can\'t merge before its set time', 'warn'],
    security_policy_violations: ['Policy', () => 'Breaks a security policy', 'bad'],
    ci_still_running: ['Pipeline running', () => 'Waiting on the pipeline', 'busy'],
    checking: ['Checking…', () => 'GitLab is checking whether it can merge', 'none'],
    unchecked: ['Checking…', () => 'GitLab hasn\'t checked whether it can merge yet', 'none'],
    preparing: ['Checking…', () => 'GitLab is preparing it', 'none'],
    approvals_syncing: ['Checking…', () => 'GitLab is syncing its approvals', 'none'],
    mergeable: ['Ready', () => 'Ready to merge', 'open'],
  };

  // An open MR's merge state from the list's data: { status, short, sentence, tone, blocked }, or null when GitLab
  // didn't say (or the MR isn't open).
  T.mrBlock = (mr) => {
    if (mr?.state !== 'opened' || !mr.mergeStatus || mr.mergeStatus === 'not_open') return null;
    const [short, sentence, tone] = T.MR_BLOCKERS[mr.mergeStatus]
      || ['Blocked', () => `GitLab says: ${mr.mergeStatus.replace(/_/g, ' ')}`, 'warn'];
    return { status: mr.mergeStatus, short, sentence: sentence(mr), tone, blocked: tone === 'bad' || tone === 'warn' };
  };

  // What the badges say, shared by the list's components and the Dashboard's HTML.
  T.mrLook = (mr) => {
    const block = T.mrBlock(mr);
    if (block) return { className: block.tone, text: `!${mr.iid} ${block.short}`, title: `!${mr.iid}: ${block.sentence}` };
    const state = MR_STATES[mr.state] || { label: mr.state, className: 'none' };
    return { className: mr.draft ? 'draft' : state.className, text: `!${mr.iid} ${mr.draft ? 'Draft' : state.label}`, title: mr.title };
  };
  T.chatLook = (key, chats = T.chats.value) => {
    const mine = chats.filter((chat) => chat.ticket === key);
    if (mine.some((chat) => chat.waiting > 0)) return 'needs';
    return mine.some((chat) => chat.state === 'working' || chat.state === 'starting') ? 'working' : '';
  };
  T.AWAITING = "You've reviewed every file, it's all pushed and the MR is ready: waiting on your colleagues' review";
  T.reviewedTitle = (review) => `You've reviewed every file. Still to do: ${review.left.join(' and ')}`;

  // Where the ticket's branch is checked out: 'worktree', 'clone' or null.
  T.placeOf = (ticket, clones = T.projects.get().data || []) => {
    const clone = clones.find((p) => p.project === ticket.project);
    if (!clone) return null;
    const mr = ticket.mergeRequests.find((m) => m.state === 'opened');
    const isTicketBranch = (branch) => !!branch && (branch === mr?.sourceBranch || branch.startsWith(`${ticket.iid}-`));
    if (clone.worktrees.some((w) => isTicketBranch(w.branch))) return 'worktree';
    return isTicketBranch(clone.current) ? 'clone' : null;
  };
  T.PLACES = {
    worktree: ['worktree', 'Its branch is in its own worktree'],
    clone: ['branch', 'Its branch is checked out in your clone'],
  };

  WB.mrBadge = (mr) => {
    if (!mr) return '<span class="badge none">No MR</span>';
    const look = T.mrLook(mr);
    return `<span class="badge ${look.className}" title="${WB.esc(look.title || '')}">${WB.esc(look.text)}</span>`;
  };
  WB.chatBadge = (key) => ({
    needs: '<span class="badge needs-you">Needs you</span>',
    working: '<span class="badge working"><span class="spinner"></span>Working</span>',
  }[T.chatLook(key, WB.state.chats)] || '');
  WB.reviewBadge = (review) => {
    if (!review) return '';
    if (review.state === 'awaiting') return `<span class="badge awaiting" title="${WB.esc(T.AWAITING)}">✓ Awaiting review</span>`;
    return `<span class="badge approved" title="${WB.esc(T.reviewedTitle(review))}">✓ Reviewed · ${WB.esc(review.left[0])}</span>`;
  };
  WB.ticketPlaceIcon = (ticket) => {
    const [icon, title] = T.PLACES[T.placeOf(ticket)] || [];
    return icon ? `<span class="ticket-place" title="${title}">${WB.icon(icon)}</span>` : '';
  };

  // On the Dashboard's ticket lines: the same badges as the list, and the pipeline of the open MR when it isn't green.
  const PIPELINE_TAGS = { failed: ['bad', '✕ Pipeline'], running: ['busy', '● Pipeline'], pending: ['busy', '● Pipeline'] };
  WB.fill('dashboard.ticketRow', {
    id: 'tickets', order: 10,
    html(key, { stage }) {
      const ticket = WB.state.tickets?.find((t) => WB.ticketKey(t) === key);
      const open = ticket?.mergeRequests.find((m) => m.state === 'opened');
      const mr = open || ticket?.mergeRequests[0];
      // The badge already says so when the failed pipeline is what blocks the MR.
      const [tone, label] = (open?.mergeStatus !== 'ci_must_pass' && PIPELINE_TAGS[open?.pipeline]) || [];
      return (ticket ? WB.ticketPlaceIcon(ticket) : '') + WB.chatBadge(key)
        + (stage === 'review' ? WB.reviewBadge(WB.state.reviewStates[key]) : '')
        + (stage === 'awaiting' ? `<span class="ticket-done" title="Waiting on your colleagues' review">${WB.icon('check')}</span>` : '')
        + (label ? `<span class="ticket-pipeline ${tone}">${label}</span>` : '')
        + (mr ? WB.mrBadge(mr) : '');
    },
  });

  // A dialog whose insides change: `Part` is drawn into the body's <div data-part></div>, given { dialog, ...props },
  // and taken out when the dialog goes, however it's closed (then `closed()` runs, if given).
  T.dialog = (options, Part, props = {}, closed) => {
    const handle = WB.dialog(options);
    const stop = mount(handle.element.querySelector('[data-part]'), Part, { ...props, dialog: handle }, `the "${options.title}" dialog`);
    const backdrop = handle.element.parentElement;
    const watcher = new MutationObserver(() => {
      if (backdrop.isConnected) return;
      watcher.disconnect();
      stop();
      closed?.();
    });
    watcher.observe(document.body, { childList: true });
    return handle;
  };

  WB.on('settings-saved', (changes) => {
    WB.reloadProjects();
    if ('gitlabHost' in changes) WB.reloadTickets();
  });
  // A clone's branches or worktrees changed outside the ticket list (a worktree removed in Settings, say).
  WB.on('folders-changed', () => WB.reloadProjects());
  WB.on('tickets-changed', () => WB.reloadTickets());
  WB.on('workspace-loaded', (ws) => {
    const clone = T.projects.get().data?.find((p) => p.repo === ws.repo);
    const inWorktree = !!clone?.worktrees.some((w) => w.branch === ws.branch);
    if (ws.repo && (!clone || clone.current !== ws.currentBranch || inWorktree !== (ws.place === 'worktree'))) WB.reloadProjects();
  });

  WB.on('ready', () => {
    rememberTicket();
    route();
    if (!newPage) mount(listPane, T.TicketList, {}, 'the ticket list');
    mount(workspacePane, newPage ? T.Frame : T.Page, {}, 'the ticket page');
  });
})();

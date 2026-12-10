// The selected ticket's page: the ticket.top slot (a bar above the title, same shape as ticket.band), its header
// (ws-header.js), the ticket.band slot ({ id, order, component({ ticket, ws }) }:
// a band seen from every tab, ws undefined until the workspace answers), then its tabs: Ticket, then the ticket.tabs slot
// ({ id, label, order, paneClass?, opensFirst?(ws) }). Each gets a pane #ws-<id> and hears 'tab-shown' when it becomes
// the tab on screen; it shows a count with WB.emit('tab-count', { tab, count, urgent }) and asks for its tab with
// 'want-tab'. A ticket opens on the first tab whose opensFirst(ws) says so, else Ticket.
// The ticket's workspace (its branch, folder, MR, chats…) is the resource 'tickets workspace <key>', mirrored in
// WB.state.workspace and announced with 'workspace-loaded' on every answer; it's asked again every few seconds while
// a worktree is being set up, after each chat turn, and on coming back to the window after half a minute.

(() => {
  const { html, signal, useEffect, useLayoutEffect, useRef, useResource, Skeleton, ErrorPanel, Empty, Loaded, Html, Ago, Slot } = WB.ui;
  const T = WB.tickets;
  const SETUP_POLL_MS = 4000;
  const FOCUS_RELOAD_MS = 30000;
  const tab = signal(null);  // the tab asked for; null opens the ticket's first one when its workspace answers
  const counts = signal({});  // tab id -> { count, urgent }
  const heard = signal({ key: null, n: 0 });  // the selected ticket's latest answer, counted
  let wanted = null;  // a tab another view asked for, on a ticket not open yet: { key, tab }
  let lastLoadedAt = 0;

  const tabs = () => WB.slotItems('ticket.tabs');
  const openingTab = (ws) => tabs().find((t) => t.opensFirst?.(ws))?.id || 'ticket';
  const validTab = (name) => (name === 'ticket' || tabs().some((t) => t.id === name) ? name : 'ticket');

  T.workspace = (ticket) => {
    const key = WB.ticketKey(ticket);
    return T.answered(`tickets workspace ${key}`, {
      load: (abort) => WB.api(`/api/workspace?${WB.ticketQuery(ticket)}`, undefined, { signal: abort }),
      every: (ws) => (ws?.worktree?.setup?.state === 'running' ? SETUP_POLL_MS : 0),
      fresh: FOCUS_RELOAD_MS,
    }, (ws) => answered(key, ws));
  };

  // An answer for the ticket on screen (one for a ticket you've left is only kept for when you're back).
  function answered(key, ws) {
    if (key !== WB.state.selectedKey) return;
    lastLoadedAt = Date.now();
    WB.state.workspace = ws;
    if (heard.value.key !== key || !tab.value) tab.value = openingTab(ws);
    if (wanted?.key === key) {
      tab.value = wanted.tab;
      wanted = null;
    }
    heard.value = { key, n: heard.value.n + 1 };
  }

  // Never fails: a failed reload is the header's stale note.
  WB.reloadWorkspace = ({ show = false } = {}) => {
    const ticket = WB.selectedTicket();
    return ticket ? T.workspace(ticket).reload({ show }).then(() => undefined, () => undefined) : Promise.resolve();
  };
  WB.showWorkspaceTab = (name) => {
    if (name) tab.value = name;
  };
  T.resetTab = () => { tab.value = null; };
  T.heard = heard;

  function Page() {
    const state = useResource(T.list);
    const key = T.selectedKey.value;
    if (state.data === undefined) {
      return state.status === 'failed'
        ? html`<${ErrorPanel} error=${state.error} title="Couldn't load your tickets" retry=${() => WB.reloadTickets()} />`
        : html`<${Skeleton} kind="text" />`;
    }
    if (!state.data.length) return html`<${Empty} text="No open tickets assigned to you." />`;
    const ticket = state.data.find((t) => WB.ticketKey(t) === key);
    if (!ticket) return html`<${Skeleton} kind="text" />`;
    return html`<${TicketPage} key=${key} ticket=${ticket} />`;
  }
  T.Page = Page;

  // A ticket's page, made afresh for each ticket (so its tabs' panes start empty), drawn from what's known of its
  // workspace at once and asked again each time it's opened.
  function TicketPage({ ticket }) {
    const key = WB.ticketKey(ticket);
    const resource = T.workspace(ticket);
    const state = useResource(resource);
    const told = useRef({ tab: null, n: 0 });
    const tops = useRef({});
    useEffect(() => { resource.load().catch(() => undefined); }, [resource]);
    useTabScroll(told, tops);

    const answer = heard.value;
    const ready = answer.key === key;
    const current = ready ? validTab(tab.value) : null;
    // After the panes are drawn: 'tab-shown' only when the tab on screen changes, 'workspace-loaded' on each answer.
    useLayoutEffect(() => {
      if (!ready) return;
      if (told.current.tab !== current) {
        const was = told.current.tab;
        told.current.tab = current;
        WB.emit('tab-shown', current);
        restoreScroll(was, current, tops.current);
      }
      if (told.current.n !== answer.n) {
        told.current.n = answer.n;
        WB.emit('workspace-loaded', WB.state.workspace);
        WB.state.forceRefresh = false;
      }
    });

    const tabButton = (id, label, count) => html`<button key=${id} data-tab=${id} role="tab" class=${current === id ? 'on' : null}
      onClick=${() => { tab.value = id; }}>${label}${count}</button>`;
    return html`<${Slot} name="ticket.top" props=${{ ticket, ws: state.data }} />
      <${T.Header} ticket=${ticket} resource=${resource} state=${state} />
      <${Slot} name="ticket.band" props=${{ ticket, ws: state.data }} />
      <div class="ws-tabs" role="tablist">
        ${tabButton('ticket', 'Ticket', null)}
        ${tabs().map((t) => tabButton(t.id, t.label, html`<${Count} tab=${t.id} />`))}
      </div>
      <div id="ws-ticket" class="ws-pane ws-ticket" hidden=${current !== 'ticket'}>
        ${current === 'ticket' ? html`<${TicketTab} ticket=${ticket} />` : null}
      </div>
      ${tabs().map((t) => html`<div key=${t.id} id=${`ws-${t.id}`} class=${`ws-pane ${t.paneClass || ''}`} hidden=${current !== t.id}></div>`)}`;
  }

  // The tabs share the page's scrolling, so each keeps where you were in it; the page notes it as you scroll.
  function useTabScroll(told, tops) {
    useEffect(() => {
      const page = WB.$('workspace');
      const note = () => {
        if (told.current.tab) tops.current[told.current.tab] = page.scrollTop;
      };
      page.addEventListener('scroll', note, { passive: true });
      return () => page.removeEventListener('scroll', note);
    }, []);
  }

  // A ticket opens at its top; a tab comes back where you left it, and one you haven't been to starts at its own top
  // (the ticket's header staying as scrolled as it was).
  function restoreScroll(was, now, tops) {
    const page = WB.$('workspace');
    if (!was) {
      page.scrollTop = 0;
      return;
    }
    const tabsTop = page.querySelector('.ws-tabs')?.offsetTop || 0;
    page.scrollTop = tops[now] ?? Math.min(tops[was] ?? 0, tabsTop);
  }

  // A tab's count: how many files changed, how many threads wait on you (`urgent` makes it stand out).
  function Count({ tab: name }) {
    const { count, urgent } = counts.value[name] || {};
    return html`<span class=${`tab-count${urgent && count ? ' urgent' : ''}`} data-count=${name}>${count ? String(count) : ''}</span>`;
  }

  // The description is rendered by GitLab once per version of the ticket (a new version when it's edited), so its
  // images aren't fetched again on every reload.
  function TicketTab({ ticket }) {
    const description = WB.resource(`tickets description ${WB.ticketKey(ticket)} ${ticket.updatedAt}`, {
      load: (abort) => WB.api(`/api/ticket-description?${WB.ticketQuery(ticket)}`, undefined, { signal: abort }).then((r) => r.html || ''),
      fresh: Infinity,
    });
    return html`<${Loaded} resource=${description} skeleton="text" failed="Couldn't load the description">
      ${(text) => html`<${Description} html=${text} />
        <p class="muted small">Opened by ${ticket.author} · updated <${Ago} at=${ticket.updatedAt} />${ticket.milestone ? ` · milestone ${ticket.milestone}` : ''}</p>`}
    <//>`;
  }

  T.TicketText = TicketTab;

  // GitLab's images wait in data-src (so nothing loads before it's shown); links outside the page open in a new tab.
  function Description({ html: text }) {
    const box = useRef(null);
    useEffect(() => {
      box.current.querySelectorAll('img[data-src]').forEach((image) => { image.src = image.dataset.src; });
      box.current.querySelectorAll('a[href]').forEach((link) => {
        if (link.getAttribute('href').startsWith('#')) return;
        link.target = '_blank';
        link.rel = 'noopener';
      });
    }, [text]);
    return html`<div ref=${box}><${Html} class="markdown" html=${text || '<p class="muted">No description.</p>'} /></div>`;
  }

  // Another ticket opens on its own first tab, once its workspace answers.
  WB.on('ticket-selected', () => {
    WB.state.workspace = null;
    counts.value = {};
    heard.value = { key: null, n: heard.value.n };
  });
  WB.on('tab-count', ({ tab: name, count, urgent }) => {
    counts.value = { ...counts.value, [name]: { count, urgent } };
  });
  // Another view asked for a tab: switch now if that ticket is already open, otherwise once it loads.
  WB.on('want-tab', (asked) => {
    if (WB.state.workspace?.key === asked.key) tab.value = asked.tab;
    else wanted = asked;
  });
  WB.on('settings-saved', () => WB.reloadWorkspace());
  WB.on('folders-changed', () => WB.reloadWorkspace());
  WB.on('chat-turn-ended', () => WB.reloadWorkspace());
  // Coming back to the window checks the branch again, unless it was checked in the last half minute.
  window.addEventListener('focus', () => {
    if (WB.state.workspace && Date.now() - lastLoadedAt > FOCUS_RELOAD_MS) WB.reloadWorkspace();
  });
})();

// The views in the sidebar: Dashboard, Loose ends, Chat, Tickets, Board, Agents, Office and Workbench, chosen by the address's #hash.
// Tickets is always running (its chats keep streaming while you look elsewhere), just hidden. The other views are
// mounted only while open and emptied when you leave, so a heavy view (the office) holds no memory or timers then.

(() => {
  const TITLES = { dashboard: 'Dashboard', agents: 'Agents', tickets: '', board: 'Board', chat: 'Chat', office: 'Office', workbench: 'Workbench', loose: 'Loose ends' };
  const registered = {};
  let current = null;

  // A view registers { mount(element), unmount(element) }; mount builds it, unmount stops its timers and streams.
  WB.registerView = (name, view) => {
    registered[name] = view;
    if (current === name) registered[name].mount(pane(name));
  };

  const pane = (name) => document.querySelector(`[data-pane="${name}"]`);

  function viewFromHash() {
    const hash = location.hash.slice(1);
    if (hash.startsWith('t/') || hash === 'tickets') return 'tickets';
    if (hash.startsWith('agents/')) return 'agents';
    return TITLES[hash] !== undefined ? hash : 'tickets';
  }

  function show(name) {
    if (name === current) return;
    const previous = current;
    current = name;
    WB.state.view = name;
    document.body.dataset.view = name;
    WB.$('view-title').textContent = TITLES[name];
    document.querySelectorAll('.rail a').forEach((link) => link.classList.toggle('on', link.dataset.view === name));
    document.querySelectorAll('.view-pane').forEach((element) => { element.hidden = element.dataset.pane !== name; });

    if (previous && previous !== 'tickets' && registered[previous]) {
      registered[previous].unmount?.(pane(previous));
      pane(previous).innerHTML = '';
    }
    if (name !== 'tickets') registered[name]?.mount(pane(name));
    WB.emit('view-shown', name);
  }

  // Back and forward: every change of address is a step (views, tickets, the agent you picked). Each history entry is
  // numbered the first time it's seen, so the arrows know whether there's anywhere to go.
  const steps = { at: 0, top: 0 };

  function countStep() {
    if (Number.isInteger(history.state?.step)) {
      steps.at = history.state.step;
    } else {
      steps.at += 1;
      steps.top = steps.at;
      history.replaceState({ step: steps.at }, '');
    }
    WB.$('nav-back').disabled = steps.at <= 0;
    WB.$('nav-forward').disabled = steps.at >= steps.top;
  }

  // #tickets goes back to the ticket you were on.
  function onHashChange() {
    if (location.hash === '#tickets' && WB.state.lastTicketHash) {
      history.replaceState(history.state, '', WB.state.lastTicketHash);
    }
    countStep();
    if (location.hash.startsWith('#t/')) WB.state.lastTicketHash = location.hash;
    show(viewFromHash());
  }

  // Picking a ticket from another view (the dashboard, the agent map) opens Tickets on it, on a given tab if asked
  // ('ticket', 'changes' or 'review').
  WB.openTicket = (projectId, iid, tab) => {
    if (tab) WB.emit('want-tab', { key: `${projectId}-${iid}`, tab });
    location.hash = `#t/${projectId}/${iid}`;
  };

  window.addEventListener('hashchange', onHashChange);
  WB.on('ready', () => {
    if (!Number.isInteger(history.state?.step)) history.replaceState({ step: 0 }, '');
    steps.top = history.state.step;
    WB.$('nav-back').addEventListener('click', () => history.back());
    WB.$('nav-forward').addEventListener('click', () => history.forward());
    onHashChange();
  });
})();

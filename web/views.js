// The views in the sidebar, chosen by the address's #hash. Each comes from the rail slot ({ id, label, …, plus
// optional `hash`: other address prefixes it answers, like "t/"; `heading`: the bar's title when not its label;
// `home`: the view an empty or unknown address opens, else Workbench; `keepAlive`: always running, just hidden;
// `restore()`: where its bare #id goes back to; `wholeWindow`: it has a bar of its own, so core's is put away while it's
// shown, and what the bar holds for every view (the arrows, fills marked `always`) moves to the top of the sidebar; `roomFor(px)`: rail.js}). Other views are mounted only while open and emptied when you leave,
// so a heavy view (the office) holds no memory or timers then. Bar items marked data-for-view="<id>" show only with it.
// The bar slot: { id, order, render(element), end } adds to the bar, after the view's title (with `end`, at its right
// end instead; with `always`, it's in the sidebar where there's no bar); drawn once, at ready. Give what belongs to one view data-for-view="<id>".

(() => {
  const registered = {};
  let current = null;

  // A view registers { component } (drawn into its pane while shown, given { hash }), or the older
  // { mount(element), unmount(element) }: mount builds it, unmount stops its timers and streams.
  WB.registerView = (name, view) => {
    registered[name] = view.component ? componentView(name, view.component) : view;
    if (current === name && !entry(name)?.keepAlive) registered[name].mount(pane(name));
  };

  function componentView(name, component) {
    const View = () => WB.ui.h(component, { hash: WB.ui.useHash() });
    return {
      mount: (element) => WB.ui.mount(element, View, {}, `the ${name} view`),
      unmount: (element) => WB.ui.render(null, element),
    };
  }

  const entry = (name) => WB.rail.items().find((item) => item.id === name);

  // A view's pane: in the frame already (a kept-alive view's own layout), or made the first time it's shown.
  function pane(name) {
    let element = document.querySelector(`[data-pane="${CSS.escape(name)}"]`);
    if (!element) {
      element = document.createElement('section');
      element.className = 'view-pane';
      element.dataset.pane = name;
      element.hidden = true;
      document.querySelector('.app-body').append(element);
    }
    return element;
  }

  const homeView = () => WB.rail.items().find((item) => item.home)?.id || 'workbench';

  const viewFor = (hash) => WB.rail.items().find((item) => item.id === hash || (item.hash || []).some((prefix) => hash.startsWith(prefix)));

  const viewFromHash = () => viewFor(location.hash.slice(1))?.id || homeView();

  // Whether a view answers an address (one of a module that's off doesn't), so a link to it can be left out.
  WB.opensView = (hash) => Boolean(viewFor(hash.replace(/^#/, '')));

  // Core's bar, or its arrows and the fills for every view at the top of the sidebar.
  function placeBar(away) {
    document.body.classList.toggle('bar-away', away);
    const arrows = document.querySelector('.nav-arrows');
    if (away) WB.$('rail-top').append(arrows);
    else document.querySelector('.bar').prepend(arrows);
    for (const item of WB.slotItems('bar').filter((fill) => fill.always)) {
      const element = document.querySelector(`[data-fill="${CSS.escape(item.id)}"][data-bar-fill]`);
      if (element) (away ? WB.$('rail-top') : WB.$(item.end ? 'bar-end' : 'bar-fills')).append(element);
    }
  }

  function show(name) {
    if (name === current) return;
    const previous = current;
    current = name;
    WB.state.view = name;
    document.body.dataset.view = name;
    const item = entry(name);
    placeBar(!!item?.wholeWindow);
    WB.$('view-title').textContent = item?.heading ?? item?.label ?? '';
    document.querySelectorAll('.rail a').forEach((link) => link.classList.toggle('on', link.dataset.view === name));
    pane(name);
    document.querySelectorAll('.view-pane').forEach((element) => { element.hidden = element.dataset.pane !== name; });
    document.querySelectorAll('[data-for-view]').forEach((element) => { element.hidden = element.dataset.forView !== name; });

    if (previous && !entry(previous)?.keepAlive && registered[previous]) {
      registered[previous].unmount?.(pane(previous));
      pane(previous).replaceChildren();
    }
    if (!item?.keepAlive) registered[name]?.mount(pane(name));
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

  // A view's bare #id can go back to where you were in it (#tickets to the ticket you were on).
  function onHashChange() {
    const item = entry(location.hash.slice(1));
    const back = item?.restore && WB.callFill('rail', item, 'restore');
    if (back) history.replaceState(history.state, '', back);
    countStep();
    show(viewFromHash());
  }

  // Picking a ticket from another view (the dashboard, the agent map) opens it at its address (#t/<project>/<iid>,
  // answered by whichever view shows tickets), on a given tab if asked (its id: 'ticket' or one of the ticket.tabs fills).
  WB.openTicket = (projectId, iid, tab) => {
    if (tab) WB.emit('want-tab', { key: `${projectId}-${iid}`, tab });
    location.hash = `#t/${projectId}/${iid}`;
  };

  function drawBar() {
    for (const item of WB.slotItems('bar')) {
      const element = document.createElement('div');
      element.dataset.fill = item.id;
      element.dataset.barFill = '';
      WB.$(item.end ? 'bar-end' : 'bar-fills').append(element);
      WB.callFill('bar', item, 'render', element);
    }
  }

  window.addEventListener('hashchange', onHashChange);
  WB.on('ready', () => {
    if (!Number.isInteger(history.state?.step)) history.replaceState({ step: 0 }, '');
    steps.top = history.state.step;
    WB.$('nav-back').addEventListener('click', () => history.back());
    WB.$('nav-forward').addEventListener('click', () => history.forward());
    drawBar();
    onHashChange();
  });
})();

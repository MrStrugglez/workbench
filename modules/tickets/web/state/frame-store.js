// Which screen of the ticket is open, kept in the address (domain/ticket-address.js), so Back and Forward move between them.
// Screens and their tabs come from the ticket.panels slot, what's under them from ticket.centre (docs/modules.md).
//   WB.tickets.frame: at (the ticket and tail of the address), panel (the open one, or null), behind(key) (the centre's own
//   tail, also while a screen covers it), open(id), close(), toggle(id), go(tail), show(name) (a panel, one of the old page's
//   tabs, or the centre), can(name) (whether show(name) has a place to go: a part that's off has none), centre(), panels(), lastKey (the ticket
//   before this one)

(() => {
  const { signal, computed, effect, untracked, hash } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  // The centre's tail when it has none of its own (it shows the ticket's text).
  const PLAIN = 'page';

  const panels = () => WB.slotItems('ticket.panels');
  const centre = () => WB.slotItems('ticket.centre')[0] || null;
  const panelOf = (tail) => panels().find((panel) => panel.id === tail) || null;
  const at = computed(() => T.address.read(hash.value));
  const panel = computed(() => panelOf(at.value?.tail));
  const tailOf = (key) => T.kept(key, 'tail');
  const behind = (key) => T.kept(key, 'behind', PLAIN);
  // The open ticket and the one before it, also across visits.
  const PREVIOUS = 'workbench.tickets.previous';
  const [openBefore, previousBefore] = (localStorage.getItem(PREVIOUS) || '').split(' ');
  const currentKey = signal(openBefore || null);
  const lastKey = signal(previousBefore || null);

  function remember(key, tail) {
    tailOf(key).value = tail;
    if (!panelOf(tail)) behind(key).value = tail;
  }

  // Moves within the open ticket; `replace` leaves no step for Back.
  function go(tail, { replace = false, key = at.peek()?.key } = {}) {
    if (!key) return;
    remember(key, tail);
    const address = T.address.write(key, tail);
    if (location.hash === address) return;
    if (!replace) {
      location.hash = address;
      return;
    }
    history.replaceState(history.state, '', address);
    hash.value = address.slice(1);
    WB.state.lastTicketHash = address;
  }

  const open = (id) => { if (panelOf(id)) go(id); };
  const close = () => {
    if (!panel.peek()) return false;
    go(behind(at.peek().key).peek());
    return true;
  };
  const toggle = (id) => (panel.peek()?.id === id ? close() : open(id));

  // A name from elsewhere on the page as a tail: a panel's id, or what the old page called it (`was`); the same for the centre.
  function tailFor(name) {
    const found = panels().find((each) => each.id === name || each.was?.includes(name));
    return found ? found.id : centre()?.was?.[name] || null;
  }
  function show(name, key = at.peek()?.key) {
    const tail = name && tailFor(name);
    if (!tail || !key) return;
    if (at.peek()?.key === key) go(tail, { key });
    else remember(key, tail);
  }

  // A ticket's bare address goes to where you left it; any other is where you are now. (Once every part has filled its slots.)
  WB.on('ready', () => effect(() => {
    const now = at.value;
    if (!now) return;
    untracked(() => {
      if (now.tail) remember(now.key, now.tail);
      else go(tailOf(now.key).peek() || PLAIN, { replace: true, key: now.key });
      if (currentKey.peek() === now.key) return;
      lastKey.value = currentKey.peek();
      currentKey.value = now.key;
      localStorage.setItem(PREVIOUS, `${now.key} ${lastKey.peek() || ''}`.trim());
    });
  }));

  T.frame = { at, panel, behind, open, close, toggle, go, show, can: (name) => Boolean(tailFor(name)), centre, panels, lastKey, PLAIN };
  WB.showWorkspaceTab = (name) => show(name);
  WB.on('want-tab', (asked) => show(asked.tab, asked.key));
})();

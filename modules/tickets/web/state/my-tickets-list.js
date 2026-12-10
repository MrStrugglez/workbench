// The dropdown of My tickets and the strip under its tab: what's open, typed and chosen. WB.tickets.drop:
//   open, page ('list' | 'hand' | 'how'), typed, chosen (a row's key, or '!new' | '!board'), unfolded: signals
//   shown()      the rows, in the order they had when the list was last arranged: new facts change a row in place, and rows change
//                places only when you open it, type, or press something yourself
//   show(), hide(), toggle(), type(text), arrange(), previous() (the row of the ticket before this one), strip, holdStrip(on)
//   go(key)      opens a ticket where you left it; arriving: the ticket the focus still has to follow

(() => {
  const { signal, computed, effect, untracked, batch } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const F = T.frame;
  const { matches, chosenFor, stuckBesides } = T.my;

  const open = signal(false);
  const page = signal('list');
  const typed = signal('');
  const chosen = signal(null);
  const unfolded = signal(false);
  const arranged = signal(null);
  const arriving = signal(null);
  const openKey = () => T.selectedKey.value;

  const listed = computed(() => T.rows().filter((row) => row.group));
  const previous = () => listed.value.find((row) => row.key === F.lastKey.value && row.key !== openKey()) || null;

  const shown = computed(() => {
    const now = new Map(listed.value.map((row) => [row.key, row]));
    return (arranged.value || []).map((row) => ({ ...(now.get(row.key) || row), group: row.group })).filter((row) => matches(row, typed.value));
  });

  function arrange() {
    arranged.value = T.mine.state.peek().data?.at ? listed.peek() : null;
  }

  function choose() {
    if (!typed.value) chosen.value = previous()?.key || null;
    else chosen.value = chosenFor(shown.value, typed.value, openKey()) || '!new';
  }

  // Opened before the first answer, the list is arranged when that comes.
  effect(() => {
    if (!open.value || arranged.value || !T.mine.state.value.data?.at) return;
    untracked(() => { arrange(); choose(); });
  });

  const STALE_MS = 30000;
  function show() {
    batch(() => {
      open.value = true;
      page.value = 'list';
      typed.value = '';
      unfolded.value = false;
      arrange();
      choose();
    });
    const { data } = T.mine.state.peek();
    const old = !data?.at || Date.now() - data.at > STALE_MS;
    T.askMine(...(old ? ['refresh', 'look'] : [])).catch((error) => WB.quiet(error, 'asking for your tickets again'));
  }
  const hide = () => { open.value = false; };

  function type(text) {
    batch(() => {
      typed.value = text.trimStart();
      arrange();
      choose();
    });
  }

  function go(key) {
    hide();
    held.value = null;
    if (key === openKey()) return;
    arriving.value = key;
    location.hash = T.address.write(key, '');
  }

  // The strip keeps naming the same ticket while the pointer or focus is on it, so a press opens what you read.
  const stuck = computed(() => {
    const found = stuckBesides(listed.value, openKey());
    return found.length ? { row: found[0], all: found } : null;
  });
  const held = signal(null);
  const strip = computed(() => held.value || stuck.value);
  const holdStrip = (on) => { held.value = on ? held.peek() || stuck.peek() : null; };

  T.drop = { open, page, typed, chosen, unfolded, arriving, shown: () => shown.value, ready: () => Boolean(arranged.value), show, hide, toggle: () => (open.peek() ? hide() : show()),
             type, arrange, choose, previous, strip, holdStrip, go };
})();

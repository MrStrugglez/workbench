// What's kept per ticket, so leaving one and coming back (also after a reload) changes nothing: the open screen and its
// scroll, the level, the line you were on, half-written text.
//   WB.tickets.kept(key, name, initial) → a signal; set its value and it's remembered (plain JSON values only)
//   WB.tickets.keptWords(key, name, initial)   the same for what you write: other windows show it too, and it's never dropped
// Each write changes only what changed here: another window may have written the rest.
// The tickets used last are remembered, KEPT of them, and every one with words of yours.

(() => {
  const { signal, effect } = WB.ui;
  const STORE = 'workbench.tickets.kept';
  const KEPT = 40;
  const WRITE_MS = 120;
  const signals = new Map();
  const stored = read(localStorage.getItem(STORE));
  const changed = new Map(); // id → write(stored), since the last write
  let writing = null;

  function read(json) {
    try {
      return JSON.parse(json) || {};
    } catch (error) {
      WB.quiet(error, "reading what's kept per ticket");
      return {};
    }
  }

  function writeSoon() {
    if (writing) return;
    writing = setTimeout(() => {
      writing = null;
      const now = read(localStorage.getItem(STORE));
      changed.forEach((write) => write(now));
      changed.clear();
      const used = Object.keys(now).sort((a, b) => now[b].at - now[a].at);
      used.slice(KEPT).filter((key) => !Object.keys(now[key].words || {}).length).forEach((key) => delete now[key]);
      localStorage.setItem(STORE, JSON.stringify(now));
    }, WRITE_MS);
  }

  const isNothing = (value, initial) => value === null || value === undefined || value === '' || JSON.stringify(value) === JSON.stringify(initial);

  function make(key, name, initial, isWords) {
    const id = `${key} ${name}`;
    if (signals.has(id)) return signals.get(id).value;
    const from = (all) => all[key]?.words?.[name] ?? all[key]?.values[name] ?? initial;
    const value = signal(from(stored));
    const entry = { value, from, isWords, json: JSON.stringify(value.peek()) };
    signals.set(id, entry);
    effect(() => {
      const now = value.value;
      const json = JSON.stringify(now);
      if (json === entry.json) return;
      entry.json = json;
      changed.set(id, (all) => {
        const ticket = all[key] = { words: {}, ...(all[key] || { values: {} }), at: Date.now() };
        delete ticket.values[name];
        delete ticket.words[name];
        if (!isNothing(now, initial)) ticket[isWords ? 'words' : 'values'][name] = now;
      });
      writeSoon();
    });
    return value;
  }

  // Another window wrote: its words are shown here, unless you're writing the same ones.
  WB.on('stored-elsewhere', (event) => {
    if (event.key !== STORE) return;
    const all = read(event.newValue);
    WB.ui.batch(() => signals.forEach((entry, id) => {
      if (!entry.isWords || changed.has(id)) return;
      const now = entry.from(all);
      const json = JSON.stringify(now);
      if (json === entry.json) return;
      entry.json = json;
      entry.value.value = now;
    }));
  });

  WB.tickets.kept = (key, name, initial = null) => make(key, name, initial, false);
  WB.tickets.keptWords = (key, name, initial = null) => make(key, name, initial, true);
})();

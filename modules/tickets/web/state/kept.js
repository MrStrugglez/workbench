// What's kept per ticket, so leaving one and coming back (also after a reload) changes nothing: the open screen and its
// scroll, the level, the line you were on, half-written text.
//   WB.tickets.kept(key, name, initial) → a signal; set its value and it's remembered (plain JSON values only)
// Each write changes only what changed here: another window may have written the rest.
// The tickets used last are remembered, KEPT of them.

(() => {
  const { signal, effect } = WB.ui;
  const STORE = 'workbench.tickets.kept';
  const KEPT = 40;
  const WRITE_MS = 120;
  const signals = new Map();
  const stored = readStored();
  const changed = new Map(); // id → write(stored), since the last write
  let writing = null;

  function readStored() {
    try {
      return JSON.parse(localStorage.getItem(STORE)) || {};
    } catch (error) {
      WB.quiet(error, "reading what's kept per ticket");
      return {};
    }
  }

  function writeSoon() {
    if (writing) return;
    writing = setTimeout(() => {
      writing = null;
      const now = readStored();
      changed.forEach((write) => write(now));
      changed.clear();
      Object.keys(now).sort((a, b) => now[b].at - now[a].at).slice(KEPT).forEach((key) => delete now[key]);
      localStorage.setItem(STORE, JSON.stringify(now));
    }, WRITE_MS);
  }

  WB.tickets.kept = (key, name, initial = null) => {
    const id = `${key} ${name}`;
    if (signals.has(id)) return signals.get(id);
    const value = signal(stored[key]?.values[name] ?? initial);
    signals.set(id, value);
    let first = true;
    effect(() => {
      const now = value.value;
      if (first) {
        first = false;
        return;
      }
      changed.set(id, (all) => {
        const ticket = all[key] = all[key] || { at: 0, values: {} };
        ticket.at = Date.now();
        if (now === null || now === undefined || now === '') delete ticket.values[name];
        else ticket.values[name] = now;
      });
      writeSoon();
    });
    return value;
  };
})();

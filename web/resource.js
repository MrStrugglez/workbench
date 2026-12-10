// WB.resource: a piece of the server's data the page holds (docs/state.md). One per key, shared by everyone who asks
// for that key; it asks once at a time, drops answers overtaken by a newer one or by a write, keeps the last 200 after
// nobody watches them, changes only when the data does, and keeps itself fresh while watched and the window is shown,
// backing off after failures without ever stopping.
//
//   const r = WB.resource('pipelines one 42 7', { url, load(signal), every: ms | (data) => ms, fresh: ms })
//   r.state.value   { status: 'idle' | 'waiting' | 'ready' | 'failed', data, error, at, refreshing, stale }
//   r.load()        ask, sharing one already out; r.reload({ show }) asks afresh (show: the refreshing line)
//   r.watch(fn)     fn(state) now and on each change, keeping it fresh; answers stop.  WB.ui.useResource(r) in components
//   r.set(data), r.change(fn) → undo(), r.forget()

(() => {
  const { signal, effect, untracked, useEffect } = WB.ui;
  const KEEP = 200;
  const FRESH_MS = 10000;
  const MOST_BACKOFF_MS = 300000;
  const all = new Map();
  const IDLE = { status: 'idle', data: undefined, error: null, at: 0, refreshing: false, stale: false };

  function make(key, options) {
    const state = signal(IDLE);
    let asked = 0;
    let out = null;
    let watchers = 0;
    let timer = null;
    let failures = 0;
    let shown = '';
    let checkedAt = 0;

    // Its own reads use peek(), so a load started inside someone's effect doesn't make that effect depend on it.
    const update = (change) => { state.value = { ...state.peek(), ...change }; };
    const url = () => (typeof options.url === 'function' ? options.url() : options.url);
    const fetchIt = (abort) => (options.load ? options.load(abort) : WB.api(url(), undefined, { signal: abort }));

    function accept(data) {
      failures = 0;
      checkedAt = Date.now();
      WB.connection?.heard(key, null);
      const json = JSON.stringify(data) ?? '';
      const current = state.peek();
      if (current.status === 'ready' && json === shown) {
        if (current.refreshing || current.stale) update({ refreshing: false, stale: false, error: null });
        return;
      }
      shown = json;
      state.value = { status: 'ready', data, error: null, at: checkedAt, refreshing: false, stale: false };
    }

    function refuse(error) {
      if (error.kind === 'aborted') return update({ refreshing: false });
      failures += 1;
      WB.connection?.heard(key, error);
      if (state.peek().data !== undefined) update({ stale: true, error, refreshing: false, at: checkedAt });
      else update({ status: 'failed', error, refreshing: false });
    }

    function schedule() {
      clearTimeout(timer);
      if (!watchers || !options.every || document.hidden) return;
      const every = period();
      if (!every) return;
      timer = setTimeout(() => resource.load().catch(() => undefined), Math.min(every * 2 ** failures, Math.max(every, MOST_BACKOFF_MS)));
    }

    function ask(show) {
      const mine = ++asked;
      const abort = new AbortController();
      if (state.peek().data === undefined) update({ status: 'waiting', error: null });
      else if (show) update({ refreshing: true });
      out = { abort, done: Promise.resolve().then(() => fetchIt(abort.signal)).then(
        (data) => { if (mine === asked) accept(data); return data; },
        (error) => { if (mine === asked) refuse(error); throw error; },
      ).finally(() => {
        if (mine !== asked) return;
        out = null;
        schedule();
      }) };
      return out.done;
    }

    // A write (or forgetting) overtakes any ask already out: its answer may be from before the write.
    // (Not cancelled: the server may be part-way through, and a cancelled ask looks like a lost connection.)
    function overtake() {
      asked += 1;
      out = null;
    }

    const period = () => (typeof options.every === 'function' ? options.every(state.peek().data) : options.every);

    const resource = {
      key,
      state,
      get: () => state.value,
      load: () => (out ? out.done : ask(false)),
      reload: ({ show = false } = {}) => {
        overtake();
        return ask(show);
      },
      set(data) {
        overtake();
        accept(data);
        schedule();
      },
      change(edit) {
        const before = state.peek().data;
        resource.set(edit(before));
        return () => resource.set(before);
      },
      forget() {
        overtake();
        shown = '';
        state.value = IDLE;
        if (watchers) ask(false).catch(() => undefined);
      },
      retain() {
        watchers += 1;
        all.delete(key);
        all.set(key, resource);
        const { status, at } = state.peek();
        if (status === 'idle' || (!out && Date.now() - (checkedAt || at) > (options.fresh ?? FRESH_MS))) {
          resource.load().catch(() => undefined);
        } else {
          schedule();
        }
        return () => {
          watchers -= 1;
          if (!watchers) clearTimeout(timer);
          trim();
        };
      },
      watch(listener) {
        const release = resource.retain();
        const stop = effect(() => {
          const now = state.value;
          untracked(() => listener(now));
        });
        return () => {
          stop();
          release();
        };
      },
      watched: () => watchers > 0,
      wake() {
        if (watchers && !out) resource.load().catch(() => undefined);
      },
      rest: () => clearTimeout(timer),
      // Back in view: asks now if a poll fell due while away, else waits out the rest.
      resume() {
        if (!watchers || out || !options.every) return;
        if (Date.now() - checkedAt >= (period() || Infinity)) resource.load().catch(() => undefined);
        else schedule();
      },
    };
    return resource;
  }

  function trim() {
    for (const [key, resource] of all) {
      if (all.size <= KEEP) return;
      if (!resource.watched()) all.delete(key);
    }
  }

  WB.resource = (key, options = {}) => {
    let resource = all.get(key);
    if (!resource) {
      resource = make(key, options);
      all.set(key, resource);
      trim();
    }
    return resource;
  };

  // Every watched resource asks again: when the window comes back, or the connection does.
  WB.resource.wake = () => all.forEach((resource) => resource.wake());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) all.forEach((resource) => resource.rest());
    else all.forEach((resource) => resource.resume());
  });

  // In a component: its state, watched while the component is there.
  WB.ui.useResource = (resource) => {
    useEffect(() => resource?.retain(), [resource]);
    return resource ? resource.state.value : IDLE;
  };
})();

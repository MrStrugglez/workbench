// The app's log in the side panel, over the chat (docs/ticket-revamp/specs/run.md, "The log", rules 51 to 57): which run, Hot reload, Hot
// restart and Stop as on the screen; Filter with "12 of 340", Android lines, the errors one after the other, Clear (⌘K), Copy, View; the
// entries drawn by core's log view, with 🔍 on errors. Stop leaves it open. It follows this ticket's newest run, unless you've scrolled up in
// a failed one.
//   R.openLog(run), R.logOpen() → whether it's open

(() => {
  const { html, signal, effect, useEffect, useLayoutEffect, useMemo, useRef, useState, useResource, Icon, Ago, Since } = WB.ui;
  const R = WB.tickets.runApp;
  const W = WB.runWords;
  const D = WB.devices;
  const NEAR_END_PX = 40;
  const ESCAPE = /\x1b\[[0-9;]*m/g;
  const kept = (name, initial) => {
    const store = `workbench.run.log.${name}`;
    const value = signal(JSON.parse(localStorage.getItem(store) ?? JSON.stringify(initial)));
    effect(() => localStorage.setItem(store, JSON.stringify(value.value)));
    return value;
  };
  const android = kept('android', false);
  const wrap = kept('wrap', true);
  const apart = kept('apart', 'line');
  const APART = [['line', 'A line between entries'], ['space', 'Some space between entries'], ['tight', 'Tight']];
  const fail = (error) => WB.toast(WB.esc(error.message), 'error');
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // Which run: the one it was opened for, then this ticket's newest.
  function useShown(first) {
    const runs = useResource(R.runs).data?.runs || [];
    const [id, setId] = useState(first.id);
    const shown = runs.find((run) => run.id === id) || first;
    const newest = runs.find((run) => run.kind === 'app' && run.ticket === first.ticket);
    return { run: shown, newest, follow: setId };
  }

  function Head({ run }) {
    const settled = D.useSettled(`${run.id} ${run.state}`);
    const live = W.live(run);
    return html`<div class="rn-log-run">
      <div><b>${run.config}</b>${W.isApi(run) ? null : html` on <b>${run.deviceName}</b>`}
        <div class="muted rn-log-when">${run.by === 'claude' ? 'started by Claude, ' : ''}${live ? html`<${Since} at=${run.started} />` : html`<${Ago} at=${run.started} />${run.ended ? `, took ${WB.duration(run.ended - run.started)}` : ''}`}</div></div>
      <span class="spacer"></span>
      ${W.canReload(run) ? html`<button type="button" class="button small" title="Hot reload (R)" onClick=${settled(() => R.send(run, 'reload').catch(fail))}><${Icon} name="bolt" />Hot reload</button>
        <button type="button" class="button small" title="Hot restart (⇧R)" onClick=${settled(() => R.send(run, 'restart').catch(fail))}><${Icon} name="refresh" />Hot restart</button>` : null}
      ${live ? html`<button type="button" class="button small rn-stop" onClick=${settled(() => R.stop(run).catch(fail))}><span class="rn-square"></span>Stop</button>` : null}</div>`;
  }

  function LogPanel({ first }) {
    const { run, newest, follow } = useShown(first);
    const resource = R.log(run.id);
    const state = useResource(resource);
    const text = state.data?.text;
    const cleared = state.data?.clearedAt;
    const blocks = useMemo(() => (text ? WB.logRead(text) : []), [text]);
    const [words, setWords] = useState('');
    const view = useMemo(() => W.entries(blocks, { words, android: android.value }), [blocks, words, android.value]);
    const box = useRef(null);
    const following = useRef(true);
    const errorAt = useRef(-1);
    const [behind, setBehind] = useState(false);

    // A new run of this ticket: the panel changes to it, unless you're reading back in one that failed.
    useEffect(() => {
      if (newest && newest.id !== run.id && newest.started > run.started && !(run.state === 'failed' && !following.current)) {
        following.current = true;
        follow(newest.id);
      }
    }, [newest?.id]);
    useEffect(() => { resource.load().catch((error) => WB.quiet(error, 'the run log')); }, [run.state, run.step]);

    const clear = () => { following.current = true; errorAt.current = -1; R.clear(run).catch(fail); };
    useEffect(() => {
      const press = (event) => {
        if (event.key !== 'k' || !event.metaKey || event.shiftKey || event.altKey || !box.current?.isConnected) return;
        event.preventDefault();
        clear();
      };
      document.addEventListener('keydown', press);
      return () => document.removeEventListener('keydown', press);
    }, [run.id]);

    // Reading back, the entry at the top stays put while lines fall off the top of the log's window and come in below.
    const anchor = useRef(null);
    const topEntry = (element) => {
      const top = element.getBoundingClientRect().top;
      const entry = [...element.querySelectorAll('.arl-entry')].find((each) => each.getBoundingClientRect().bottom > top);
      return entry ? { entry, offset: entry.getBoundingClientRect().top - top } : null;
    };
    useLayoutEffect(() => {
      const element = box.current;
      if (!element) return;
      if (following.current) element.scrollTop = element.scrollHeight;
      else {
        if (anchor.current?.entry.isConnected) element.scrollTop += anchor.current.entry.getBoundingClientRect().top - element.getBoundingClientRect().top - anchor.current.offset;
        setBehind(true);
      }
    }, [view.shown]);
    const scrolled = () => {
      const element = box.current;
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END_PX;
      anchor.current = following.current ? null : topEntry(element);
      if (following.current) setBehind(false);
    };
    const toEnd = () => { following.current = true; setBehind(false); box.current.scrollTop = box.current.scrollHeight; };
    const nextError = (event) => {
      const found = [...box.current.querySelectorAll('.arl-error')];
      if (!found.length) return;
      errorAt.current = (errorAt.current + (event.shiftKey ? -1 : 1) + found.length) % found.length;
      found.forEach((element) => element.classList.remove('arl-here'));
      found[errorAt.current].classList.add('arl-here');
      following.current = false;
      found[errorAt.current].scrollIntoView({ block: 'center', behavior: 'smooth' });
    };

    const shownText = () => view.shown.map(({ block }) => block.text).join('\n');
    const copyMenu = (event) => WB.menu(event.currentTarget, [
      { label: 'Copy what the log shows', run: () => WB.logCopy(shownText(), 'what the log shows') },
      { label: 'Copy the whole log', hint: 'as it was printed', run: async () => WB.logCopy((await R.whole(run)).replace(ESCAPE, ''), 'the whole log') },
      ...(blocks.some((block) => block.error) ? [{ label: 'Copy the errors', run: () => WB.logCopy(blocks.filter((b) => b.error).map((b) => b.text).join('\n\n'), 'the errors') }] : []),
    ]);
    const tick = (on) => (on ? 'check' : undefined);
    const viewMenu = (event) => WB.menu(event.currentTarget, [
      ...APART.map(([id, label]) => ({ label, icon: tick(apart.value === id), run: () => { apart.value = id; } })),
      '-',
      { label: 'Wrap long lines', hint: 'off: scroll sideways', icon: tick(wrap.value), run: () => { wrap.value = !wrap.value; } },
    ]);
    const entryMenu = (event, block) => {
      if (String(window.getSelection())) return;
      event.preventDefault();
      const line = event.target.closest('.arl-line, .arl-row, .arl-frame, .arl-box-head')?.textContent.trim();
      const tokens = WB.logTokens(block.text).slice(0, 6);
      WB.menu(event.currentTarget, [
        { label: 'Copy this entry', run: () => WB.logCopy(block.text, 'the entry') },
        ...(line && line !== block.text ? [{ label: 'Copy this line', run: () => WB.logCopy(line, 'the line') }] : []),
        ...tokens.map((token) => ({ label: `Copy ${token.text.length > 60 ? `${token.text.slice(0, 57)}…` : token.text}`, hint: token.kind.toUpperCase(), run: () => WB.logCopy(token.text, 'it') })),
        ...tokens.filter((token) => token.kind === 'url').slice(0, 1).map((token) => ({ label: 'Open the URL', run: () => window.open(token.text, '_blank', 'noopener') })),
      ], { x: event.clientX, y: event.clientY });
    };
    const ask = (block) => R.hand(run, 'look', block.text);
    const onAndroid = run.device?.startsWith('serial:') || run.device?.startsWith('avd:');

    return html`<div class="rn-log">
      <div class="rn-log-top"><h2>Run log</h2><span class="spacer"></span><button type="button" class="button small" onClick=${() => WB.sidePanel.close()}>Close</button></div>
      <div class=${`rn-log-bar is-${run.state}`}></div>
      <${Head} run=${run} />
      <div class="rn-log-tools">
        <label class="rn-filter"><${Icon} name="search" /><input type="search" placeholder="Filter" aria-label="Filter the log" value=${words} onInput=${(event) => setWords(event.target.value)} /></label>
        ${view.filtered ? html`<span class="muted rn-of">${view.shown.length} of ${blocks.length}</span>` : null}
        ${onAndroid ? html`<button type="button" class=${`button small${android.value ? ' on' : ''}`} aria-pressed=${android.value ? 'true' : 'false'}
          title="Android's own debug and info lines (its warnings and errors always show)" onClick=${() => { android.value = !android.value; }}>Android lines <small>${view.quiet}</small></button>` : null}
        ${view.errors ? html`<button type="button" class="button small rn-errors" title="The next error (⇧: the one before)" onClick=${nextError}>${view.errors} error${view.errors === 1 ? '' : 's'}</button>` : null}
        <span class="spacer"></span>
        <button type="button" class="button small" title="Shows only what comes after now (⌘K)" disabled=${!text} onClick=${clear}>Clear</button>
        <button type="button" class="button small" aria-haspopup="menu" disabled=${!text && !cleared} onClick=${copyMenu}><${Icon} name="copy" />Copy<${Icon} name="chevron" /></button>
        <button type="button" class="button small" aria-haspopup="menu" onClick=${viewMenu}>View<${Icon} name="chevron" /></button></div>
      <div class="rn-log-wrap">
        <div class=${`ar-log rn-log-body ar-apart-${apart.value}${wrap.value ? '' : ' ar-nowrap'}`} ref=${box} tabindex="0" aria-label="Run log" onScroll=${scrolled} onClick=${WB.logTokenClick}>
          ${cleared ? html`<div class="ar-cleared">Cleared at ${clock(cleared)} · <button type="button" class="link-button small" onClick=${() => R.clear(run, true).catch(fail)}>Show earlier lines</button></div>` : null}
          ${view.shown.length ? html`<${WB.ui.LogEntries} entries=${view.shown} menu=${entryMenu} ask=${ask} />` : html`<p class="ar-log-note">${note(state, text, view.filtered, cleared)}</p>`}</div>
        ${behind ? html`<button type="button" class="button small ar-log-end" onClick=${toEnd}>Jump to the end</button>` : null}</div></div>`;
  }

  function note(state, text, filtered, cleared) {
    if (state.status === 'failed' && !text) return `Couldn't read the log: ${state.error.message}`;
    if (state.data && state.data.text === null) return 'This log is no longer kept.';
    if (text == null) return 'Reading the log…';
    if (!text) return cleared ? 'Waiting for what comes next…' : 'Nothing yet.';
    return filtered ? 'No entry has those words.' : 'Only Android lines so far: Android lines shows them.';
  }

  R.openLog = (run) => WB.sidePanel.open({ label: 'Run log', class: 'rn-log-panel', component: LogPanel, props: { first: run } });
  R.logOpen = () => WB.sidePanel.shown.peek()?.class === 'rn-log-panel';
})();

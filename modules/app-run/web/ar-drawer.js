// The run log in a drawer from the right, over whatever page you're on (like a pipeline job's log), for one folder:
// a tab per run of it (the app's starts and each task, yours and Claude's, newest first), then the run shown: what it
// is, its steps, how it ended, hot reload, hot restart and stop, and its log. A run that starts shows itself, so
// whatever was started last (by you or by Claude) is what you see. The log's bar filters it, shows Android's own
// chatter (hidden but for its warnings and errors), steps through the errors, clears it (⌘K) to watch what happens
// next, copies (what's shown, the whole log or its errors), and its View menu sets the logger's entries apart (a line
// between them, some space, or none) and wraps long lines or not; right-click an entry to copy it, a line or what it
// holds. The log (ar-log.js) follows the end as it grows unless you've scrolled up to read ("Jump to the end" brings
// you back); it's asked for every second and a half while its run is live, and once more when the run changes state.
// Escape or l closes it; r and Shift R reload and restart. A.logOpen is the folder it's open for (null: closed);
// A.LogToggle({ folder }) is the Log button, A.openLog(folder, run?) opens it.

(() => {
  const { html, signal, effect, useRef, useState, useEffect, useLayoutEffect, useMemo, useResource, useAction, Icon, Ago, Since, Empty } = WB.ui;
  const A = WB.appRun;
  const NEAR_END_PX = 40;
  const TABS = 8;
  const NOISE_KEY = 'workbench.app-run.device-lines';
  const WRAP_KEY = 'workbench.app-run.wrap';
  const APART_KEY = 'workbench.app-run.apart';
  const APART = [['line', 'Lines between entries', 'a rule between the logger\'s entries'], ['space', 'Space between entries', 'some room between them'],
    ['none', 'Tight', 'one under the other']];
  const QUIET = ['D', 'V', 'I'];
  const ESCAPE = /\x1b\[[0-9;?]*[A-Za-z]/g;

  const deviceLines = signal(localStorage.getItem(NOISE_KEY) === '1');
  effect(() => localStorage.setItem(NOISE_KEY, deviceLines.value ? '1' : '0'));
  const wrap = signal(localStorage.getItem(WRAP_KEY) !== '0');
  effect(() => localStorage.setItem(WRAP_KEY, wrap.value ? '1' : '0'));
  const apart = signal(localStorage.getItem(APART_KEY) || 'line');
  effect(() => localStorage.setItem(APART_KEY, apart.value));

  const logOpen = signal(null);
  const openLog = (folder, run) => {
    if (run) A.show(folder, run);
    logOpen.value = folder;
  };
  const closeLog = () => { logOpen.value = null; };

  let drawn = null;
  effect(() => {
    if (logOpen.value && !drawn) {
      const element = document.createElement('div');
      element.className = 'ar-drawer';
      document.body.append(element);
      drawn = { element, stop: WB.ui.mount(element, Drawer, {}, 'the run log') };
    } else if (!logOpen.value && drawn) {
      drawn.stop();
      drawn.element.remove();
      drawn = null;
    }
  });

  function LogToggle({ folder }) {
    const open = logOpen.value === folder;
    return html`<button type="button" class="button small ar-log-toggle" data-key="l" aria-expanded=${open ? 'true' : 'false'}
      title=${open ? 'Close the log (l)' : 'Open the log (l)'} onClick=${() => (open ? closeLog() : openLog(folder))}>Log</button>`;
  }

  function Drawer() {
    const folder = logOpen.value;
    const runs = A.runsIn(useResource(A.run).data, folder);
    const newest = runs[0]?.id;
    const seen = useRef(newest);
    // A new run (yours or Claude's) takes the drawer.
    useEffect(() => {
      if (newest && newest !== seen.current) A.show(folder, newest);
      seen.current = newest;
    }, [newest]);
    useEffect(() => {
      const onKey = (event) => {
        if (event.key === 'Escape' && !document.querySelector('.backdrop, .menu')) closeLog();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, []);
    const run = runs.find((r) => r.id === A.shown.value[folder]) || runs[0];
    return html`<div class="ar-scrim" onClick=${closeLog}></div>
      <aside class=${`ar-panel ar-${run ? tone(run) : 'idle'}`} role="dialog" aria-label="Run log" onKeyDown=${keys}>
        <header class="ar-panel-head">
          <div class="ar-runs" role="tablist">
            ${runs.slice(0, TABS).map((r) => html`<${RunTab} key=${r.id} run=${r} on=${r.id === run?.id} folder=${folder} />`)}
          </div>
          <button type="button" class="icon-button" data-key="l" title="Close (Esc)" aria-label="Close the log" onClick=${closeLog}><${Icon} name="x" /></button>
        </header>
        ${run ? html`<${Facts} run=${run} /><${Log} key=${run.id} run=${run} />`
          : html`<${Empty} text="Nothing has run here yet. Run the app, or a task from the Run tab." />`}
      </aside>`;
  }

  // r and Shift R as everywhere, and l closes.
  function keys(event) {
    if (event.key === 'l' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.target.closest('input, textarea')) {
      event.preventDefault();
      closeLog();
      return;
    }
    A.keys(event);
  }

  const tone = (run) => (A.isLive(run) ? (run.state === 'starting' ? 'starting' : 'running') : run.state === 'failed' ? 'failed' : 'idle');
  const titleOf = (run) => (run.kind === 'task' ? A.taskName(run.label) : run.config);

  function RunTab({ run, on, folder }) {
    const mark = A.isLive(run) ? html`<span class=${run.state === 'running' && run.kind === 'app' ? 'ar-live-dot' : 'spinner'}></span>`
      : html`<span class=${`ar-rt-mark is-${run.state}`}>${{ done: '✓', failed: '✕', stopped: '■' }[run.state] || ''}</span>`;
    return html`<button type="button" role="tab" aria-selected=${on ? 'true' : 'false'} class=${`ar-rt${on ? ' on' : ''}`}
      title=${`${run.kind === 'task' ? `Task ${run.label}` : `The app: ${run.config} on ${run.deviceName}`}${run.by === 'claude' ? ', started by Claude' : ''}`}
      onClick=${() => A.show(folder, run.id)}>
      ${mark}<span class="ar-rt-kind">${run.kind === 'task' ? 'Task' : 'App'}</span><span class="ar-rt-name">${titleOf(run)}</span>
      ${run.by === 'claude' ? html`<${Icon} name="sparkle" />` : null}
    </button>`;
  }

  // What the run is, who started it and when, its steps, and how it ended (Stop while it's live).
  function Facts({ run }) {
    const stop = useAction(() => A.stop(run.id));
    const where = run.kind === 'task' ? html`<b>${run.label}</b>` : html`<b>${run.config}</b> on <b>${run.deviceName}</b>`;
    return html`<div class="ar-facts">
      <div class="ar-facts-line">
        <span>${where}</span>
        <span class="muted">${run.by === 'claude' ? 'started by Claude ' : ''}<${Ago} at=${run.started} />${A.isLive(run)
          ? html` · <${Since} at=${run.started} />` : run.ended ? ` · took ${WB.duration(run.ended - run.started)}` : ''}</span>
        <span class="spacer"></span>
        ${run.kind === 'app' && A.isLive(run) && run.id === A.run.state.peek().data?.app?.id ? html`<${A.RunButtons} now=${run} />`
          : A.isLive(run) ? html`<button type="button" class="button small ar-stop" disabled=${stop.busy}
          onClick=${() => stop.run()}><${Icon} name="stop" />Stop</button>` : null}
      </div>
      <${Steps} run=${run} />
      ${run.state === 'failed' && run.error ? html`<div class="ar-facts-error" role="alert">${run.error}</div>` : null}
    </div>`;
  }

  // The steps: the app's five, or the tasks a task goes through; done, now, failed or still to come.
  function Steps({ run }) {
    const names = run.kind === 'task' ? run.steps || [run.label] : A.STEPS.map(stepName(run));
    const at = run.kind === 'task' ? names.indexOf(run.step || '') : A.stepIndex(run.step);
    const failedAt = run.kind === 'task' ? names.indexOf(run.failedStep || '') : A.stepIndex(run.failedStep);
    const state = (i) => {
      if (run.state === 'failed') return i < failedAt ? 'done' : i === failedAt ? 'failed' : 'todo';
      if (['running', 'starting'].includes(run.state) && at >= 0) return i < at ? 'done' : i === at ? 'now' : 'todo';
      if (run.state === 'done' || (run.kind === 'app' && run.state === 'running')) return 'done';
      return run.kind === 'app' && run.ready ? 'done' : 'todo';
    };
    const ends = run.kind === 'app' ? html`<li class=${`ar-step is-${run.state === 'running' ? 'live' : run.ready ? 'done' : 'todo'}`}>
      <span class="ar-step-dot"></span>Running</li>` : null;
    if (names.length < 2 && run.kind === 'task') return null;
    return html`<ol class="ar-steps">
      ${names.map((name, i) => html`<li key=${i} class=${`ar-step is-${state(i)}`}><span class="ar-step-dot"></span>${run.kind === 'task' ? A.taskName(name) : name}</li>`)}
      ${ends}
    </ol>`;
  }

  // The device step's words: what this run did (a phone is found, an emulator started).
  const stepName = (run) => (step) => {
    if (!step.includes('|')) return step === 'Getting ready' ? 'Ready' : step.replace('Building the app', 'Build').replace('Starting the app', 'Launch');
    const own = step.split('|').find((s) => s === run.step || s === run.failedStep);
    return (own || 'Reaching the device').replace('Starting the ', 'Boot ').replace('Finding the ', 'Find ');
  };

  function Log({ run }) {
    const resource = A.log(run.id);
    const state = useResource(resource);
    const text = state.data?.text;
    const blocks = useMemo(() => (text ? A.parseLog(text) : []), [text]);
    const [term, setTerm] = useState('');
    const box = useRef(null);
    const following = useRef(true);
    const errorAt = useRef(-1);
    const [behind, setBehind] = useState(false);
    const noisy = deviceLines.value;
    const cleared = state.data?.clearedAt;

    useEffect(() => {
      resource.load().catch((error) => WB.quiet(error, 'the run log'));
    }, [run.state, run.step]);

    const clear = () => A.clearLog(run.id).catch((error) => WB.toast(`Couldn't clear the log: ${error.message}`, 'error'));
    const unclear = () => A.clearLog(run.id, true).catch((error) => WB.toast(`Couldn't show the earlier lines: ${error.message}`, 'error'));
    useEffect(() => {
      const onKey = (event) => {
        if (event.key !== 'k' || !event.metaKey || event.shiftKey || event.altKey || !box.current?.offsetParent) return;
        event.preventDefault();
        following.current = true;
        clear();
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, [run.id]);

    const wanted = term.trim().toLowerCase();
    const quiet = blocks.filter((block) => block.from === 'device' && QUIET.includes(block.level)).length;
    const visible = useMemo(() => blocks.map((block, index) => ({ block, index }))
      .filter(({ block }) => (noisy || block.from !== 'device' || !QUIET.includes(block.level))
        && (!wanted || block.text.toLowerCase().includes(wanted))), [blocks, noisy, wanted]);
    const errors = visible.filter(({ block }) => block.error).length;

    useLayoutEffect(() => {
      const element = box.current;
      if (!element) return;
      if (following.current) element.scrollTop = element.scrollHeight;
      else setBehind(true);
    }, [visible]);

    const scrolled = () => {
      const element = box.current;
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END_PX;
      if (following.current) setBehind(false);
    };
    const toEnd = () => {
      following.current = true;
      setBehind(false);
      box.current.scrollTop = box.current.scrollHeight;
    };
    // Each press goes to the next error (Shift: the one before), round to the first again.
    const nextError = (event) => {
      const found = [...box.current.querySelectorAll('.arl-error')];
      if (!found.length) return;
      errorAt.current = (errorAt.current + (event.shiftKey ? -1 : 1) + found.length) % found.length;
      const target = found[errorAt.current];
      found.forEach((element) => element.classList.remove('arl-here'));
      target.classList.add('arl-here');
      following.current = false;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    const shownText = () => visible.map(({ block }) => block.text).join('\n');
    const wholeText = async () => (await A.wholeLog(run.id)).replace(ESCAPE, '');
    const errorsText = () => blocks.filter((block) => block.error).map((block) => block.text).join('\n\n');
    const copyMenu = (event) => WB.menu(event.currentTarget, [
      { label: 'Copy what the log shows', run: () => A.copyText(shownText(), 'what the log shows') },
      { label: 'Copy the whole log', hint: 'as it was printed', run: async () => A.copyText(await wholeText(), 'the whole log') },
      ...(blocks.some((block) => block.error) ? [{ label: 'Copy the errors', run: () => A.copyText(errorsText(), 'the errors') }] : []),
    ]);
    // How entries sit apart, and wrapping; the one in use is ticked.
    const tick = (on) => (on ? 'check' : undefined);
    const viewMenu = (event) => WB.menu(event.currentTarget, [
      ...APART.map(([id, label, title]) => ({ label, hint: title, icon: tick(apart.value === id), run: () => { apart.value = id; } })),
      '-',
      { label: 'Wrap long lines', hint: 'off: scroll sideways', icon: tick(wrap.value), run: () => { wrap.value = !wrap.value; } },
    ]);
    // Right-click on an entry: the entry, the line under the pointer, each URL, GUID and file location in it, the log.
    const entryMenu = (event, block) => {
      if (String(window.getSelection())) return;
      event.preventDefault();
      const line = event.target.closest('.arl-line, .arl-row, .arl-frame, .arl-box-head')?.textContent.trim();
      const tokens = A.tokensOf(block.text).slice(0, 6);
      const short = (words) => (words.length > 60 ? `${words.slice(0, 57)}…` : words);
      WB.menu(event.currentTarget, [
        { label: 'Copy this entry', run: () => A.copyText(block.text, 'the entry') },
        ...(line && line !== block.text ? [{ label: 'Copy this line', run: () => A.copyText(line, 'the line') }] : []),
        ...(tokens.length ? ['-', ...tokens.map((token) => ({ label: `Copy ${short(token.text)}`, hint: token.kind.toUpperCase(),
          run: () => A.copyText(token.text, `the ${token.kind === 'file' ? 'file location' : token.kind.toUpperCase()}`) }))] : []),
        ...tokens.filter((token) => token.kind === 'url').slice(0, 1).map((token) => ({ label: 'Open the URL', run: () => window.open(token.text, '_blank', 'noopener') })),
        '-',
        { label: 'Copy what the log shows', run: () => A.copyText(shownText(), 'what the log shows') },
      ], { x: event.clientX, y: event.clientY });
    };

    return html`
      <div class="ar-logbar">
        <label class="ar-filter"><${Icon} name="search" /><input type="search" placeholder="Filter" aria-label="Filter the log"
          value=${term} onInput=${(event) => setTerm(event.target.value)} /></label>
        <button type="button" class=${`ar-logbtn${noisy ? ' on' : ''}`} aria-pressed=${noisy ? 'true' : 'false'}
          title="Android's own debug and info lines (its warnings and errors always show)"
          onClick=${() => { deviceLines.value = !noisy; }}>Android lines${quiet ? html` <small>${quiet}</small>` : null}</button>
        <button type="button" class="ar-logbtn ar-logbtn-err" hidden=${!errors} title="Go to the next error (Shift: the one before)"
          onClick=${nextError}>${errors} error${errors === 1 ? '' : 's'}</button>
        <span class="ar-loginfo">${wanted ? `${visible.length} of ${blocks.length}` : ''}</span>
        <div class="spacer"></div>
        <button type="button" class="ar-logbtn" title="Clear the log, to watch what happens next (⌘K)" disabled=${!text}
          onClick=${() => { following.current = true; errorAt.current = -1; clear(); }}>Clear</button>
        <button type="button" class="ar-logbtn" aria-haspopup="menu" disabled=${!text && !cleared} onClick=${copyMenu}><${Icon} name="copy" />Copy<${Icon} name="chevron" /></button>
        <button type="button" class="ar-logbtn" aria-haspopup="menu" title="How the log is laid out" onClick=${viewMenu}>View<${Icon} name="chevron" /></button>
      </div>
      <div class="ar-logwrap">
        <div class=${`ar-log ar-apart-${apart.value}${wrap.value ? '' : ' ar-nowrap'}`} ref=${box} tabindex="0" aria-label="Run log" onScroll=${scrolled} onClick=${A.onTokenClick}>
          ${cleared ? html`<div class="ar-cleared">Cleared at ${clock(cleared)} · <button type="button" class="link-button small" onClick=${unclear}>Show earlier lines</button></div>` : null}
          ${visible.length ? html`<${A.LogBlocks} blocks=${visible} menu=${entryMenu} run=${run.id} />` : html`<p class="ar-log-note">${note(state, text, wanted, cleared)}</p>`}
        </div>
        ${behind ? html`<button type="button" class="button small ar-log-end" onClick=${toEnd}>Jump to the end</button>` : null}
      </div>`;
  }

  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  function note(state, text, wanted, cleared) {
    if (state.status === 'failed' && !text) return html`<span class="ar-bad">Couldn't read the log: ${state.error.message}</span>`;
    if (text == null) return 'Reading the log…';
    if (!text) return cleared ? 'Waiting for what comes next…' : 'Nothing yet.';
    return wanted ? 'No line has those words.' : 'Only Android lines so far: Android lines shows them.';
  }

  Object.assign(A, { logOpen, openLog, LogToggle });
})();

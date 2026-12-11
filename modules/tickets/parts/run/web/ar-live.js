// The app while it starts or runs: the Run tab's head (ar-tab.js), the slim bar above the title (ar-band.js) and the
// log's drawer (RunButtons).
// Starting: the step it's on, five marks for how far it has got, the time since Run, and a word of comfort when a step
// is slow (an emulator's boot and a first Gradle build take minutes). Running: the device and configuration, how long
// the start took, hot reload, hot restart and stop, and flutter's last word on a reload. A run Claude started says so.

(() => {
  const { html, useAction, Icon, Ago, Since } = WB.ui;
  const A = WB.appRun;
  const SLOW_MS = 20000;
  const SLOW_WORDS = {
    'Starting the emulator': 'An emulator takes a minute or two to boot.',
    'Starting the simulator': 'A simulator takes a minute to boot.',
    'Finding the phone': 'Unlock the phone, and allow USB debugging if it asks.',
    'Building the app': 'A first build in a fresh worktree can take several minutes.',
  };

  // folder: its Log button at the end.
  function Live({ now, folder }) {
    return now.state === 'running' ? html`<${Running} now=${now} folder=${folder} />` : html`<${Starting} now=${now} folder=${folder} />`;
  }

  function Starting({ now, folder }) {
    const index = A.stepIndex(now.step);
    return html`<span class="ar-headline"><span class="spinner"></span>${now.step}…</span>
      <span class="ar-track" role="progressbar" aria-label="Starting the app" aria-valuemin="1" aria-valuemax=${A.STEPS.length}
        aria-valuenow=${index + 1} title=${`Step ${index + 1} of ${A.STEPS.length}`}>
        ${A.STEPS.map((step, i) => html`<span key=${step} class=${i < index ? 'is-done' : i === index ? 'is-now' : ''}></span>`)}
      </span>
      <span class="ar-clock" title="Since Run was pressed"><${Since} at=${now.started} /></span>
      <span class="ar-what">${now.config} on ${now.deviceName}</span>
      <${ByClaude} run=${now} />
      <${SlowWords} now=${now} />
      <span class="ar-end"><${StopButton} id=${now.id} />${folder ? html`<${A.LogToggle} folder=${folder} />` : null}</span>`;
  }

  // Reads the clock, so it alone redraws each second while a start is slow.
  function SlowWords({ now }) {
    const words = SLOW_WORDS[now.step];
    if (!words || WB.ui.now.value - (now.stepAt || now.started) < SLOW_MS) return null;
    return html`<span class="ar-what ar-slow">${words}</span>`;
  }

  function Running({ now, folder }) {
    const took = now.ready && now.started ? WB.duration(now.ready - now.started) : '';
    return html`<span class="ar-headline"><span class="ar-live-dot"></span>Running</span>
      <span>on <strong class="ar-device-name">${now.deviceName}</strong></span>
      <span class="ar-what">${now.config}${took ? html` · started in ${took}` : null}</span>
      <${ByClaude} run=${now} />
      <span class="ar-end">
        <${Note} now=${now} />
        <${RunButtons} now=${now} />
        ${folder ? html`<${A.LogToggle} folder=${folder} />` : null}
      </span>`;
  }

  function ByClaude({ run }) {
    return run?.by === 'claude' ? html`<span class="chip ar-by" title="Claude started this run from the ticket's chat">by Claude</span>` : null;
  }

  // Hot reload and hot restart while it runs, and Stop while it starts or runs.
  function RunButtons({ now }) {
    const send = useAction((what) => A.send(what, now.id));
    if (!A.isLive(now)) return null;
    if (now.state !== 'running') return html`<${StopButton} id=${now.id} />`;
    return html`${send.error ? html`<span class="error-text small">${send.error.message}</span>` : null}
        <span class="ar-group" role="group" aria-label="The running app">
          <button type="button" class="button small" data-key="r" title="Hot reload: keeps the app's state (r)" disabled=${send.busy}
            onClick=${() => send.run('reload')}><${Icon} name="bolt" />Hot reload</button>
          <button type="button" class="button small" data-key="R" title="Hot restart: starts the app afresh, without rebuilding (Shift R)"
            disabled=${send.busy} onClick=${() => send.run('restart')}><${Icon} name="refresh" />Hot restart</button>
        </span>
        <${StopButton} id=${now.id} />`;
  }

  // flutter's last word on a reload or restart ("Reloaded 3 of 912 libraries in 402ms."), and when.
  function Note({ now }) {
    if (!now.note) return null;
    const pending = now.note.endsWith('…');
    const tone = now.note.startsWith('Hot reload rejected') ? 'warn-text' : 'muted';
    return html`<span class=${`ar-note small ${tone}`} title=${now.note}>
      ${pending ? html`<span class="spinner"></span> ` : null}${now.note}${!pending && now.noteAt ? html` · <${Ago} at=${now.noteAt} />` : null}</span>`;
  }

  function StopButton({ id }) {
    const stop = useAction(() => A.stop(id));
    return html`<button type="button" class="button small ar-stop" title="Stop flutter run (the emulator stays up for next time)"
      aria-busy=${stop.busy ? 'true' : null} disabled=${stop.busy} onClick=${() => stop.run()}>
      ${stop.busy ? html`<span class="spinner"></span>Stopping…` : html`<${Icon} name="stop" />Stop`}</button>
      ${stop.error ? html`<span class="error-text small">${stop.error.message}</span>` : null}`;
  }

  Object.assign(A, { Live, RunButtons, ByClaude });
})();

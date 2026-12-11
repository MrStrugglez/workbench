// The run at the top of the Run screen (docs/ticket-revamp/specs/run.md, "The run"): running, starting with its steps, or didn't start, for
// Flutter and for .NET. A button that touches the device does nothing for a moment after it appears or moves (useSettled).
//   <R.Card run ticket configMenu /> — configMenu: the configuration button, drawn at the right of the title

(() => {
  const { html, useState, Icon, Since, Ago, Chips, Arm, ActButton } = WB.ui;
  const T = WB.tickets;
  const R = T.runApp;
  const W = WB.runWords;
  const D = WB.devices;

  const fail = (error) => WB.toast(WB.esc(error.message), 'error');
  const Key = ({ k }) => html`<kbd class="rn-key">${k}</kbd>`;

  // "Reloaded 3 of 912 libraries in 402 ms, 2 min ago", amber when rejected, red when it doesn't compile.
  function Note({ run }) {
    const said = run.noteNow;
    if (!said) return html`<p class="rn-line"> </p>`;
    return html`<p class=${`rn-line${said.tone ? ` is-${said.tone}` : ''}`} role="status">${said.tone === 'busy' ? html`<span class="spinner"></span>` : null}${said.words}${said.tone === 'busy' ? '…' : null}${said.at && said.tone !== 'busy' ? html`, <${Ago} at=${said.at} />` : null}</p>`;
  }

  // Once stopped, the focus goes to Run, as soon as the screen shows it again (a frame or two after the answer).
  const FOCUS_FRAMES = 120;
  function focusRun(frames = FOCUS_FRAMES) {
    const run = document.querySelector('.rn-screen [data-act=run]');
    if (run) run.focus();
    else if (frames) requestAnimationFrame(() => focusRun(frames - 1));
  }

  function Stop({ run }) {
    const settled = D.useSettled(`${run.id} ${run.state}`);
    return html`<${ActButton} class="button rn-stop" data-act="stop" title="Stops the app at once" task=${settled(async () => {
      await R.stop(run);
      focusRun();
    })}><span class="rn-square"></span>Stop<//>`;
  }

  const LogButton = ({ run }) => html`<button type="button" class="button" data-act="log" title="The app's log (L)" onClick=${() => R.openLog(run)}>
    <${Icon} name="menu" />Log<${Key} k="L" /></button>`;

  function Running({ run, configMenu }) {
    const settled = D.useSettled(`${run.id} ${run.state} ${run.mode}`);
    const reload = W.canReload(run);
    return html`<div class="rn-card is-running">
      <div class="rn-head"><span class="rn-dot"></span><h2 class="rn-title">${W.title(run)}</h2><span class="spacer"></span>
        ${configMenu}<span class="rn-time">${run.by === 'claude' ? 'started by Claude, ' : ''}<${Since} at=${run.ready || run.started} /></span></div>
      <div class="rn-buttons">
        ${reload ? html`<button type="button" class="button primary rn-go" data-act="reload" title="Hot reload (R)" onClick=${settled(() => R.send(run, 'reload').catch(fail))}>
          <${Icon} name="bolt" />Hot reload<${Key} k="R" /></button>
          <button type="button" class="button" data-act="restart" title="Hot restart (⇧R)" onClick=${settled(() => R.send(run, 'restart').catch(fail))}>
          <${Icon} name="refresh" />Hot restart<${Key} k="⇧R" /></button>` : null}
        ${W.canShoot(run) ? html`<button type="button" class="button" data-act="shot" title="Takes a screenshot and copies it (S)" onClick=${settled(() => D.shot({ id: run.device }))}>
          <${Icon} name="camera" />Screenshot<${Key} k="S" /></button>` : null}
        <${LogButton} run=${run} /><span class="spacer"></span><${Stop} run=${run} /></div>
      ${reload ? html`<${Note} run=${run} />` : null}</div>`;
  }

  function Starting({ run }) {
    const at = (run.chips || []).findIndex((chip) => chip.state === 'run');
    return html`<div class="rn-card is-starting">
      <div class="rn-head"><span class="spinner rn-spin"></span><h2 class="rn-title">${W.title(run)}</h2>
        ${run.chips?.length > 1 ? html`<${Chips} label="Steps" items=${run.chips} /><span class="rn-of">${at + 1} of ${run.chips.length}</span>` : null}
        <span class="rn-time"><${Since} at=${run.started} /></span><span class="spacer"></span>
        <${LogButton} run=${run} /><${Stop} run=${run} /></div>
      <p class="rn-line">${W.isApi(run) ? run.config : `${run.config} on ${run.deviceName}`}.${run.slow ? ` ${run.slow}` : ''}${run.by === 'claude' ? ' Started by Claude.' : ''}</p></div>`;
  }

  function Failed({ run }) {
    const [error, setError] = useState(null);
    const hand = () => R.hand(run, 'fix').catch((failure) => setError(failure.message));
    return html`<div class="rn-card is-failed">
      <div class="rn-head"><span class="rn-cross"><${Icon} name="x" /></span><h2 class="rn-title">${W.title(run)}</h2><span class="spacer"></span>
        <span class="rn-time">${W.sub(run)}, <${Ago} at=${run.ended || run.started} /></span></div>
      ${run.errorLines?.length ? html`<pre class="rn-error">${run.errorLines.join('\n')}</pre>` : null}
      <div class="rn-buttons">
        ${run.handed ? html`<span class="rn-handed">Claude has it. See the chat</span>`
          : html`<${Arm} job="fix" about="why the app didn't start" line="Sends what failed and the log's end to the ticket's chat; Claude finds the cause, fixes it and runs the app again" task=${hand} />`}
        <${LogButton} run=${run} /></div>
      ${error ? html`<p class="rn-line is-bad" role="alert">${error}</p>` : null}</div>`;
  }

  // .NET running: its address, Copy, Open; Build and restart.
  function ApiRunning({ run, ticket, configMenu }) {
    const copy = () => navigator.clipboard.writeText(run.address).then(() => WB.toast('Address copied.'), fail);
    const again = () => R.start(ticket, { config: run.config, replaces: [run.id] });
    return html`<div class="rn-card is-running is-api">
      <div class="rn-head"><span class="rn-dot"></span><h2 class="rn-title">${W.title(run)}</h2><span class="spacer"></span>
        ${configMenu}<span class="rn-time">${run.by === 'claude' ? 'started by Claude, ' : ''}<${Since} at=${run.ready || run.started} /></span></div>
      ${run.address ? html`<div class="rn-address"><code>${run.address}</code><span class="spacer"></span>
        <button type="button" class="button" data-act="copy-address" onClick=${copy}><${Icon} name="copy" />Copy</button>
        <a class="button primary rn-go" href=${run.openUrl || run.address} target="_blank" rel="noopener"><${Icon} name="external" />${run.openLabel || 'Open'}</a></div>` : null}
      <div class="rn-buttons"><${ActButton} class="button" data-act="rebuild" task=${again}><${Icon} name="refresh" />Build and restart<//>
        <${LogButton} run=${run} /><span class="spacer"></span><${Stop} run=${run} /></div></div>`;
  }

  function Card({ run, ticket, configMenu }) {
    if (run.state === 'starting') return html`<${Starting} run=${run} />`;
    if (run.state === 'failed') return html`<${Failed} run=${run} />`;
    if (run.state !== 'running') return null;
    return W.isApi(run) ? html`<${ApiRunning} run=${run} ticket=${ticket} configMenu=${configMenu} />` : html`<${Running} run=${run} configMenu=${configMenu} />`;
  }

  Object.assign(R, { Card });
})();

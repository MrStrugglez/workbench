// The Run tab's head while this folder's app isn't starting or running (ar-tab.js): one Run button and, beside it, the launch
// configuration and device it will use, as quiet dropdowns that read as a sentence ("Run  dev · debug  on  Pixel 7").
// The devices are whatever the app can be built for here (wb_devices.py), picked in ar-devices.js.
// Picking one is remembered per project, so most days it's one press. At the end: how the last run here ended, or
// that another ticket's app is running (Run here stops it). A failed run says why on a line of its own.

(() => {
  const { html, useAction, Icon, Ago } = WB.ui;
  const A = WB.appRun;

  function Picker({ ticket, opts, found, now }) {
    const list = found.data?.devices;
    const choice = A.choiceFor(ticket.project, opts, list);
    const mine = now?.folder === opts.folder;
    const elsewhere = A.isLive(now) && !mine;
    const failed = mine && now.state === 'failed';
    const device = list?.find((d) => d.id === choice.device);
    const go = useAction(() => A.start(ticket, opts.folder, choice, device.name));
    const title = !device ? (list ? 'No device to run on' : 'Looking for devices…')
      : `Run ${choice.config} on ${device.name}${BOOTS.includes(device.kind) && !device.running ? ' (boots it first)' : ''}`
        + (elsewhere ? `, stopping ${now.label || 'the other run'} first` : '');
    return html`
      <div class="ar-head">
        <button type="button" class="button small primary ar-run" title=${title} aria-busy=${go.busy ? 'true' : null}
          disabled=${go.busy || !device} onClick=${() => go.run()}>
          ${go.busy ? html`<span class="spinner"></span>` : html`<${Icon} name="play" />`}${go.busy ? 'Starting…' : failed ? 'Run again' : 'Run'}
        </button>
        <${Config} ticket=${ticket} opts=${opts} choice=${choice} />
        <${A.BeforeChip} ticket=${ticket} choice=${choice} />
        <${Device} ticket=${ticket} opts=${opts} found=${found} choice=${choice} />
        ${go.error ? html`<span class="error-text small">${go.error.message}</span>` : null}
        <span class="ar-end"><${Status} now=${now} mine=${mine} elsewhere=${elsewhere} /><${A.LogToggle} folder=${opts.folder} /></span>
      </div>
      ${failed ? html`<${Failure} now=${now} />` : null}`;
  }

  function Config({ ticket, opts, choice }) {
    const config = opts.configs.find((c) => c.name === choice.config);
    const borrowed = config?.fromClone.length ? html`<span class="chip ar-borrowed"
      title=${`${config.fromClone.join(', ')} isn't in this folder (it's gitignored), so it's read from your clone.`}>
      ${config.fromClone.length === 1 ? config.fromClone[0].split('/').pop() : `${config.fromClone.length} files`} from your clone</span>` : null;
    if (opts.configs.length === 1) {
      return html`<span class="ar-fixed" title="The launch configuration (.vscode/launch.json)">${config.name}<span class="ar-dim"> · ${config.mode}</span></span>${borrowed}`;
    }
    return html`<span class="ar-select ar-config"><select title="Launch configuration (.vscode/launch.json)" aria-label="Launch configuration"
        value=${choice.config} onChange=${(event) => A.pick(ticket.project, 'config', event.target.value)}>
        ${opts.configs.map((c) => html`<option key=${c.name} value=${c.name}>${c.name} · ${c.mode}</option>`)}
      </select></span>${borrowed}`;
  }

  function Device({ ticket, opts, found, choice }) {
    const again = useAction(() => A.devices(opts.folder).reload());
    const looking = again.busy || (!found.data && found.status !== 'failed');
    const look = html`<button type="button" class="icon-button ar-look" title="Look for devices again"
      aria-busy=${looking ? 'true' : null} disabled=${looking} onClick=${() => again.run()}>
      ${looking ? html`<span class="spinner"></span>` : html`<${Icon} name="refresh" />`}</button>`;
    if (found.status === 'failed' && !found.data) {
      return html`<span class="error-text small">Couldn't list the devices: ${found.error.message}</span>${look}`;
    }
    if (found.data && !found.data.devices.length) {
      return html`<span class="warn-text small">No device found for ${opts.platforms.join(', ') || 'this app'}. Plug a phone in, or make an
        emulator in Android Studio or a simulator in Xcode.</span>${look}`;
    }
    return html`<${A.DevicePicker} ticket=${ticket} opts=${opts} found=${found} choice=${choice} />`;
  }

  const BOOTS = ['emulator', 'simulator'];

  function Status({ now, mine, elsewhere }) {
    if (elsewhere) {
      return html`<span class="ar-elsewhere" title=${`${now.config} on ${now.deviceName}`}>
        <span class=${`state-dot ${now.state === 'running' ? 'ok' : 'busy'}`}></span>
        ${now.label || (now.by === 'claude' ? "Claude's run" : 'Another ticket')}${now.state === 'running' ? `'s app is running on ${now.deviceName}` : ' is starting its app'}.
        <span class="muted">Running here stops it.</span>
        <${StopOther} /></span>`;
    }
    if (!mine) return null;
    if (now.state === 'failed') return html`<span class="ar-status error-text">Failed <${Ago} at=${now.at} /></span>`;
    if (now.state === 'stopped') return html`<span class="ar-status muted">Last run stopped <${Ago} at=${now.at} /></span>`;
    return null;
  }

  function StopOther() {
    const stop = useAction(A.stop);
    return html`<button type="button" class="link-button small danger" disabled=${stop.busy} onClick=${() => stop.run()}>
      ${stop.busy ? 'Stopping…' : 'Stop it'}</button>`;
  }

  function Failure({ now }) {
    const where = now.failedStep ? `Failed while ${now.failedStep.charAt(0).toLowerCase()}${now.failedStep.slice(1)}.` : 'The run failed.';
    return html`<div class="ar-detail ar-failure" role="alert">
      <strong>${where}</strong> <span>${now.error || 'The log says why.'}</span>
    </div>`;
  }

  A.Picker = Picker;
})();

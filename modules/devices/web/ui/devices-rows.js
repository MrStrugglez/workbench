// A device's row, the same in the picker and the panel (docs/ticket-revamp/specs/devices.md): its picture with a dot (green on, amber asks),
// its name, kind and version, and at the right its word (picker) or its app and buttons (panel). WB.devices.Row, Glyph, About, useSettled.

(() => {
  const { html, useRef, Icon, Since } = WB.ui;
  const D = WB.devices;
  const G = WB.devicesGroups;
  const KINDS = { phone: 'Phone', emulator: 'Emulator', iPhone: 'iPhone', simulator: 'Simulator', Mac: '', browser: 'Browser' };
  const PICTURE = { tablet: 'device-tablet', desktop: 'device-mac', browser: 'device-browser' };

  // A press just after what was under the pointer changed was meant for what was there before: a button that touches a device does nothing
  // for a moment after it appears, moves or changes by itself. print: all that moves or changes it, its place in the list too.
  const SETTLE_MS = 650;
  function useSettled(print) {
    const since = useRef({ print, at: Date.now() });
    if (since.current.print !== print) since.current = { print, at: Date.now() };
    return (press) => (...args) => (Date.now() - since.current.at > SETTLE_MS ? press(...args) : undefined);
  }

  const Glyph = ({ device }) => html`<span class=${`dv-glyph${device.state === 'on' || device.state === 'starting' ? ' is-up' : ''}${device.state === 'asks' ? ' is-asks' : ''}`}>
    <${Icon} name=${PICTURE[device.form] || 'device-phone'} /></span>`;

  // "Phone, USB · Android 16"
  const about = (device) => [[KINDS[device.kind] ?? device.kind, device.connection].filter(Boolean).join(', '), device.version].filter(Boolean).join(' · ');

  const Word = ({ said }) => html`<span class=${`dv-word${said.tone ? ` is-${said.tone}` : ''}`}>${said.spin ? html`<span class="spinner"></span>` : null}${said.word}</span>`;

  // #353 Dev Debug, 2 h: the label goes where whoever has the device says (its href).
  function User({ user, close }) {
    const open = () => {
      close?.();
      if (user.href) location.hash = user.href;
    };
    return html`<span class="dv-user"><button type="button" class="dv-ticket" onClick=${open} title=${`Open ${user.label}'s Run screen`}>${user.label}</button>
      ${user.about}${user.since ? html`, <${Since} at=${user.since} />` : user.starting ? ', starting' : ''}</span>`;
  }

  function More({ device, picker, mine }) {
    if (device.id === 'flutter:macos') return html`<span class="dv-more-space"></span>`;
    return html`<button type="button" class="icon-button dv-more" aria-label=${`More for ${device.name}`} aria-haspopup="menu" title="More"
      onClick=${(event) => D.openMenu(event.currentTarget, device, { picker, mine })}><${Icon} name="more" /></button>`;
  }

  // The picker's row: a press chooses it, a double press runs on it (Run decides whether it may), ↩ runs. place: its section and position.
  function PickRow({ device, mine, chosen, small, place, onChoose, onRun }) {
    const said = G.wordOf(device, mine);
    const run = useSettled(`${place} ${device.state}`);
    return html`<div class=${`dv-row${chosen ? ' on' : ''}${small ? ' is-small' : ''}`} data-device=${device.id}>
      <button type="button" class="dv-main" aria-pressed=${chosen ? 'true' : 'false'} onClick=${() => onChoose(device)} onDblClick=${run(() => onRun(device, { double: true }))}>
        ${small ? null : html`<${Glyph} device=${device} />`}
        <span class="dv-name"><b>${device.name}</b>${small ? null : html`<span>${about(device)}</span>`}</span>
        <${Word} said=${said} /></button>
      <${More} device=${device} picker mine=${mine} /></div>`;
  }

  // The panel's row: the app on it, a camera, Stop app or Start.
  function PanelRow({ device, place, close }) {
    const stop = useSettled(`${place} ${device.user?.label} ${device.state}`);
    const start = useSettled(`${place} ${device.state}`);
    const shoot = useSettled(`${place} ${device.shot}`);
    const off = device.state === 'off' && ['emulator', 'simulator'].includes(device.kind) && !device.chore;
    return html`<div class="dv-row is-panel" data-device=${device.id}>
      <div class="dv-main"><${Glyph} device=${device} />
        <span class="dv-name"><b>${device.name}</b>${device.user ? html`<${User} user=${device.user} close=${close} />` : html`<span>${about(device)}</span>`}</span>
        ${device.shot && device.user ? html`<button type="button" class="icon-button dv-camera" title="Take a screenshot and copy it" aria-label=${`Screenshot of ${device.name}`}
          onClick=${shoot(() => D.shot(device))}><${Icon} name="camera" /></button>` : null}
        ${device.user && !device.chore ? html`<button type="button" class="button dv-stop" onClick=${stop(() => D.stopApp(device))}><${Icon} name="stop" />Stop app</button>`
          : off ? html`<button type="button" class="button dv-start" onClick=${start(() => D.chore(device, 'start'))}><${Icon} name="power" />Start</button>`
          : device.state !== 'on' || device.chore ? html`<${Word} said=${device} />` : null}</div>
      <${More} device=${device} mine=${null} /></div>`;
  }

  Object.assign(D, { PickRow, PanelRow, Glyph, Word, about, useSettled });
})();

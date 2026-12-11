// A device's ⋯ menu (docs/ticket-revamp/specs/devices.md, "The menu"), and the question before wiping or deleting one: its name in the title,
// what goes, and whose app stops. Focus is on Cancel; Esc cancels. WB.devices.openMenu(button, device, { picker }).

(() => {
  const D = WB.devices;
  const VIRTUAL = ['emulator', 'simulator'];

  function items(device, { picker }) {
    const on = device.state === 'on' || device.state === 'starting';
    const virtual = VIRTUAL.includes(device.kind);
    const app = device.user ? `stops ${device.user.label}'s app` : '';
    const list = [];
    const add = (label, icon, run, hint, danger) => list.push({ label, icon, run, hint, danger });
    if (device.shot) add('Screenshot', 'camera', () => D.shot(device));
    if (picker && device.user) add(`Stop ${device.user.label}'s app`, 'stop', () => D.stopApp(device));
    if (device.kind === 'phone' && device.state === 'asks' && device.platform === 'android') add('Ask the phone again', 'refresh', () => D.chore(device, 'reconnect'));
    if (device.kind === 'phone' && device.connection === 'USB' && device.state === 'on') {
      add('Use over Wi-Fi', 'wifi', () => (device.user ? WB.toast('Stop the app first.') : D.chore(device, 'wifi').then((done) => done && WB.toast(WB.esc(`${device.name} is on Wi-Fi. You can unplug it.`)))),
        device.user ? 'Stop the app first' : 'then unplug it');
    }
    if (device.kind === 'phone' && device.connection === 'Wi-Fi') {
      add('Stop using Wi-Fi', 'wifi', () => (device.user ? WB.toast('Stop the app first.') : D.chore(device, 'unwifi')), device.user ? 'Stop the app first' : '');
    }
    if (virtual && !on) add('Start', 'power', () => D.chore(device, 'start'), 'without the app');
    if (virtual && on) add('Shut down', 'power', () => D.chore(device, 'stop'), app);
    if (device.kind === 'emulator') add('Cold boot', 'snow', () => D.chore(device, 'cold'), app || (on ? 'restarts it' : ''));
    if (device.kind === 'simulator' && device.state === 'on') add('Restart', 'refresh', () => D.chore(device, 'restart'), app);
    if (device.id !== 'flutter:macos') {
      add(device.usual ? 'Remove from usual devices' : 'Add to usual devices', 'device-star', () => D.usual(device, !device.usual));
    }
    if (virtual) {
      list.push('-');
      add('Wipe data…', 'eraser', () => ask(device, 'wipe'), '', true);
      add('Delete…', 'trash', () => ask(device, 'delete'), '', true);
    }
    return list;
  }

  function ask(device, what) {
    const kind = device.kind.toLowerCase();
    const words = what === 'delete' ? `The ${kind} and everything on it go for good.` : 'Its apps, accounts and files go. It will be like new.';
    const app = device.user ? `<p class="dv-warn">${WB.esc(device.user.label)}'s app is running on it and stops.</p>` : '';
    const dialog = WB.dialog({
      title: `${what === 'delete' ? 'Delete' : 'Wipe'} ${device.name}?`,
      body: `<p>${WB.esc(words)}</p>${app}`,
      actions: [{ label: what === 'delete' ? 'Delete' : 'Wipe', danger: true, run: () => D.chore(device, what) }],
    });
    dialog.buttons[0]?.focus();
  }

  D.openMenu = (button, device, options = {}) => WB.menu(button, items(device, options));
})();

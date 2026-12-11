// The devices' data and presses, for the picker and the panel. On WB.devices:
//   list(platforms)        resource: { devices, looking, errors } (GET /api/devices), asked every 2 s while a list is on the page
//   used                   resource: { users: { device id: { label, about, since, starting, ticket } } }, for the number in the top bar
//   choices(platform)      resource: what a new emulator or simulator can be (models, versions, names taken, error)
//   chore(device, chore)   start, stop, cold, restart, wipe, delete, wifi, unwifi, reconnect; answers true when done, else says why
//   usual(device, on), shot(device), lookAgain(), create(form) → the new device's id
//   filter                 signal: the platform each place shows ('all', 'android', 'ios', 'mac'), kept on this Mac

(() => {
  const { signal, effect } = WB.ui;
  const D = (WB.devices = WB.devices || {});
  const LIST_MS = 2000;
  const USED_MS = 5000;
  const lists = new Set();

  D.list = (platforms) => {
    const key = (platforms || []).join(',');
    const resource = WB.resource(`devices list ${key}`, { url: `/api/devices${key ? `?platforms=${key}` : ''}`, every: LIST_MS, fresh: 1000 });
    lists.add(resource);
    return resource;
  };
  D.used = WB.resource('devices used', { url: '/api/devices/used', every: USED_MS, fresh: 2000 });
  D.choices = (platform) => WB.resource(`devices new ${platform}`, { url: `/api/devices/new?platform=${platform}`, fresh: 60000 });

  const again = () => {
    // Only a list on the page asks: with none open, the server looks at no device (rule 15).
    lists.forEach((resource) => resource.watched() && resource.reload().catch((error) => WB.quiet(error, 'looking at the devices again')));
    D.used.reload().catch((error) => WB.quiet(error, 'looking at the devices again'));
  };
  D.again = again;

  const fail = (error) => {
    WB.toast(WB.esc(error.message), 'error');
    return false;
  };

  D.chore = async (device, chore) => {
    try {
      await WB.api('/api/devices/chore', { device: device.id, chore });
      return true;
    } catch (error) {
      return fail(error);
    } finally {
      again();
    }
  };

  D.usual = async (device, on) => {
    try {
      await WB.api('/api/devices/usual', { device: device.id, on });
      again();
    } catch (error) {
      fail(error);
    }
  };

  D.stopApp = async (device) => {
    try {
      await WB.api('/api/devices/release', { device: device.id });
    } catch (error) {
      fail(error);
    } finally {
      again();
    }
  };

  D.lookAgain = () => WB.api('/api/devices/look', {}).then(again, fail);

  // A screenshot: kept with the ticket whose app is on the device, and copied.
  D.shot = async (device) => {
    try {
      const answer = await WB.api('/api/devices/shot', { device: device.id });
      if (answer.copied) WB.toast('Screenshot copied. Paste it anywhere.');
      else WB.toast(WB.esc(answer.kept ? 'Taken, but not copied. Press Copy.' : `Taken, but not copied: ${answer.why}`), 'error');
      WB.emit('device-shot', { device: device.id, kept: answer.kept });
      return answer;
    } catch (error) {
      return fail(error);
    }
  };

  D.create = async (form) => {
    const answer = await WB.api('/api/devices/create', form);
    again();
    return answer.id;
  };

  const FILTER = 'workbench.devices.filter';
  D.filter = signal(localStorage.getItem(FILTER) || 'all');
  effect(() => localStorage.setItem(FILTER, D.filter.value));

  // The old page kept starred devices in this browser: they become usual devices once, so nobody's stars are lost.
  const OLD_PINS = 'workbench.app-run.pins';
  const CARRIED = 'workbench.devices.carried';
  WB.on('ready', () => {
    if (localStorage.getItem(CARRIED)) return;
    let pins = [];
    try {
      pins = JSON.parse(localStorage.getItem(OLD_PINS) || '[]');
    } catch (error) {
      WB.quiet(error, 'reading the old starred devices');
    }
    WB.api('/api/devices/carry', { pins: Array.isArray(pins) ? pins : [] })
      .then(() => localStorage.setItem(CARRIED, '1'), (error) => WB.quiet(error, 'carrying the starred devices over'));
  });
})();

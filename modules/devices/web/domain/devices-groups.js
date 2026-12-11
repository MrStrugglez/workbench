// The device list cut into the groups each place shows (docs/ticket-revamp/specs/devices.md, rules 11 to 14): the server says what each
// device is and its word; this only sorts and finds. WB.devicesGroups:
//   picker(devices, { filter, version, chosen }) → { sections: [{ title, rows, columns? }], more: [{ platform, label }], versions: [] }
//   panel(devices, { filter }) → { sections, others }
//   found(devices, query) → { rows, more }           every word in the name, kind, version or platform; usual, then on, then newest
//   wordOf(device, mine) → { word, tone, spin }       "This ticket" in the picker for the ticket's own device

(() => {
  const SHOWN_FOUND = 9;
  const ON = ['on', 'asks', 'starting'];
  const PLATFORM_OF = { all: null, android: 'android', ios: 'ios', mac: 'macos' };
  const versionOf = (device) => (device.version || '').match(/[\d.]+/)?.[0]?.split('.').map(Number) || [0];
  const newer = (a, b) => {
    const [x, y] = [versionOf(a), versionOf(b)];
    for (let n = 0; n < Math.max(x.length, y.length); n += 1) if ((x[n] || 0) !== (y[n] || 0)) return (y[n] || 0) - (x[n] || 0);
    return 0;
  };
  const busy = (device) => ON.includes(device.state) || device.user || device.chore;
  const inFilter = (filter) => (device) => !PLATFORM_OF[filter] || device.platform === PLATFORM_OF[filter];
  const plural = (n, word) => `${n} more ${word}${n === 1 ? '' : 's'}`;

  function wordOf(device, mine) {
    if (device.chore || device.id !== mine) return { word: device.word, tone: device.tone, spin: device.spin };
    return { word: 'This ticket', tone: 'ok', spin: Boolean(device.user?.starting) };
  }

  // Your usual devices, then the others that are on, ask, are busy or are chosen (only one shown nowhere else: see picker).
  function twoGroups(devices, chosen) {
    const usual = devices.filter((device) => device.usual);
    const also = devices.filter((device) => !device.usual && (busy(device) || device.id === chosen));
    return [{ title: 'Your usual devices', rows: usual }, { title: 'Also on or plugged in', rows: also }].filter((section) => section.rows.length);
  }

  // A device chosen stays where it is, so the list doesn't move between the two presses of a double press: it joins "Also on or plugged
  // in" only when it would be shown nowhere else.
  function picker(devices, { filter = 'all', version = null, chosen = null }) {
    const plain = laidOut(devices, { filter, version, chosen: null });
    const shown = plain.sections.some((section) => section.rows.some((device) => device.id === chosen));
    return !chosen || shown ? plain : laidOut(devices, { filter, version, chosen });
  }

  function laidOut(devices, { filter, version, chosen }) {
    const mine = devices.filter(inFilter(filter));
    const sections = twoGroups(mine, chosen);
    const shown = new Set(sections.flatMap((section) => section.rows.map((device) => device.id)));
    const rest = mine.filter((device) => !shown.has(device.id));
    if (filter === 'all') {
      const count = (kind) => rest.filter((device) => device.kind === kind).length;
      const more = [['android', count('emulator') + count('phone'), 'emulator'], ['ios', count('simulator') + count('iPhone'), 'simulator']]
        .filter(([, n]) => n).map(([platform, n, word]) => ({ platform, label: plural(n, word) }));
      return { sections, more, versions: [] };
    }
    if (filter === 'android') return { sections: [...sections, { title: 'Other emulators', rows: rest }].filter((section) => section.rows.length), more: [], versions: [] };
    if (filter === 'ios') {
      const versions = [...new Set(rest.filter((device) => device.kind === 'simulator').sort(newer).map((device) => device.version))];
      const at = versions.includes(version) ? version : versions[0];
      const sims = rest.filter((device) => device.version === at || (device.kind !== 'simulator'));
      const columns = [sims.filter((device) => device.form !== 'tablet'), sims.filter((device) => device.form === 'tablet')];
      return { sections: [...sections, ...(sims.length ? [{ title: 'Other simulators', rows: sims, columns }] : [])], more: [], versions, version: at };
    }
    return { sections: [...sections, ...(rest.length ? [{ title: 'Others', rows: rest }] : [])], more: [], versions: [] };
  }

  function panel(devices, { filter = 'all' }) {
    const mine = devices.filter(inFilter(filter));
    const on = mine.filter(busy);
    const off = mine.filter((device) => !busy(device) && (device.usual || (filter === 'android' && device.kind === 'emulator')));
    const others = mine.length - on.length - off.length;
    return { sections: [{ title: 'On', rows: on }, { title: 'Off', rows: off }].filter((section) => section.rows.length), others };
  }

  function found(devices, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const said = (device) => `${device.name} ${device.kind} ${device.version || ''} ${device.platform} ${device.platform === 'macos' ? 'mac' : ''}`.toLowerCase();
    const hits = devices.filter((device) => words.every((word) => said(device).includes(word)));
    const rank = (device) => (device.usual ? 0 : busy(device) ? 1 : 2);
    hits.sort((a, b) => rank(a) - rank(b) || newer(a, b));
    return { rows: hits.slice(0, SHOWN_FOUND), more: Math.max(0, hits.length - SHOWN_FOUND) };
  }

  // The platforms a place offers: the picker only those the app builds for, the panel all of them.
  const filters = (platforms) => [['all', 'All'], ['android', 'Android'], ['ios', 'iOS'], ['mac', 'Mac']]
    .filter(([id]) => id === 'all' || !platforms || platforms.includes(PLATFORM_OF[id]));

  WB.devicesGroups = { picker, panel, found, wordOf, filters, busy };
})();

// Running a ticket's Flutter app and its tasks (shared by the Run tab's parts and the bar above the title, ar-*.js):
// the runs, the folder's launch configurations, devices and tasks, each run's log, and the configuration and device
// picked per project. One app run at a time for the whole Workbench (starting one stops whatever runs); tasks run
// beside it, each a run of its own. A run is started by you or by Claude (by: you|claude).
//   WB.appRun.run          resource: { app: the latest start of the app ({ state: idle } before any), runs: [run], newest first }
//                          a run: { id, kind: app|task, by, folder, label, ticket (projectId-iid), state, step, stepAt,
//                          started, ended, error, failedStep } plus, for the app: config, device, deviceName, ready,
//                          note, noteAt; for a task: steps (the labels it goes through). State: the app's
//                          starting|running|stopped|failed, a task's running|done|failed|stopped.
//   WB.appRun.runsIn(data, folder) the runs of a folder; appIn(data, folder) its newest app run
//   WB.appRun.options(folder) resource: { folder, configs: [{ name, mode, preLaunchTask, fromClone }], platforms,
//                          tasks: [{ label, detail, steps }] (tasks.json), tasksError }
//   WB.appRun.devices(folder) resource: { devices: [{ id, name, kind, running }] }, apart since it takes seconds
//   WB.appRun.log(id)      resource: { run, text, clearedAt }, since Clear (clearLog(id, undo)) unless wholeLog(id), polled while the run is live
//   WB.appRun.shown        signal: folder → the run its console shows (the newest when you haven't picked one)
//   WB.appRun.choiceFor(project, opts, devices) → { config, device, before (a task run first, '' for none) }; pick(project, key, value) remembers one
//   WB.appRun.pins         signal: [{ id, name, kind, platform, form, detail }], My devices, the same in every project
//   WB.appRun.togglePin(device), isPinned(id); justPinned names the last one pinned (for its little pop)
//   WB.appRun.manage(folder, device, chore) starts, stops, restarts or wipes an emulator or simulator; chores is a
//                          signal of device id → what's being done to it ("Shutting down…") while it runs

(() => {
  const { signal, effect } = WB.ui;
  const STORE = 'workbench.app-run.choices';
  const LIVE = ['starting', 'running'];
  const isLive = (run) => LIVE.includes(run?.state);
  const busy = (data) => Boolean(data?.runs?.some(isLive));
  const runsIn = (data, folder) => (data?.runs || []).filter((r) => r.folder === folder);
  // Another ticket's app may have started since (two run at once): the folder's own newest app run, not the latest of all.
  const appIn = (data, folder) => (data?.runs || []).find((r) => r.kind === 'app' && r.folder === folder) || (data?.app?.folder === folder ? data.app : null);
  const findRun = (id) => run.state.peek().data?.runs?.find((r) => r.id === id);

  // Asked often even when nothing runs, so a run Claude starts shows within seconds.
  const run = WB.resource('app-run state', {
    url: '/api/app-run/state',
    every: (data) => (busy(data) ? 1500 : 5000),
  });
  const options = (folder) => WB.resource(`app-run options ${folder}`, {
    url: `/api/app-run/options?folder=${encodeURIComponent(folder)}`,
    fresh: 30000,
  });
  const devices = (folder) => WB.resource(`app-run devices ${folder}`, {
    url: `/api/app-run/devices?folder=${encodeURIComponent(folder)}`,
    fresh: 30000,
  });
  const log = (id) => WB.resource(`app-run log ${id}`, {
    url: `/api/app-run/log?run=${encodeURIComponent(id)}`,
    fresh: 0,
    every: () => (isLive(findRun(id)) ? 1500 : 0),
  });

  // folder → the run its console shows; showing a run you start.
  const shown = signal({});
  const show = (folder, id) => { shown.value = { ...shown.value, [folder]: id }; };

  // My devices: snapshots, so they show while the (slow) listing is still on its way.
  const PINS = 'workbench.app-run.pins';
  const pins = signal(readJson(PINS, []));
  effect(() => localStorage.setItem(PINS, JSON.stringify(pins.value)));
  const justPinned = signal(null);
  const isPinned = (id) => pins.value.some((p) => p.id === id);
  function togglePin(device) {
    const on = !isPinned(device.id);
    const { id, name, kind, platform, form, detail } = device;
    pins.value = on ? [...pins.value, { id, name, kind, platform, form, detail }] : pins.value.filter((p) => p.id !== id);
    justPinned.value = on ? id : null;
  }

  // project → { config, device }, kept between visits.
  const choices = signal(readJson(STORE, {}));
  effect(() => localStorage.setItem(STORE, JSON.stringify(choices.value)));

  function readJson(key, empty) {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') || empty;
    } catch {
      return empty;
    }
  }

  // What Run will use: the remembered configuration and device while they're still there, else the first
  // configuration and one of My devices (one that's up first), else a phone, emulator or simulator already up, else the
  // first device. No device until they're in.
  const MOBILE = ['phone', 'iPhone', 'emulator', 'simulator'];
  function choiceFor(project, opts, found) {
    const kept = choices.value[project] || {};
    const config = opts.configs.some((c) => c.name === kept.config) ? kept.config : opts.configs[0]?.name;
    const list = found || [];
    const mine = list.filter((d) => isPinned(d.id));
    const device = list.some((d) => d.id === kept.device) ? kept.device
      : (mine.find((d) => d.running) || mine[0] || list.find((d) => d.running && MOBILE.includes(d.kind)) || list[0])?.id;
    return { config, device, before: beforeFor(kept, opts, config) };
  }

  // The task run before flutter run: the one picked here ('' for none), else the configuration's preLaunchTask.
  function beforeFor(kept, opts, config) {
    if (kept.before !== undefined && (kept.before === '' || opts.tasks?.some((t) => t.label === kept.before))) return kept.before;
    return opts.configs.find((c) => c.name === config)?.preLaunchTask || '';
  }

  // A task from tasks.json, in a run of its own beside the app.
  async function runTask(ticket, folder, label) {
    const answer = await WB.api('/api/app-run/task', { folder, label, projectId: ticket.projectId, iid: ticket.iid });
    run.set(answer);
    show(folder, answer.started);
  }

  const pick = (project, key, value) => {
    choices.value = { ...choices.value, [project]: { ...choices.value[project], [key]: value } };
  };

  async function start(ticket, folder, choice, deviceName) {
    choices.value = { ...choices.value, [ticket.project]: choice };
    const answer = await WB.api('/api/app-run/start', { folder, label: `#${ticket.iid}`, projectId: ticket.projectId, iid: ticket.iid, deviceName, ...choice });
    run.set(answer);
    show(folder, answer.app.id);
  }

  // Clear: the log shows only what comes after now (for watching one thing happen); undo brings the rest back.
  const clearLog = async (id, undo = false) => log(id).set(await WB.api('/api/app-run/clear', { run: id, undo }));
  const wholeLog = async (id) => (await WB.api(`/api/app-run/log?all=1&run=${encodeURIComponent(id)}`)).text;

  // Sends an entry of a run's log to its ticket's chat, asking why it happens, and opens that chat.
  async function ask(text, id) {
    const answer = await WB.api('/api/app-run/ask', { text, run: id, chatId: WB.activeChatId() });
    WB.toast("Asked in the ticket's chat.");
    WB.openChat({ key: answer.key, chatId: answer.chatId });
  }
  // Chores on an emulator or simulator, kept here rather than in the picker so they outlive its panel closing.
  const CHORE_WORDS = { start: 'Starting…', stop: 'Shutting down…', restart: 'Restarting…', wipe: 'Wiping…' };
  const CHORE_DONE = { start: 'is starting', stop: 'is shut down', restart: 'is restarting from cold',
    wipe: 'is wiped' };
  const BOOT_SETTLE_MS = 20000;
  const chores = signal({});
  async function manage(folder, device, chore) {
    chores.value = { ...chores.value, [device.id]: CHORE_WORDS[chore] };
    const relist = () => devices(folder).reload().catch(() => undefined);
    try {
      await WB.api('/api/app-run/device', { device: device.id, chore });
      run.reload().catch(() => undefined);
      WB.toast(`${WB.esc(device.name)} ${CHORE_DONE[chore]}${chore === 'wipe' && device.kind === 'emulator' ? ' and starting as new' : ''}.`);
      if (chore !== 'stop') setTimeout(relist, BOOT_SETTLE_MS);  // booting takes a while to show as running
    } catch (error) {
      WB.toast(`Couldn't do that to ${WB.esc(device.name)}: ${WB.esc(error.message)}`, 'error');
    } finally {
      const { [device.id]: _, ...rest } = chores.value;
      chores.value = rest;
      relist();
    }
  }

  // Stops a run, or sends r / R to one: the one shown, named, since another ticket's app may run too.
  const stop = async (id) => run.set(await WB.api('/api/app-run/stop', { run: id }));
  const send = async (what, id) => run.set(await WB.api('/api/app-run/send', { what, run: id }));

  // The steps of a start, in order, for the progress marks (the second depends on the device).
  const STEPS = ['Getting ready', 'Starting the emulator|Starting the simulator|Finding the phone|Finding the device', 'Building the app', 'Installing', 'Starting the app'];
  // A task run before the start counts as getting ready.
  const stepIndex = (step) => (step?.startsWith('Running ') ? 0 : STEPS.findIndex((s) => s.split('|').includes(step)));

  // r and Shift R press the button marked with that key (data-key) in the part that has the focus.
  function keys(event) {
    if (!['r', 'R'].includes(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, .dd-button, [contenteditable]')) return;
    const button = event.currentTarget.querySelector(`[data-key="${event.key}"]`);
    if (!button || button.disabled) return;
    event.preventDefault();
    button.click();
  }

  WB.appRun = { keys, run, runsIn, appIn, options, devices, log, shown, show, isLive, choiceFor, pick, pins, justPinned, isPinned, togglePin, manage, chores,
    start, runTask, ask, clearLog, wholeLog, stop, send, STEPS, stepIndex };
})();

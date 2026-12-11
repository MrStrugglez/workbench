// What the Run screen and its tab say about a run (docs/ticket-revamp/specs/run.md, "Shows" and "The tab in the top bar"). Only words and
// choices: the server's answer goes in, what to draw comes out.
//   WB.runWords.live(run), canReload(run), canShoot(run), tab(run, ws), title(run), sub(run), entries(blocks, { words, android }), shotName(shot)

(() => {
  const isLive = (run) => Boolean(run) && (run.state === 'starting' || run.state === 'running');
  const canReload = (run) => Boolean(run) && run.state === 'running' && run.mode === 'debug' && run.appKind === 'flutter';
  const isApi = (run) => run?.appKind === 'dotnet';
  // Where a picture can be taken (devices.md, rule 24): an Android phone or emulator, or a simulator, with the app running.
  const canShoot = (run) => Boolean(run) && run.state === 'running' && ['phone', 'emulator', 'simulator'].includes(run.deviceKind);

  // The tab's lines stay short, so a long device or configuration name never pushes the other tabs away.
  const TAB_CHARS = 18;
  const short = (text) => (text && text.length > TAB_CHARS ? `${text.slice(0, TAB_CHARS - 1).trimEnd()}…` : text);

  // The tab: its first line, its tone and the second line.
  function tab(run, ws) {
    const said = facts(run, ws);
    return { ...said, fact: short(said.fact), detail: short(said.detail) };
  }

  function facts(run, ws) {
    if (!ws) return {};
    if (!isLive(run) && ws.merged) return { fact: 'Not running', detail: 'merged', off: 'This ticket is merged' };
    if (!run || run.state === 'stopped') return { fact: 'Not running', detail: run && isApi(run) ? run.config : 'choose a device' };
    if (run.state === 'starting') return { fact: 'Starting', tone: 'busy', detail: isApi(run) ? run.config : `on ${run.deviceName}` };
    if (run.state === 'running') return { fact: `▶ ${run.deviceName}`, tone: 'ok', detail: isApi(run) ? (run.address || '').replace(/^https?:\/\//, '') || run.config : run.config };
    return { fact: "Didn't start", tone: 'bad', detail: isApi(run) ? run.config : `on ${run.deviceName}` };
  }

  // The run's title on the screen.
  function title(run) {
    if (run.state === 'running') return isApi(run) ? `${run.label}'s API is running` : `${run.label} is running on ${run.deviceName}`;
    if (run.state === 'starting') return run.step || 'Starting';
    if (run.state === 'failed') return run.error || `Didn't start on ${run.deviceName}`;
    return run.why ? `Stopped: ${run.why}` : 'Stopped';
  }

  // "Local Debug, started by Claude": the time follows it.
  const sub = (run) => [run.config, run.by === 'claude' ? 'started by Claude' : null].filter(Boolean).join(', ');

  // The log's entries as the panel shows them: Android's own lines only when asked for, the filter's words in any case.
  function entries(blocks, { words, android }) {
    const wanted = (words || '').trim().toLowerCase();
    const all = blocks.map((block, index) => ({ block, index }));
    const shown = all.filter(({ block }) => (android || !block.quiet) && (!wanted || block.text.toLowerCase().includes(wanted)));
    return { shown, quiet: blocks.filter((block) => block.quiet).length, errors: shown.filter(({ block }) => block.error).length, filtered: Boolean(wanted) };
  }

  // "Pixel 8, 14:12"
  const shotName = (shot) => `${shot.deviceName || 'Device'}, ${new Date(shot.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  WB.runWords = { live: isLive, canReload, canShoot, isApi, tab, title, sub, entries, shotName };
})();

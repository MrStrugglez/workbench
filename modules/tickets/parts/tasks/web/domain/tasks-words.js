// Tasks' words on the page (docs/ticket-revamp/specs/tasks.md, "Shows"), from the server's facts: a run in a line, times, chips, and finding
// a task. On WB.tasksWords.

(() => {
  const W = (WB.tasksWords = {});
  const STATE = { done: 'Passed', failed: 'Failed', stopped: 'Stopped', running: 'Running' };
  const CHIP = { done: 'done', kept: 'done', run: 'run', bad: 'bad', stopped: 'bad', skip: 'off', wait: 'wait' };
  const STEP_WORD = { done: 'Passed', kept: 'Kept from the run before', run: 'Running', bad: 'Failed', stopped: 'Stopped', skip: "Didn't run", wait: 'Waiting' };
  W.STEP_WORD = STEP_WORD;

  const pad = (n) => String(n).padStart(2, '0');
  W.time = (seconds) => {
    const s = Math.round(seconds);
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`;
    return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;
  };
  // "6m" on a button: whole minutes past a minute.
  W.short = (seconds) => (seconds == null ? '' : seconds < 60 ? `${Math.max(1, Math.round(seconds))}s` : `${Math.round(seconds / 60)}m`);

  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  W.clock = (ms, now = Date.now()) => {
    const time = new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return sameDay(ms, now) ? time : `${new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
  };

  W.failedAt = (run) => (run.steps || []).findIndex((step) => step.state === 'bad' || step.state === 'stopped');
  W.stateWord = (run) => STATE[run.state] || run.state;

  // "Failed at step 4 of 5, 14:02" · "Passed, 11:40" · "Stopped, 11:40": a run that ended, in a line.
  W.ended = (run) => {
    const steps = run.steps || [];
    const at = W.failedAt(run);
    const when = W.clock(run.ended || run.started);
    if (run.state === 'failed' && steps.length > 1 && at >= 0) return `Failed at step ${at + 1} of ${steps.length}, ${when}`;
    if (run.state === 'stopped' && run.why) return `Stopped: ${run.why}`;
    return `${W.stateWord(run)}, ${when}`;
  };

  // "Step 4 of 6, Flutter Build, about 4m 06s left": a live run; times: the screen's usual times by step label.
  W.going = (run, usual, now = Date.now()) => {
    const steps = run.steps || [];
    const at = run.now ?? steps.findIndex((step) => step.state === 'run');
    const step = steps[at];
    const where = steps.length > 1 ? `Step ${at + 1} of ${steps.length}, ${step ? W.stepName(step.label) : ''}` : 'Running';
    const left = W.left(run, usual, now);
    return left == null ? where : left < 0 ? `${where}, longer than usual` : `${where}, about ${W.time(left)} left`;
  };

  W.left = (run, usual, now = Date.now()) => {
    const steps = run.steps || [];
    let total = 0;
    for (const step of steps) {
      if (step.state === 'done' || step.state === 'kept') continue;
      const known = usual?.[step.said];
      if (known == null) return null;
      total += step.state === 'run' ? known - (now - (step.began || now)) / 1000 : known;
    }
    return total;
  };

  W.chips = (run) => (run.steps || []).map((step) => ({ name: step.label, state: CHIP[step.state] || 'wait', says: STEP_WORD[step.state] }));

  // "Flutter Build: Android | Staging" in a chip's hint or the going line: the part after the group.
  W.stepName = (label) => label.replace(/^[^:]*:\s*/, '').split(' | ')[0];
  // Short enough that the top bar keeps its room: the name after its group, cut at 24 characters.
  W.tabName = (label) => {
    const name = label.replace(/^[^:]*:\s*/, '');
    return name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name;
  };

  // Find a task: every word in the name, any order, any case. Flows first, those this Mac can't run last.
  W.find = (buttons, words) => {
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
    if (!wanted.length) return [];
    const rank = (button) => (button.pc || button.locked ? 2 : button.flow ? 0 : 1);
    return buttons.filter((button) => wanted.every((word) => button.label.toLowerCase().includes(word)))
      .map((button, index) => ({ button, index })).sort((a, b) => rank(a.button) - rank(b.button) || a.index - b.index).map((each) => each.button);
  };

  W.marks = (label, words) => {
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
    const lower = label.toLowerCase();
    const hit = new Array(label.length).fill(false);
    wanted.forEach((word) => { let at = lower.indexOf(word); while (at >= 0) { hit.fill(true, at, at + word.length); at = lower.indexOf(word, at + 1); } });
    const parts = [];
    hit.forEach((on, n) => { if (parts.length && parts[parts.length - 1].on === on) parts[parts.length - 1].text += label[n]; else parts.push({ on, text: label[n] }); });
    return parts;
  };
})();

// Your changes to tasks.json before they're saved (docs/ticket-revamp/specs/tasks.md, "Changing a task"), as plain values: the page never
// writes JSON, the server reads this draft (wb_task_changes.py says its shape). Each function answers a new draft; none changes the old one.
//   { fingerprint, base: { label: the task when first changed }, tasks: [{ id, was, copyOf, label, steps, command, args, gone }] }
// A step is a task's name, or { command } for a command added as a step of its own. On WB.tasksDraft.

(() => {
  const D = (WB.tasksDraft = {});
  const COMPARED = ['label', 'steps', 'command', 'args'];
  const pick = (task) => Object.fromEntries(COMPARED.map((key) => [key, task[key] ?? null]));

  D.empty = (fingerprint) => ({ fingerprint, base: {}, tasks: [] });
  D.entry = (draft, id) => draft?.tasks.find((each) => each.id === id) || null;
  D.changed = (draft) => Boolean(draft?.tasks.length);

  // The task as the draft has it, else as it is on disk (screen.tasks).
  D.task = (draft, disk, id) => {
    const mine = D.entry(draft, id);
    if (mine) return mine;
    const found = disk.find((each) => each.label === id);
    const moved = Object.fromEntries((draft?.tasks || []).filter((each) => each.was && !each.gone && each.label !== each.was).map((each) => [each.was, each.label]));
    return found ? { id, was: found.label, copyOf: null, label: found.label, steps: found.steps.map((step) => moved[step] ?? step), command: found.command, args: found.args ? [...found.args] : found.args, gone: false } : null;
  };

  // Makes sure the draft holds the task, remembering it as it was on disk.
  D.touch = (draft, disk, fingerprint, id) => {
    const now = draft || D.empty(fingerprint);
    if (D.entry(now, id)) return now;
    const task = D.task(now, disk, id);
    if (!task) return now;
    return { ...now, base: { ...now.base, [task.was]: pick(disk.find((each) => each.label === id)) }, tasks: [...now.tasks, task] };
  };

  const change = (draft, id, fn) => ({ ...draft, tasks: draft.tasks.map((each) => (each.id === id ? fn(each) : each)) });

  // A rename keeps its place in every flow of the draft too.
  D.rename = (draft, id, label) => {
    const old = D.entry(draft, id)?.label;
    const renamed = change(draft, id, (task) => ({ ...task, label }));
    return { ...renamed, tasks: renamed.tasks.map((task) => ({ ...task, steps: task.steps.map((step) => (step === old ? label : step)) })) };
  };
  D.command = (draft, id, command) => change(draft, id, (task) => ({ ...task, command }));
  D.args = (draft, id, args) => change(draft, id, (task) => ({ ...task, args }));
  D.steps = (draft, id, steps) => change(draft, id, (task) => ({ ...task, steps }));
  D.stepCommand = (draft, id, at, command) => change(draft, id, (task) => ({ ...task, steps: task.steps.map((step, n) => (n === at ? { command } : step)) }));
  D.add = (draft, id, step) => change(draft, id, (task) => ({ ...task, steps: [...task.steps, step] }));
  D.takeOut = (draft, id, at) => change(draft, id, (task) => ({ ...task, steps: task.steps.filter((_, n) => n !== at) }));
  D.move = (draft, id, from, to) => change(draft, id, (task) => {
    const steps = [...task.steps];
    const [moved] = steps.splice(from, 1);
    steps.splice(Math.max(0, Math.min(steps.length, to)), 0, moved);
    return { ...task, steps };
  });

  let made = 0;
  const newId = () => `new ${Date.now()} ${made += 1}`;
  D.newTask = (draft, fingerprint, label) => {
    const now = draft || D.empty(fingerprint);
    const id = newId();
    return [{ ...now, tasks: [...now.tasks, { id, was: null, copyOf: null, label, steps: [], command: null, args: null, gone: false }] }, id];
  };
  D.copy = (draft, disk, fingerprint, of, label) => {
    const now = draft || D.empty(fingerprint);
    const source = D.task(now, disk, of);
    const id = newId();
    return [{ ...now, tasks: [...now.tasks, { ...source, id, was: null, copyOf: source.was || source.copyOf || of, label, gone: false }] }, id];
  };
  // A new task deleted is just gone from the draft; one on disk is marked gone.
  D.remove = (draft, id) => {
    const task = D.entry(draft, id);
    if (!task) return draft;
    if (!task.was) return { ...draft, tasks: draft.tasks.filter((each) => each.id !== id) };
    return change(draft, id, (each) => ({ ...each, label: each.was, gone: true }));
  };

  // Keep mine (on top of theirs now) or take theirs, for a task changed on disk meanwhile.
  D.keepMine = (draft, label, theirs, fingerprint) => ({ ...draft, fingerprint, base: { ...draft.base, [label]: theirs } });
  D.takeTheirs = (draft, label, fingerprint) => {
    const base = { ...draft.base };
    delete base[label];
    return { ...draft, fingerprint, base, tasks: draft.tasks.filter((each) => each.was !== label) };
  };

  // The chosen card follows its step when steps move or one goes: the step it was on, not the place.
  D.chosenAfterMove = (chosen, from, to) => {
    if (chosen === from) return to;
    if (from < chosen && to >= chosen) return chosen - 1;
    if (from > chosen && to <= chosen) return chosen + 1;
    return chosen;
  };
  D.chosenAfterRemove = (chosen, n) => (n < chosen ? chosen - 1 : chosen);

  // A taken name (rule: says so on leaving the field, and the old name comes back).
  D.nameTaken = (draft, disk, id, label) => {
    if (!label.trim()) return 'A task needs a name';
    const names = new Set(disk.map((each) => each.label));
    (draft?.tasks || []).forEach((each) => { if (each.was && each.label !== each.was && !each.gone) names.delete(each.was); if (!each.gone) names.add(each.label); });
    const own = D.task(draft, disk, id)?.label;
    return label !== own && names.has(label) ? `${label} is taken` : null;
  };
})();

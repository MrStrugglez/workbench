// Changing one task (docs/ticket-revamp/specs/tasks.md, "Changing a task", rules 11 to 17): its name, its steps as cards, the chosen step's
// command below them (a shared one says how many tasks it's in, and that changing it changes them all), Add a step, ⋯ (copy, open in VS Code,
// delete), Discard and See what changes. Everything you do goes into the draft at once; the server's view of it follows a moment later.

(() => {
  const { html, useEffect, useRef, useState, useResource, Icon } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const E = T.tasksEdit;
  const U = T.tasksUi;
  const D = WB.tasksDraft;
  const W = WB.tasksWords;
  const SETTLE_MS = 300;

  // The draft as it was a moment ago, so the server isn't asked at every key.
  function useSettledValue(value) {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
      const wait = setTimeout(() => setSettled(value), SETTLE_MS);
      return () => clearTimeout(wait);
    }, [value]);
    return settled;
  }

  function useLook(ticket, draft, label) {
    const read = useResource(E.look(ticket, useSettledValue(draft), label)).data;
    const last = useRef(null);
    if (read) last.current = read;
    return read || last.current;
  }

  function cardsOf(task, data, look, draft) {
    const info = (label) => look?.tasks?.find((each) => each.label === label) || data.tasks.find((each) => each.label === label);
    const timeOf = (label) => data.tasks.find((each) => each.label === label)?.time ?? null;
    const cards = task.steps.map((step, n) => {
      if (typeof step !== 'string') return { key: `new ${n}`, name: 'A new command', command: step.command, time: data.usual?.[step.command] ?? null, changed: true, made: true };
      const found = info(step);
      const flow = found?.steps?.length || 0;
      const mine = D.entry(draft, step);
      return { key: `${n} ${step}`, name: step, label: step, command: flow ? null : mine?.command ?? found?.command ?? '', steps: flow || null, time: timeOf(step),
               changed: Boolean(mine && mine.command !== found?.command), locked: found?.locked };
    });
    if (task.command != null) cards.push({ key: 'own', own: true, name: task.label, label: task.label, command: task.command, time: null, changed: false });
    return cards;
  }

  function Edit({ ticket, data }) {
    const id = E.editing(ticket).value;
    const draft = E.draft(ticket).value;
    const task = D.task(draft, data.tasks, id);
    const chosenSignal = E.chosen(ticket);
    const [adding, setAdding] = useState(false);
    const [nameSaid, setNameSaid] = useState(null);
    const addButton = useRef(null);
    const look = useLook(ticket, draft, task?.label);
    useEffect(() => { if (!task) E.page(ticket).value = 'change'; }, [Boolean(task)]);
    if (!task) return null;
    const fingerprint = data.file?.fingerprint || null;
    const touch = (fn) => E.change(ticket, (now) => fn(D.touch(now, data.tasks, fingerprint, id)));
    const cards = cardsOf(task, data, look, draft);
    const chosen = Math.min(chosenSignal.value, cards.length - 1);
    const card = cards[chosen];
    const add = (step) => {
      touch((now) => D.add(now, id, step));
      chosenSignal.value = task.steps.length;
      setAdding(false);
      addButton.current?.focus({ preventScroll: true });
    };
    const total = cards.every((each) => each.time != null || each.own) && cards.some((each) => each.time != null) ? cards.reduce((sum, each) => sum + (each.time || 0), 0) : null;
    const rename = (event) => {
      const value = event.target.value.trim();
      const why = D.nameTaken(draft, data.tasks, id, value);
      if (why) {
        setNameSaid(why);
        event.target.value = task.label;
        return;
      }
      setNameSaid(null);
      if (value !== task.label) touch((now) => D.rename(now, id, value));
    };
    const mine = look?.tasks?.find((each) => each.label === task.label);
    const menu = (event) => WB.menu(event.currentTarget, [
      { label: 'Copy as a new task', run: () => copyTask(ticket, data, task) },
      { label: 'Open in VS Code', run: () => S.open(ticket).catch((error) => WB.toast(WB.esc(error.message), 'error')) },
      '-',
      { label: 'Delete', hint: mine?.needed ? `${mine.needed} ${mine.needed === 1 ? 'task or configuration needs' : 'tasks or configurations need'} it` : undefined,
        danger: !mine?.needed, run: mine?.needed ? () => WB.toast("It can't be deleted while other tasks or launch configurations run it.", 'error')
          : () => { touch((now) => D.remove(now, id)); E.page(ticket).value = 'change'; } },
    ]);
    const affects = new Set((look?.changes || []).flatMap((each) => each.affects).filter((label) => label !== task.label));
    return html`<div class="tk-in">
      <div class="tk-eh"><button type="button" class="icon-button" aria-label="Back to choosing a task" onClick=${() => E.back(ticket)}><${Icon} name="back" /></button>
        <input class="tk-title" key=${`${id} ${task.label}`} defaultValue=${task.label} aria-label="The task's name" onBlur=${rename}
          onKeyDown=${(event) => { if (event.key === 'Enter') event.target.blur(); }} />
        <button type="button" class="icon-button" aria-label="More" aria-haspopup="menu" onClick=${menu}><${Icon} name="more" /></button></div>
      ${nameSaid ? html`<p class="tk-said" role="alert">${nameSaid}</p>` : null}
      <div class="tk-pipe">
        ${cards.length ? html`<${U.Cards} cards=${cards} chosen=${chosen} choose=${(n) => { chosenSignal.value = n; }}
          move=${(from, to) => { touch((now) => D.move(now, id, from, to)); chosenSignal.value = D.chosenAfterMove(chosen, from, to); }}
          remove=${(n) => { touch((now) => D.takeOut(now, id, n)); chosenSignal.value = D.chosenAfterRemove(chosen, n); }} />` : null}
        <div class="tk-pfoot"><span class="tk-add-at"><button type="button" class="button" ref=${addButton} data-add-step onClick=${() => setAdding(!adding)}><${Icon} name="plus" />Add a step</button>
            ${adding ? html`<${U.AddStep} addable=${look?.addable} add=${add} close=${() => { setAdding(false); addButton.current?.focus({ preventScroll: true }); }} />` : null}</span>
          ${cards.length > 1 ? html`<span class="muted">Drag a step to move it</span>` : null}<span class="spacer"></span>
          ${total != null ? html`<span class="muted">Takes about ${W.time(total)}</span>` : null}</div></div>
      ${card ? html`<${U.Detail} ticket=${ticket} data=${data} task=${task} card=${card} n=${chosen} touch=${touch} look=${look} />` : null}
      <div class="tk-save-bar"><span>Not saved yet.${affects.size ? html` <span class="tk-warn">Also changes ${affects.size} other task${affects.size === 1 ? '' : 's'}</span>` : null}</span>
        ${look?.why && D.changed(draft) ? html`<span class="muted">${look.why}</span>` : null}<span class="spacer"></span>
        <button type="button" class="button" disabled=${!D.changed(draft)} onClick=${() => E.discard(ticket)}>Discard</button>
        <button type="button" class="button primary" disabled=${!D.changed(draft) || Boolean(look?.why)} onClick=${() => { E.page(ticket).value = 'save'; }}>See what changes</button></div></div>`;
  }

  function copyTask(ticket, data, task) {
    const draft = E.draft(ticket);
    const taken = new Set([...data.tasks.map((each) => each.label), ...(draft.peek()?.tasks || []).map((each) => each.label)]);
    let name = `${task.label} copy`;
    for (let n = 2; taken.has(name); n += 1) name = `${task.label} copy ${n}`;
    const [now, id] = D.copy(draft.peek(), data.tasks, data.file?.fingerprint || null, task.id, name);
    draft.value = now;
    E.go(ticket, 'edit', id);
  }

  U.Edit = Edit;
})();

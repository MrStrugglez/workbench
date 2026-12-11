// Choosing a task to change (docs/ticket-revamp/specs/tasks.md, "Change tasks"): the same rows as the list, every task, each with a pen; New
// task. Tasks you've made or renamed show as you have them. U.newTask(ticket, data) starts a new one.

(() => {
  const { html, useEffect, useRef, Icon } = WB.ui;
  const T = WB.tickets;
  const E = T.tasksEdit;
  const U = T.tasksUi;
  const D = WB.tasksDraft;

  U.newTask = (ticket, data) => {
    const draft = E.draft(ticket);
    const taken = new Set([...data.tasks.map((each) => each.label), ...(draft.peek()?.tasks || []).map((each) => each.label)]);
    let name = 'New task';
    for (let n = 2; taken.has(name); n += 1) name = `New task ${n}`;
    const [now, id] = D.newTask(draft.peek(), data.file?.fingerprint || null, name);
    draft.value = now;
    E.go(ticket, 'edit', id);
  };

  function Change({ ticket, data }) {
    const draft = E.draft(ticket).value;
    const first = useRef(null);
    useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
    const named = (label) => {
      const mine = D.entry(draft, label);
      return mine?.gone ? null : mine?.label || label;
    };
    const made = (draft?.tasks || []).filter((each) => !each.was && !each.gone);
    let firstSet = false;
    const pen = (id, words) => {
      const ref = firstSet ? null : first;
      firstSet = true;
      return html`<button type="button" class="tk-t" key=${id} ref=${ref} onClick=${() => E.go(ticket, 'edit', id)}><${U.Glyph} name="pen" />
        <span class="tk-tn">${words}</span></button>`;
    };
    return html`<div class="tk-in">
      <div class="tk-eh"><button type="button" class="icon-button" aria-label="Back to the tasks" onClick=${() => E.back(ticket)}><${Icon} name="back" /></button>
        <h2>Which task do you want to change?</h2><span class="spacer"></span>
        <button type="button" class="button" onClick=${() => U.newTask(ticket, data)}><${Icon} name="plus" />New task</button></div>
      <div class="tk-tab">${data.rows.map((row) => html`<h3 class="tk-row" key=${`h ${row.name}`}>${row.name}</h3>
        <div class="tk-ts" key=${`r ${row.name}`}>${row.tasks.filter((each) => named(each.label)).map((each) => pen(each.label, named(each.label) === each.label ? each.button : named(each.label)))}</div>`)}
        ${made.length ? html`<h3 class="tk-row">Not saved yet</h3><div class="tk-ts">${made.map((each) => pen(each.id, each.label))}</div>` : null}</div></div>`;
  }

  U.Change = Change;
})();

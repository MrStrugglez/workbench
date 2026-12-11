// The chosen step under the cards (docs/ticket-revamp/specs/tasks.md, "Changing a task", rules 11 to 14): its name, how many tasks run it,
// and its command, edited in place (with arguments, one per line). A shared command says that changing it changes every task that runs it.
// A step that is a flow shows its steps, changed by opening that task. A command only VS Code can change is read only, and says why.

(() => {
  const { html, Icon } = WB.ui;
  const T = WB.tickets;
  const E = T.tasksEdit;
  const U = T.tasksUi;
  const D = WB.tasksDraft;

  const idOf = (draft, label) => draft?.tasks.find((each) => each.label === label && !each.gone)?.id || label;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function Command({ value, args, off, edit }) {
    const lines = args?.length ? [value || '', ...args] : [value || ''];
    const text = lines.join('\n');
    const input = (event) => {
      const [first, ...rest] = event.target.value.split('\n');
      edit(first, args?.length ? rest : null);
    };
    const rows = Math.max(1, Math.min(12, lines.length));
    return html`<textarea class="tk-cmd" rows=${rows} spellcheck="false" aria-label=${args?.length ? 'The command, then one argument per line' : 'The command'}
      value=${text} readonly=${Boolean(off)} onInput=${input}></textarea>${off ? html`<p class="muted small">${off}. Change it in VS Code.</p>` : null}`;
  }

  function Detail({ ticket, data, task, card, n, touch, look }) {
    const draft = E.draft(ticket).value;
    const fingerprint = data.file?.fingerprint || null;
    if (card.steps) {
      const flow = D.task(draft, data.tasks, idOf(draft, card.label));
      return html`<div class="tk-det"><div class="tk-dn"><b>${card.label}</b><span class="muted small">${card.steps} steps</span></div>
        <ol class="tk-mini">${(flow?.steps || []).map((step, k) => html`<li key=${k}>${typeof step === 'string' ? step : step.command}</li>`)}</ol>
        <button type="button" class="button small" onClick=${() => E.go(ticket, 'edit', idOf(draft, card.label))}><${U.Glyph} name="pen" />Change ${card.label}</button></div>`;
    }
    if (card.made) {
      return html`<div class="tk-det"><div class="tk-dn"><b>A new command</b><span class="muted small">becomes a task of its own when saved</span></div>
        <${Command} value=${card.command} edit=${(value) => touch((now) => D.stepCommand(now, task.id, n, value))} /></div>`;
    }
    if (card.own) {
      const disk = data.tasks.find((each) => each.label === task.was);
      return html`<div class="tk-det"><div class="tk-dn"><b>${task.label}</b><span class="muted small">its own command, run last</span></div>
        <${Command} value=${task.command} args=${task.args} off=${disk?.commandOff}
          edit=${(value, args) => touch((now) => (args ? D.args(D.command(now, task.id, value), task.id, args) : D.command(now, task.id, value)))} /></div>`;
    }
    const id = idOf(draft, card.label);
    const step = D.task(draft, data.tasks, id);
    const disk = data.tasks.find((each) => each.label === (step?.was || card.label));
    const users = look?.tasks?.find((each) => each.label === card.label)?.users?.length ?? 0;
    const changed = step && disk && step.command !== disk.command;
    const edit = (value, args) => E.change(ticket, (now) => {
      const touched = D.touch(now, data.tasks, fingerprint, id);
      const commanded = D.command(touched, id, value);
      return args ? D.args(commanded, id, args) : commanded;
    });
    return html`<div class="tk-det"><div class="tk-dn"><b>${card.label}</b>${users ? html`<span class="muted small">in ${plural(users, 'task')}</span>` : null}</div>
      ${card.locked && !disk?.commandOff ? html`<p class="muted small"><${Icon} name="lock" /> ${card.locked}</p>` : null}
      ${step?.command == null ? html`<p class="muted small">It has no command of its own.</p>`
        : html`<${Command} value=${step.command} args=${step.args} off=${disk?.commandOff} edit=${edit} />`}
      ${changed && users > 1 ? html`<p class="tk-warn small">This changes it in all ${users} tasks that run it.</p>` : null}</div>`;
  }

  U.Detail = Detail;
})();

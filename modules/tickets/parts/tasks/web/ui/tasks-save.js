// What saving changes (docs/ticket-revamp/specs/tasks.md, rules 14 and 18 to 22): each changed task with its changes in words, its steps
// after, every other task it changes; the diff of tasks.json (and launch.json after a rename); where it's saved. Changed on disk meanwhile:
// "Look again", or, when a task you changed was changed there too, both versions with Keep mine and Take theirs.

(() => {
  const { html, useResource, useState, Icon } = WB.ui;
  const T = WB.tickets;
  const E = T.tasksEdit;
  const D = WB.tasksDraft;
  const U = T.tasksUi;

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const WORDS = {
    deleted: () => 'Deleted, with the comments above it',
    new: () => 'New task',
    copied: (line) => html`A copy of <b>${line.from}</b>`,
    renamed: (line) => html`Renamed from <b>${line.from}</b>, also where other tasks and launch.json name it`,
    command: (line) => (line.mac ? 'New command, on a Mac' : 'New command'),
    args: () => 'New arguments',
    out: (line) => html`<b>${line.step}</b> taken out. The task itself stays`,
    in: (line) => html`<b>${line.step}</b> added${line.new ? ', a new task of its own' : ''}`,
    order: () => 'Steps in a new order',
    sequence: () => 'Runs in order from now on, in VS Code too',
  };

  function Change({ change }) {
    return html`<div class="tk-ch"><b>${change.task}</b>
      <ul>${change.lines.map((line, n) => html`<li key=${n}>${(WORDS[line.what] || (() => line.what))(line)}</li>`)}</ul>
      ${change.steps.length ? html`<ol class="tk-mini">${change.steps.map((step, n) => html`<li key=${n}>${step}</li>`)}</ol>` : null}
      ${change.affects.length ? html`<span class="tk-warn">Also changes ${plural(change.affects.length, 'task')} that run${change.affects.length === 1 ? 's' : ''} it:</span>
          <div class="tk-names">${change.affects.map((name) => html`<span key=${name}>${name}</span>`)}</div>`
        : change.lines.some((line) => line.what !== 'deleted' && line.what !== 'new' && line.what !== 'copied') ? html`<span class="muted">No other task runs it.</span>` : null}</div>`;
  }

  function Diff({ parts }) {
    return html`<div class="tk-diff">${parts.map((part, n) => html`<div key=${n}>
      <div class="tk-hk">${part.file}${part.title ? ` · ${part.title}` : ''}</div>
      ${part.rows.map((row, k) => html`<div key=${k} class=${`tk-dl is-${row.kind}`}><i>${row.old ?? ''}</i><i>${row.new ?? ''}</i>
        <span>${row.kind === 'in' ? '+ ' : row.kind === 'out' ? '- ' : '  '}${row.text}</span></div>`)}</div>`)}</div>`;
  }

  function Conflict({ ticket, conflict, fingerprint }) {
    const settled = U.useSettled(JSON.stringify(conflict));
    const both = (task) => (task ? html`<pre class="tk-out">${[task.command, ...(task.args || [])].filter(Boolean).join(' ') || ''}${task.steps?.length ? `\n${task.steps.join('\n')}` : ''}</pre>` : html`<p class="muted">Renamed or deleted there</p>`);
    return html`<div class="tk-conflict"><b>${conflict.task} was changed in tasks.json meanwhile</b>
      <div class="tk-both"><div><span class="muted small">Yours</span>${both(conflict.mine)}</div><div><span class="muted small">On disk now</span>${both(conflict.theirs)}</div></div>
      <div class="tk-ft"><button type="button" class="button" disabled=${!conflict.theirs} onClick=${settled(() => E.change(ticket, (now) => D.keepMine(now, conflict.task, conflict.theirs, fingerprint)))}>Keep mine</button>
        <button type="button" class="button" onClick=${settled(() => E.change(ticket, (now) => D.takeTheirs(now, conflict.task, fingerprint)))}>Take theirs</button></div></div>`;
  }

  function Save({ ticket }) {
    const draft = E.draft(ticket).value;
    const resource = E.look(ticket, draft, '');
    const look = useResource(resource).data;
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState(null); // 'meanwhile', or why the last save didn't
    // Save shows a moment after "See what changes", near where that was pressed: it waits, also when what it saves changes.
    const settled = U.useSettled(look ? `${look.fingerprint} ${JSON.stringify(look.diff || [])}` : '');
    const press = async () => {
      setBusy(true);
      try {
        const answer = await E.save(ticket);
        setNote(answer.saved ? null : answer.meanwhile && !answer.conflicts.length ? 'meanwhile' : answer.why || null);
        if (!answer.saved) E.look(ticket, E.draft(ticket).peek(), '').reload().catch((error) => WB.quiet(error, 'what saving changes'));
      } catch (error) {
        setNote(error.message);
      } finally {
        setBusy(false);
      }
    };
    if (!look) return html`<div class="tk-in"><p class="muted">Reading what changes…</p></div>`;
    const why = (note !== 'meanwhile' && note) || look.why;
    return html`<div class="tk-in">
      <div class="tk-eh"><button type="button" class="icon-button" aria-label="Back to the task" onClick=${() => E.back(ticket)}><${Icon} name="back" /></button>
        <h2>What changes in tasks.json</h2></div>
      ${note === 'meanwhile' && !look.conflicts?.length ? html`<div class="tk-note">tasks.json changed meanwhile. Look again.</div>` : null}
      ${(look.conflicts || []).map((conflict) => html`<${Conflict} key=${conflict.task} ticket=${ticket} conflict=${conflict} fingerprint=${look.fingerprint} />`)}
      ${(look.changes || []).map((change) => html`<${Change} key=${change.task} change=${change} />`)}
      ${look.diff?.length ? html`<${Diff} parts=${look.diff} />` : null}
      ${why ? html`<p class="tk-said" role="alert">${why}</p>` : null}
      <div class="tk-save-bar"><span class="muted">${look.where}</span><span class="spacer"></span>
        <button type="button" class="button" onClick=${() => E.back(ticket)}>Keep changing</button>
        <button type="button" class="button primary tk-save" disabled=${Boolean(busy || why || look.conflicts?.length || !look.diff?.length)}
          aria-busy=${busy ? 'true' : 'false'} onClick=${settled(press)}>Save tasks.json</button></div></div>`;
  }

  T.tasksUi.Save = Save;
})();

// The Run tab's Tasks column (ar-tab.js): the folder's .vscode/tasks.json as VS Code's Run Task offers it, with a
// search, the ones run lately first under Recent, then grouped by the words before their first colon ("Project: Build
// Runner" goes under Project). A click runs the task (its dependsOn first) in a run of its own, its log in the drawer (ar-drawer.js);
// while it runs its row has a spinner and Stop, and once it's ended, how it went (a click on either mark opens that
// run's log in the drawer). Before Run makes a task run before each Run (the configuration's preLaunchTask until you
// pick). Keys in the search: ↑↓ move,
// ↵ runs, Esc clears. A.TaskList({ ticket, opts, runs, choice }), A.BeforeChip({ ticket, choice }), A.taskName(label).

(() => {
  const { html, Icon, useState, useAction } = WB.ui;
  const A = WB.appRun;
  const RECENT = 3;

  const groupOf = (label) => (label.includes(':') ? label.slice(0, label.indexOf(':')).trim() : 'Tasks');
  const nameOf = (label) => (label.includes(':') ? label.slice(label.indexOf(':') + 1).trim() : label);

  function TaskList({ ticket, opts, runs, choice }) {
    const [term, setTerm] = useState('');
    const [at, setAt] = useState(-1);
    const go = useAction((label) => A.runTask(ticket, opts.folder, label));
    const tasks = opts.tasks || [];
    const wanted = term.trim().toLowerCase();
    const lastRun = (label) => runs.find((r) => r.kind === 'task' && r.label === label);
    const recent = wanted ? [] : [...new Set(runs.filter((r) => r.kind === 'task').map((r) => r.label))]
      .filter((label) => tasks.some((t) => t.label === label)).slice(0, RECENT);
    const shown = tasks.filter((t) => !recent.includes(t.label) && (!wanted || `${t.label} ${t.detail}`.toLowerCase().includes(wanted)));
    const order = [...recent.map((label) => tasks.find((t) => t.label === label)), ...shown];

    const onKey = (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setAt((n) => (n + (event.key === 'ArrowDown' ? 1 : -1) + order.length) % Math.max(1, order.length));
      } else if (event.key === 'Enter' && order[Math.max(0, at)]) {
        event.preventDefault();
        go.run(order[Math.max(0, at)].label);
      } else if (event.key === 'Escape' && term) {
        event.preventDefault();
        event.stopPropagation();
        setTerm('');
      }
    };

    const rows = [];
    let group = null;
    order.forEach((task, index) => {
      const heading = index < recent.length ? 'Recent' : groupOf(task.label);
      if (heading !== group) {
        group = heading;
        rows.push(html`<div class="ar-tk-group" key=${`g${index}${heading}`}>${heading}</div>`);
      }
      rows.push(html`<${Row} key=${`${index}${task.label}`} task=${task} last=${lastRun(task.label)} at=${index === at} ticket=${ticket}
        choice=${choice} busy=${go.busy} run=${() => go.run(task.label)} folder=${opts.folder} />`);
    });

    return html`<aside class="ar-tasks" aria-label="Tasks">
      <div class="ar-col-head">Tasks<span class="ar-col-count">${tasks.length || ''}</span></div>
      <label class="ar-tk-search"><${Icon} name="search" /><input type="search" placeholder="Search tasks" aria-label="Search tasks"
        value=${term} onInput=${(event) => { setTerm(event.target.value); setAt(-1); }} onKeyDown=${onKey} /></label>
      ${opts.tasksError ? html`<p class="ar-tk-note error-text">${opts.tasksError}</p>` : null}
      ${go.error ? html`<p class="ar-tk-note error-text">${go.error.message}</p>` : null}
      <div class="ar-tk-list" onMouseLeave=${() => setAt(-1)}>${rows.length ? rows : html`<p class="ar-tk-note">${tasks.length
        ? 'No task has those words.' : opts.tasksError ? '' : 'No tasks in .vscode/tasks.json.'}</p>`}</div>
      <div class="ar-tk-foot">${choice.before ? html`Before each Run: <b>${nameOf(choice.before)}</b>` : 'Nothing runs before Run.'}</div>
    </aside>`;
  }

  function Row({ task, last, at, ticket, choice, busy, run, folder }) {
    const live = A.isLive(last);
    const before = choice.before === task.label;
    const pinBefore = () => A.pick(ticket.project, 'before', before ? '' : task.label);
    return html`<div class=${`ar-tk-row${at ? ' is-at' : ''}${live ? ' is-live' : ''}`}>
      <button type="button" class="ar-tk-run" title=${live ? `${task.label} is running` : `Run ${task.label}`} disabled=${busy || live} onClick=${run}>
        ${live ? html`<span class="spinner"></span>` : html`<${Icon} name="play" />`}<span class="ar-tk-text"><span class="ar-tk-name">${nameOf(task.label)}</span>
        <span class="ar-tk-detail">${live ? `${nameOf(last.step || task.label)}…` : task.detail}</span></span></button>
      <span class="ar-tk-side">
        ${live ? html`<button type="button" class="ar-tk-outcome" title="Show its log" aria-label="Show its log"
          onClick=${() => A.openLog(folder, last.id)}><${Icon} name="chevron" /></button><${StopTask} id=${last.id} />` : last ? html`<${Outcome} run=${last} folder=${folder} />` : null}
        <button type="button" class=${`ar-tk-pin${before ? ' on' : ''}`} aria-pressed=${before ? 'true' : 'false'}
          title=${before ? 'Runs before each Run: click to stop that' : 'Run this before each Run'} onClick=${pinBefore}>Before Run</button>
      </span>
    </div>`;
  }

  function StopTask({ id }) {
    const stop = useAction(() => A.stop(id));
    return html`<button type="button" class="ar-tk-stop" title="Stop this task" aria-label="Stop this task" disabled=${stop.busy}
      onClick=${() => stop.run()}><${Icon} name="stop" /></button>`;
  }

  // How its last run went: a click shows that run in the console.
  const MARKS = { done: '✓', failed: '✕', stopped: '■' };
  function Outcome({ run, folder }) {
    return html`<button type="button" class=${`ar-tk-outcome is-${run.state}`} title=${`${run.state === 'done' ? 'Done' : run.state === 'failed' ? 'Failed' : 'Stopped'}: show its log`}
      onClick=${() => A.openLog(folder, run.id)}>${MARKS[run.state] || ''}</button>`;
  }

  // The task picked to run before each Run, beside the configuration; × stops that.
  function BeforeChip({ ticket, choice }) {
    if (!choice.before) return null;
    return html`<span class="chip ar-before" title=${`Runs ${choice.before} (from tasks.json) before flutter run`}>
      then ${nameOf(choice.before)}<button type="button" class="ar-before-x" aria-label="Don't run it before Run"
        onClick=${() => A.pick(ticket.project, 'before', '')}><${Icon} name="x" /></button></span>`;
  }

  Object.assign(A, { TaskList, BeforeChip, taskName: nameOf });
})();

// Tasks' first screen (docs/ticket-revamp/specs/tasks.md, "Finding and running"): Find a task, where they run, the recent runs, the tasks by
// row with the rest folded, and the question before a run. A flow's steps show at the bottom while you point at or focus its button.
//   <U.List ticket data runTask asking />

(() => {
  const { html, useEffect, useRef, useState, useResource, useEscape, Icon } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const U = T.tasksUi;
  const W = WB.tasksWords;
  const TYPING = WB.ESCAPE.typing - 1;

  function Button({ button, ticket, runs, runTask, peek, settled }) {
    const live = runs.find((run) => S.live(run) && run.label === button.label);
    const time = W.short(button.time);
    const show = () => peek(button.steps.length > 1 ? button : null);
    if (button.pc) {
      return html`<button type="button" class="tk-t" disabled title="Needs a PC">${button.button}<span class="tk-d">Needs a PC</span></button>`;
    }
    if (button.locked) {
      return html`<button type="button" class="tk-t tk-locked" data-line=${button.locked} aria-label=${`${button.label}: ${button.locked}. Opens tasks.json in VS Code`}
        onClick=${() => S.open(ticket).catch((error) => WB.toast(WB.esc(error.message), 'error'))}><${Icon} name="lock" />${button.button}</button>`;
    }
    const press = live ? () => S.openLog(ticket, live.id) : settled((event) => runTask(button.label, event.currentTarget));
    return html`<button type="button" class=${`tk-t${live ? ' is-live' : ''}`} data-task=${button.label} aria-label=${button.label}
        onClick=${press} onMouseEnter=${show} onFocus=${show} onMouseLeave=${() => peek(null)} onBlur=${() => peek(null)}>
      ${live ? html`<${U.Mark} state="running" />` : html`<${U.Play} />`}<span class="tk-tn">${button.button}</span>${!live && time ? html`<span class="tk-d">${time}</span>` : null}</button>`;
  }

  function Rows({ rows, folded, project, ...rest }) {
    const unfolded = S.unfolded(project);
    const open = unfolded.value;
    const shown = rows.map((row) => ({ ...row, tasks: row.tasks.filter((each) => open || each.front) })).filter((row) => row.tasks.length);
    return html`<div class="tk-tab">${shown.map((row) => html`<${Row} key=${row.name} row=${row} ...${rest} />`)}</div>
      ${folded ? html`<button type="button" class="link-button tk-more" aria-expanded=${open ? 'true' : 'false'} onClick=${() => { unfolded.value = !open; }}>
        <${Icon} name="chevron" />${open ? 'Fewer: only the flows' : `${folded} more, the single steps and Windows`}</button>` : null}`;
  }

  const Row = ({ row, ...rest }) => html`<h3 class="tk-row">${row.name}</h3><div class="tk-ts">${row.tasks.map((button) => html`<${Button} key=${button.label} button=${button} ...${rest} />`)}</div>`;

  function Found({ words, buttons, mark, runTask, ticket }) {
    const found = W.find(buttons, words);
    // The results move as you type: a press lands only on what has stood still a moment. Enter isn't a press and runs at once.
    const settled = U.useSettled(found.map((button) => button.label).join('\n'));
    if (!found.length) return html`<p class="muted tk-none">No task has those words.</p>`;
    return html`<div class="tk-res" role="listbox" aria-label="Tasks found">${found.map((button, n) => html`<button type="button" key=${button.label} role="option"
        aria-selected=${n === mark ? 'true' : 'false'} class=${`tk-rs${n === mark ? ' on' : ''}`} disabled=${Boolean(button.pc)}
        onClick=${settled((event) => (button.locked ? S.open(ticket) : runTask(button.label, event.currentTarget)))}>
      <span>${W.marks(button.label, words).map((part, k) => (part.on ? html`<mark key=${k}>${part.text}</mark>` : part.text))}</span>
      <span class="muted small">${button.pc ? 'Needs a PC' : button.locked || (button.steps.length > 1 ? `${button.steps.length} steps` : '')}</span></button>`)}</div>`;
  }

  function Peek({ button }) {
    if (!button) return html`<div class="tk-peek" aria-hidden="true"></div>`;
    return html`<div class="tk-peek" aria-hidden="true"><ol class="tk-mini">${button.steps.map((step, n) => html`<li key=${`${n} ${step}`}>${step}</li>`)}</ol></div>`;
  }

  function Nowhere({ ticket, where }) {
    const F = T.frame;
    if (where.kind === 'nobranch') {
      return html`<div class="tk-empty"><b>No branch yet</b><span class="muted">Tasks run where #${where.iid}'s branch is checked out.</span>
        <button type="button" class="button primary" onClick=${() => { F.close(); WB.openChat({ key: WB.ticketKey(ticket) }); }}>Make the branch</button></div>`;
    }
    return html`<div class="tk-empty"><b>${where.why}</b>
      ${where.kind === 'nofolder' && F.can('git') ? html`<button type="button" class="button" onClick=${() => F.show('git')}>Open its worktree</button>` : null}</div>`;
  }

  function List({ ticket, data, runTask, edited }) {
    const runsData = useResource(S.runs(ticket)).data;
    const runs = runsData?.runs || [];
    const [words, setWords] = useState('');
    const [mark, setMark] = useState(0);
    const [peeked, peek] = useState(null);
    const input = useRef(null);
    const settled = U.useSettled((runsData?.recent || []).join());
    useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
    // Escape clears the words; in the empty box it closes the screen at once, as the box only has the focus because the screen opened.
    useEscape(TYPING, () => {
      if (words) {
        setWords('');
        return true;
      }
      if (document.activeElement !== input.current) return false;
      T.frame.close();
      return true;
    });
    const buttons = data.rows.flatMap((row) => row.tasks);
    const run = (label, anchor) => { setWords(''); runTask(label, anchor); };
    const keys = (event) => {
      const found = W.find(buttons, words);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setMark((now) => Math.max(0, Math.min(found.length - 1, now + (event.key === 'ArrowDown' ? 1 : -1))));
      } else if (event.key === 'Enter' && found[mark] && !found[mark].pc) {
        event.preventDefault();
        if (found[mark].locked) S.open(ticket);
        else run(found[mark].label, input.current);
      }
    };
    const where = data.where;
    const head = html`<div class="tk-top">
      <label class="tk-find"><${Icon} name="search" /><input type="search" ref=${input} placeholder="Find a task" aria-label="Find a task" value=${words}
        disabled=${!where.folder} onInput=${(event) => { setWords(event.target.value); setMark(0); }} onKeyDown=${keys} /></label>
      <${U.Where} where=${where} file=${data.file} /><span class="spacer"></span>
      ${data.file?.has && !data.file.error ? html`<button type="button" class="button quiet" onClick=${() => T.tasksEdit.go(ticket, 'change')}><${U.Glyph} name="pen" />Change tasks</button>` : null}</div>`;
    let body;
    if (!where.folder) body = html`<${Nowhere} ticket=${ticket} where=${where} />`;
    else if (data.file?.error) {
      body = html`<div class="tk-empty"><b>tasks.json can't be read</b><span class="muted tk-error">${data.file.error}</span>
        <button type="button" class="button" onClick=${() => S.open(ticket)}>Open in VS Code</button></div>`;
    } else if (!data.file?.has || !buttons.length) {
      body = html`<div class="tk-empty"><b>${where.project} has no tasks yet</b>
        <button type="button" class="button" onClick=${() => U.newTask(ticket, data)}>New task</button></div>`;
    } else if (words) body = html`<${Found} words=${words} buttons=${buttons} mark=${mark} runTask=${run} ticket=${ticket} />`;
    else body = html`<${Rows} rows=${data.rows} folded=${data.folded} project=${where.project} ticket=${ticket} runs=${runs} runTask=${run} peek=${peek} settled=${settled} />`;
    return html`<div class="tk-in">${head}
      ${edited ? html`<div class="tk-note">You have changes to tasks.json that aren't saved. Tasks run as they were.
        <button type="button" class="link-button" onClick=${() => T.tasksEdit.go(ticket, 'edit')}>Go on changing</button></div>` : null}
      <${U.Recent} ticket=${ticket} usual=${data.usual} runTask=${run} />${body}</div>
      <${Peek} button=${words ? null : peeked} />`;
  }

  U.List = List;
})();

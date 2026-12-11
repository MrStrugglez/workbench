// One step in the task log (docs/ticket-revamp/specs/tasks.md, "The log", rules 37 to 42): its mark, name, time and plain line; unfolded, the
// error with its file and line and the code round it, 💪 and Run again from this step, then the command and its output (the last 10 lines
// of a long one, "Show 7 earlier lines"), Copy output, Show in Finder.

(() => {
  const { html, useRef, useResource, useState, Icon, Arm } = WB.ui;
  const T = WB.tickets;
  const S = T.tasksApp;
  const U = T.tasksUi;
  const W = WB.tasksWords;
  const FOLD_OVER = 13;
  const SHOWN = 10;
  const COLOURS = /\x1b\[[0-9;?]*[A-Za-z]/g;
  const SAD = /error|failed|failure|exception/i;
  const fail = (error) => WB.toast(WB.esc(error.message), 'error');

  function Output({ ticket, run, n, step }) {
    const read = useResource(S.output(ticket, run.id, n, step.state)).data;
    // The step's state is in the key, so the last text stays until the new answer comes.
    const last = useRef(null);
    if (read) last.current = read;
    const state = read || last.current;
    const [whole, setWhole] = useState(false);
    if (!state) return html`<pre class="tk-out muted">Reading the output…</pre>`;
    if (state.gone) return html`<pre class="tk-out muted">This output is no longer kept.</pre>`;
    const lines = (state.text || '').replace(COLOURS, '').replace(/\r(?!\n)/g, '\n').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    const [command, ...rest] = lines[0]?.startsWith('$ ') ? lines : [`$ ${step.said}`, ...lines];
    const hidden = !whole && rest.length > FOLD_OVER ? rest.length - SHOWN : 0;
    const shown = rest.slice(hidden);
    const copy = () => WB.logCopy([command.slice(2), ...rest].join('\n'), 'the output');
    return html`<pre class="tk-out" data-live=${step.state === 'run' ? 'true' : 'false'}><span class="tk-c">${hidden ? command : `${command}\n`}</span>${hidden ? html`<button type="button" class="link-button tk-earlier" onClick=${() => setWhole(true)}>Show ${hidden} earlier line${hidden === 1 ? '' : 's'}</button>` : null}${shown.map((line, k) => html`<span key=${k} class=${SAD.test(line) ? 'tk-e' : ''}>${`${line}\n`}</span>`)}</pre>
      <div class="tk-out-do"><button type="button" class="button small" onClick=${copy}><${Icon} name="copy" />Copy output</button>
        ${step.saved ? html`<button type="button" class="button small" onClick=${() => S.open(ticket, { finder: true, run: run.id, step: n }).catch(fail)}><${Icon} name="folder" />Show in Finder</button>` : null}</div>`;
  }

  function Problem({ ticket, run, n, step, again, handed, runAgain }) {
    const error = step.error || {};
    const message = (error.lines?.length > 1 ? error.lines.slice(1).join('\n') : error.lines?.[0] || step.line || '').replace(/^Error:\s*/, '');
    const file = error.file ? WB.vscodeUrl(`${run.folder}/${error.file}`, error.at) : null;
    const from = again?.from === n;
    const settled = U.useSettled(`${run.id} ${from}`);
    return html`<div class="tk-err">
      <div class="tk-err-m"><b>${message}</b>${error.more ? html`<span class="muted small">and ${error.more} more</span>` : null}
        ${file ? html`<a class="tk-file" href=${file} title="Open it in VS Code there">${error.file}:${error.at}</a>` : null}</div>
      ${error.code?.length ? html`<div class="tk-code">${error.code.map((line) => html`<div key=${line.n} class=${line.hit ? 'hit' : ''}><i>${line.n}</i><span>${line.text}</span></div>`)}</div>` : null}
      <div class="tk-err-do">${handed
        ? html`<button type="button" class="button small" onClick=${() => WB.sidePanel.close()}>Claude has it. See the chat</button>`
        : html`<${Arm} job="fix" about=${`${run.label} failed at ${step.label}`} line="Sends this failure to the ticket's chat: Claude finds the cause and fixes it"
            task=${() => S.hand(ticket, run)} />`}
        ${from ? html`<button type="button" class="button small" onClick=${settled((event) => runAgain(event.currentTarget, n))}><${U.Play} />Run again from step ${n + 1}</button>` : null}</div></div>`;
  }

  function Step({ ticket, run, n, step, open, toggle, again, handed, runAgain }) {
    const time = step.state === 'kept' ? 'kept' : step.took != null ? W.time(step.took) : '';
    const word = W.STEP_WORD[step.state];
    const line = step.state === 'run' ? 'Running' : step.state === 'skip' ? "Didn't run" : step.state === 'stopped' ? 'Stopped' : step.line;
    return html`<li class=${`tk-s is-${step.state}`} data-step=${n}>
      <${U.Mark} state=${step.state} label=${word} />
      <button type="button" class="tk-sh" aria-expanded=${open ? 'true' : 'false'} onClick=${toggle}>
        <b>${step.label}</b><span class="tk-took">${time}</span><${Icon} name="chevron" />
        ${line ? html`<span class="tk-y">${line}</span>` : null}</button>
      ${open ? html`<div class="tk-bd">
        ${step.state === 'bad' ? html`<${Problem} ticket=${ticket} run=${run} n=${n} step=${step} again=${again} handed=${handed} runAgain=${runAgain} />` : null}
        ${step.state === 'skip' || step.state === 'wait' ? null : html`<${Output} ticket=${ticket} run=${run} n=${n} step=${step} />`}</div>` : null}</li>`;
  }

  U.LogStep = Step;
})();

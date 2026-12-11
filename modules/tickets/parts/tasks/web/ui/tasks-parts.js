// Small parts of Tasks' screens and log (docs/ticket-revamp/specs/tasks.md): a run's or step's mark, the question asked before a run (under
// the pressed button; focus on "Don't run"; Escape or a press beside it means don't run, and the focus goes back), and useSettled: a button
// that appeared or moved ignores presses for a moment. On WB.tickets.tasksUi.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useState, useEscape } = WB.ui;
  const S = WB.tickets.tasksApp;
  const U = (WB.tickets.tasksUi = {});
  const SETTLE_MS = 650;
  const ASK_ESCAPE = 15;
  const MARK = { done: 'done', running: 'run', failed: 'bad', stopped: 'stopped', run: 'run', bad: 'bad', kept: 'done', skip: 'skip', wait: 'wait' };

  U.useSettled = (print) => {
    const since = useRef({ print, at: Date.now() });
    if (since.current.print !== print) since.current = { print, at: Date.now() };
    return (press) => (...args) => (Date.now() - since.current.at > SETTLE_MS ? press(...args) : undefined);
  };

  U.Mark = ({ state, label }) => html`<svg class=${`tk-mark tk-${MARK[state] || 'wait'}`} role="img" aria-label=${label || WB.tasksWords.STEP_WORD[state] || state}>
    <use href=${`#i-task-${MARK[state] || 'wait'}`} /></svg>`;

  U.Play = () => html`<svg class="tk-play" aria-hidden="true"><use href="#i-task-play" /></svg>`;
  U.Glyph = ({ name }) => html`<svg class="icon" aria-hidden="true"><use href=${`#i-task-${name}`} /></svg>`;

  // The question: { title, lines, yes } under `anchor`; yes() runs, no() doesn't.
  U.Ask = ({ question, anchor, yes, no }) => {
    const box = useRef(null);
    const [at, setAt] = useState(null);
    const [busy, setBusy] = useState(false);
    useEscape(ASK_ESCAPE, () => no(true));
    useLayoutEffect(() => {
      if (!anchor.isConnected) {
        no(false);
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const height = box.current.offsetHeight;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - box.current.offsetWidth - 8));
      setAt({ left, top: rect.bottom + height + 12 > window.innerHeight ? rect.top - height - 6 : rect.bottom + 6 });
    }, [anchor]);
    // Hidden until placed, and a hidden button can't take the focus. A new question in its place (a yes that met a new reason)
    // takes the focus back too, and its yes waits a moment: a second press never answers a question not yet seen.
    const asked = question.reasons.join('\n');
    const settled = U.useSettled(asked);
    useEffect(() => {
      if (at) box.current.querySelector('.tk-no')?.focus({ preventScroll: true });
    }, [Boolean(at), asked]);
    useEffect(() => {
      const away = (event) => { if (!box.current?.contains(event.target)) no(false); };
      document.addEventListener('pointerdown', away, true);
      return () => document.removeEventListener('pointerdown', away, true);
    }, []);
    const press = async () => {
      if (busy) return;
      setBusy(true);
      try {
        await yes();
      } finally {
        setBusy(false);
      }
    };
    return html`<div class="tk-ask" role="alertdialog" aria-label=${question.title} ref=${box}
        style=${at ? `left:${at.left}px;top:${at.top}px` : 'visibility:hidden'}>
      <b>${question.title}</b>
      ${question.lines.map((line) => html`<span class="muted small" key=${line}>${line}</span>`)}
      <div class="tk-ask-do"><button type="button" class="button primary" disabled=${busy} aria-busy=${busy ? 'true' : 'false'} onClick=${settled(press)}>${question.yes}</button>
        <button type="button" class="button tk-no" onClick=${() => no(true)}>Don't run</button></div></div>`;
  };

  // Running a task from a button: the question when the server asks, the log on the new run.
  U.useRunning = (ticket) => {
    const [asking, setAsking] = useState(null);
    const fail = (error) => WB.toast(WB.esc(error.message), 'error');
    const started = (answer, anchor, label, more) => {
      if (answer.asks) {
        // A question whose button has gone (another page, another ticket) isn't asked: nothing ran. `more` (again, from) goes
        // with the question, so the yes runs what was asked about.
        setAsking(anchor?.isConnected ? { question: answer.asks, anchor, label, more } : null);
        return;
      }
      setAsking(null);
      // An answer that comes once you've gone to another ticket opens nothing there.
      if (WB.tickets.frame.at.peek()?.key === WB.ticketKey(ticket)) S.openLog(ticket, answer.run.id, anchor);
    };
    const runTask = (label, anchor, more = {}) => S.run(ticket, label, more).then((answer) => started(answer, anchor, label, more), fail);
    const yes = () => S.run(ticket, asking.label, { ...asking.more, yes: asking.question.reasons })
      .then((answer) => started(answer, asking.anchor, asking.label, asking.more), (error) => {
      setAsking(null);
      fail(error);
    });
    const no = (back) => {
      const anchor = asking?.anchor;
      setAsking(null);
      if (back && anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
    return { runTask, asking, yes, no };
  };

  // "Runs in #355's worktree" with the path on hover.
  U.Where = ({ where, file }) => {
    if (!where?.folder) return null;
    const mine = where.place === 'clone' ? html`Runs in <b>your clone</b>, where #${where.iid}'s branch is now` : html`Runs in <b>#${where.iid}'s worktree</b>`;
    return html`<span class="tk-where" title=${where.folder}><svg class="icon" aria-hidden="true"><use href="#i-worktree" /></svg>
      <span>${mine}${file?.fromClone ? ", with your clone's tasks" : ''}</span></span>`;
  };
})();

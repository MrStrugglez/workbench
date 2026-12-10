// A ticket's state and next step, drawn alike wherever they show (docs/ticket-revamp/specs/my-tickets.md): StateChips, NextStep,
// Running, Found (typed words marked), and on the ticket's screen StateLine, whose next step is a button.

(() => {
  const { html, useMemo, Html, Icon } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const F = T.frame;
  const { STATES, STATE_NAMES, pieces, kindOf, more, lines } = T.my;

  // Four chips: those before dim, the ticket's bright, those ahead outlined. `big` on screens; `old` while GitLab can't be asked.
  function StateChips({ state, big, old, children }) {
    const at = STATES.indexOf(state);
    const place = (n) => (n < at ? 'before' : n === at ? 'here' : 'ahead');
    return html`<span class=${`mt-state is-${state}${big ? ' is-big' : ''}${old ? ' is-old' : ''}`}><span class="chips" aria-hidden="true">
      ${STATES.map((each, n) => html`<i key=${each} class=${`mt-${place(n)}`}></i>`)}</span>${children || STATE_NAMES[state]}</span>`;
  }

  const Found = ({ text, typed }) => pieces(text, typed || '').map(({ text: piece, found }) => (found ? html`<mark>${piece}</mark>` : piece));

  function GloopDot() {
    const drawn = useMemo(() => WB.gloop.html('working', { size: 14 }), []);
    return html`<${Html} tag="span" class="mt-gloop" html=${drawn} />`;
  }

  function NextStep({ row, typed }) {
    const [first] = row.next.lines;
    if (!first) return html`<span class="mt-unknown" aria-label="Next step not known yet"></span>`;
    const look = row.next.stuck ? ' is-stuck' : row.next.who === 'you' ? '' : ' is-waiting';
    return html`<span class=${`mt-next${look}`}>${row.next.who === 'claude' ? html`<${GloopDot} />` : null}
      <span class="mt-says"><${Found} text=${first.text} typed=${typed} /></span>${more(row) ? html`<small>+${more(row)}</small>` : null}</span>`;
  }

  const Running = ({ row, typed }) => (row.running ? html`<span class="mt-running" title=${`Its app runs on ${row.running}`}><i></i><span><${Found} text=${row.running} typed=${typed} /></span></span>` : null);

  // Opening the next step's place

  const focusOn = (find) => requestAnimationFrame(() => find()?.focus());

  // A chat that isn't on screen yet takes a moment to show its question, or how to start the ticket.
  const LOOKS = 20;
  const LOOK_MS = 100;
  const question = () => [...document.querySelectorAll('#chat .permission')].reverse()
    .map((card) => card.querySelector('.q-option, .permission-actions button:not(:disabled)')).find(Boolean);
  const startButton = () => document.querySelector('#chat [data-handoff]');
  function focusOnceThere(find, left = LOOKS) {
    const found = find();
    if (found || !left) (found || WB.$('chat-input')).focus();
    else setTimeout(focusOnceThere, LOOK_MS, find, left - 1);
  }

  function toChat(key) {
    F.close();
    const chat = T.chats.peek().find((each) => each.ticket === key && each.waiting > 0);
    WB.openChat({ key, chatId: chat?.id });
    if (chat) requestAnimationFrame(() => focusOnceThere(question));
    else focusOn(() => WB.$('chat-input'));
  }

  function toStart(key) {
    F.close();
    WB.openChat({ key });
    requestAnimationFrame(() => focusOnceThere(startButton));
  }

  const OPENS = {
    chat: toChat,
    start: toStart,
    git: () => F.show('git'),
    pipelines: () => F.show('pipelines'),
    mr: () => F.show('mr'),
    comments: (key, kind) => { if (F.centre()?.comments) F.centre().comments(key, kind); else F.go('comments'); },
    since: () => F.go('since'),
    ticket: (key, kind) => focusOn(() => document.querySelector(kind === 'hand' ? '[data-hand]' : '[data-close]')),
  };
  T.openNext = (row) => OPENS[row.next.lines[0]?.opens]?.(row.key, kindOf(row));

  function StateLine({ ticket }) {
    const row = T.mineRow(WB.ticketKey(ticket));
    if (!row) return null;
    const yours = row.next.who === 'you' && row.next.lines.length;
    return html`<div class="mt-line"><${StateChips} state=${row.state} big old=${Boolean(T.mine.state.value.data?.problem)} />
      ${yours ? html`<b class=${`mt-you${row.next.stuck ? ' is-stuck' : ''}`}>You</b>` : null}
      <button type="button" class="mt-step" disabled=${!row.next.lines.length} data-line=${more(row) ? lines(row).join('\n') : null} onClick=${() => T.openNext(row)}><${NextStep} row=${row} /></button></div>`;
  }

  Object.assign(T, { StateChips, GloopDot, NextStep, Running, Found, StateLine, Columns: () => html`<${Icon} name="columns" />` });
})();

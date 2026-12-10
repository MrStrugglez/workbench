// The left of the ticket page's bar: the square My tickets tab with the amber strip under it (another ticket is stuck on you),
// and the large tab of the open ticket with its state and next step.

(() => {
  const { html, useEffect, useLayoutEffect, useRef, useState, useEscape, Icon } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const drop = T.drop;
  const { kindOf, lines, about } = T.my;
  const WHY = { ask: 'question', conflicts: 'two-ways', behind: 'two-ways', pipeline: 'x', changes: 'chat', answer: 'chat' };
  const ELSEWHERE = '.backdrop, .menu, .dd-panel, .toast';

  function focusSquare() {
    document.querySelector('.tf-list > .tf-tab')?.focus({ preventScroll: true });
  }

  // One thing at a time: a page of it, the filter, then the dropdown.
  function back() {
    if (drop.page.peek() !== 'list') drop.page.value = 'list';
    else if (drop.typed.peek()) drop.type('');
    else {
      drop.hide();
      focusSquare();
    }
  }

  function useClosing(cell, open) {
    useEscape(open ? WB.ESCAPE.list : null, back);
    useEffect(() => {
      if (!open) return undefined;
      const outside = (event) => { if (!cell.current.contains(event.target) && !event.target.closest(ELSEWHERE)) drop.hide(); };
      document.addEventListener('pointerdown', outside);
      return () => document.removeEventListener('pointerdown', outside);
    }, [open]);
  }

  // Everything under the bar, darkened; the bar stays lit.
  function Shade() {
    const shade = useRef(null);
    const [top, setTop] = useState(65);
    useLayoutEffect(() => setTop(shade.current.closest('.tf-bar').getBoundingClientRect().bottom), []);
    return html`<div class="mt-shade" ref=${shade} style=${{ top: `${top}px` }} onClick=${drop.hide}></div>`;
  }

  function Strip() {
    const strip = drop.strip.value;
    useEffect(() => () => drop.holdStrip(false), []);
    if (!strip) return null;
    const { row, all } = strip;
    const hold = () => drop.holdStrip(true);
    const letGo = (event) => {
      const button = event.currentTarget;
      if (event.type === 'blur' ? !button.matches(':hover') : document.activeElement !== button) drop.holdStrip(false);
    };
    return html`<button type="button" class="mt-strip" data-line-title="Stuck on you (Y)" data-line=${all.map((each) => `#${each.iid} ${each.title}\n${lines(each)[0]}`).join('\n\n')}
      onPointerEnter=${hold} onFocus=${hold} onPointerLeave=${letGo} onBlur=${letGo} onClick=${() => drop.go(row.key)}>
      <${Icon} name=${WHY[kindOf(row)] || 'question'} /><b>#${row.iid}</b>${all.length > 1 ? html`<span>+${all.length - 1}</span>` : null}</button>`;
  }

  function ListTab() {
    const cell = useRef(null);
    const open = drop.open.value;
    useClosing(cell, open);
    return html`<div class=${`tf-cell tf-list${open ? ' on' : ''}`} ref=${cell}>
      <button type="button" class="tf-tab" aria-expanded=${open ? 'true' : 'false'} title="My tickets (O)" onClick=${drop.toggle}>
        <span><${Icon} name="tickets" /><${Icon} name="chevron" /></span>My tickets</button>
      <${Strip} />
      ${open ? html`<${Shade} /><div class="tf-drop"><${T.DropPage} /></div>` : null}
    </div>`;
  }

  // The open ticket's tab

  function useTicketTab({ ticket }) {
    const row = T.mineRow(WB.ticketKey(ticket));
    return { line: row ? about(row) : `#${ticket.iid} ${ticket.title}` };
  }

  function TicketTab({ ticket }) {
    const row = T.mineRow(WB.ticketKey(ticket));
    const problem = T.mine.state.value.data?.problem;
    return html`<span class="mt-tab">
      <span class="mt-tab-state">${row ? html`<${T.StateChips} state=${row.state} old=${Boolean(problem)} />` : null}${problem ? html`<${Icon} name="cloud-off" />` : null}</span>
      <span class="mt-tab-next">${T.sheet(ticket).unsaved.value ? html`<span class="mt-next" data-not-saved>Text not saved</span>` : row ? html`<${T.NextStep} row=${row} />` : null}</span>
      <span class="mt-tab-title"><em>#${ticket.iid}</em> ${ticket.title}</span></span>`;
  }

  // Before the first answer, the number in the address; without any ticket, that.
  function NoTicketTab({ none }) {
    const at = T.frame.at.value;
    return html`<div class="tf-cell tf-wide mt-none"><span class="tf-tab">${none ? 'No ticket' : at ? `#${at.iid}` : ''}</span></div>`;
  }

  // After picking a ticket the focus goes to its diff, or to the square when it has none, unless you're somewhere already.
  function useArriving(key, ready) {
    useEffect(() => {
      if (!ready || drop.arriving.peek() !== key) return;
      drop.arriving.value = null;
      const now = document.activeElement;
      if (now && now !== document.body) return;
      const diff = document.querySelector('.tf-centre:not(.tf-text)');
      if (diff) diff.focus({ preventScroll: true });
      else focusSquare();
    }, [key, ready]);
  }

  function toStuck() {
    const strip = drop.strip.peek();
    WB.sidePanel.close();
    if (strip) drop.go(strip.row.key);
    else WB.toast('No other ticket is stuck on you');
  }

  WB.fill('ticket.keys', { id: 'my-tickets', order: 80, keys: [
    { press: 'o', beside: true, label: 'My tickets', run: () => { WB.sidePanel.close(); drop.toggle(); } },
    { press: 'y', beside: true, label: 'The ticket that’s stuck on you', run: toStuck },
  ] });

  T.paletteHint = (ticket) => {
    const row = T.mineRow(WB.ticketKey(ticket));
    return row && [T.my.STATE_NAMES[row.state], lines(row)[0], T.my.projectOf(row)].filter(Boolean).join(' · ');
  };

  Object.assign(T, { ListTab, TicketTab, useTicketTab, NoTicketTab, useArriving });
})();

// The Board's columns and cards (boards.js puts them in the page): Open, then the board's lists, then Closed to drop
// a ticket on. Drag a card to another column to move it; the column under it lights up. Cards are keyed by ticket and
// columns by name, so a refresh never resets a column's scroll or breaks a drag or a hover.
//   <${WB.boardCards.Columns} data ages shown busy writes on=${{ move, take, close, open }} />

(() => {
  const { html, useState, Icon, Html, Ago } = WB.ui;
  const keyOf = (ticket) => `${ticket.projectId}-${ticket.iid}`;
  const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('');

  function Who({ ticket }) {
    if (!ticket.assignees.length) return html`<span class="bv-who muted">Unassigned</span>`;
    const more = ticket.assignees.length > 1 ? ` +${ticket.assignees.length - 1}` : '';
    return html`${ticket.assignees.map((a, n) => html`<span key=${n} class=${`bv-avatar${ticket.mine ? ' bv-me' : ''}`} title=${a.name}>${initials(a.name)}</span>`)}
      <span class="bv-who">${ticket.mine ? 'You' : ticket.assignees[0].name}${more}</span>`;
  }

  function Card({ ticket, ages, busy, writes, dragging, on }) {
    const stop = (fn) => (event) => {
      event.stopPropagation();
      if (!busy) fn(ticket);
    };
    const action = busy ? html`<span class="spinner"></span>`
      : !ticket.assignees.length ? html`<button type="button" class="button small primary" data-take onClick=${stop(on.take)}>Pick up</button>`
      : ticket.mine ? html`<button type="button" class="link-button small" data-open-ticket>Open</button>` : null;
    const labels = ticket.labels.slice(0, 3).map(WB.labelChip).join('')
      + (ticket.labels.length > 3 ? `<span class="muted small">+${ticket.labels.length - 3}</span>` : '');
    return html`<article class=${`bv-card${ticket.mine ? ' bv-mine' : ''}${busy ? ' bv-busy' : ''}${dragging ? ' bv-dragging' : ''}`}
        draggable=${busy ? 'false' : 'true'} data-key=${keyOf(ticket)} title=${`#${ticket.iid} ${ticket.title}`}
        onClick=${() => !busy && on.open(ticket)}>
      <div class="bv-top"><div class="bv-title"><span class="muted">#${ticket.iid}</span> ${ticket.title}</div><${WB.boardAges.Age} ages=${ages} ticket=${ticket} /></div>
      ${busy || !writes ? null : html`<button type="button" class="icon-button bv-close" data-close title=${`Close #${ticket.iid}`} onClick=${stop(on.close)}><${Icon} name="x" /></button>`}
      ${ticket.labels.length ? html`<${Html} class="bv-labels" html=${labels} />` : null}
      <footer class="bv-foot"><${Who} ticket=${ticket} /><span class="bv-when muted"><${Ago} at=${ticket.updatedAt} /></span>${action}</footer>
    </article>`;
  }

  function Column({ step, cards, over, drag, children }) {
    return html`<section class=${`bv-col${step.name === 'closed' ? ' bv-closed' : ''}${over === step.name ? ' bv-drop' : ''}`} data-column=${step.name}
        style=${step.color ? `--col: ${step.color}` : null} onDragOver=${(event) => drag.hover(event, step.name)} onDrop=${(event) => drag.drop(event, step.name)}>
      ${children}
      <div class="bv-cards">${cards}</div>
    </section>`;
  }

  // Dragging: what's dragged and the column under it, as state, so a redraw while dragging keeps both.
  function useDrag(byKey, move) {
    const [dragged, setDragged] = useState(null);
    const [over, setOver] = useState(null);
    const end = () => {
      setDragged(null);
      setOver(null);
    };
    return {
      dragged,
      over,
      start(event) {
        const card = event.target.closest?.('.bv-card');
        if (!card) return;
        event.dataTransfer.setData('text/plain', card.dataset.key);
        event.dataTransfer.effectAllowed = 'move';
        // Dimmed a frame later, so the picture being dragged isn't.
        requestAnimationFrame(() => setDragged(card.dataset.key));
      },
      hover(event, column) {
        event.preventDefault();
        if (over !== column) setOver(column);
      },
      drop(event, column) {
        event.preventDefault();
        const ticket = byKey(event.dataTransfer.getData('text/plain'));
        end();
        if (ticket) move(ticket, column);
      },
      end,
    };
  }

  function Columns({ data, ages, shown, busy, writes, on }) {
    const byKey = (key) => data.issues.find((t) => keyOf(t) === key);
    const drag = useDrag(byKey, on.move);
    const steps = [{ name: 'open', label: 'Open', color: null }, ...data.columns.map((c) => ({ name: c.name, label: c.name, color: c.color }))];
    const visible = data.issues.filter(shown);
    return html`<div class="bv-columns" onDragStart=${drag.start} onDragEnd=${drag.end}>
      ${steps.map((step) => {
        const cards = visible.filter((t) => t.column === step.name);
        return html`<${Column} key=${step.name} step=${step} over=${drag.over} drag=${drag}
            cards=${cards.length ? cards.map((t) => html`<${Card} key=${keyOf(t)} ticket=${t} ages=${ages} busy=${busy.has(keyOf(t))}
              writes=${writes} dragging=${drag.dragged === keyOf(t)} on=${on} />`) : html`<p class="bv-empty">Nothing here</p>`}>
          <header class="bv-col-head"><span class="bv-dot"></span><span class="bv-col-name" title=${step.label}>${step.label}</span><span class="bv-count">${cards.length}</span></header>
        <//>`;
      })}
      <${Column} key="closed" step=${{ name: 'closed' }} over=${drag.over} drag=${drag} cards=${html`<p class="bv-empty">Drop a ticket here to close it</p>`}>
        <header class="bv-col-head"><${Icon} name="x" /><span class="bv-col-name">Closed</span></header>
      <//>
    </div>`;
  }

  WB.boardCards = { Columns, keyOf };
})();

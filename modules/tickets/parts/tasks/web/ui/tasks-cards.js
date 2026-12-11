// A task's steps as cards, four to a row (docs/ticket-revamp/specs/tasks.md, "Changing a task", rule 13): a card chooses the step; drag one
// by its handle, or press the arrows on it, to move it, also to another row, with a green line where it goes, Escape dropping the drag; ✕
// takes it out of this task. The task's own command is the last card and stays where it is. Focus stays on the handle.
//   <U.Cards cards chosen choose move remove />   a card: { key, name, command, steps, time, own, changed }

(() => {
  const { html, useLayoutEffect, useRef, useState, useEscape, Icon } = WB.ui;
  const U = WB.tickets.tasksUi;
  const W = WB.tasksWords;
  const PER_ROW = 4;
  const DRAG_ESCAPE = 14;

  function Card({ card, n, on, choose, remove, grip, dragging }) {
    const tail = card.steps ? `${card.steps} steps` : card.command || '';
    return html`<li class=${`tk-st${on ? ' on' : ''}${card.own ? ' tk-own' : ''}${card.changed ? ' chg' : ''}${dragging ? ' tk-dragging' : ''}`} data-card=${n}
        onClick=${(event) => { if (!event.target.closest('button.tk-grip, button.tk-x')) choose(n); }}>
      <div class="tk-st-h">${card.own ? null : html`<button type="button" class="tk-grip" aria-label=${`Move ${card.name}: drag it, or press the arrows`} ...${grip}>
          <${U.Glyph} name="grip" /></button>`}
        <span class="tk-no">${n + 1}</span><span class="spacer"></span>${card.time != null ? html`<span class="muted small">${W.time(card.time)}</span>` : null}
        ${card.own ? null : html`<button type="button" class="icon-button tk-x" aria-label=${`Take ${card.name} out of this task`} onClick=${() => remove(n)}><${Icon} name="x" /></button>`}</div>
      <button type="button" class="tk-nm" aria-pressed=${on ? 'true' : 'false'} onClick=${() => choose(n)}>${card.own ? 'Its own command' : card.name}</button>
      <span class="tk-cm" title=${tail}>${tail}</span></li>`;
  }

  function Cards({ cards, chosen, choose, move, remove }) {
    const list = useRef(null);
    const [drag, setDrag] = useState(null); // { from, to, line: { left, top, height } }
    const focusGrip = useRef(null);
    const movable = cards.filter((card) => !card.own).length;
    useEscape(drag ? DRAG_ESCAPE : null, () => setDrag(null));
    useLayoutEffect(() => {
      if (focusGrip.current == null) return;
      list.current?.querySelector(`[data-card="${focusGrip.current}"] .tk-grip`)?.focus({ preventScroll: true });
      focusGrip.current = null;
    });

    const target = (x, y) => {
      const boxes = [...list.current.querySelectorAll('[data-card]')].slice(0, movable).map((element) => element.getBoundingClientRect());
      let best = 0;
      let distance = Infinity;
      boxes.forEach((box, n) => {
        const d = Math.hypot(x - (box.left + box.width / 2), (y - (box.top + box.height / 2)) * 2);
        if (d < distance) { distance = d; best = n; }
      });
      const box = boxes[best];
      const after = x > box.left + box.width / 2;
      const to = best + (after ? 1 : 0);
      const outer = list.current.getBoundingClientRect();
      return { to, line: { left: (after ? box.right + 10 : box.left - 14) - outer.left, top: box.top - outer.top, height: box.height } };
    };
    const grip = (n) => ({
      onPointerDown: (event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ from: n, to: n, line: null });
      },
      onPointerMove: (event) => {
        if (!drag || drag.from !== n) return;
        setDrag({ from: n, ...target(event.clientX, event.clientY) });
      },
      onPointerUp: () => {
        if (!drag || drag.from !== n) return;
        const to = drag.to > n ? drag.to - 1 : drag.to;
        setDrag(null);
        if (to !== n) { focusGrip.current = to; move(n, to); }
      },
      onKeyDown: (event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -PER_ROW, ArrowDown: PER_ROW }[event.key];
        if (!step) return;
        event.preventDefault();
        const to = Math.max(0, Math.min(movable - 1, n + step));
        if (to !== n) { focusGrip.current = to; move(n, to); }
      },
    });

    return html`<div class="tk-pipe-in"><ol class="tk-steps-grid" ref=${list}>
      ${cards.map((card, n) => html`<${Card} key=${card.key} card=${card} n=${n} on=${n === chosen} choose=${choose} remove=${remove} grip=${grip(n)} dragging=${drag?.from === n} />`)}
      ${drag?.line ? html`<span class="tk-drop" style=${`left:${drag.line.left}px;top:${drag.line.top}px;height:${drag.line.height}px`}></span>` : null}</ol></div>`;
  }

  U.Cards = Cards;
})();

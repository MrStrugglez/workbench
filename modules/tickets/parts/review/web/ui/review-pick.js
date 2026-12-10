// Choosing the lines a comment is about (WB.reviewPage.pick): pressing a line's number or its `+`, dragging from one over several,
// or ↑ ↓ and C. Added to each desk: picked (the lines under a drag) and line (the one chosen with the keys: { path, key }).
//   usePicking(desk, scroller)   step(desk, by)   comment(desk): on the chosen line if it's on screen, else on the first that is

(() => {
  const { signal, useEffect } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const O = R.order;
  const G = R.going;
  const P = R.paper;
  const HALF = 3;

  R.deskParts.push((desk) => Object.assign(desk, { picked: signal(null), line: signal(null) }));

  const pathOf = (row) => row.closest('.cr-file').dataset.path;
  const linesOf = (desk, path) => desk.linesOf(desk.inLevel(path));

  // The line a row stands for: side by side the half at `left`, when it removed something.
  function lineOf(lines, row, left) {
    const { old, new: now } = row.dataset;
    const removed = row.matches('.cr-del') || now === undefined || (left && row.firstElementChild.matches('.cr-del'));
    return lines.find((line) => (removed ? line.type === 'del' && String(line.old) === old : line.type !== 'del' && String(line.new) === now));
  }

  function usePicking(desk, scroller) {
    useEffect(() => {
      const element = scroller.current;
      let drag = null;
      const onMove = (event) => {
        const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('.cr-line');
        const to = row && element.contains(row) && pathOf(row) === drag.path && lineOf(drag.lines, row, drag.left);
        if (!to || to === drag.to) return;
        drag.to = to;
        desk.picked.value = { path: drag.path, ...O.range(drag.lines, drag.from, to) };
      };
      const end = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', end);
        desk.picked.value = null;
        drag = null;
      };
      const onUp = () => {
        const { path, lines, from, to } = drag;
        end();
        G.start(desk, path, O.range(lines, from, to));
      };
      const onDown = (event) => {
        const cell = event.target.closest('.cr-paper .cr-n, .cr-paper .cr-s');
        if (!cell || event.button !== 0 || drag || desk.merged.peek()) return;
        event.preventDefault();
        const row = cell.closest('.cr-line');
        const path = pathOf(row);
        const lines = linesOf(desk, path);
        const left = row.matches('.cr-two') && [...row.children].indexOf(cell) < HALF;
        const from = lineOf(lines, row, left);
        drag = { path, lines, left, from, to: from };
        desk.picked.value = { path, ...O.range(lines, from, from) };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', end);
      };
      element.addEventListener('pointerdown', onDown);
      return () => {
        element.removeEventListener('pointerdown', onDown);
        if (drag) end();
      };
    }, [desk]);
  }

  // With the keys

  const rows = () => [...document.querySelectorAll('.cr-paper .cr-line')];
  function chosen(desk, all) {
    const at = desk.line.peek();
    const index = at ? all.findIndex((row) => row.dataset.key === at.key && pathOf(row) === at.path) : -1;
    return index >= 0 && P.isSeen(all[index]) ? index : -1;
  }
  const choose = (desk, row) => { desk.line.value = { path: pathOf(row), key: row.dataset.key }; };

  function step(desk, by) {
    const all = rows();
    const at = chosen(desk, all);
    const row = all[at < 0 ? all.findIndex(P.isSeen) : Math.max(0, Math.min(all.length - 1, at + by))];
    if (!row) return;
    choose(desk, row);
    P.reveal(row);
  }

  function comment(desk) {
    const all = rows();
    const at = chosen(desk, all);
    const row = all[at < 0 ? all.findIndex(P.isSeen) : at];
    if (!row) {
      WB.toast('There’s no line on screen to comment on');
      return;
    }
    choose(desk, row);
    const lines = linesOf(desk, pathOf(row));
    const line = lineOf(lines, row, false);
    G.start(desk, pathOf(row), O.range(lines, line, line));
  }

  R.pick = { usePicking, step, comment };
})();

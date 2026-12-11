// What the Git screen draws of a diff and of the history, worked out without drawing. On WB.tickets.git:
//   folded(hunks, opened)   a whole file's lines as [{ line } | { bar, from, to }]: three lines around each change, the rest behind bars
//   graph(rows)             the history's two lanes: { lines: [{ d, lane }], dots: [{ x, y, lane, hollow, merge }], height }

(() => {
  const G = WB.tickets.git;
  if (!G) return;
  const AROUND = 3;
  const ROW = 48;
  const DOT_Y = 24;
  const LANES = { own: 16, base: 31, before: 31 };

  function folded(hunks, opened = new Set()) {
    const lines = hunks.flatMap((hunk) => hunk.lines);
    const shown = new Array(lines.length).fill(false);
    lines.forEach((line, at) => {
      if (line.type === 'context') return;
      for (let near = Math.max(0, at - AROUND); near <= Math.min(lines.length - 1, at + AROUND); near += 1) shown[near] = true;
    });
    const rows = [];
    for (let at = 0; at < lines.length; at += 1) {
      if (shown[at]) {
        rows.push({ line: lines[at], at });
        continue;
      }
      let end = at;
      while (end < lines.length && !shown[end]) end += 1;
      if (opened.has(at)) for (let each = at; each < end; each += 1) rows.push({ line: lines[each], at: each });
      else rows.push({ bar: at, hidden: end - at, next: lines[end]?.new ?? lines[end]?.old ?? null });
      at = end - 1;
    }
    return rows;
  }

  // The lines between the dots: each commit to its parents, when they're on the list. One that's further down leaves the list.
  function graph(rows) {
    const at = new Map(rows.map((row, index) => [row.id, index]));
    const y = (index) => index * ROW + DOT_Y;
    const height = rows.length * ROW;
    const lines = [];
    const join = (from, to, lane) => {
      const [a, b] = [LANES[rows[from].lane], LANES[rows[to].lane]];
      if (a === b) return lines.push({ lane, d: `M${a} ${y(from)}V${y(to)}` });
      const turnsAtOnce = lane === 'base';
      return lines.push({ lane, d: turnsAtOnce ? `M${a} ${y(from)}C${a} ${y(from) + 26} ${b} ${y(from) + 20} ${b} ${y(from + 1)}V${y(to)}`
        : `M${a} ${y(from)}V${y(to - 1)}C${a} ${y(to) - 20} ${b} ${y(to) - 26} ${b} ${y(to)}` });
    };
    rows.forEach((row, index) => {
      const parents = row.lane === 'own' ? row.parents : row.parents.slice(0, 1);
      parents.forEach((parent, nth) => {
        const to = at.get(parent);
        if (to > index) join(index, to, nth || row.lane !== 'own' ? 'base' : 'own');
        else if (to === undefined && nth === 0) lines.push({ lane: row.lane === 'own' ? 'own' : 'base', d: `M${LANES[row.lane]} ${y(index)}V${height}` });
      });
    });
    const dots = rows.map((row, index) => ({ id: row.id, x: LANES[row.lane], y: y(index), lane: row.lane === 'own' ? 'own' : 'base', hollow: !row.pushed }));
    return { lines, dots, height };
  }

  Object.assign(G, { folded, graph });
})();

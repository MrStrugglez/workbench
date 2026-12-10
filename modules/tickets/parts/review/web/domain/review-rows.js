// What one file's diff is drawn from, worked out without drawing. The server sends every line of a file; here the unchanged
// stretches away from a change become gaps, the lines are paired up for side by side, and the rows are cut into blocks with
// the height they'll have, so that only the blocks near the screen are drawn and nothing moves when one is.
//   WB.reviewPage.rows.of(lines, { split, threads, open, columns }) → { blocks: [{ key, rows, height }], gone: [thread] }
//   A row: { key, line } (one column), { key, pair: [left, right] } (side by side) or { key, gap: { id, count } }; with
//   `threads` or `box` (a comment is being written) on it, and `lines`, its height in lines. threads: the file's ({ side, line, endLine, text }); gone: the ones
//   whose line isn't there any more. open: ids of gaps opened by hand. columns: how many characters fit on a line.
//   placeOf(rows, index) → the place of a row, to find it by later; find(rows, place) → the row a place is on, or the nearest

(() => {
  const R = WB.reviewPage;
  const LINE_PX = 20;
  const AROUND = 3;
  const SMALLEST_GAP = 4;
  const BLOCK_ROWS = 30;
  const TAB = 8;
  // How high a thread is besides its messages.
  const PRIVATE_PX = 60;
  const GITLAB_PX = 122;
  const ANSWERED_PX = 86;
  const DONE_PX = 40;
  const MESSAGE_PX = 46;
  const BRACE_AWAY = 30;
  const BOX_PX = 170;

  const numberOn = (line, side) => (side === 'old' ? line.old : line.new);
  const sideOf = (line) => (line.type === 'del' ? 'old' : 'new');

  // A thread stays with its code: on its line while the text matches, else on the nearest line with that text. The old side is
  // the base's only at All changes; at another level its removed lines are known by their text alone.
  function lineOf(lines, { side, line, endLine, text }, { level = 'all' } = {}) {
    const number = endLine || line;
    const elsewhere = side === 'old' && level !== 'all';
    if (elsewhere && !text?.trim()) return null;
    const all = lines.filter((each) => (elsewhere ? each.type === 'del' : numberOn(each, side) != null));
    const same = text == null ? [] : all.filter((each) => each.text === text);
    const away = (each) => Math.abs(numberOn(each, side) - number);
    if (text == null) return all.find((each) => numberOn(each, side) === number) || null;
    return same.reduce((best, each) => (!best || away(each) < away(best) ? each : best), null);
  }

  function anchor(lines, threads, level) {
    const at = new Map();
    const gone = [];
    for (const thread of threads) {
      const line = lineOf(lines, thread, { level });
      if (line) at.set(line, [...(at.get(line) || []), thread]);
      else gone.push(thread);
    }
    return { at, gone };
  }

  // Three lines around each change; a short stretch, one with a comment in it or one you opened stays open.
  function withGaps(lines, at, open) {
    const near = new Uint8Array(lines.length);
    lines.forEach((line, i) => {
      if (line.type !== 'context') near.fill(1, Math.max(0, i - AROUND), i + AROUND + 1);
    });
    const items = [];
    for (let i = 0; i < lines.length;) {
      let end = i;
      while (end < lines.length && !near[end]) end += 1;
      if (end === i) {
        items.push({ line: lines[i] });
        i += 1;
        continue;
      }
      const stretch = lines.slice(i, end);
      const id = `${stretch[0].new}`;
      if (stretch.length < SMALLEST_GAP || open.includes(id) || stretch.some((line) => at.has(line))) items.push(...stretch.map((line) => ({ line })));
      else items.push({ gap: { id, count: stretch.length } });
      i = end;
    }
    return items;
  }

  // Side by side: removed lines beside the added ones that replaced them.
  function pairUp(items) {
    const rows = [];
    for (let i = 0; i < items.length;) {
      const { gap, line } = items[i];
      if (gap || line.type === 'context') {
        rows.push(gap ? { gap } : { pair: [line, line] });
        i += 1;
        continue;
      }
      const removed = [];
      const added = [];
      while (items[i]?.line?.type === 'del') removed.push(items[i++].line);
      while (items[i]?.line?.type === 'add') added.push(items[i++].line);
      for (let n = 0; n < Math.max(removed.length, added.length); n += 1) rows.push({ pair: [removed[n] || null, added[n] || null] });
    }
    return rows;
  }

  // How many lines a text takes when it wraps after spaces and dashes, and anywhere in a word longer than a line.
  function wraps(text, columns) {
    const width = text.includes('\t') ? text.replace(/\t/g, ' '.repeat(TAB)) : text;
    if (width.length <= columns) return 1;
    let count = 1;
    let used = 0;
    for (const word of width.match(/\s+|[^\s-]*-+|[^\s-]+/g)) {
      const blank = /^\s/.test(word);
      if (used + word.length <= columns) used += word.length;
      else if (blank) used = columns;
      else {
        if (used) count += 1;
        count += Math.ceil(word.length / columns) - 1;
        used = word.length % columns || columns;
      }
    }
    return count;
  }

  const linesIn = (row) => (row.line ? [row.line] : row.pair ? row.pair.filter(Boolean) : []);
  const keyOf = (row) => {
    if (row.gap) return `gap ${row.gap.id}`;
    const [first, last = first] = linesIn(row);
    return `${first.old ?? ''}:${last.new ?? first.new ?? ''}`;
  };
  const ownPx = ({ kind, state }) => (kind === 'private' ? PRIVATE_PX : state === 'last' ? ANSWERED_PX : GITLAB_PX);
  const threadPx = (thread) => (thread.state === 'done' ? DONE_PX : ownPx(thread) + MESSAGE_PX * ((thread.messages?.length || 0) + (thread.answers?.length || 0)));
  const heightOf = (row) => row.lines * LINE_PX + (row.threads || []).reduce((sum, thread) => sum + threadPx(thread), 0) + (row.box ? BOX_PX : 0);

  function finish(row, at, columns) {
    const lines = linesIn(row);
    const found = [...new Set(lines.flatMap((line) => at.get(line) || []))];
    const threads = found.filter((thread) => !thread.isBox);
    return { ...row, key: keyOf(row), lines: lines.reduce((most, line) => Math.max(most, wraps(line.text, columns)), 1), ...(threads.length ? { threads } : {}),
             ...(found.length > threads.length ? { box: true } : {}) };
  }

  function cut(rows) {
    const blocks = [];
    for (let i = 0; i < rows.length; i += BLOCK_ROWS) {
      const some = rows.slice(i, i + BLOCK_ROWS);
      blocks.push({ key: i / BLOCK_ROWS, rows: some, height: some.reduce((sum, row) => sum + heightOf(row), 0) });
    }
    return blocks;
  }

  // `box`: the lines a comment is being written on; it keeps to its code as a thread does. `moved` is how far that went, or null.
  function of(lines, { split = false, threads = [], open = [], columns = 100, level = 'all', box = null }) {
    const { at, gone } = anchor(lines, [...threads, ...(box ? [{ ...box, isBox: true }] : [])], level);
    const items = withGaps(lines, at, open);
    const rows = (split ? pairUp(items) : items).map((row) => finish(row, at, columns));
    const under = box && [...at].find(([, found]) => found.some((thread) => thread.isBox))?.[0];
    return { blocks: cut(rows), gone: gone.filter((thread) => !thread.isBox), boxGone: Boolean(box && !under), moved: under ? numberOn(under, box.side) - box.endLine : null };
  }
  const isWithin = (row, { side, line, endLine }) => linesIn(row).some((each) => numberOn(each, side) >= line && numberOn(each, side) <= endLine && numberOn(each, side) != null);

  // Your place: { line, side, text: [its text, the next ones'] }. Lines are known by their text, as their numbers change when
  // the file does; several alike: the one followed by the same lines, then the nearest.
  const lineOn = (row, side) => linesIn(row).find((line) => numberOn(line, side) != null);
  const placeOf = (rows, index) => {
    const row = rows[index];
    const line = row.line || row.pair[1] || row.pair[0];
    const side = sideOf(line);
    const text = rows.slice(index, index + 3).map((each) => (each.gap ? null : lineOn(each, side)?.text ?? null));
    return { line: numberOn(line, side), side, text };
  };

  function find(rows, place) {
    const score = (row, index) => {
      const line = lineOn(row, place.side);
      const alike = line && line.text === place.text?.[0]
        ? 1 + [1, 2].filter((n) => rows[index + n] && lineOn(rows[index + n], place.side)?.text === place.text[n]).length : 0;
      return { alike, away: line ? Math.abs(numberOn(line, place.side) - place.line) : Infinity };
    };
    let best = null;
    rows.forEach((row, index) => {
      if (row.gap) return;
      const found = { row, index, ...score(row, index) };
      // Where it was with the same text is it, whatever comes after it; one line alike far away is only a brace.
      if (found.alike && !found.away) found.alike = 4;
      if (found.alike === 1 && found.away > BRACE_AWAY) found.alike = 0;
      if (!best || found.alike > best.alike || (found.alike === best.alike && found.away < best.away)) best = found;
    });
    return best && best.away < Infinity ? best.row : null;
  }

  R.rows = { of, find, lineOf, isWithin, placeOf, heightOf, linesIn, sideOf, numberOn, wraps, LINE_PX };
})();

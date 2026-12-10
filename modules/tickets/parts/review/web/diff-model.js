// What the Changes tab's diff is drawn from, worked out without drawing (WB.diffView): the file tree's order, the
// lines a file shows, where its threads sit, which unchanged stretches fold away, how removed and added lines pair up
// side by side, and each line's HTML (syntax colours from the highlighter, the words that changed from word-diff.js).

(() => {
  const { signal } = WB.ui;
  const SIGN = { add: '+', del: '−', context: '' };
  const SPLIT_MIN_WIDTH = 760;
  const FOLD_CONTEXT = 3;
  const FOLD_AT_LEAST = 4;
  const C = () => WB.changes;

  const lineNumber = (line, side) => (side === 'new' ? line.new : line.old);
  const sideOf = (line) => (line.type === 'del' ? 'old' : 'new');
  const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

  // How wide the list of files is (changes.js measures it): side by side only when there's room for two columns of
  // code; narrower, it's drawn inline.
  const filesWidth = signal(SPLIT_MIN_WIDTH);
  const isSplit = () => C().layout.value === 'split' && filesWidth.value >= SPLIT_MIN_WIDTH;

  // The lines a file shows: since you reviewed it, or its whole change (the server sends every line of both).
  function linesOf(file, mode = C().fileMode(file)) {
    const hunks = mode === 'since' ? file.sinceReview.hunks : file.hunks;
    return hunks.flatMap((h) => h.lines);
  }

  // The file tree, like GitLab's: folders first, then files, each alphabetical; a folder holding only one folder
  // shows as one row (lib/src/features). The diff lists files in this same order.
  function fileTree(shown = C().shownFiles()) {
    const root = { folders: new Map(), files: [] };
    shown.forEach(({ file, index }) => {
      const parts = file.path.split('/');
      const name = parts.pop();
      let node = root;
      for (const part of parts) {
        if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), files: [] });
        node = node.folders.get(part);
      }
      node.files.push({ file, index, name });
    });
    return root;
  }

  function subfolders(node, prefix) {
    return [...node.folders.keys()].sort(byName).map((name) => {
      let child = node.folders.get(name);
      let label = name;
      while (!child.files.length && child.folders.size === 1) {
        const [only] = child.folders.keys();
        label += `/${only}`;
        child = child.folders.get(only);
      }
      return { label, path: prefix + label, node: child };
    });
  }

  const sortedFiles = (node) => [...node.files].sort((a, b) => byName(a.name, b.name));

  function order(node = fileTree(), prefix = '') {
    return [...subfolders(node, prefix).flatMap((f) => order(f.node, `${f.path}/`)), ...sortedFiles(node).map((f) => f.index)];
  }

  const threadsOn = (file) => WB.threads.all().filter((t) => t.path === file.path || (file.status === 'R' && t.path === file.oldPath));
  const openThreads = (file) => threadsOn(file).filter((t) => !t.resolved);

  // Threads stay on their code as it changes: on the same line when its text still matches, on the nearest line with
  // the same text when it moved, and under "Outdated" when the code is gone. On the since-review diff only new-side
  // threads can sit on a line; the rest are on lines it doesn't show, not outdated.
  function anchor(file, mode) {
    const anchored = new Map();
    const outdated = [];
    const lines = linesOf(file, mode);
    for (const thread of threadsOn(file)) {
      if (mode === 'since' && thread.side === 'old') continue;
      const found = anchorLine(lines, thread);
      if (found) {
        const key = `${thread.side}:${lineNumber(found, thread.side)}`;
        if (!anchored.has(key)) anchored.set(key, []);
        anchored.get(key).push(thread);
      } else if (!thread.resolved && mode !== 'since') {
        outdated.push(thread);
      }
    }
    return { anchored, outdated };
  }

  function anchorLine(lines, thread) {
    const side = thread.side;
    const lineNo = thread.endLine || thread.line;
    const text = thread.anchorText;
    const candidates = lines.filter((l) => lineNumber(l, side) != null);
    let found = candidates.find((l) => lineNumber(l, side) === lineNo && (text == null || l.text === text));
    if (!found && text != null) {
      const sameText = candidates.filter((l) => l.text === text);
      sameText.sort((a, b) => Math.abs(lineNumber(a, side) - lineNo) - Math.abs(lineNumber(b, side) - lineNo));
      found = sameText[0];
    }
    return found || null;
  }

  // Long unchanged stretches fold into one row you can open, keeping a few lines around each change and every line a
  // thread is on.
  function foldItems(lines, file, anchoredKeys, fold, unfolded) {
    if (!fold) return lines.map((line) => ({ line }));
    const near = new Array(lines.length).fill(false);
    lines.forEach((line, i) => {
      const hasThread = anchoredKeys.has(`new:${line.new}`) || anchoredKeys.has(`old:${line.old}`);
      if (line.type === 'context' && !hasThread) return;
      for (let j = Math.max(0, i - FOLD_CONTEXT); j <= Math.min(lines.length - 1, i + FOLD_CONTEXT); j += 1) near[j] = true;
    });
    const items = [];
    for (let i = 0; i < lines.length;) {
      if (near[i]) {
        items.push({ line: lines[i] });
        i += 1;
        continue;
      }
      let j = i;
      while (j < lines.length && !near[j]) j += 1;
      const key = `${file.path}:${lines[i].new ?? lines[i].old}`;
      if (j - i < FOLD_AT_LEAST || unfolded.has(key)) lines.slice(i, j).forEach((line) => items.push({ line }));
      else items.push({ gap: { key, count: j - i, from: lines[i].new, to: lines[j - 1].new } });
      i = j;
    }
    return items;
  }

  // Side by side: removed lines beside the added lines that replaced them; folded stretches stay one row.
  function pairUp(items) {
    const rows = [];
    let i = 0;
    while (i < items.length) {
      const item = items[i];
      if (item.gap || item.line.type === 'context') {
        rows.push(item.gap ? item : { pair: [item.line, item.line] });
        i += 1;
        continue;
      }
      const removed = [];
      const added = [];
      while (i < items.length && !items[i].gap && items[i].line.type === 'del') removed.push(items[i++].line);
      while (i < items.length && !items[i].gap && items[i].line.type === 'add') added.push(items[i++].line);
      for (let j = 0; j < Math.max(removed.length, added.length); j += 1) rows.push({ pair: [removed[j], added[j]] });
    }
    return rows;
  }

  // A line's code as HTML: escaped and coloured by the highlighter, the changed words marked.
  const lineHtml = (line, highlighter, changed) => `${WB.wordDiff.mark(highlighter.line(line.text), changed?.get(line), line.type)}${line.noNewline ? ' <span class="eol" title="No newline at end of file">⊘</span>' : ''}`;
  const signed = (line, code) => `<span class="sign">${SIGN[line.type]}</span>${code}`;

  // Every row a file's diff shows, with its HTML worked out once: { gap } or a line (inline) or a pair (side by side).
  // The highlighter reads lines in the order they're drawn, as it carries state (comments, strings) across lines.
  function rowsOf(file, mode, split, anchoredKeys, unfolded) {
    const lines = linesOf(file, mode);
    const changed = WB.wordDiff.rangesOf(lines);
    const items = foldItems(lines, file, anchoredKeys, mode === 'since', unfolded);
    if (!split) {
      const highlighter = WB.highlighter(file.path);
      return items.map(({ gap, line }) => (gap ? { gap, key: `gap ${gap.key}` } : {
        line, key: `${line.type} ${line.old ?? ''} ${line.new ?? ''}`, code: signed(line, lineHtml(line, highlighter, changed)),
        layer: line.type === 'add' ? WB.compare.layerOf(file, line.new) : null,
        keys: [line.old != null ? `old:${line.old}` : null, line.new != null ? `new:${line.new}` : null].filter(Boolean),
      }));
    }
    const highlighters = [WB.highlighter(file.path), WB.highlighter(file.path)];
    return pairUp(items).map(({ gap, pair }) => {
      if (gap) return { gap, key: `gap ${gap.key}` };
      const [left, right] = pair;
      return {
        pair, key: `${left?.old ?? ''} ${right?.new ?? ''}`,
        codes: [left ? lineHtml(left, highlighters[0], changed) : null, right ? lineHtml(right, highlighters[1], changed) : null],
        layer: right?.type === 'add' ? WB.compare.layerOf(file, right.new) : null,
        keys: [left && left.old != null ? `old:${left.old}` : null, right && right.new != null ? `new:${right.new}` : null].filter(Boolean),
      };
    });
  }

  WB.diffView = {
    SIGN, filesWidth, isSplit, lineNumber, sideOf, linesOf, fileTree, subfolders, sortedFiles, order, threadsOn, openThreads,
    anchor, anchorLine, rowsOf, lineHtml, signed,
  };
})();

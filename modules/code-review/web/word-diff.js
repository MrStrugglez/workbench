// The exact part of a line that changed, the way GitLab shows it: each removed line is paired with the added line
// that replaced it (first with first, as in side by side), the two are compared word by word, and the words that
// differ get a stronger tint over the line's own. Lines too different to compare usefully keep only the line tint.

(() => {
  const TOKEN = /[\p{L}\p{N}_$]+|\s+|./gsu;
  const MAX_TOKENS = 400;
  const MIN_SHARED = 0.4;

  // The changed character ranges of each paired line, keyed by the line.
  function rangesOf(lines) {
    const ranges = new Map();
    for (let i = 0; i < lines.length;) {
      if (lines[i].type !== 'del') {
        i += 1;
        continue;
      }
      const removed = [];
      const added = [];
      while (i < lines.length && lines[i].type === 'del') removed.push(lines[i++]);
      while (i < lines.length && lines[i].type === 'add') added.push(lines[i++]);
      for (let j = 0; j < Math.min(removed.length, added.length); j += 1) {
        const found = compare(removed[j].text, added[j].text);
        if (!found) continue;
        ranges.set(removed[j], found.old);
        ranges.set(added[j], found.new);
      }
    }
    return ranges;
  }

  // Word-level longest common subsequence; null when the lines share too little to be worth marking.
  function compare(a, b) {
    const x = a.match(TOKEN) || [];
    const y = b.match(TOKEN) || [];
    if (!x.length || !y.length || x.length > MAX_TOKENS || y.length > MAX_TOKENS) return null;
    const table = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i -= 1) {
      for (let j = y.length - 1; j >= 0; j -= 1) {
        table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    const keptX = new Array(x.length).fill(false);
    const keptY = new Array(y.length).fill(false);
    let shared = 0;
    for (let i = 0, j = 0; i < x.length && j < y.length;) {
      if (x[i] === y[j]) {
        keptX[i] = true;
        keptY[j] = true;
        shared += x[i].trim().length;
        i += 1;
        j += 1;
      } else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
      else j += 1;
    }
    const longer = Math.max(a.trim().length, b.trim().length);
    if (!longer || shared / longer < MIN_SHARED) return null;
    return { old: spans(x, keptX), new: spans(y, keptY) };
  }

  // Character ranges of the tokens not kept, adjacent ones merged.
  function spans(tokens, kept) {
    const ranges = [];
    let at = 0;
    tokens.forEach((token, i) => {
      if (!kept[i]) {
        const last = ranges[ranges.length - 1];
        if (last && last[1] === at) last[1] = at + token.length;
        else ranges.push([at, at + token.length]);
      }
      at += token.length;
    });
    return ranges;
  }

  // Wraps the ranges in already-highlighted HTML, closing the mark at every tag so the nesting stays valid.
  function mark(html, ranges, type) {
    if (!ranges?.length) return html;
    let out = '';
    let at = 0;
    let r = 0;
    let open = false;
    for (const [piece] of html.matchAll(/<[^>]*>|&[^;]+;|[^<&]/g)) {
      if (piece[0] === '<') {
        if (open) out += '</span>';
        open = false;
        out += piece;
        continue;
      }
      while (r < ranges.length && at >= ranges[r][1]) r += 1;
      const inside = r < ranges.length && at >= ranges[r][0];
      if (inside !== open) out += inside ? `<span class="wd-${type}">` : '</span>';
      open = inside;
      out += piece;
      at += piece[0] === '&' ? 1 : piece.length;
    }
    return open ? `${out}</span>` : out;
  }

  WB.wordDiff = { rangesOf, mark };
})();

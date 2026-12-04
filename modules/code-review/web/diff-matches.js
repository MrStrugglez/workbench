// Selecting a word in the Changes diff marks every other place it appears in the changed files, so you can scan where
// a variable is used. It paints with the CSS Custom Highlight API, so the diff's HTML is never touched.

(() => {
  const NAME = 'wb-selection-match';
  const WORD_CHAR = /[\p{L}\p{N}_$]/u;
  const MAX_MATCHES = 2000;
  const DELAY_MS = 120;

  if (!window.CSS?.highlights || !window.Highlight) return;

  let timer = 0;
  let painted = [];

  function selectedText() {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
    const text = selection.toString().trim();
    if (text.length < 2 || /\s/.test(text)) return null;
    const node = selection.anchorNode;
    const cell = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest('.diff td.code');
    const files = cell?.closest('#changes-files');
    return files ? { text, files } : null;
  }

  function pattern(text) {
    const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const before = WORD_CHAR.test(text[0]) ? '(?<![\\p{L}\\p{N}_$])' : '';
    const after = WORD_CHAR.test(text[text.length - 1]) ? '(?![\\p{L}\\p{N}_$])' : '';
    return new RegExp(before + escaped + after, 'gu');
  }

  function textNodes(cell) {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let start = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      nodes.push({ node, start });
      start += node.data.length;
    }
    return nodes;
  }

  function pointAt(nodes, offset, isEnd) {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const { node, start } = nodes[i];
      if (isEnd ? start < offset : start <= offset) return [node, offset - start];
    }
    return [nodes[0].node, 0];
  }

  function matchRanges(files, text, cells) {
    const regex = pattern(text);
    const ranges = [];
    for (const cell of files.querySelectorAll('.diff td.code')) {
      const content = cell.textContent;
      if (!content.includes(text)) continue;
      cells.push(cell);
      const nodes = textNodes(cell);
      for (const match of content.matchAll(regex)) {
        const range = new Range();
        range.setStart(...pointAt(nodes, match.index, false));
        range.setEnd(...pointAt(nodes, match.index + text.length, true));
        ranges.push(range);
        if (ranges.length >= MAX_MATCHES) return ranges;
      }
    }
    return ranges;
  }

  // WebKit leaves the edges of a removed highlight on screen, so the cells it covered are made to paint again.
  function repaint(cells) {
    for (const cell of cells) cell.style.visibility = 'hidden';
    if (cells.length) void cells[0].offsetHeight;
    for (const cell of cells) cell.style.visibility = '';
  }

  function update() {
    const picked = selectedText();
    const cells = [];
    if (picked) CSS.highlights.set(NAME, new Highlight(...matchRanges(picked.files, picked.text, cells)));
    else CSS.highlights.delete(NAME);
    repaint(painted.filter((cell) => cell.isConnected));
    painted = cells;
  }

  document.addEventListener('selectionchange', () => {
    clearTimeout(timer);
    timer = setTimeout(update, DELAY_MS);
  });
})();

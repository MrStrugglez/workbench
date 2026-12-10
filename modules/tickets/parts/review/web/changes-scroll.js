// Where you are in the Changes tab's diff. The ticket page (#workspace) scrolls; the toolbar and each file's header
// stick under its top, the review bar to its bottom. This keeps track of the file at the top of the view (current: the
// tree marks it and keeps it in sight), keeps the tree as tall as the room between the toolbar and the review bar (so its
// last row is always in reach), and lands every jump (a file picked in the tree, a file folded, Collapse or Expand all)
// with the file's header just under the toolbar, never behind it.

(() => {
  const { signal, useEffect } = WB.ui;
  const MIN_TREE_PX = 120;
  const current = signal(null);
  // Where the last jump left the page: its file stays current until you scroll (a short file near the end can't reach
  // the top, so the one at the top would be another).
  let landed = null;

  const page = () => WB.$('workspace');
  const pane = () => WB.$('ws-changes');
  const sectionOf = (path) => pane()?.querySelector(`section.file[data-path="${CSS.escape(path)}"]`);
  const isShown = () => !!pane() && pane().offsetParent !== null;
  // After Preact has drawn what was just changed.
  const afterDraw = () => new Promise((resolve) => { setTimeout(resolve); });

  // The line under the toolbar, where the files' headers stick.
  function stickLine() {
    const toolbar = WB.$('changes-toolbar');
    return toolbar ? toolbar.getBoundingClientRect().bottom : page().getBoundingClientRect().top;
  }

  // Scrolls the page so the element's top sits at `offset` below the stick line; `onlyIfAbove` leaves it be when it's
  // already in view.
  function align(element, { offset = 0, onlyIfAbove = false } = {}) {
    if (!element) return;
    const by = element.getBoundingClientRect().top - stickLine() - offset;
    if (onlyIfAbove && by >= 0) return;
    page().scrollTop += by;
  }
  const settle = () => { landed = page().scrollTop; };

  // Opens a file and brings its header to the top of the view.
  async function goTo(path) {
    WB.changes.flip('collapsed', path, false);
    current.value = path;
    await afterDraw();
    align(sectionOf(path));
    settle();
  }

  // The line you're reading: the first row of the current file below its header, and where it is on screen.
  function placeNow() {
    const section = current.value && sectionOf(current.value);
    if (!section || section.getBoundingClientRect().top > stickLine()) return null;
    const under = section.querySelector('.file-head').getBoundingClientRect().bottom;
    const row = [...section.querySelectorAll('tr[data-new]')].find((r) => r.dataset.new && r.getBoundingClientRect().top >= under);
    return { path: current.value, line: Number(row?.dataset.new) || null, top: row?.getBoundingClientRect().top };
  }

  // Shows another level. With a path, opens that file there; else you stay on the line you were reading (every level ends
  // at the files now, so its number is the same), or the nearest one the level has.
  async function showLevel(level, path = null) {
    const C = WB.changes;
    const place = path ? null : placeNow();
    WB.compare.set(level);
    try {
      if (C.changes.value.get().data === undefined) await C.changes.value.load();
    } catch {
      return; // The tab itself says what went wrong.
    }
    await afterDraw();
    if (path) {
      await goTo(path);
      return;
    }
    const section = place && sectionOf(place.path);
    if (!section) return;
    const away = (row) => Math.abs(Number(row.dataset.new) - place.line);
    const rows = place.line ? [...section.querySelectorAll('tr[data-new]')].filter((row) => row.dataset.new) : [];
    const nearest = rows.reduce((best, row) => (!best || away(row) < away(best) ? row : best), null);
    // From the window's top: the toolbar above may be another height at this level.
    align(nearest || section, { offset: nearest ? place.top - stickLine() : 0 });
    current.value = place.path;
    settle();
  }

  // Collapse all (on) or Expand all: the file you're on stays where it was on screen (its header at the top, when you
  // were inside it), instead of the page jumping somewhere else in the list.
  async function foldAll(on) {
    const C = WB.changes;
    const keep = sectionOf(current.value);
    const offset = keep ? Math.max(0, keep.getBoundingClientRect().top - stickLine()) : 0;
    const path = current.value;
    C.edit((s) => {
      const collapsed = new Set(s.collapsed);
      const files = on ? C.shown.value?.files || [] : C.shownFiles().map(({ file }) => file);
      files.forEach((file) => (on ? collapsed.add(file.path) : collapsed.delete(file.path)));
      s.collapsed = collapsed;
    });
    await afterDraw();
    if (sectionOf(path)) align(sectionOf(path), { offset });
    else align(WB.$('changes-files'), { onlyIfAbove: true });
    settle();
  }

  // The file whose section is at the stick line (the first one when the page is above them all).
  function fileAtTop() {
    const line = stickLine() + 4;
    let found = null;
    for (const section of pane().querySelectorAll('section.file')) {
      if (section.getBoundingClientRect().top > line) break;
      found = section;
    }
    return (found || pane().querySelector('section.file'))?.dataset.path || null;
  }

  // The tree runs from where it is now (lower while the ticket's header is in view) down to the review bar.
  function fitTree() {
    const tree = WB.$('changes-tree');
    if (!tree || !isShown()) return;
    const bar = pane().querySelector('.review-bar');
    const bottom = page().getBoundingClientRect().bottom - (bar ? bar.offsetHeight : 0);
    const height = `${Math.max(MIN_TREE_PX, Math.floor(bottom - tree.getBoundingClientRect().top))}px`;
    if (tree.style.maxHeight !== height) tree.style.maxHeight = height;
  }

  function update() {
    if (!isShown()) return;
    fitTree();
    if (landed !== null && Math.abs(page().scrollTop - landed) < 2) return;
    landed = null;
    const path = fileAtTop();
    if (path !== current.value) current.value = path;
  }

  // While the Changes tab is drawn: follows the page's scrolling and size, once a frame at most.
  function useWatch() {
    useEffect(() => {
      const scroller = page();
      let queued = false;
      const soon = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          update();
        });
      };
      scroller.addEventListener('scroll', soon, { passive: true });
      const size = new ResizeObserver(soon);
      size.observe(scroller);
      size.observe(pane());
      soon();
      return () => {
        scroller.removeEventListener('scroll', soon);
        size.disconnect();
      };
    }, []);
  }

  // Brings a row of the tree into its own view (never scrolling the page), with a row's room around it. The tree is
  // sticky, so it's its rows' offsetParent.
  function showInTree(tree, row) {
    if (!tree || !row) return;
    const room = row.offsetHeight;
    const top = row.offsetTop;
    if (top - room < tree.scrollTop) tree.scrollTop = Math.max(0, top - room);
    else if (top + 2 * room > tree.scrollTop + tree.clientHeight) tree.scrollTop = top + 2 * room - tree.clientHeight;
  }

  Object.assign(WB.diffView, { currentFile: current, goTo, showLevel, foldAll, align, fitTree, useWatch, showInTree });
})();

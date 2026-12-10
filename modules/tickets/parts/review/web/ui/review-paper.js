// The scroller of the diff: which blocks of lines are drawn, and keeping your place. WB.reviewPage.paper:
//   attach(desk, scroller, sheet) → detach    section(path, element), block(element, entry): what's in it; each answers its undo
//   land(place)      goes there and stays there    resolve()  finds your place again at another level; follow()  when files came or went
//   toTop()          to what stands above the first file    reveal(element)  scrolls no more than needed to show it    isSeen(element)
//   headTop(path)    where a file's header is on screen (null when it's out of sight)    scrolledInto(path), hasFocus(path), focusOn(path, query)
//   size             (signal) the scroller's width and height, and a letter's width
// Your place is a line and its distance from the top, never a scroll position: { path, line, side, text, off }, or a file's
// header (line null; `head` when you went to it). Whatever changes height (a file folding, a comment coming in, lines changing, a narrower window),
// the place is put back before the next paint. Only your own scrolling changes it, so a level that doesn't have your line
// shows the nearest, and going back shows yours again.
// Only blocks within MARGIN_PX of the screen are drawn; the rest are as high as they'll be (domain/review-rows.js).

(() => {
  const { signal } = WB.ui;
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const MARGIN_PX = 900;
  const HEAD_PX = 36;
  const ROOM_PX = 12;
  const ABOVE_PX = 6;
  const TRIES = 8;
  const size = signal({ width: 0, height: 0, letter: 7.5 });
  const sections = new Map();
  const blocks = new Map();
  let scroller = null;
  let desk = null;
  let anchor = null;
  let typingAt = null; // the text box you're in, and how far from the top it is
  let known = 0; // where it was scrolled to when last looked at
  let turn = 0;
  let asked = false;

  const isShown = () => Boolean(scroller?.clientHeight);
  const topOf = (element) => element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  const files = () => desk.shown.peek()?.files || [];
  const blocksOf = (section) => [...section.querySelectorAll('.cr-block')].map((element) => ({ element, ...blocks.get(element) })).filter((each) => each.entry);
  // Signals redraw in a microtask; this comes after it, and before the next paint.
  const drawn = () => Promise.resolve();

  // Draws the blocks near the screen and empties the ones far from it (never one you're typing in). Answers whether any changed.
  function update() {
    if (!isShown()) return false;
    const { top, height } = scroller.getBoundingClientRect();
    const flips = [];
    for (const [element, { entry }] of blocks) {
      const at = element.getBoundingClientRect();
      const near = at.bottom > top - MARGIN_PX && at.top < top + height + MARGIN_PX;
      const now = entry.near.peek();
      if (near !== now.on && (near || !element.contains(document.activeElement))) flips.push([entry, { on: near, block: entry.block, height: at.height }]);
    }
    flips.forEach(([entry, value]) => { entry.near.value = value; });
    return flips.length > 0;
  }

  // Where a place is now, and where it should be; a line in a block not drawn is where it will be.
  function locate(place) {
    const section = sections.get(place.path);
    if (!section) return null;
    const lines = place.line == null ? [] : blocksOf(section);
    const row = lines.length ? R.rows.find(lines.flatMap(({ entry }) => entry.block.rows), place) : null;
    if (!row) return { top: topOf(section), off: place.line == null ? place.off : 0 };
    const { element, entry } = lines.find((each) => each.entry.block.rows.includes(row));
    const found = element.querySelector(`[data-key="${row.key}"]`);
    if (found) return { top: topOf(found), off: place.off };
    const above = entry.block.rows.slice(0, entry.block.rows.indexOf(row));
    return { top: topOf(element) + above.reduce((sum, each) => sum + R.rows.heightOf(each), 0), off: place.off };
  }

  // Whether you scrolled since it was last looked at. The event comes later than the scrolling, so the place is never put back
  // without asking this first. Content that got shorter scrolls too, to the new end: that isn't you.
  function wasScrolled() {
    const now = scroller.scrollTop;
    const by = now - known;
    known = now;
    return Math.abs(by) >= 1 && !(by < 0 && now >= scroller.scrollHeight - scroller.clientHeight - 1);
  }

  // Puts the place where it should be; answers whether that moved anything. While you type it's the text box that stays: a
  // colleague's message can come in between it and its line.
  function hold() {
    if (isShown() && wasScrolled()) {
      keep();
      return false;
    }
    const typing = typingAt?.element.isConnected && typingAt.element === document.activeElement ? typingAt : null;
    const at = !isShown() ? null : typing ? { top: topOf(typing.element), off: typing.off } : anchor && locate(anchor);
    const by = at ? at.top - at.off : 0;
    if (Math.abs(by) < 1) return false;
    const before = scroller.scrollTop;
    scroller.scrollTop += by;
    known = scroller.scrollTop;
    if (typing) remember();
    return Math.abs(known - before) >= 1;
  }

  async function settle() {
    const mine = turn += 1;
    for (let n = 0; n < TRIES; n += 1) {
      await drawn();
      if (mine !== turn || !isShown()) return;
      const moved = hold();
      if (!update() && !moved) break;
    }
    noteCurrent();
  }

  function sectionAtTop() {
    let found = null;
    for (const { path } of files()) {
      const section = sections.get(path);
      if (!section) continue;
      if (found && topOf(section) > HEAD_PX / 2) break;
      found = path;
    }
    return found;
  }
  function noteCurrent() {
    const path = anchor?.head && sections.has(anchor.path) ? anchor.path : sectionAtTop();
    if (desk.current.peek() !== path) desk.current.value = path;
  }

  // The first line under the header, or the one above the box you're typing in.
  function placeNow() {
    const typing = scroller.contains(document.activeElement) ? document.activeElement.closest('.cr-under') : null;
    const path = typing ? typing.closest('.cr-file').dataset.path : sectionAtTop();
    if (!path) return null;
    const section = sections.get(path);
    if (typing?.matches('.cr-gone')) return { path, line: null, off: Math.round(topOf(section)) };
    for (const { element, entry: { block } } of blocksOf(section)) {
      if (!typing && element.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top <= HEAD_PX) continue;
      const found = rowAt(element, block, typing);
      if (found) return { path, ...R.rows.placeOf(block.rows, found.index), off: Math.round(found.top) };
    }
    const next = files()[files().findIndex((file) => file.path === path) + 1]?.path;
    const head = next && sections.has(next) ? next : path;
    return { path: head, line: null, off: Math.round(topOf(sections.get(head))) };
  }

  function rowAt(element, block, typing) {
    let top = topOf(element);
    const drawnRows = new Map([...element.querySelectorAll('[data-key]')].map((row) => [row.dataset.key, row]));
    for (const [index, row] of block.rows.entries()) {
      const there = drawnRows.get(row.key);
      if (there) top = topOf(there);
      if (!row.gap && (typing ? typing.previousElementSibling === there : top >= HEAD_PX - 1)) return { index, top };
      top += R.rows.heightOf(row);
    }
    return null;
  }

  function remember() {
    const place = placeNow();
    const typing = scroller.contains(document.activeElement) && document.activeElement.matches('textarea') ? document.activeElement : null;
    typingAt = typing && { element: typing, off: topOf(typing) };
    if (!place) return false;
    anchor = place;
    desk.place.value = place;
    noteCurrent();
    return true;
  }
  function keep() {
    if (remember()) turn += 1;
  }

  function onScroll() {
    if (!isShown()) return;
    if (wasScrolled()) keep();
    if (update()) settle();
  }

  // Your place in what's on screen now; without one (or its file), the first file left to review.
  function resolve() {
    if (!scroller) return; // attach() asks again.
    known = scroller.scrollTop;
    typingAt = null;
    const place = desk.place.peek();
    const here = (path) => files().some((file) => file.path === path);
    const first = files().find((file) => !desk.isReviewed(file)) || files()[0];
    anchor = place && here(place.path) ? place : first ? { path: first.path, line: null, off: 0, head: true } : null;
    settle();
  }

  // The files on screen changed: you stay where you are, unless your file went.
  function follow() {
    if (!scroller) return;
    if (anchor && files().some((file) => file.path === anchor.path)) settle();
    else resolve();
  }

  function land(place) {
    known = scroller?.scrollTop || 0;
    typingAt = null;
    anchor = place;
    desk.place.value = place;
    desk.current.value = place.path;
    const focus = document.activeElement;
    if (!focus || focus === document.body || focus.matches('.tf-centre')) scroller?.focus({ preventScroll: true });
    settle();
  }

  function toTop() {
    if (!scroller) return;
    scroller.scrollTop = 0;
    known = 0;
    keep();
    settle();
  }

  const isSeen = (element) => {
    const top = topOf(element);
    return isShown() && top >= HEAD_PX - 1 && top < scroller.clientHeight - ROOM_PX;
  };

  function reveal(element) {
    if (!isShown()) return;
    const top = topOf(element);
    const over = top + element.offsetHeight + ROOM_PX - scroller.clientHeight;
    const by = top < HEAD_PX + ABOVE_PX ? top - HEAD_PX - ABOVE_PX : over > 0 ? Math.min(over, top - HEAD_PX - ABOVE_PX) : 0;
    if (!by) return;
    scroller.scrollTop += by;
    onScroll();
  }

  function headTop(path) {
    const section = sections.get(path);
    if (!section) return null;
    const { height, top } = section.getBoundingClientRect();
    const at = top - scroller.getBoundingClientRect().top;
    return at + height <= HEAD_PX / 2 || at > scroller.clientHeight - HEAD_PX ? null : Math.max(0, Math.round(at));
  }

  const scrolledInto = (path) => Boolean(sections.get(path)) && topOf(sections.get(path)) < -4;

  function measure(probe) {
    if (!isShown()) return;
    const next = { width: scroller.clientWidth, height: scroller.clientHeight, letter: probe.getBoundingClientRect().width / probe.textContent.length };
    if (Object.keys(next).some((name) => next[name] !== size.peek()[name])) size.value = next;
  }

  function attach(forDesk, element, sheet) {
    desk = forDesk;
    scroller = element;
    known = element.scrollTop;
    const probe = element.querySelector('.cr-probe');
    measure(probe);
    // Only scrolls inside the observer's turn: drawing there would change what it observes.
    const heights = new ResizeObserver(() => {
      hold();
      setTimeout(() => { if (scroller === element && update()) settle(); });
    });
    const room = new ResizeObserver(() => setTimeout(() => {
      if (scroller !== element) return;
      measure(probe);
      settle();
    }));
    heights.observe(sheet);
    room.observe(element);
    element.addEventListener('scroll', onScroll, { passive: true });
    const onFocus = (event) => { if (event.target.closest('.cr-under')) keep(); };
    element.addEventListener('focusin', onFocus);
    resolve();
    return () => {
      heights.disconnect();
      room.disconnect();
      element.removeEventListener('scroll', onScroll);
      element.removeEventListener('focusin', onFocus);
      if (scroller === element) scroller = null;
      turn += 1;
    };
  }

  const section = (path, element) => {
    sections.set(path, element);
    return () => { if (sections.get(path) === element) sections.delete(path); };
  };
  // New blocks come empty (side by side, a gap opened, another level): the ones near the screen are drawn before the next paint.
  function settleOnce() {
    if (asked) return;
    asked = true;
    drawn().then(() => {
      asked = false;
      if (isShown()) settle();
    });
  }
  const block = (element, entry) => {
    blocks.set(element, { entry });
    settleOnce();
    return () => blocks.delete(element);
  };

  const focusOn = (path, query) => sections.get(path)?.querySelector(query)?.focus({ preventScroll: true });
  const hasFocus = (path) => Boolean(sections.get(path)?.contains(document.activeElement));

  R.paper = { attach, section, block, land, toTop, reveal, isSeen, resolve, follow, settle, headTop, scrolledInto, focusOn, hasFocus, size };
})();

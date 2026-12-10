// Moving between comments, in the diff and in the list, and what happens once one is dealt with (WB.reviewPage.going):
//   show(desk, id)        the thread where you are: its card in the list, else its line in the diff
//   step(desk, by)        N and ⇧N     openList(desk, id), closeList(desk), toLine(desk, id) ("Go to line")
//   start(desk, path, picked)  opens the box under picked lines; goToBox(desk) returns to the unfinished one
//   dealt(desk, thread, act, { says, undo })  does it, then goes to the next one for you, unless you went elsewhere meanwhile
// Focus goes to a thread itself, never to one of its buttons, so pressing the same key again does nothing to the next one. And the
// next one never arrives with a button for GitLab or Claude under the pointer.

(() => {
  const { batch } = WB.ui;
  const T = WB.tickets;
  const R = WB.reviewPage;
  if (!T.newPage) return;
  const F = T.frame;
  const O = R.order;
  const P = R.paper;
  const ABOVE_PX = 150;
  const CLEAR_PX = 10;
  const FRAMES = 60;
  const HANDS = '.arm, .button.public, .cr-outline';
  let turn = 0;
  let pointer = null;
  for (const name of ['pointermove', 'pointerdown']) {
    document.addEventListener(name, (event) => { pointer = [event.clientX, event.clientY]; }, { capture: true, passive: true });
  }

  // Once it's drawn and in its place, unless you went on to something else by then. Never in the same frame: what was there before
  // may still be on screen, and focus would be put on that.
  function whenDrawn(find, act) {
    const mine = turn += 1;
    const look = (left) => {
      if (mine !== turn) return;
      const found = find();
      if (found) act(found);
      else if (left) requestAnimationFrame(() => look(left - 1));
    };
    requestAnimationFrame(() => look(FRAMES));
  }
  const inPaper = (query) => document.querySelector(`.cr-paper ${query}`);
  const threadIn = (query, id) => document.querySelector(`${query} [data-thread="${CSS.escape(id)}"]`);
  const focus = (element) => element?.focus({ preventScroll: true });

  // In the diff

  // Where a thread or the box is, at this level if it has the line, else at All changes.
  function land(desk, what) {
    const files = desk.files.peek();
    const file = O.fileOf(what, files);
    if (!file) {
      desk.setLevel(desk.level.peek());
      return null;
    }
    if (desk.merged.peek() || desk.isReviewed(file)) desk.setOpen(file.path, true);
    const here = desk.inLevel(file.path);
    const { path, level, line } = O.whereIs(what, { files, level: desk.shown.peek().level, shown: here && desk.linesOf(here) });
    const side = line && R.rows.sideOf(line);
    R.acts.at(desk, level, line ? { path, side, line: R.rows.numberOn(line, side), text: [line.text], off: ABOVE_PX } : { path, line: null, off: 0, head: true });
    return level;
  }

  function toThread(desk, id) {
    const thread = desk.comments.find(id);
    if (!thread) return;
    desk.at.value = id;
    const level = land(desk, thread);
    whenDrawn(() => (level === null || desk.shown.peek().level === level) && threadIn('.cr-paper', id), (element) => {
      if (level === null) P.toTop();
      focus(element);
      P.reveal(element);
    });
  }

  function show(desk, id) {
    if (desk.listing.peek()) R.list.show(desk, id);
    else toThread(desk, id);
  }

  function step(desk, by) {
    const id = O.step(desk.comments.list.peek(), desk.at.peek(), by);
    if (!id) {
      WB.toast('No open comments');
      return;
    }
    F.close();
    show(desk, id);
  }

  // The list

  function openList(desk, id = desk.at.peek()) {
    const list = desk.comments.list.peek();
    if (!list.length) {
      WB.toast('No comments yet');
      return;
    }
    desk.cameFrom.value = false;
    desk.at.value = list.some((thread) => thread.id === id) ? id : list.find(O.isOpen)?.id ?? null;
    desk.openList();
  }
  function closeList(desk) {
    desk.setLevel(desk.level.peek());
    whenDrawn(() => document.querySelector('.cr-paper'), focus);
  }
  const toggleList = (desk) => (desk.listing.peek() && !F.panel.peek() ? closeList(desk) : openList(desk));
  function toLine(desk, id) {
    toThread(desk, id);
    desk.cameFrom.value = true;
  }

  // From My tickets: at the colleague it names, or the first one Claude answered. GitLab's may still have to be read.
  async function openAt(key, kind) {
    const desk = R.desk(key);
    desk.cameFrom.value = false;
    desk.at.value = null;
    desk.openList();
    await Promise.allSettled([desk.all.load(), desk.review.load(), desk.threads.load()]);
    if (R.openDesk() !== desk || !desk.listing.peek() || desk.at.peek()) return;
    const list = desk.comments.list.peek();
    const first = (kind === 'answer' && O.longest(list)) || list.find((thread) => thread.state === 'back')?.id || list.find(O.isOpen)?.id;
    if (first) R.list.show(desk, first);
  }

  // The box

  // The box names its lines, as the one before may still be drawn.
  const spotOf = ({ path, side, endLine }) => `${path} ${side} ${endLine}`;
  const wordsOf = (box) => box && inPaper(`[data-spot="${CSS.escape(spotOf(box))}"] textarea`);
  function showBox(desk) {
    whenDrawn(() => wordsOf(desk.box.peek()), (words) => {
      focus(words);
      P.reveal(words.closest('[data-box]'));
    });
  }
  function goToBox(desk) {
    F.close();
    if (land(desk, desk.box.peek()) === null) P.toTop();
    showBox(desk);
  }
  function start(desk, path, picked) {
    if (desk.merged.peek()) return;
    if (desk.box.peek() && desk.isWritten()) {
      WB.toast('You have an unfinished comment');
      goToBox(desk);
      return;
    }
    batch(() => {
      desk.closeBox();
      desk.talk.trouble.value = { ...desk.talk.trouble.peek(), box: null };
      desk.box.value = { path, level: desk.shown.peek().level, version: desk.files.peek().find((file) => file.path === path)?.nowVersion, ...picked };
    });
    showBox(desk);
  }
  function dropBox(desk) {
    const [box, words] = [desk.box.peek(), desk.words.peek()];
    const written = desk.isWritten();
    desk.closeBox();
    focus(document.querySelector('.cr-paper'));
    if (!written) return;
    WB.toast('Comment deleted', 'info', { undo: () => {
      if (desk.box.peek() && desk.isWritten()) {
        WB.toast('You have an unfinished comment');
        return;
      }
      batch(() => { desk.words.value = words; desk.box.value = box; });
      if (R.openDesk() === desk) goToBox(desk);
    } });
  }

  // Once one is dealt with

  function isStillThere(desk, id) {
    const active = document.activeElement;
    const elsewhere = active?.matches('input, textarea, [contenteditable]') && active.closest('[data-thread]')?.dataset.thread !== id;
    return R.openDesk() === desk && !F.panel.peek() && desk.at.peek() === id && !elsewhere;
  }

  // Scrolls on until no button for GitLab or Claude is where the pointer is.
  function keepClear(left = 12) {
    requestAnimationFrame(() => {
      const hand = pointer && document.elementFromPoint(...pointer)?.closest(HANDS);
      const scroller = hand?.closest('.cr-paper, .cr-cards');
      if (!scroller || !left) return;
      const { top, bottom } = hand.getBoundingClientRect();
      const before = scroller.scrollTop;
      scroller.scrollTop -= pointer[1] - top + CLEAR_PX;
      if (before - scroller.scrollTop < pointer[1] - top) scroller.scrollTop = before + bottom - pointer[1] + CLEAR_PX;
      keepClear(left - 1);
    });
  }

  function nothingLeft(desk) {
    desk.at.value = null;
    if (desk.listing.peek()) R.list.toTop();
    else focus(document.querySelector('.cr-paper'));
  }

  const left = (desk) => desk.comments.every.peek().filter(O.isForYou).length;
  const andLeft = (desk) => (left(desk) ? `, ${left(desk)} left to answer` : '. Nothing left to answer');

  async function dealt(desk, thread, act, { says, undo }) {
    desk.at.value = thread.id;
    const before = desk.comments.list.peek();
    await act();
    const now = new Map(desk.comments.every.peek().map((each) => [each.id, each]));
    const next = O.after(before.map((each) => (each.id === thread.id ? each : now.get(each.id))).filter(Boolean), thread.id);
    if (isStillThere(desk, thread.id)) {
      if (next) show(desk, next);
      else nothingLeft(desk);
      keepClear();
    }
    if (says || !next) WB.toast(WB.esc(says ? `${says}${andLeft(desk)}` : 'Nothing left to answer'), 'info', undo && { undo: () => takeBack(desk, undo, thread.id) });
  }

  // `id`: the thread to return to.
  function takeBack(desk, undo, id) {
    undo().then(() => {
      if (R.openDesk() === desk && desk.comments.find(id)) show(desk, id);
    }).catch((error) => WB.toast(WB.esc(error.message), 'error'));
  }

  R.going = { show, step, openList, closeList, toggleList, toLine, openAt, start, goToBox, dropBox, dealt, keepClear, spotOf, whenDrawn, focus };
})();

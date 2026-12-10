// What the diff's controls and keys do (WB.reviewPage.acts), each on a desk: going to a file, marking files reviewed and going
// on to the next, taking marks off, and changing level while staying where you are.

(() => {
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const P = R.paper;
  const nameOf = (path) => path.split('/').pop();
  const head = (path, off = 0) => ({ path, line: null, off, head: true });
  const failed = (error) => WB.toast(WB.esc(error.message), 'error');
  const lines = (n) => `${n} line${n === 1 ? '' : 's'}`;

  // A place at another level: kept first, so that's where the level opens.
  function at(desk, level, place) {
    const same = desk.shown.peek()?.level === level && desk.level.peek() === level;
    if (!same) desk.place.value = place;
    desk.setLevel(level);
    if (same) P.land(place);
  }

  // You went somewhere else than the comment you were on.
  function leaveComments(desk) {
    desk.cameFrom.value = false;
    if (desk.aside.peek()) desk.at.value = null;
  }
  function toLevel(desk, level) {
    leaveComments(desk);
    desk.setLevel(level);
  }

  function goTo(desk, path) {
    const file = desk.files.peek().find((each) => each.path === path);
    const { level } = desk.shown.peek();
    leaveComments(desk);
    if (desk.merged.peek() || (file && desk.isReviewed(file))) desk.setOpen(path, true);
    at(desk, desk.inLevel(path) ? level : 'all', head(path));
  }

  // The next file, or the top of this one and then the one before.
  function step(desk, by) {
    const files = desk.shown.peek()?.files || [];
    const index = files.findIndex((file) => file.path === desk.current.peek());
    const inside = by < 0 && index >= 0 && P.scrolledInto(files[index].path);
    const to = files[inside ? index : index + by];
    if (to) P.land(head(to.path));
  }

  // All of the file's change, on the line you're on when that's in it.
  function seeRest(desk, file, { say = false } = {}) {
    const place = desk.place.peek();
    at(desk, 'all', place?.path === file.path ? place : head(file.path));
    if (say) WB.toast('This is the whole change. Mark it here once you have read it.');
  }

  function saved(desk, files, on) {
    desk.setMarks(files, on).catch(failed);
    files.forEach((file) => desk.setOpen(file.path, on && R.isWriting(desk, file)));
  }

  // Folds the file and brings the next one left to where its header was, so its button is under the pointer.
  function mark(desk, file, { go = true } = {}) {
    if (!desk.sees(file)) {
      seeRest(desk, file, { say: true });
      return;
    }
    const before = desk.place.peek();
    const top = P.headTop(file.path);
    const focused = P.hasFocus(file.path);
    const next = desk.nextLeft(file);
    const writing = R.isWriting(desk, file);
    saved(desk, [file], true);
    if (go || desk.current.peek() === file.path) {
      P.land(head((next || file).path, top ?? 0));
      if (focused && next) P.settle().then(() => P.focusOn(next.path, '.cr-mark'));
    }
    const left = desk.counts.peek().since;
    WB.toast(WB.esc(`${left ? `${nameOf(file.path)} reviewed, ${left} left` : 'All files reviewed'}${writing ? '. Your unfinished comment is still in it.' : ''}`), 'info', {
      undo: () => {
        saved(desk, [file], false);
        if (go && before && desk.key === WB.tickets.selectedKey.peek()) P.land(before);
      },
    });
  }

  function takeOff(desk, file) {
    const top = P.headTop(file.path);
    saved(desk, [file], false);
    if (top !== null && desk.inLevel(file.path)) P.land(head(file.path, top));
  }

  const toggle = (desk, file, options) => (desk.isReviewed(file) ? takeOff(desk, file) : mark(desk, file, options));

  // A folder's box: every file in it, or off when they all are.
  function markFolder(desk, folder, files) {
    const on = !files.every(desk.isReviewed);
    const some = files.filter((file) => desk.isReviewed(file) !== on);
    const hidden = on && some.find((file) => !desk.sees(file));
    if (hidden) {
      seeRest(desk, hidden, { say: true });
      return;
    }
    const before = desk.place.peek();
    const current = some.find((file) => file.path === desk.current.peek());
    saved(desk, some, on);
    const next = on && current && desk.nextLeft(current);
    if (next) P.land(head(next.path));
    const left = desk.counts.peek().since;
    WB.toast(WB.esc(`${folder} ${on ? 'reviewed' : 'not reviewed'}, ${left} left`), 'info', {
      undo: () => {
        saved(desk, some, !on);
        if (next && before && desk.key === WB.tickets.selectedKey.peek()) P.land(before);
      },
    });
  }

  function fold(desk, file) {
    const top = P.headTop(file.path);
    desk.setOpen(file.path, !desk.isOpen(file));
    if (top !== null) P.land(head(file.path, top));
  }

  const onlySince = (desk, file) => at(desk, 'since', head(file.path));
  const whole = (desk, file) => at(desk, 'all', head(file.path));
  const toggleSplit = () => { R.split.value = !R.split.peek(); };

  R.acts = { at, toLevel, goTo, step, seeRest, mark, toggle, markFolder, fold, onlySince, whole, toggleSplit, lines, nameOf };
})();

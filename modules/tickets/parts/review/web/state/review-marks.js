// Files marked reviewed, added to each desk (review-data.js): isReviewed(file), changedSince(file), since(file) (what changed
// after you reviewed it, or null), counts, setMarks(files, on). A mark shows at once and goes to the server in turn; it comes
// off again if that fails. Taking one off brings back what you had reviewed before (domain/wb_marks.py).

(() => {
  const { signal, computed, batch } = WB.ui;
  const R = WB.reviewPage;
  if (!WB.tickets.newPage) return;
  const READ_AGAIN_MS = 350;

  R.deskParts.push((desk) => {
    const waiting = signal({}); // path → whether it's marked, until the server has it
    const approved = computed(() => desk.review.state.value.data?.approved || {});
    let reading = null;

    const markOf = (file) => approved.value[file.path] || (file.status === 'R' ? approved.value[file.oldPath] : null) || null;
    const isReviewed = (file) => {
      if (desk.merged.value) return false;
      if (file.path in waiting.value) return waiting.value[file.path];
      const mark = markOf(file);
      return Boolean(mark) && (mark.version === file.nowVersion || (file.reviewedVersion !== undefined && file.reviewedVersion === file.nowVersion));
    };
    const changedSince = (file) => !desk.merged.value && !isReviewed(file) && Boolean(markOf(file)) && !(file.path in waiting.value);
    const since = (file) => (changedSince(file) && file.sinceReview?.from === markOf(file).version ? file.sinceReview : null);

    const counts = computed(() => {
      const branch = desk.files.value.filter((file) => !file.undone);
      return {
        all: branch.length, reviewed: branch.filter(isReviewed).length, since: desk.files.value.filter((file) => !isReviewed(file)).length,
        uncommitted: desk.data.value?.counts?.uncommitted || 0,
      };
    });

    function settle(paths) {
      const left = { ...waiting.peek() };
      paths.forEach((path) => delete left[path]);
      waiting.value = left;
    }

    // What changed since a review, and what Uncommitted leaves out, are the server's to say: asked once you pause.
    function readSoon() {
      clearTimeout(reading);
      reading = setTimeout(() => desk.readAgain(), READ_AGAIN_MS);
    }

    async function send(files, on, mine) {
      const body = { ...desk.ids, action: on ? 'mark' : 'unmark', files: files.map(({ path, oldPath, nowVersion }) => ({ path, oldPath, version: nowVersion })) };
      // Only those no later press has changed again.
      const done = () => settle(files.map((file) => file.path).filter((path) => desk.lastMark.get(path) === mine));
      try {
        const answer = await WB.api('/api/review/change', body);
        batch(() => {
          desk.review.set(answer);
          done();
        });
        WB.emit('review-changed', desk.key);
      } catch (error) {
        done();
        throw error;
      } finally {
        readSoon();
      }
    }

    function setMarks(files, on) {
      const mine = {};
      files.forEach((file) => desk.lastMark.set(file.path, mine));
      waiting.value = { ...waiting.peek(), ...Object.fromEntries(files.map((file) => [file.path, on])) };
      return desk.inTurn(() => send(files, on, mine));
    }

    Object.assign(desk, { lastMark: new Map(), isReviewed, changedSince, since, counts, setMarks });
  });
})();

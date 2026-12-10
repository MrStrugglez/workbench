// Comments as the page thinks of them (docs/ticket-revamp/specs/comments.md), worked out without drawing. Both kinds come in one
// shape: { id, kind: 'private' | 'gitlab', state, path, side, line, endLine, text (its last line's), code (its lines), messages }.
// `state` is whose move it is and the group it's in, in the one order the list and N share:
//   answer  a colleague waits for you     back  Claude had the last word     next  goes with your next review
//   out     with Claude now               last  you answered last            done  resolved
// The first two are "for you". The server counts the same: private ones in wb_private_comments.py, held together by
// tests/test_comment_rules.py; for GitLab's it says itself which wait (`waits`), by the rule of My tickets' "Answer Lena".
//   WB.reviewPage.order: GROUPS, fromPrivate(saved), fromGitLab(thread, { review, working }), sorted(threads, files), isOpen, isForYou,
//   after(list, id) (where to go once it's dealt with), step(list, id, by), longest(list) (who waits longest), counter(list, id),
//   whereIs(thread, …), codeOf(lines, thread), range(lines, from, to), follow(lines, box, version), whyPrivate(file, box)

(() => {
  const R = WB.reviewPage;
  const GROUPS = [
    { id: 'answer', name: 'To answer on GitLab' }, { id: 'back', name: 'Claude answered' }, { id: 'next', name: 'In your next review' },
    { id: 'out', name: 'With Claude' }, { id: 'last', name: 'You answered last' }, { id: 'done', name: 'Resolved' },
  ];
  const RANK = Object.fromEntries(GROUPS.map(({ id }, index) => [id, index]));
  const CODE_LINES = 4;
  const MOST_CODE_LINES = 10;
  const LINES_BEFORE_GONE = 2;
  const BOX_AROUND = 12;
  const SURE_LINES = 5;

  const isOpen = (thread) => thread.state !== 'done';
  const isForYou = (thread) => thread.state === 'answer' || thread.state === 'back';
  const whoIs = (who) => (who === 'claude' ? 'Claude' : 'You');

  function privateState(saved) {
    if (saved.status === 'resolved') return 'done';
    if (saved.status === 'draft') return 'next';
    const last = saved.replies[saved.replies.length - 1];
    if (last) return last.who === 'claude' ? 'back' : last.draft ? 'next' : 'out';
    return saved.by === 'claude' && saved.round == null ? 'back' : 'out';
  }

  function fromPrivate(saved) {
    const code = saved.snippet || [];
    return {
      id: saved.id, kind: 'private', state: privateState(saved), suggested: saved.status === 'suggested', by: saved.resolvedBy === 'you' ? 'you' : null,
      path: saved.path, side: saved.side, line: saved.line, endLine: saved.endLine || saved.line, text: code.length ? code[code.length - 1] : null, code,
      messages: [{ who: whoIs(saved.by), body: saved.body, images: saved.images || [] },
                 ...saved.replies.map((reply, index) => ({ who: whoIs(reply.who), body: reply.body, images: reply.images || [], at: reply.at, draft: Boolean(reply.draft), index }))],
    };
  }

  // Handed to Claude and not answered yet. Once he stops without an answer, the colleague waits for you again.
  function handed(short, review) {
    const round = [...(review?.rounds || [])].reverse().find((each) => (each.comments || []).includes(short));
    return Boolean(round) && !(review.gitlab?.[short] || []).some((answer) => answer.round === round.number);
  }

  function fromGitLab(thread, { review, working }) {
    const { notes, resolvable } = thread;
    const last = notes[notes.length - 1];
    const answers = review?.gitlab?.[thread.short] || [];
    const isOut = working && handed(thread.short, review);
    const isDone = thread.resolved || (!resolvable && !thread.waits); // a plain comment can't be resolved, only answered
    const state = isDone ? 'done' : isOut ? 'out' : thread.waits ? 'answer' : 'last';
    return {
      id: `gl:${thread.id}`, kind: 'gitlab', thread: thread.id, state, resolvable, resolved: thread.resolved, webUrl: thread.webUrl,
      by: thread.resolvedBy ? (thread.resolvedBy.mine ? 'you' : thread.resolvedBy.name) : null,
      path: thread.path, side: thread.side, line: thread.line, endLine: thread.line, text: thread.lineText ?? null, code: thread.lineText == null ? [] : [thread.lineText],
      messages: notes.map((note) => ({ who: note.mine ? 'You' : note.author, body: note.body, at: note.at })),
      mineLast: last.mine, lastAt: last.at, from: [...notes].reverse().find((note) => !note.mine)?.author || null,
      answers: answers.map(({ body, at }) => ({ who: 'Claude', body, at })),
      // Claude's answer stands until a colleague writes again.
      canHand: !isOut && !answers.some((answer) => answer.at >= Date.parse(last.at)),
    };
  }

  // Within a group by file and line, as the diff has them; a file no longer in it after those, and on no line last.
  function sorted(threads, files) {
    const order = new Map(files.map((file, index) => [file.path, index]));
    const placed = threads.map((thread, index) => {
      const file = fileOf(thread, files);
      const lines = file ? linesOf(file) : [];
      const found = file ? R.rows.lineOf(lines, thread) : null;
      return { thread, index, file: file ? order.get(file.path) : thread.path ? files.length : files.length + 1, line: found ? lines.indexOf(found) : -1 };
    });
    return placed.sort((a, b) => RANK[a.thread.state] - RANK[b.thread.state] || a.file - b.file || a.line - b.line
      || (a.thread.path || '').localeCompare(b.thread.path || '') || a.index - b.index).map((each) => each.thread);
  }

  const linesOf = (file) => file.hunks.flatMap((hunk) => hunk.lines);
  const fileOf = (thread, files) => (thread.path ? files.find((file) => file.path === thread.path) || files.find((file) => file.status === 'R' && file.oldPath === thread.path) || null : null);

  // The next one that's for you, else the one before it. `list`: the order from before it was dealt with.
  function after(list, id) {
    const at = list.findIndex((thread) => thread.id === id);
    const other = (thread) => thread.id !== id && isForYou(thread);
    return (list.slice(at + 1).find(other) || list.slice(0, Math.max(0, at)).reverse().find(other))?.id ?? null;
  }

  // N and ⇧N: every open one, round at the ends.
  function step(list, id, by) {
    const open = list.filter(isOpen);
    if (!open.length) return null;
    const at = open.findIndex((thread) => thread.id === id);
    const to = at < 0 ? (by > 0 ? 0 : open.length - 1) : (at + by + open.length) % open.length;
    return open[to].id;
  }

  // The colleague My tickets names first is the one who has waited longest.
  const longest = (list) => list.filter((thread) => thread.state === 'answer')
    .reduce((first, thread) => (!first || Date.parse(thread.lastAt) < Date.parse(first.lastAt) ? thread : first), null)?.id ?? null;

  const comments = (count) => `${count} comment${count === 1 ? '' : 's'}`;
  function counter(list, id) {
    const open = list.filter(isOpen);
    const at = open.findIndex((thread) => thread.id === id);
    const yours = open.filter(isForYou).length;
    const stuck = open.some((thread) => thread.state === 'answer');
    if (!open.length) return { text: `${list.length} resolved`, stuck };
    if (at >= 0) return { text: `${at + 1} of ${comments(open.length)}`, stuck };
    return { text: `${comments(open.length)}${yours ? `, ${yours} for you` : ''}`, stuck };
  }

  // Where going to a thread leads: { level, line } (a line of that level's diff; null: above the file, its line is gone), or null
  // when it's on no line or its file isn't in the diff any more. `shown`: the file's lines at the level on screen, or null.
  function whereIs(thread, { files, level, shown }) {
    const file = fileOf(thread, files);
    if (!file) return null;
    const here = shown && R.rows.lineOf(shown, thread, { level });
    if (here) return { path: file.path, level, line: here };
    return { path: file.path, level: 'all', line: R.rows.lineOf(linesOf(file), thread) };
  }

  // The few lines a comment is about, for the list. A line that's gone shows as it was, under the ones before it.
  function codeOf(lines, thread) {
    const { numberOn, lineOf } = R.rows;
    const found = lineOf(lines, thread);
    const wanted = Math.min(MOST_CODE_LINES, Math.max(CODE_LINES, thread.endLine - thread.line + 1));
    if (found) {
      const before = lines.slice(0, lines.indexOf(found) + 1).filter((line) => found.type === 'del' || line.type !== 'del');
      return { gone: false, number: numberOn(found, thread.side), lines: before.slice(-wanted) };
    }
    const before = lines.filter((line) => numberOn(line, thread.side) != null && numberOn(line, thread.side) < thread.line).slice(-LINES_BEFORE_GONE);
    return { gone: true, number: null, lines: [...before, ...thread.code.slice(-MOST_CODE_LINES).map((text) => ({ type: 'was', old: null, new: null, text }))] };
  }

  // The lines picked from one to another (either way round), on the side the last of them is on.
  function range(lines, from, to) {
    const [first, last] = [lines.indexOf(from), lines.indexOf(to)].sort((a, b) => a - b);
    const side = R.rows.sideOf(lines[last]);
    const all = lines.filter((line) => R.rows.numberOn(line, side) != null);
    const picked = lines.slice(first, last + 1).filter((line) => R.rows.numberOn(line, side) != null);
    return { side, line: R.rows.numberOn(picked[0], side), endLine: R.rows.numberOn(lines[last], side), text: lines[last].text, around: aroundOf(all, all.indexOf(lines[last])), code: picked.map((line) => line.text) };
  }

  // The box's line after its file changed, known by its text and the lines around it: the box with its new numbers, or `unsure` when
  // that line can't be told from others like it. `version`: the file's now.
  function follow(lines, box, version) {
    const all = lines.filter((line) => R.rows.numberOn(line, box.side) != null);
    const run = (at, texts, by) => {
      const end = texts.findIndex((text, n) => all[at + by * (n + 1)]?.text !== text);
      return end < 0 ? texts.length : end;
    };
    const { before, after: behind } = box.around;
    const alike = all.flatMap((line, at) => (line.text === box.text ? [{ at, score: run(at, before, -1) + run(at, behind, 1) }] : []));
    const best = alike.reduce((most, each) => Math.max(most, each.score), -1);
    const found = alike.filter((each) => each.score === best);
    const number = (each) => R.rows.numberOn(all[each.at], box.side);
    const same = box.version === version ? found.find((each) => number(each) === box.endLine) : null;
    const sure = best >= Math.min(SURE_LINES, before.length + behind.length) ? (found.length === 1 ? found[0] : same) : null;
    if (!sure) return { ...box, unsure: true };
    const moved = number(sure) - box.endLine;
    return { ...box, line: box.line + moved, endLine: box.endLine + moved, around: aroundOf(all, sure.at), version, unsure: false };
  }
  const aroundOf = (all, at) => ({ before: all.slice(Math.max(0, at - BOX_AROUND), at).map((line) => line.text).reverse(), after: all.slice(at + 1, at + 1 + BOX_AROUND).map((line) => line.text) });

  // Why a line can't take a comment on GitLab, or null when it may (the server has the last word). `file`: as at All changes; `level`: where the line was picked.
  function whyPrivate(file, { side, endLine, level, unsure }) {
    if (unsure) return 'The file changed around this line: pick it again to comment on GitLab';
    if (side === 'old') return level === 'all' ? null : 'A removed line goes on GitLab from All changes only';
    const { uncommitted = [], local = [] } = file?.layers || {};
    return !file || uncommitted.includes(endLine) || local.includes(endLine) ? "This line isn't on GitLab yet: push it first" : null;
  }

  R.order = { GROUPS, fromPrivate, fromGitLab, sorted, fileOf, linesOf, isOpen, isForYou, after, step, longest, counter, whereIs, codeOf, range, follow, whyPrivate, comments };
})();

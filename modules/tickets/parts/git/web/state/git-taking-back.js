// Phase 6's presses (docs/ticket-revamp/specs/git.md): taking work back and setting it aside, a merge's conflicts, and cleaning up. Each that can be
// taken back says so with an Undo. On WB.tickets.git:
//   undoCommit(ticket)  discard(ticket, paths)  stash(ticket)  unstash(ticket, id)  restoreCopy(ticket, id)
//   useVersion(ticket, path, side)  unresolve(ticket, path)  mergeWords(key) (a signal)  commitMerge(ticket)  abortMerge(ticket)
//   cleanUp(ticket, deleteBranch)  bringBack(ticket, id)

(() => {
  const { batch } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;

  // The commit's files come back ticked and the others not; its message returns when both boxes are empty.
  G.undoCommit = async (ticket) => {
    const known = G.facts(ticket).state.peek().data;
    const answer = await G.press(ticket, 'undoCommit', { commit: known?.head });
    if (!answer) return null;
    const { message, text, out } = G.writing(WB.ticketKey(ticket));
    const { undone } = answer;
    const before = { out: out.peek() };
    batch(() => {
      const files = answer.facts?.files || [];
      out.value = files.filter((file) => !undone.paths.includes(file.path)).flatMap((file) => (file.old ? [file.path, file.old] : [file.path]));
      if (!message.peek().trim() && !text.peek().trim()) [message.value, text.value] = [undone.message, undone.description];
    });
    const put = { out: out.peek(), message: message.peek(), text: text.peek() };
    // Its Undo takes back what this put in the boxes too, unless you changed it since.
    const redo = async () => {
      if (!await G.do(ticket, 'redoCommit', { commit: undone.commit })) return;
      batch(() => {
        if (message.peek() === put.message && text.peek() === put.text && put.message === undone.message) [message.value, text.value] = ['', ''];
        if (out.peek() === put.out) out.value = before.out;
      });
    };
    G.say(ticket, G.done.undoCommit(answer), { undo: redo });
    return answer;
  };

  // `seen`: the facts the question was asked with; a file changed after that is refused ("Look again"), not discarded unseen.
  G.discard = async (ticket, paths, seen = null) => {
    const answer = await G.press(ticket, 'discard', { paths }, seen);
    if (answer) G.say(ticket, G.done.discard(answer), { undo: () => G.restoreCopy(ticket, answer.copy) });
    return answer;
  };

  G.restoreCopy = (ticket, id) => G.do(ticket, 'restore', { id });

  G.stash = async (ticket) => {
    const answer = await G.press(ticket, 'stash');
    if (answer) G.say(ticket, G.done.stash(answer), { undo: () => G.unstash(ticket, answer.stash) });
    return answer;
  };

  G.unstash = (ticket, id) => G.do(ticket, 'unstash', { id });

  // A merge's conflicts

  G.useVersion = (ticket, path, side) => G.do(ticket, 'useVersion', { path, side });
  G.unresolve = (ticket, path) => G.do(ticket, 'unresolve', { path });
  // null until you write in it: git's own message is shown then.
  G.mergeWords = (key) => T.keptWords(key, 'git merge message');

  G.commitMerge = async (ticket) => {
    const known = G.facts(ticket).state.peek().data;
    const words = G.mergeWords(WB.ticketKey(ticket));
    const was = words.peek();
    const answer = await G.do(ticket, 'commitMerge', { message: (was ?? known?.merging?.message ?? '').trim() });
    if (answer && words.peek() === was) words.value = null;
    return answer;
  };

  // The words written for this merge go with it: the next merge starts from git's own message.
  G.abortMerge = async (ticket) => {
    const words = G.mergeWords(WB.ticketKey(ticket));
    const was = words.peek();
    const answer = await G.do(ticket, 'abort');
    if (answer && words.peek() === was) words.value = null;
    return answer;
  };

  // After the merge request was merged

  G.cleanUp = (ticket, deleteBranch) => G.do(ticket, 'cleanUp', { deleteBranch });
  G.bringBack = (ticket, id) => G.do(ticket, 'bringBack', { id });
})();

// The Git screen's questions before something that can lose work: discard one file or all, abort the merge, clean up after a merged ticket.
// Each opens with the focus on the safe button, and gives it back to what opened it. What was shown when you pressed is what's sent.

(() => {
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const { plural, nameOf } = G;
  const esc = WB.esc;

  // A press that failed says why in the dialog, not behind it.
  function ask({ ticket, title, body, label, busyLabel, from, run }) {
    const key = WB.ticketKey(ticket);
    const dialog = WB.dialog({
      title, body, closeLabel: label.keep,
      actions: [{ label: label.go, danger: true, busyLabel, run: async () => {
        if (await run()) return;
        const problem = G.problem(key);
        G.clearProblem(key);
        throw new Error(problem?.message || 'Something else is being done. Try again in a moment.');
      } }],
    });
    dialog.buttons[0].focus();
    dialog.onClose(() => G.refocus(from));
    return dialog;
  }

  // What discarding does to one file, in words.
  function undone(ticket, file) {
    if (file.status === 'A') return 'The new file is deleted.';
    if (file.status === 'D') return 'The file comes back as the last commit has it.';
    if (file.old) return `It goes back to its old name, ${nameOf(file.old)}, as the last commit has it.`;
    const change = file.kind === 'submodule' ? null : G.file(ticket, file).state.peek().data;
    const counted = change?.hunks ? ` ${plural(change.additions, 'added line')} and ${plural(change.deletions, 'removed line')} are undone.` : '';
    return `The file goes back to the last commit.${counted}`;
  }

  // What the question was asked about is what's sent: a file that changes while it's open is refused, not discarded unseen.
  const seenNow = (ticket) => G.facts(ticket).state.peek().data;

  G.askDiscard = (ticket, file, from) => {
    const seen = seenNow(ticket);
    return ask({
      ticket,
      title: `Discard your changes to ${nameOf(file.path)}?`,
      body: `<p>${esc(undone(ticket, file))}</p><p>Workbench keeps a copy, so you can restore it.</p>`,
      label: { keep: 'Cancel', go: 'Discard changes' }, busyLabel: 'Discarding…', from,
      run: () => G.discard(ticket, [file.path], seen),
    });
  };

  G.askDiscardAll = (ticket, facts, from) => {
    const seen = seenNow(ticket);
    const paths = facts.files.map((file) => file.path);
    const listed = paths.slice(0, 12).map((path) => `<div class="tg-dialog-path"><code>${esc(path)}</code></div>`).join('');
    return ask({
      ticket,
      title: `Discard changes to all ${plural(paths.length, 'file')}?`,
      body: `<p>They go back to the last commit; new files are deleted:</p>${listed}${paths.length > 12 ? `<p>and ${paths.length - 12} more.</p>` : ''}<p>Workbench keeps a copy, so you can restore them.</p>`,
      label: { keep: 'Cancel', go: `Discard ${plural(paths.length, 'file')}` }, busyLabel: 'Discarding…', from,
      run: () => G.discard(ticket, paths, seen),
    });
  };

  G.askAbort = (ticket, facts, from) => {
    const own = facts.merging?.own.length || 0;
    const resolved = facts.merging?.files.some((file) => file.resolved);
    return ask({
      ticket,
      title: 'Abort the merge?',
      body: `<p>The branch goes back to how it was before the merge.${own ? ` Your ${plural(own, 'uncommitted file')} ${own === 1 ? 'stays' : 'stay'} as ${own === 1 ? 'it is' : 'they are'}.` : ''}</p>
        <p>${resolved ? 'Workbench keeps a copy of what you resolved: ⋯ above the files restores it.' : 'Workbench keeps a copy of the files as they are.'}</p>`,
      label: { keep: 'Keep merging', go: 'Abort merge' }, busyLabel: 'Aborting…', from,
      run: () => G.abortMerge(ticket),
    });
  };

  // Asks the server first what goes: the files a copy is kept of, and whether the branch was proven merged.
  G.askCleanUp = async (ticket, facts, from) => {
    let about;
    try {
      about = await G.cleaning(ticket);
    } catch (error) {
      WB.toast(esc(error.message), 'error');
      return;
    }
    if (T.selectedKey.peek() !== WB.ticketKey(ticket)) return;
    const folder = about.worktree ? `<p>Removes the worktree <code>${esc(G.short(about.worktree))}</code>, with what was built in it.</p>` : '';
    const kept = about.kept.map((path) => `<p><code>${esc(path)}</code> differs from your clone's. A copy is kept.</p>`).join('');
    const branch = about.delete ? `<label class="tg-dialog-check"><input type="checkbox" data-delete-branch checked /> Delete the local branch <code>${esc(facts.branch)}</code> too</label>
        <p class="tg-dialog-small">Everything in it was merged. A copy is kept, so it can be brought back.</p>`
      : about.branch ? `<p>${esc(about.stays)}</p>` : '';
    const dialog = ask({
      ticket,
      title: `Clean up after !${facts.merged.iid}?`, body: `${folder}${kept}${branch}`,
      label: { keep: 'Keep it', go: 'Clean up' }, busyLabel: 'Cleaning up…', from,
      run: () => G.cleanUp(ticket, Boolean(dialog.element.querySelector('[data-delete-branch]')?.checked)),
    });
  };
})();

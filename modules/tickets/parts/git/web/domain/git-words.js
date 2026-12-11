// The Git screen's words, from the facts the server gives (GET /api/git/facts): WB.tickets.git, on which the part's other scripts go on.
//   tab(facts)      the tab's { fact, tone, detail }, first match wins (docs/ticket-revamp/specs/page.md)
//   cells(facts, busy)   the bar's cells
//   done(act, answer)    what a press that worked says
//   keptLine(copy)       a kept copy's line in ⋯: "discarded 10 min ago"

(() => {
  const T = WB.tickets;
  if (!T.newPage) return;
  const G = T.git = {};

  const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
  const nameOf = (path) => path.split('/').pop();
  const folderOf = (path) => path.split('/').slice(0, -1).join('/');
  const named = (paths) => (paths.length > 2 ? `${nameOf(paths[0])} and ${paths.length - 1} more` : paths.map(nameOf).join(' and '));
  const ago = (at) => (at ? Date.now() - at < 60000 ? 'just now' : WB.timeAgo(at).replace(/ minutes?/, ' min') : 'not yet');

  function tab(facts) {
    if (facts.merged) return { fact: 'Merged', detail: `into ${facts.target}` };
    if (!facts.head && !facts.folder) return { fact: 'No branch', detail: `from ${facts.target}` };
    if (facts.operation?.unresolved) return { fact: 'Conflicts', tone: 'bad', detail: plural(facts.operation.unresolved, 'file') };
    if (facts.operation?.kind === 'merge') return { fact: 'Merge to commit', tone: 'warn', detail: `of ${facts.target}` };
    const files = facts.files.length;
    const late = facts.toPull ? `${facts.toPull} to pull` : facts.behind ? `${facts.behind} behind` : '';
    const place = facts.place === 'clone' ? 'In your clone' : '';
    if (files) return { fact: `${files} uncommitted`, detail: [facts.toPush && `${facts.toPush} to push`, late].filter(Boolean).join(' · ') || place || (facts.onGitLab ? 'all pushed' : 'not pushed yet') };
    if (facts.toPush) return { fact: `${facts.toPush} to push`, detail: late || place || plural(facts.toPush, 'commit') };
    if (!facts.onGitLab) return { fact: 'Branch ready', detail: late || place || `from ${facts.target}` };
    if (!facts.allPushed && facts.local) return { fact: 'To push', detail: late || place || 'GitLab is behind' };
    return { fact: 'All pushed', detail: late || place || 'up to date' };
  }

  // The bar. `busy` is the press that's going on, also another window's.

  function folderCell(facts) {
    if (!facts.folder) return { name: 'No folder', line: facts.gone ? 'Its folder is gone' : 'Not checked out' };
    if (facts.place === 'clone') return { name: 'Your clone', line: facts.lent ? 'Branch lent here' : nameOf(facts.folder), lent: facts.lent };
    const setup = { running: 'Setting up…', failed: 'Setup failed', interrupted: 'Setup was cut off' }[facts.setup?.state];
    return { name: nameOf(facts.folder), line: setup || 'Worktree', warn: setup && facts.setup.state !== 'running' };
  }

  const branchCell = (facts) => ({ name: facts.branch, line: facts.merged ? `Merged into ${facts.target}` : `Branch, from ${facts.target}` });

  function baseCell(facts, busy) {
    if (busy === 'merge') return { name: `Merging ${facts.target}…`, line: 'One moment', spin: true, off: true };
    if (facts.operation?.kind === 'merge') return { name: facts.target, line: 'Merging now', off: true };
    return facts.behind ? { name: `Merge ${facts.target}`, line: plural(facts.behind, 'new commit') } : { name: facts.target, line: 'Nothing new', off: true };
  }

  function fetchCell(facts, busy) {
    if (busy === 'pull') return { act: 'pull', name: 'Pulling…', line: plural(facts.toPull, 'commit'), off: true, spin: true };
    if (busy === 'fetch') return { act: 'fetch', name: 'Fetching…', line: ago(facts.fetchedAt), off: true, spin: true };
    if (facts.toPull) return { act: 'pull', name: 'Pull', line: `${facts.toPull} to get`, why: facts.off.pull || `Gets ${plural(facts.toPull, 'commit')} from GitLab`, off: Boolean(facts.off.pull || busy) };
    return { act: 'fetch', name: 'Fetch', line: ago(facts.fetchedAt), why: `See what's new on GitLab, for this branch and ${facts.target}`, off: Boolean(busy) };
  }

  function pushCell(facts, busy) {
    if (busy === 'push' || busy === 'commitPush') return { name: 'Pushing…', line: plural(facts.toPush, 'commit'), off: true, spin: true };
    if (facts.off.push) return { name: 'Push to GitLab', line: facts.off.push, off: true };
    const line = facts.toPush ? plural(facts.toPush, 'commit') : facts.onGitLab ? 'GitLab is behind' : 'Push the branch';
    return { name: 'Push to GitLab', line, off: Boolean(busy), why: 'Everyone on the project sees what you push' };
  }

  // What a press that worked says.
  const stray = (astray) => `Your changes to ${named(astray)} didn't fit back by themselves; they're safe: ⋯ above the files restores them.`;
  const done = {
    commit: () => 'Committed on this Mac',
    push: ({ pushed }, facts) => (pushed ? `Pushed ${plural(pushed, 'commit')} to GitLab` : facts?.onGitLab ? 'GitLab has the branch as it is here now' : 'Pushed the branch to GitLab'),
    fetch: (answer, facts) => {
      if (!answer.new || !facts) return answer.new ? 'Fetched' : 'Nothing new on GitLab';
      const found = [facts.toPull && `${plural(facts.toPull, 'commit')} to pull`, facts.behind && `${plural(facts.behind, 'new commit')} on ${facts.target}`].filter(Boolean);
      return found.join(', ') || 'Fetched';
    },
    pull: ({ pulled, onTop, astray }) => `Pulled ${plural(pulled, 'commit')}.${onTop ? ' Yours now sits on top of them.' : ''}${astray.length ? ` ${stray(astray)}` : ''}`,
    merge: ({ astray, conflicts }, facts) => {
      if (conflicts) return `Merging ${facts?.target || 'the base'}: resolve the conflicts, then commit the merge.`;
      return astray.length ? `${facts?.target || 'The base'} is merged in. ${stray(astray)}` : `Merged ${facts?.target || 'the base'} in. Not pushed yet.`;
    },
    putBack: () => 'The branch and your files are as before the pull',
    restore: ({ restored }) => `Restored ${named(restored)}`,
    lend: () => 'Your clone is on this branch now',
    handBack: (answer, facts) => `Back in its worktree.${facts?.clone?.branch ? ` The clone is on ${facts.clone.branch}.` : ''}`,
    open: () => 'The branch has its worktree again',
    remove: ({ kept }) => `Worktree removed. The branch stays.${kept.length ? ` A copy of ${named(kept)} is kept.` : ''}`,
    setUp: () => 'Running the setup again',
    undoCommit: () => 'Commit undone. Its changes are back in your files.',
    redoCommit: () => 'The commit is back',
    discard: ({ discarded }) => `Discarded ${named(discarded)}`,
    stash: ({ stashed }) => `${plural(stashed, 'file')} stashed`,
    unstash: ({ restored }) => `Restored ${named(restored)} from the stash`,
    useVersion: ({ used }, facts) => (used === 'ours' ? "This branch's version is used" : `${facts?.target || 'The base'}'s version is used`),
    unresolve: () => 'The conflict is back',
    commitMerge: (answer, facts) => `Merged ${facts?.target || 'the base'} in. Not pushed yet.`,
    abort: () => 'The merge is aborted. Workbench keeps a copy of what you resolved.',
    cleanUp: ({ kept, deleted }) => `Cleaned up.${deleted ? ' The local branch is gone, and can be brought back.' : ''}${kept.length ? ` A copy of ${named(kept)} is kept.` : ''}`,
    bringBack: () => 'The local branch is back',
  };

  // What a kept copy was kept before, as its line in ⋯ says it: "discarded 10 min ago".
  const KEPT_AS = { discarding: 'discarded', 'undoing a commit': 'kept when a commit was undone', stashing: 'kept when stashed' };
  const keptLine = (copy) => `${KEPT_AS[copy.act] || `kept before ${copy.act}`} ${WB.timeAgo(copy.at)}`;

  Object.assign(G, { plural, nameOf, folderOf, named, ago, tab, folderCell, branchCell, baseCell, fetchCell, pushCell, done, keptLine });
})();

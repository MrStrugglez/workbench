// What the Git tab says, from the ticket's workspace and how far its branch is behind: { fact, tone, detail }, first match
// wins (docs/ticket-revamp/specs/page.md). `behind` is undefined until it's known.

(() => {
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function gitTab(ws, behind) {
    if (ws.merged) return { fact: 'Merged', detail: `into ${ws.merged.targetBranch}` };
    if (!ws.localBranch && !ws.remoteBranch) return { fact: 'No branch', detail: `from ${ws.target}` };
    const uncommitted = ws.checkedOut ? ws.uncommitted.length : 0;
    const toPush = ws.unpushedCommits?.length || 0;
    const late = behind ? `${behind} behind` : '';
    const place = ws.place === 'clone' ? 'In your clone' : '';
    if (uncommitted) return { fact: `${uncommitted} uncommitted`, detail: [toPush && `${toPush} to push`, late].filter(Boolean).join(' · ') || place || 'all pushed' };
    if (toPush) return { fact: `${toPush} to push`, detail: late || place || plural(toPush, 'commit') };
    if (!ws.remoteBranch || !ws.aheadOfTarget) return { fact: 'Branch ready', detail: late || place || `from ${ws.target}` };
    return { fact: 'All pushed', detail: late || place || 'up to date' };
  }

  WB.tickets.gitTab = gitTab;
})();

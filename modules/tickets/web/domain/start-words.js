// Starting a ticket in words (docs/ticket-revamp/specs/starting.md): what the chat's place shows (`stage`), the two buttons' lines, the
// steps' names, and the card about a start as it stands (`card`). A start is /api/starting's, and its steps and what's offered are the server's.

(() => {
  const GITLAB = new Set(['push', 'mr', 'card']);
  const WORDS = { done: 'done', run: 'being made', wait: 'waiting', off: 'left for now' };
  const short = (column) => column.split(': ').pop();
  const stateOf = (start, id) => start.steps.find((step) => step.id === id)?.state;

  // new: nothing to work on yet · starting · away: there's a branch, checked out nowhere · ready
  function stage(ws, start) {
    if (start && ['branch', 'folder', 'claude'].some((id) => !['done', undefined].includes(stateOf(start, id)))) return 'starting';
    if (ws.folder) return 'ready';
    if (start) return start.phase === 'running' ? 'starting' : 'away';
    return ws.merged || !(ws.localBranch || ws.remoteBranch) ? 'new' : 'away';
  }

  const made = ({ where, column }) => `Makes the branch${where === 'clone' ? '' : ', its worktree'} and an open merge request on GitLab${column ? `, and moves the card to ${column}` : ''}.`;
  const handLine = (how) => `${made(how)} Then Gloop does the ticket, and you review and commit. No reviewer is asked yet.`;
  const onlyLine = (how) => `${made(how)} Gloop waits for you. No reviewer is asked yet.`;
  const ownLine = ({ where }) => `Your own words start it too. They make the branch${where === 'clone' ? '' : ' and worktree'} on this Mac, and nothing on GitLab. The card stays.`;

  function nameOf(id, start, column) {
    return {
      branch: start.used ? 'Its branch' : `Branch from ${start.base}`,
      folder: start.where === 'clone' ? 'Switch your clone to it' : 'Its own worktree',
      claude: 'Claude starts', push: 'Branch on GitLab', mr: 'Merge request', card: `Card to ${column ? short(column) : 'its column'}`,
    }[id];
  }

  const WITHOUT = { branch: 'a branch', claude: 'Claude', push: 'its branch on GitLab', mr: 'a merge request', card: 'its card' };
  const MISSES = { branch: 'Not started: there is no branch', claude: 'Claude didn’t start', push: 'Started, but the branch isn’t on GitLab',
                   mr: 'Started, but there is no merge request', card: 'Started, but the card didn’t move' };
  const FINISH = { push: 'Push it and make the merge request', mr: 'Make the merge request', card: 'Move the card' };
  const missed = (id, start) => MISSES[id] || (start.where === 'clone' ? 'Not started: your clone didn’t switch' : 'Not started: there is no worktree');

  // What's fine although a step wasn't.
  function comfort(start, step) {
    if (!GITLAB.has(step)) return step === 'claude' ? `Your branch${start.where === 'clone' ? ' is' : ' and worktree are'} fine.` : '';
    if (stateOf(start, 'claude') === 'done') return step === 'mr' ? 'Claude works on; it doesn’t need the MR.' : 'Claude works on.';
    if (start.waits) return 'Claude starts once the worktree is set up.';
    return `Your branch${start.where === 'clone' ? ' is' : ' and worktree are'} fine.`;
  }

  const sentence = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);

  // { title, chips, now, count, said, button: the words of `again` }, or { line, share } once there's nothing left to do here.
  function card(start, iid, column) {
    const missing = start.missing[0];
    const names = (id) => nameOf(id, start, column);
    if (start.phase === 'own') {
      return { line: `Branch${start.where === 'clone' ? '' : ' and worktree'} made on this Mac. ${start.pushed ? 'You pushed it; there is no merge request.' : 'Nothing is on GitLab.'}`,
               share: `${start.pushed ? 'Make' : 'Push it, make'} the merge request${column === null ? '' : `, card to ${column ? short(column) : 'its column'}`}` };
    }
    if (start.phase === 'ready') {
      const moved = start.steps.some((step) => step.id === 'card') && column;
      return { line: `Branch, ${start.where === 'clone' ? '' : 'worktree and '}${start.mr ? `!${start.mr}` : 'merge request'} are ready.${moved ? ` The card is in ${short(column)}.` : ''}` };
    }
    const chips = start.steps.map((step) => ({ name: names(step.id), state: step.state,
      says: step.state === 'bad' ? (start.stuck.kind === 'gitlab' ? 'GitLab refused' : 'failed') : step.id === 'claude' && start.waits ? 'waits for the worktree’s setup' : WORDS[step.state] }));
    const about = { chips, count: `${start.done} of ${start.steps.length}` };
    if (start.phase === 'failed') {
      const { step, said, kind } = start.stuck;
      return { ...about, title: missed(step, start), now: `${names(step)}: ${kind === 'gitlab' ? 'refused' : 'failed'}`, button: 'Try again',
               said: `${kind === 'gitlab' ? `GitLab said: “${said}”.` : sentence(said)} ${comfort(start, step)}`.trim() };
    }
    if (start.phase === 'left') return { ...about, title: `Started without ${WITHOUT[missing]}`, now: `No ${missing === 'card' ? 'card moved' : missing === 'push' ? 'branch on GitLab' : 'merge request'}`, button: FINISH[missing] };
    if (start.phase === 'halfway') {
      return { ...about, title: `#${iid} is started halfway`, now: `Not yet: ${names(missing)}`, button: 'Finish it', said: 'Workbench closed before it was done.' };
    }
    const now = start.steps.filter((step) => step.state === 'run').pop();
    return { ...about, title: `Starting #${iid}`, now: now ? (now.id === 'claude' && start.waits ? 'Claude starts after the setup' : names(now.id)) : '' };
  }

  WB.tickets.startWords = { stage, handLine, onlyLine, ownLine, card, reachesGitLab: (start) => start.missing.some((id) => GITLAB.has(id)) };
})();

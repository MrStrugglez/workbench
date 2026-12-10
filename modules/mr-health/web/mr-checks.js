// MR health's reading of GitLab's answer (WB.mrHealth.summary) and its rows: each check that stops the MR merging as a
// sentence with what to do about it, who reviewed and approved it, and the checks it passes, on one line. Words for
// a blocker come from the tickets module's T.MR_BLOCKERS, so the band says what the ticket's card says.

(() => {
  const { html, useResource } = WB.ui;
  const T = WB.tickets;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const CHECKING = new Set(['checking', 'unchecked', 'preparing', 'approvals_syncing', 'ci_still_running']);
  const PASSED = {
    draft_status: 'Not a draft', conflict: 'No conflicts', need_rebase: 'No rebase needed', discussions_not_resolved: 'Threads resolved',
    ci_must_pass: 'Pipeline passed', not_approved: 'Approved', requested_changes: 'No changes requested', commits_status: 'Commits fine',
    locked_lfs_files: 'No locked files', locked_paths: 'No locked paths', jira_association_missing: 'Jira key there',
    external_status_checks: 'Status checks passed', blocked_status: 'Not waiting on other MRs', security_policy_violations: 'Security policies met',
    merge_time: 'Merge time reached',
  };
  const REVIEWED = { unreviewed: 'not reviewed yet', review_started: 'reviewing', reviewed: 'reviewed', requested_changes: 'requested changes', approved: 'approved' };
  const hasTab = (id) => WB.slotItems('ticket.tabs').some((t) => t.id === id);

  // What the band shows: its tone, its headline, what blocks the MR (each a T.mrBlock look) and what it passes.
  function summary(health) {
    const { mr } = health;
    if (mr.state === 'merged') return { tone: 'merged', headline: `Merged into ${mr.targetBranch}${health.mergedBy ? ` by ${health.mergedBy}` : ''}`, blockers: [], passed: [] };
    if (mr.state === 'closed') return { tone: 'none', headline: `!${mr.iid} was closed without merging`, blockers: [], passed: [] };
    const look = (id) => ({ id, ...T.mrBlock({ ...mr, mergeStatus: id }) });
    let blockers = health.checks.filter((c) => c.status === 'failed' || c.status === 'warning').map((c) => look(c.id));
    // An older GitLab names only the first failing reason, without the checks.
    if (!blockers.length && health.status && health.status !== 'mergeable' && !CHECKING.has(health.status)) blockers = [look(health.status)];
    const passed = health.checks.filter((c) => c.status === 'success' && PASSED[c.id]).map((c) => PASSED[c.id]);
    if (blockers.length) {
      const tone = blockers.some((b) => b.tone === 'bad') ? 'bad' : 'warn';
      const headline = blockers.length === 1 ? `Blocked: ${blockers[0].sentence}` : `Blocked · ${blockers.length} things stop it merging`;
      return { tone, headline, blockers, passed };
    }
    if (CHECKING.has(health.status)) return { tone: 'busy', headline: T.mrBlock({ ...mr, mergeStatus: health.status }).sentence, blockers, passed, checking: true };
    const approved = health.approvedBy.length ? ` · approved by ${health.approvedBy.join(', ')}` : '';
    return { tone: 'ok', headline: `${health.autoMerge ? 'Merges when the pipeline passes' : 'Ready to merge'}${approved}`, blockers, passed };
  }

  // A blocker in more words than the badge's, from what GitLab said about it.
  function sentence(blocker, health) {
    const { threads, reviewers, pipeline } = health;
    if (blocker.id === 'discussions_not_resolved' && threads.open) return `${plural(threads.open, 'unresolved thread')} of ${threads.all}`;
    if (blocker.id === 'requested_changes') {
      const who = reviewers.filter((r) => r.state === 'requested_changes').map((r) => r.name);
      if (who.length) return `${who.join(', ')} requested changes`;
    }
    if (blocker.id === 'ci_must_pass' && pipeline) return pipeline === 'failed' ? 'The pipeline failed, and it must pass' : `The pipeline must pass (it's ${pipeline})`;
    if (blocker.id === 'conflict' && health.behind) return `${blocker.sentence}, which has moved on`;
    return blocker.sentence;
  }

  // What resolving a conflict asks Claude for: the branch health's request when it knows the files, else the same words.
  function resolveRequest(ticket, health) {
    const known = T.branchHealthOf(ticket).get().data;
    if (known?.behind) return T.bringInRequest(known);
    const { sourceBranch, targetBranch } = health.mr;
    return `Please bring the latest ${targetBranch} into this branch: fetch origin and merge origin/${targetBranch} into ${sourceBranch}. `
      + 'GitLab says it has merge conflicts: resolve them keeping both sides\' intent, and ask me if a conflict isn\'t clear. '
      + 'Then run the tests, and commit the merge. Don\'t push.';
  }

  function Actions({ blocker, ticket, ws, health }) {
    // The branch's own check (as of the last fetch): when it's behind, it says whether git can merge the target cleanly.
    const branch = useResource(ws?.repo ? T.branchHealthOf(ticket) : null).data;
    const known = branch?.behind ? branch : null;
    const button = (label, title, run, primary) => html`<button type="button" class=${`button small${primary ? ' primary' : ''}`} title=${title} onClick=${run}>${label}</button>`;
    const id = blocker.id;
    if (id === 'conflict') {
      return html`${ws?.folder && known ? html`<${T.MergeButton} ticket=${ticket} health=${known} class="button small primary" />` : null}
        ${ws?.folder && !known ? button('Resolve with Claude', 'Puts a request in the chat\'s message box, for you to send: Claude merges the target in, resolves the conflicts, runs the tests and commits. You push.',
          () => T.fillChat(resolveRequest(ticket, health)), true) : null}
        ${ws?.repo ? button('Details', 'How far behind the branch is and which files conflict, with a fetch to check again', () => T.openBranchHealth(ticket)) : null}`;
    }
    if (id === 'ci_must_pass' && hasTab('pipeline')) return button('Pipeline tab', 'Its jobs and logs', () => WB.showWorkspaceTab('pipeline'));
    if ((id === 'discussions_not_resolved' || id === 'requested_changes') && hasTab('review')) return button('Review tab', 'The threads on the MR', () => WB.showWorkspaceTab('review'));
    return null;
  }

  // How far behind the branch is and the conflicting files, when the branch's own check (as of the last fetch) knows.
  function ConflictFiles({ ticket, ws }) {
    const known = useResource(ws?.repo ? T.branchHealthOf(ticket) : null).data;
    if (!known?.behind) return null;
    const files = known.conflicts || [];
    return html`<div class="mh-files"><span>${plural(known.behind, 'commit')} behind ${known.target}${files.length ? `, conflicting in ${plural(files.length, 'file')}:` : ''}</span>
      ${files.map((f) => html`<code key=${f}>${f}</code>`)}</div>`;
  }

  function Reviewers({ health }) {
    const { reviewers, approvedBy } = health;
    if (!reviewers.length && !approvedBy.length) return html`<div class="mh-row mh-info"><span class="mh-mark">○</span><span>No reviewers yet</span></div>`;
    const who = reviewers.map((r) => `${r.name} (${r.approved ? 'approved' : REVIEWED[r.state] || r.state || 'asked'})`).join(', ');
    const approved = approvedBy.filter((name) => !reviewers.some((r) => r.name === name));
    return html`<div class="mh-row mh-info"><span class="mh-mark">${approvedBy.length ? '✓' : '○'}</span>
      <span>${who ? `Reviewers: ${who}` : ''}${who && approved.length ? ' · ' : ''}${approved.length ? `Approved by ${approved.join(', ')}` : ''}</span></div>`;
  }

  // A pipeline the MR doesn't have to pass still says how the branch is doing.
  function Pipeline({ health }) {
    if (!health.pipeline || health.checks.some((c) => c.id === 'ci_must_pass')) return null;
    const tone = { success: 'ok', failed: 'warn', running: 'busy', pending: 'busy' }[health.pipeline] || '';
    return html`<div class=${`mh-row mh-info ${tone}`}><span class="mh-mark">${tone === 'ok' ? '✓' : tone === 'busy' ? '●' : '–'}</span>
      <span>Pipeline ${health.pipeline}${health.pipeline === 'failed' ? ' (not needed to merge)' : ''}</span>
      ${hasTab('pipeline') ? html`<span class="mh-actions"><button type="button" class="button small" onClick=${() => WB.showWorkspaceTab('pipeline')}>Pipeline tab</button></span>` : null}</div>`;
  }

  function Rows({ ticket, ws, health, seen }) {
    return html`<div class="mh-rows">
      ${seen.blockers.map((b) => html`<div key=${b.id} class=${`mh-row ${b.tone === 'bad' ? 'bad' : 'warn'}`}>
        <span class="mh-mark">${b.tone === 'bad' ? '✕' : '!'}</span>
        <span class="mh-what">${sentence(b, health)}${b.id === 'conflict' ? html`<${ConflictFiles} ticket=${ticket} ws=${ws} />` : null}</span>
        <span class="mh-actions"><${Actions} blocker=${b} ticket=${ticket} ws=${ws} health=${health} /></span>
      </div>`)}
      <${Reviewers} health=${health} />
      <${Pipeline} health=${health} />
      ${seen.passed.length ? html`<div class="mh-passed">${seen.passed.map((p) => html`<span key=${p}>✓ ${p}</span>`)}</div>` : null}
    </div>`;
  }

  WB.mrHealth = { summary, Rows, isChecking: (health) => CHECKING.has(health?.status) || health?.pipeline === 'running' };
})();

// Branch health: on the header's work line, how far the branch is behind its target ("14 behind", red with
// "· conflicts" when merging it in would conflict and there's no MR to say so), nothing when it isn't behind; and the
// dialog it opens: the details, a fetch to check again, and "Merge in <target>" (a git merge, not pushed), or when that
// would conflict, "Resolve with Claude", which only puts a request in the chat's box for you to send. Each ticket's is the resource 'tickets branch-health <key>', asked again when its
// workspace changes. Others use T.MergeButton, T.branchHealthOf, T.openBranchHealth, T.bringInRequest and T.fillChat.

(() => {
  const { html, useEffect, useResource, ActButton } = WB.ui;
  const T = WB.tickets;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const healthOf = (ticket) => WB.resource(`tickets branch-health ${WB.ticketKey(ticket)}`, {
    load: (abort) => WB.api(`/api/branch-health?${WB.ticketQuery(ticket)}`, undefined, { signal: abort }).then((answer) => answer.health),
  });

  const openHealth = (ticket) => T.dialog({ title: 'Branch health', wide: true, bare: true, body: '<div class="branch-health" data-part></div>' },
    HealthDialog, { ticket, resource: healthOf(ticket) });

  function BranchBehind({ ticket, ws }) {
    const resource = ws.repo ? healthOf(ticket) : null;
    const health = useResource(resource).data;
    useEffect(() => { resource?.load().catch((error) => WB.quiet(error, "checking the ticket's branch")); }, [resource, ws]);
    if (!health?.behind) return null;
    const conflicts = health.conflicts?.length && !ws.mr;
    return html`<button type="button" class=${`link-button branch-behind${conflicts ? ' bad' : ''}`}
      title=${`${plural(health.behind, 'commit')} on ${health.target} that this branch hasn't got${health.conflicts?.length ? `; merging them in would conflict in ${plural(health.conflicts.length, 'file')}` : ''}. Press for more.`}
      onClick=${() => openHealth(ticket)}>${health.behind} behind${conflicts ? ' · conflicts' : ''}</button>`;
  }

  Object.assign(T, { BranchBehind, MergeButton, branchHealthOf: healthOf, openBranchHealth: openHealth, bringInRequest, fillChat });

  function HealthDialog({ ticket, resource, dialog }) {
    const health = useResource(resource).data;
    if (!health) return null;
    const fetchAgain = () => WB.api('/api/branch-health/fetch', WB.ticketBody(ticket)).then((answer) => resource.set(answer.health));
    const fetchButton = html`<${ActButton} class="button small" icon="refresh" busy="Fetching…" error="below" task=${fetchAgain}
      title="git fetch the target and this branch from origin, then check again">Fetch and check again<//>`;
    const fetchError = health.fetchError ? html`<p class="error-text small">Fetching didn't work: ${health.fetchError}</p>` : null;
    if (!health.targetRef) {
      return html`<p class="muted small">Can't compare the branch with ${health.target || 'its target'} yet: one of them isn't here.</p>
        ${fetchError}<div class="set-actions">${fetchButton}</div>`;
    }
    const { conflicts, target } = health;
    const workspace = WB.state.workspace;
    let conflictText = null;
    if (health.behind && !conflicts) conflictText = html`<p class="muted small">Git couldn't tell whether merging it would conflict.</p>`;
    else if (health.behind && !conflicts.length) conflictText = html`<p class="muted small">${target} would merge in cleanly.</p>`;
    else if (health.behind) {
      conflictText = html`<p><strong>Merging ${target} in would conflict in ${plural(conflicts.length, 'file')}:</strong></p>
        <ul class="branch-health-files" data-file-root=${workspace?.folder || workspace?.repo || ''}>
          ${conflicts.map((f) => html`<li key=${f}><a class="file-link" href="#" data-file=${f}><code>${f}</code></a></li>`)}</ul>`;
    }
    return html`<p><span class="branch">${health.head}</span> is <strong>${plural(health.behind, 'commit')} behind</strong> and
        ${' '}${plural(health.ahead, 'commit')} ahead of <span class="branch">${health.targetRef}</span>, as of the last fetch.</p>
      ${conflictText}${fetchError}
      <div class="set-actions">${fetchButton}
        ${health.behind && workspace?.folder ? html`<${MergeButton} ticket=${ticket} health=${health} class="button small primary" then=${() => dialog.close()} />` : null}
      </div>`;
  }

  // Brings the target in: a plain git merge when it merges cleanly (then you push), else a request for Claude to resolve
  // it, put in the chat's box (someone has to choose how each conflict goes).
  function MergeButton({ ticket, health, class: className, then }) {
    if (health.conflicts?.length) {
      return html`<button type="button" class=${className} title=${`Merging ${health.target} in conflicts, so someone has to choose how. Puts a request in the chat's message box, for you to send: Claude merges it in, resolves the conflicts, runs the tests and commits. You push.`}
        onClick=${() => { then?.(); fillChat(bringInRequest(health)); }}>Resolve with Claude</button>`;
    }
    return html`<${ActButton} class=${className} busy="Merging…" task=${() => mergeTarget(ticket).then(() => then?.())}
      title=${`git fetch, then git merge ${health.targetRef} into ${health.head}: a merge commit here, not pushed yet`}>Merge in ${health.target}<//>`;
  }

  const mergeTarget = (ticket) => WB.api('/api/branch-health/merge', WB.ticketBody(ticket)).then((answer) => {
    healthOf(ticket).set(answer.health);
    T.workspace(ticket).reload().catch(() => undefined);
    WB.toast(WB.esc(`Merged ${answer.health.targetRef || answer.health.target} in. Push to update the MR.`), 'info');
  }, (error) => {
    // The merge fetched first, so it may have found conflicts the last fetch didn't: show them (and Resolve with Claude).
    healthOf(ticket).reload().catch(() => undefined);
    throw error;
  });

  function bringInRequest(health) {
    const conflicts = health.conflicts?.length
      ? ` It will conflict in ${health.conflicts.map((f) => `\`${f}\``).join(', ')}: resolve those keeping both sides' intent, and ask me if a conflict isn't clear.`
      : '';
    return `Please bring the latest ${health.target} into this branch: fetch origin and merge ${health.targetRef} into ${health.head}.${conflicts} `
      + 'Then run the tests, and commit the merge. Don\'t push.';
  }

  // The chat's message box gets the text (after anything already typed there); nothing is sent until you press Send.
  function fillChat(text) {
    WB.togglePanel('chat', false);
    const input = WB.$('chat-input');
    input.value = input.value.trim() ? `${input.value.trimEnd()}\n\n${text}` : text;
    WB.fitHeight(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
})();

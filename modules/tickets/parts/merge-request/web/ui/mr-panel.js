// The merge request's tab and screen on the new ticket page. The screen is the old page's band, until phase 4b builds its own.

(() => {
  const { html, useResource, Chips, GitLabLink, Empty } = WB.ui;
  const T = WB.tickets;
  const M = WB.mrHealth;
  const BLOCKING = new Set(['bad', 'warn']);

  // Approvals as chips once more than one person is asked.
  function approvals(health) {
    const { reviewers } = health;
    if (reviewers.length < 2) return null;
    return html`<${Chips} label="Approvals" items=${reviewers.map((r) => ({ name: r.name, state: r.approved ? 'done' : r.state === 'requested_changes' ? 'bad' : 'wait',
      says: r.approved ? 'approved' : r.state === 'requested_changes' ? 'asked for changes' : 'not yet' }))} /> ${reviewers.filter((r) => r.approved).length} of ${reviewers.length}`;
  }

  function useTab({ ticket, ws }) {
    const mr = ws?.mr || ws?.merged;
    const state = useResource(mr ? M.healthOf(ticket) : null);
    const health = state?.data?.mr ? state.data : null;
    if (!ws) return { label: 'Merge request' };
    if (!mr) return ws.localBranch || ws.remoteBranch ? { label: 'Merge request', fact: 'None yet', detail: `into ${ws.target}` } : { hidden: true };
    const label = `!${mr.iid}`;
    const into = `into ${mr.targetBranch}`;
    if (ws.merged) return { label, fact: 'Merged', detail: into };
    if (!health) return { label, fact: mr.draft ? 'Draft' : 'Open', detail: into };
    const blocked = M.summary(health).blockers.some((b) => BLOCKING.has(b.tone));
    const fact = !health.reviewers.length ? 'No reviewer' : health.status === 'mergeable' && !blocked ? 'Can merge' : 'Open';
    return { label, fact, tone: fact === 'Can merge' ? 'ok' : null, detail: approvals(health) || into, at: state.stale ? state.at : null };
  }

  function Screen({ ticket, ws }) {
    const mr = ws.mr || ws.merged;
    if (!mr) {
      return html`<${Empty} text="No merge request yet."><button type="button" class="button primary" disabled=${!ws.checkedOut}
        title=${ws.checkedOut ? null : "The branch isn't checked out"} onClick=${() => T.run('mr')}>Create the merge request</button><//>`;
    }
    return html`<div class="tf-page"><div class="tf-head"><h1>${mr.title || ticket.title}</h1><${GitLabLink} href=${mr.webUrl} name=${`!${mr.iid}`} /></div>
      <${M.Band} ticket=${ticket} ws=${ws} /></div>`;
  }

  WB.fill('ticket.panels', { id: 'merge-request', order: 20, label: 'Merge request', press: 'm', was: ['mr'], screen: Screen, useTab });
})();

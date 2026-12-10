// The ticket page's header, in three rows: the title with the next step's button, a menu with the rest and Reload;
// the project, labels and Claude's cost; and the work line: where the branch is, how far behind its target, where
// it's checked out and the stages its work has reached from your disk to GitLab. Other parts of the work line come
// from the ticket.header slot: component fills get { ticket, ws }, older ones render(element, ticket, ws) (drawn again
// only when the workspace changes). The MR itself has its own band below (a ticket.band fill marked showsMr); with none
// there, its badge and pipeline go on the work line instead.

(() => {
  const { html, useAction, Icon, Html, Slot, StaleNote } = WB.ui;
  const T = WB.tickets;
  const PIPELINES = {
    success: ['ok', '✓ Pipeline passed'],
    failed: ['bad', '✕ Pipeline failed'],
    running: ['busy', '● Pipeline running'],
    pending: ['busy', '● Pipeline pending'],
    canceled: ['', '– Pipeline cancelled'],
    skipped: ['', '– Pipeline skipped'],
    manual: ['busy', '● Pipeline waiting on a manual job'],
  };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function Header({ ticket, resource, state }) {
    const ws = state.data;
    const retry = () => resource.reload({ show: true }).catch(() => undefined);
    let body;
    if (ws) {
      body = state.stale
        ? html`<${StaleNote} at=${state.at} error=${state.error} retry=${retry} /><${Work} ticket=${ticket} ws=${ws} />`
        : html`<${Work} ticket=${ticket} ws=${ws} />`;
    } else if (state.status === 'failed') {
      body = html`<span><span class="error-text">${state.error.message}</span>${' '}
        <button type="button" class="link-button small" onClick=${retry}>Try again</button></span>`;
    } else {
      body = html`<span class="muted"><span class="spinner"></span> Checking the branch…</span>`;
    }
    return html`<div class=${`ws-head${state.refreshing ? ' is-refreshing' : ''}`}>
      <div class="ws-title-row">
        <h1><span class="ws-iid">#${ticket.iid}</span> ${ticket.title}</h1>
        ${ws ? html`<${Actions} ws=${ws} resource=${resource} />` : null}
        <a class="icon-button" href=${ticket.webUrl} target="_blank" rel="noopener" title=${`Open #${ticket.iid} in GitLab`}><${Icon} name="external" /></a>
      </div>
      <div class="ws-meta">
        <span class="ws-project">${ticket.project}</span>
        <${Html} tag="span" class="ws-fills" html=${ticket.labels.map(WB.labelChip).join('')} />
        <span class="ws-meta-end">${T.CostText ? html`<${T.CostText} ticket=${ticket} ws=${ws} />` : null}</span>
      </div>
      <div class="ws-state" id="ws-head-state">${body}</div>
    </div>`;
  }
  Object.assign(T, { Header, HeaderWork: Work, HeaderActions: Actions });

  function Work({ ticket, ws }) {
    const banded = WB.slotItems('ticket.band').some((band) => band.showsMr);
    const [className, label] = (!banded && ws.mr && PIPELINES[ws.mr.pipeline]) || [];
    return html`<div class="ws-work">
      ${ws.repo ? html`
        <span class="branch" title="The ticket's branch">${ws.branch}</span><span class="muted">→</span><span class="branch" title="The branch it merges into">${ws.target}</span>
        ${T.BranchBehind && !ws.merged ? html`<${T.BranchBehind} ticket=${ticket} ws=${ws} />` : null}
        <${PlaceChip} ws=${ws} />
        ${ws.worktree?.setup ? html`<${SetupChip} setup=${ws.worktree.setup} />` : null}`
        : html`<span class="muted">No local clone of ${ticket.project} found yet. Start work and pick its folder.</span>`}
      ${!banded && ws.mr ? html`<a class="mr-link" href=${ws.mr.webUrl} target="_blank" rel="noopener" title="Open the MR on GitLab"><${T.MrBadge} mr=${ws.mr} /></a>` : null}
      ${label ? html`<span class=${`ticket-pipeline ${className}`}>${label}</span>` : null}
      <span class="ws-fills" data-header-fills><${Slot} name="ticket.header" props=${{ ticket, ws }} args=${[ticket, ws]} /></span>
      <${Stages} ws=${ws} />
    </div>`;
  }

  // Where the branch is checked out; pressing it shows the folder, with ways to open or remove it.
  function PlaceChip({ ws }) {
    const chip = (className, icon, label) => html`<button type="button" class=${`chip chip-button ${className}`} data-action="where"
      title=${ws.folder || ws.worktree?.path || ws.repo} onClick=${() => T.run('where')}><${Icon} name=${icon} />${label}</button>`;
    if (ws.place === 'worktree') return chip('ok', 'worktree', 'In its worktree');
    if (ws.place === 'clone') return ws.worktree ? chip('warn', 'branch', 'In your clone · Claude\'s worktree waiting') : chip('ok', 'branch', 'In your clone');
    if (ws.merged) return null;
    if (ws.localBranch || ws.remoteBranch) return html`<span class="chip warn" title=${`Your clone is on ${ws.currentBranch || 'a detached HEAD'}`}>Not checked out</span>`;
    return html`<span class="chip">Not started</span>`;
  }

  function SetupChip({ setup }) {
    if (setup.state === 'running') return html`<span class="chip" title=${setup.command}><span class="spinner"></span> Setting up the worktree</span>`;
    if (setup.state === 'done') return null;
    return html`<button type="button" class="chip chip-button bad" data-action="setup-log" onClick=${() => T.run('setup-log')}>
      Setup ${setup.state === 'failed' ? 'failed' : 'was cut short'}</button>`;
  }

  function Actions({ ws, resource }) {
    const step = nextStep(ws);
    const hasMore = menuItems(ws, step).length > 0;
    const reload = useAction(() => {
      WB.state.forceRefresh = true;
      return resource.reload({ show: true }).catch(() => undefined);
    });
    const more = (event) => {
      const now = resource.get().data;
      WB.menu(event.currentTarget, menuItems(now, nextStep(now)));
    };
    return html`<div class="ws-actions">
      ${step ? html`<${Step} step=${step} />` : null}
      ${hasMore ? html`<button class="icon-button" data-more title="More: testing steps, close the ticket, move the branch, open elsewhere"
        aria-haspopup="menu" onClick=${more}><${Icon} name="more" /></button>` : null}
      <button class="icon-button" data-action="reload" title="Check the branch and GitLab again" aria-busy=${reload.busy ? 'true' : null}
        disabled=${reload.busy} onClick=${() => reload.run()}>${reload.busy ? html`<span class="spinner"></span>` : html`<${Icon} name="refresh" />`}</button>
    </div>`;
  }

  // Where the work is, from your disk to GitLab; the uncommitted stage opens the diff of just that. Merged is the end.
  function Stages({ ws }) {
    if (ws.merged) {
      return html`<div class="stages"><a class="ws-stage ly-pushed has-layer" data-stage="merged" href=${ws.merged.webUrl} target="_blank" rel="noopener"
        title="Open the merge request on GitLab"><span class="stage-dot"></span>Merged in !${ws.merged.iid}</a></div>`;
    }
    if (!ws.repo || (!ws.localBranch && !ws.remoteBranch)) return null;
    const uncommitted = ws.checkedOut ? ws.uncommitted.length : 0;
    const local = ws.unpushedCommits.length;
    const stage = (name, layer, has, label, title) => (has && name === 'uncommitted'
      ? html`<button type="button" class=${`ws-stage ly-${layer} has-layer`} data-stage=${name} title=${title}
          onClick=${() => WB.emit('want-compare', name)}><span class="stage-dot"></span>${label}</button>`
      : html`<span class=${`ws-stage ly-${layer}${has ? ' has-layer' : ''}`} data-stage=${name} title=${title}><span class="stage-dot"></span>${label}</span>`);
    return html`<div class="stages" role="group" aria-label="Where the work is">
      ${stage('uncommitted', 'unc', uncommitted, !ws.checkedOut ? 'Not checked out' : uncommitted ? `${plural(uncommitted, 'file')} uncommitted` : 'All committed',
        ws.checkedOut ? 'What isn\'t committed yet: show just that' : 'The branch isn\'t checked out, so nothing here is uncommitted')}
      <span class="stage-sep" aria-hidden="true">›</span>
      ${stage('unpushed', 'local', local, local ? `${plural(local, 'commit')} not pushed` : 'All pushed',
        local ? `On this Mac only:\n${ws.unpushedCommits.map((c) => `${c.hash} ${c.subject}`).join('\n')}` : 'Every commit is on GitLab')}
      <span class="stage-sep" aria-hidden="true">›</span>
      ${stage('gitlab', 'pushed', ws.remoteBranch, ws.remoteBranch ? 'On GitLab' : 'Not on GitLab yet',
        ws.remoteBranch ? 'The branch is on GitLab' : 'Push the branch to put it on GitLab')}
    </div>`;
  }

  // A header button running one of the ticket's actions: busy until it's done (moving the branch takes a while), and
  // also while the branch is being moved from elsewhere (the menu).
  function StepButton({ id, class: className, title, children }) {
    const action = useAction(() => T.run(id));
    const busy = action.busy || (id === 'worktree-open' && T.moving.value[WB.state.selectedKey]);
    return html`<button class=${className} data-action=${id} title=${title} aria-busy=${busy ? 'true' : null} disabled=${busy}
      onClick=${() => action.run()}>${busy ? html`<span class="spinner"></span>` : null}${children}</button>`;
  }

  function Step({ step }) {
    const main = html`<${StepButton} id=${step.id} class=${`button primary${step.more ? ' split-main' : ''}`}>${step.label}<//>`;
    if (!step.more) return main;
    return html`<span class="split">${main}<button class="button primary split-more" data-step-more title=${`More ways to ${step.label.toLowerCase()}`}
      aria-haspopup="menu" onClick=${(event) => WB.menu(event.currentTarget, step.more)}><${Icon} name="chevron" /></button></span>`;
  }

  const canPush = (ws) => !ws.merged && ws.localBranch && ws.unpushedCommits.length && (ws.mr || ws.remoteBranch);
  const canCreateMr = (ws) => ws.checkedOut && ws.localBranch && !ws.mr && !ws.merged
    && (ws.aheadOfTarget || ws.unpushedCommits.length || ws.uncommitted.length);
  const pushLabel = (ws) => `Push ${plural(ws.unpushedCommits.length, 'commit')}`;

  // The one thing to do next, as the work moves from your disk to the MR.
  function nextStep(ws) {
    const hasBranch = ws.localBranch || ws.remoteBranch;
    if (ws.merged) return ws.place === 'clone' && ws.worktree ? { id: 'worktree-open', label: 'Hand back to Claude' } : null;
    if (!hasBranch) return { id: 'start', label: 'Start work' };
    if (!ws.folder) return { id: 'worktree-open', label: 'Open worktree' };
    if (ws.place === 'clone' && ws.worktree) return { id: 'worktree-open', label: 'Hand back to Claude' };
    if (ws.checkedOut && ws.uncommitted.length) {
      return { id: 'commit', label: 'Commit', more: [{ label: 'Commit and push', hint: 'Commit everything, then push to GitLab', run: () => T.run('commit-push') }] };
    }
    if (canPush(ws)) return { id: 'push', label: pushLabel(ws) };
    if (canCreateMr(ws)) return { id: 'mr', label: 'Create MR' };
    return null;
  }

  // Everything else, out of the way until asked for.
  function menuItems(ws, step) {
    const items = [];
    const add = (id, label, hint, icon) => items.push({ label, hint, icon, run: () => T.run(id) });
    const isStep = (id) => step?.id === id;
    if (canPush(ws) && !isStep('push')) add('push', 'Push', `Send ${ws.unpushedCommits.length === 1 ? 'your commit' : `${ws.unpushedCommits.length} commits`} to GitLab`, 'arrow-up');
    if (canCreateMr(ws) && !isStep('mr')) add('mr', 'Merge request', 'Push and open one on GitLab', 'plus');
    if (ws.merged && ws.checkedOut && ws.uncommitted.length) add('commit', 'Commit', 'Work that was never merged: committing it starts a new round on this ticket', 'check');
    if (items.length) items.push('-');
    const before = items.length;
    if (ws.place === 'worktree') add('lend', 'Lend to clone', 'Move the branch into your clone to build and run it', 'branch');
    if (ws.place === 'clone' && !ws.worktree) add('worktree-open', 'Worktree', 'Move the branch to its own worktree and give your clone back', 'worktree');
    if ((ws.localBranch || ws.remoteBranch) && !ws.folder) add('switch', 'Check out', 'Switch your clone to this branch', 'branch');
    if (ws.folder || ws.worktree) add('where', 'Location', 'Open in VS Code or Finder, or remove the worktree', 'folder');
    if (items.length > before) items.push('-');
    if (ws.mr) add('open-mr', 'View MR', `Open !${ws.mr.iid} on GitLab`, 'external');
    if (items.length && items[items.length - 1] !== '-') items.push('-');
    add('testing', 'Testing steps', 'A checklist for testers, in the ticket\'s description', 'check');
    add('close', 'Close', 'Close the ticket on GitLab, with an optional note', 'x');
    return items;
  }
})();

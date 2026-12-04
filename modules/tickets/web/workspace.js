// The selected ticket: its header (where its branch is, the stages its work has reached from your disk to GitLab, the
// next step's button and a menu with the rest), the dialogs behind those, and its tabs: Ticket, then the ticket.tabs slot
// ({ id, label, order, paneClass?, opensFirst?(ws) }). Each gets a pane #ws-<id> and hears 'tab-shown'; it shows a count
// with WB.emit('tab-count', { tab, count, urgent }) and asks for its tab with 'want-tab'. A ticket opens on the first
// tab whose opensFirst(ws) says so, else Ticket.
// Other parts of the header come from the ticket.header slot ({ id, order, render(element, ticket, ws) }).

(() => {
  const PIPELINES = {
    success: ['ok', '✓ Pipeline passed'],
    failed: ['bad', '✕ Pipeline failed'],
    running: ['busy', '● Pipeline running'],
    pending: ['busy', '● Pipeline pending'],
    canceled: ['', '– Pipeline cancelled'],
    skipped: ['', '– Pipeline skipped'],
    manual: ['busy', '● Pipeline waiting on a manual job'],
  };
  const descriptions = new Map();
  const FOCUS_RELOAD_MS = 30000;
  const SETUP_POLL_MS = 4000;
  let lastLoadedAt = 0;
  let tab = null;
  let wantedTab = null;
  let loading = 0;

  // Loading

  async function selectTicket() {
    const ticket = WB.selectedTicket();
    if (!ticket) return;
    WB.state.workspace = null;
    renderSkeleton(ticket);
    await reload();
  }

  WB.reloadWorkspace = reload;
  WB.on('settings-saved', () => reload());
  WB.on('folders-changed', () => reload());
  async function reload() {
    const ticket = WB.selectedTicket();
    if (!ticket) return;
    const call = ++loading;
    try {
      const workspace = await WB.api(`/api/workspace?${WB.ticketQuery(ticket)}`);
      if (call !== loading || WB.selectedTicket() !== ticket) return;
      const isFirst = !WB.state.workspace;
      WB.state.workspace = workspace;
      if (isFirst || !tab) tab = openingTab(workspace);
      if (wantedTab?.key === workspace.key) {
        tab = wantedTab.tab;
        wantedTab = null;
      }
      lastLoadedAt = Date.now();
      if (workspace.worktree?.setup?.state === 'running') setTimeout(() => WB.selectedTicket() === ticket && reload(), SETUP_POLL_MS);
      renderHead(ticket, workspace);
      showTab();
      WB.emit('workspace-loaded', workspace);
      WB.state.forceRefresh = false;
    } catch (error) {
      WB.$('ws-head-state').innerHTML = `<span class="error-text">${WB.esc(error.message)}</span>`;
    }
  }

  // Rendering

  function renderSkeleton(ticket) {
    WB.$('workspace').innerHTML = `
      <div class="ws-head">
        <div class="ws-title-row">
          <h1><span class="ws-iid">#${ticket.iid}</span> ${WB.esc(ticket.title)}</h1>
          <a class="icon-button" href="${WB.esc(ticket.webUrl)}" target="_blank" rel="noopener" title="Open #${ticket.iid} in GitLab">${WB.icon('external')}</a>
        </div>
        <div class="ws-meta">
          <span class="ws-project">${WB.esc(ticket.project)}</span>
          ${ticket.labels.map(WB.labelChip).join('')}
        </div>
        <div class="ws-state" id="ws-head-state"><span class="muted"><span class="spinner"></span> Checking the branch…</span></div>
      </div>
      <div class="ws-tabs" role="tablist">
        <button data-tab="ticket" role="tab">Ticket</button>
        ${tabs().map((t) => `<button data-tab="${WB.esc(t.id)}" role="tab">${WB.esc(t.label)}<span class="tab-count" data-count="${WB.esc(t.id)}"></span></button>`).join('')}
      </div>
      <div id="ws-ticket" class="ws-pane ws-ticket"></div>
      ${tabs().map((t) => `<div id="ws-${WB.esc(t.id)}" class="ws-pane ${WB.esc(t.paneClass || '')}"></div>`).join('')}
    `;
    WB.$('workspace').querySelector('.ws-tabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-tab]');
      if (button) showTab(button.dataset.tab);
    });
  }

  const tabs = () => WB.slotItems('ticket.tabs');
  const openingTab = (ws) => tabs().find((t) => t.opensFirst?.(ws))?.id || 'ticket';

  function showTab(wanted) {
    if (wanted) tab = wanted;
    if (tab !== 'ticket' && !tabs().some((t) => t.id === tab)) tab = 'ticket';
    for (const button of WB.$('workspace').querySelectorAll('.ws-tabs button')) button.classList.toggle('on', button.dataset.tab === tab);
    for (const pane of WB.$('workspace').querySelectorAll('.ws-pane')) pane.hidden = pane.id !== `ws-${tab}`;
    if (tab === 'ticket') renderTicketTab();
    WB.emit('tab-shown', tab);
  }
  WB.showWorkspaceTab = showTab;

  // A tab's count: how many files changed, how many threads wait on you (`urgent` makes it stand out).
  WB.on('tab-count', ({ tab: name, count, urgent }) => {
    const badge = WB.$('workspace').querySelector(`[data-count="${name}"]`);
    if (!badge) return;
    badge.textContent = count ? String(count) : '';
    badge.classList.toggle('urgent', !!urgent && !!count);
  });

  function renderHead(ticket, ws) {
    const where = [];
    if (!ws.repo) {
      where.push(`<span class="muted">No local clone of ${WB.esc(ticket.project)} found yet. Start work and pick its folder.</span>`);
    } else {
      where.push(`<span class="branch" title="The ticket's branch">${WB.esc(ws.branch)}</span><span class="muted">→</span><span class="branch" title="The branch it merges into">${WB.esc(ws.target)}</span>`);
      where.push(placeChip(ws));
      if (ws.worktree?.setup) where.push(setupChip(ws.worktree.setup));
    }
    if (ws.mr) {
      const [className, label] = PIPELINES[ws.mr.pipeline] || [];
      where.push(`<a class="mr-link" href="${WB.esc(ws.mr.webUrl)}" target="_blank" rel="noopener" title="Open the MR on GitLab">${WB.mrBadge(ws.mr)}</a>${label ? `<span class="ticket-pipeline ${className}">${label}</span>` : ''}`);
    }
    where.push('<span class="ws-fills" data-header-fills></span>');
    const step = nextStep(ws);
    const more = menuItems(ws, step);

    WB.$('ws-head-state').innerHTML = `
      <div class="ws-where">${where.join('')}</div>
      <div class="ws-flow">
        ${stages(ws)}
        <div class="ws-actions">
          ${ws.checkedOut && ws.skills?.some((s) => s.name === 'tackle') ? '<button class="button" data-action="tackle" title="Run /tackle in this ticket\'s chat">Tackle</button>' : ''}
          ${step ? renderStep(step) : ''}
          ${more.length ? `<button class="icon-button" data-more title="More: testing steps, close the ticket, move the branch, skills, open elsewhere" aria-haspopup="menu">${WB.icon('more')}</button>` : ''}
          <button class="icon-button" data-action="reload" title="Check the branch and GitLab again">${WB.icon('refresh')}</button>
        </div>
      </div>
    `;
    const head = WB.$('ws-head-state');
    head.querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', () => ACTIONS[button.dataset.action]?.(ticket, WB.state.workspace));
    });
    head.querySelector('[data-more]')?.addEventListener('click', (event) => WB.menu(event.currentTarget, more));
    WB.renderSlot('ticket.header', head.querySelector('[data-header-fills]'), ticket, ws);
    head.querySelector('[data-step-more]')?.addEventListener('click', (event) => WB.menu(event.currentTarget, step.more));
    head.querySelectorAll('[data-stage]').forEach((button) => {
      button.addEventListener('click', () => WB.emit('want-compare', button.dataset.stage));
    });
  }

  // Where the work is, from your disk to GitLab: each stage opens the diff of just that part.
  function stages(ws) {
    if (!ws.repo || (!ws.localBranch && !ws.remoteBranch)) return '<div class="stages"></div>';
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const uncommitted = ws.checkedOut ? ws.uncommitted.length : 0;
    const local = ws.unpushedCommits.length;
    // A stage with work in it opens the diff of just that; an empty one is only a label.
    const stage = (view, layer, has, label, title) => (has
      ? `<button type="button" class="ws-stage ly-${layer} has-layer" data-stage="${view}" title="${WB.esc(title)}"><span class="stage-dot"></span>${WB.esc(label)}</button>`
      : `<span class="ws-stage ly-${layer}" title="${WB.esc(title)}"><span class="stage-dot"></span>${WB.esc(label)}</span>`);
    return `<div class="stages" role="group" aria-label="Where the work is">
      ${stage('uncommitted', 'unc', uncommitted, !ws.checkedOut ? 'Not checked out' : uncommitted ? `${plural(uncommitted, 'file')} uncommitted` : 'All committed',
        ws.checkedOut ? 'What isn\'t committed yet: show just that' : 'The branch isn\'t checked out, so nothing here is uncommitted')}
      <span class="stage-sep" aria-hidden="true">›</span>
      ${stage('unpushed', 'local', local, local ? `${plural(local, 'commit')} not pushed` : 'All pushed',
        local ? `On this Mac only:\n${ws.unpushedCommits.map((c) => `${c.hash} ${c.subject}`).join('\n')}` : 'Every commit is on GitLab')}
      <span class="stage-sep" aria-hidden="true">›</span>
      ${stage('gitlab', 'pushed', ws.remoteBranch, ws.remoteBranch ? 'On GitLab' : 'Not on GitLab yet',
        ws.remoteBranch ? 'What your colleagues see: show the branch as it is on GitLab' : 'Push the branch to put it on GitLab')}
    </div>`;
  }

  // Where the branch is checked out; pressing it shows the folder, with ways to open or remove it.
  function placeChip(ws) {
    const chip = (className, icon, label) => `<button type="button" class="chip chip-button ${className}" data-action="where"
      title="${WB.esc(ws.folder || ws.worktree?.path || ws.repo)}">${WB.icon(icon)}${label}</button>`;
    if (ws.place === 'worktree') return chip('ok', 'worktree', 'In its worktree');
    if (ws.place === 'clone') return ws.worktree ? chip('warn', 'branch', 'In your clone · Claude\'s worktree waiting') : chip('ok', 'branch', 'In your clone');
    if (ws.localBranch || ws.remoteBranch) return `<span class="chip warn" title="Your clone is on ${WB.esc(ws.currentBranch || 'a detached HEAD')}">Not checked out</span>`;
    return '<span class="chip">Not started</span>';
  }

  function setupChip(setup) {
    if (setup.state === 'running') return `<span class="chip" title="${WB.esc(setup.command)}"><span class="spinner"></span> Setting up the worktree</span>`;
    if (setup.state === 'done') return '';
    return `<button type="button" class="chip chip-button bad" data-action="setup-log">Setup ${setup.state === 'failed' ? 'failed' : 'was cut short'}</button>`;
  }

  const canPush = (ws) => ws.localBranch && ws.unpushedCommits.length && (ws.mr || ws.remoteBranch);
  const canCreateMr = (ws) => ws.checkedOut && ws.localBranch && !ws.mr && !ws.mergedBranch
    && (ws.aheadOfTarget || ws.unpushedCommits.length || ws.uncommitted.length);
  const pushLabel = (ws) => `Push ${ws.unpushedCommits.length} commit${ws.unpushedCommits.length === 1 ? '' : 's'}`;

  // The one thing to do next, as the work moves from your disk to the MR.
  function nextStep(ws) {
    const hasBranch = ws.localBranch || ws.remoteBranch;
    if (!hasBranch) return { id: 'start', label: 'Start work' };
    if (!ws.folder) return { id: 'worktree-open', label: 'Open worktree' };
    if (ws.place === 'clone' && ws.worktree) return { id: 'worktree-open', label: 'Hand back to Claude' };
    if (ws.checkedOut && ws.uncommitted.length) {
      return { id: 'commit', label: 'Commit', more: [{ label: 'Commit and push', hint: 'Commit everything, then push to GitLab', run: () => runAction('commit-push') }] };
    }
    if (canPush(ws)) return { id: 'push', label: pushLabel(ws) };
    if (canCreateMr(ws)) return { id: 'mr', label: 'Create MR' };
    return null;
  }

  function renderStep(step) {
    const main = `<button class="button primary${step.more ? ' split-main' : ''}" data-action="${step.id}">${WB.esc(step.label)}</button>`;
    if (!step.more) return main;
    return `<span class="split">${main}<button class="button primary split-more" data-step-more title="More ways to ${WB.esc(step.label.toLowerCase())}" aria-haspopup="menu">${WB.icon('chevron')}</button></span>`;
  }

  // Everything else, out of the way until asked for.
  function menuItems(ws, step) {
    const items = [];
    const add = (id, label, hint, icon) => items.push({ label, hint, icon, run: () => runAction(id) });
    const isStep = (id) => step?.id === id;
    if (canPush(ws) && !isStep('push')) add('push', 'Push', `Send ${ws.unpushedCommits.length === 1 ? 'your commit' : `${ws.unpushedCommits.length} commits`} to GitLab`, 'arrow-up');
    if (canCreateMr(ws) && !isStep('mr')) add('mr', 'Merge request', 'Push and open one on GitLab', 'plus');
    if (ws.checkedOut && ws.skills?.length) add('skills', 'Skills', 'Run one in this ticket\'s chat', 'wrench');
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

  const runAction = (id) => ACTIONS[id]?.(WB.selectedTicket(), WB.state.workspace);


  // The description is rendered by GitLab once per version of the ticket (a new version when it's edited), and the
  // tab is only redrawn when that changes, so its images aren't fetched again on every reload.
  async function renderTicketTab() {
    const ticket = WB.selectedTicket();
    const key = `${WB.ticketKey(ticket)}@${ticket.updatedAt}`;
    const pane = WB.$('ws-ticket');
    if (pane.dataset.shown === key) return;
    if (!descriptions.has(key)) {
      pane.innerHTML = '<p class="muted"><span class="spinner"></span> Loading the description…</p>';
      descriptions.set(key, WB.api(`/api/ticket-description?${WB.ticketQuery(ticket)}`).then((result) => result.html));
    }
    let html;
    try {
      html = await descriptions.get(key);
    } catch (error) {
      descriptions.delete(key);
      pane.innerHTML = `<p class="error-text">${WB.esc(error.message)}</p>`;
      return;
    }
    if (WB.selectedTicket() !== ticket || pane.dataset.shown === key) return;
    pane.dataset.shown = key;
    pane.innerHTML = `<div class="markdown">${html || '<p class="muted">No description.</p>'}</div>
      <p class="muted small">Opened by ${WB.esc(ticket.author)} · updated ${WB.esc(WB.timeAgo(ticket.updatedAt))}${ticket.milestone ? ` · milestone ${WB.esc(ticket.milestone)}` : ''}</p>`;
    pane.querySelectorAll('img[data-src]').forEach((image) => { image.src = image.dataset.src; });
    pane.querySelectorAll('a[href]').forEach((link) => {
      if (!link.getAttribute('href').startsWith('#')) {
        link.target = '_blank';
        link.rel = 'noopener';
      }
    });
  }

  // Actions

  WB.runWorkspaceAction = (id) => ACTIONS[id]?.(WB.selectedTicket(), WB.state.workspace);

  const ACTIONS = {
    reload: () => {
      WB.state.forceRefresh = true;
      return reload();
    },
    'open-mr': (ticket, ws) => window.open(ws.mr.webUrl, '_blank', 'noopener'),
    start: openStartDialog,
    switch: openSwitchDialog,
    'worktree-open': openWorktree,
    lend: openLendDialog,
    where: openWhereDialog,
    'setup-log': openSetupLog,
    mr: openMergeRequestDialog,
    push: openPushDialog,
    commit: (ticket, ws) => openCommitDialog(ticket, ws, false),
    'commit-push': (ticket, ws) => openCommitDialog(ticket, ws, true),
    skills: (ticket, ws) => openSkillsDialog(ws, null),
    testing: (ticket) => WB.testingSteps(ticket),
    close: (ticket) => WB.closeTicket(ticket, () => WB.reloadTickets()),
    tackle: (ticket, ws) => openSkillsDialog(ws, 'tackle'),
  };

  // Committing is plain git: everything uncommitted goes into one commit with your message. Claude only drafts the
  // message, with one small request, when you press Draft.
  function openCommitDialog(ticket, ws, push) {
    const files = ws.uncommitted;
    const dialog = WB.dialog({
      title: push ? 'Commit and push' : 'Commit',
      wide: true,
      body: `
        <div class="start-form commit-form">
          <div class="form-label mr-description-label">
            <label for="commit-message">Message</label>
            <button type="button" class="link-button small" data-draft title="Claude writes a message from the diff (one small request)">Draft</button>
          </div>
          <textarea id="commit-message" class="form-control mr-description commit-message" name="message" rows="4" placeholder="What this commit does, e.g. Add the forgot password screen"></textarea>
          <span class="form-label mr-commits-label">Files</span>
          <div class="mr-commits">
            <ul class="mr-commit-list">${files.slice(0, 200).map((f) => `<li><code>${WB.esc(f)}</code></li>`).join('')}</ul>
            ${files.length > 200 ? '<div class="muted small">and more</div>' : ''}
          </div>
        </div>
        <p class="muted small mr-footnote">${files.length} file${files.length === 1 ? '' : 's'}, new ones included, go into one commit on
          <span class="branch">${WB.esc(ws.branch)}</span>${push ? ', then it\'s pushed to origin' : ''}. ⌘Enter commits.</p>`,
      actions: [{
        label: push ? 'Commit and push' : 'Commit',
        busyLabel: push ? 'Pushing…' : 'Committing…',
        primary: true,
        run: async (handle) => {
          const { message } = fields(handle.element);
          const result = await WB.api('/api/commit', WB.ticketBody(ticket, { message, push }));
          WB.toast(`Committed <code>${WB.esc(result.hash)}</code> ${WB.esc(result.subject)}${push ? ' and pushed.' : '.'}`);
          if (push) await WB.reloadTickets();
          await reload();
        },
      }],
    });

    const element = dialog.element;
    const message = element.querySelector('[name="message"]');
    const draftButton = element.querySelector('[data-draft]');
    draftButton.addEventListener('click', async () => {
      draftButton.disabled = true;
      draftButton.textContent = 'Drafting…';
      dialog.showError(null);
      try {
        message.value = (await WB.api('/api/commit/draft', WB.ticketBody(ticket))).message;
      } catch (error) {
        dialog.showError(error);
      }
      draftButton.disabled = false;
      draftButton.textContent = 'Draft';
      message.focus();
    });
    message.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        element.querySelector('.dialog-actions .button.primary').click();
      }
    });
    message.focus();
  }

  // Runs one of the repo's skills (or your personal ones) in the ticket's chat as /<name> <arguments>. The list is
  // read from the repo each time the ticket loads, so new skills show up by themselves.
  function openSkillsDialog(ws, preselected) {
    const skills = ws.skills || [];
    let chosen = skills.find((s) => s.name === preselected) || skills[0];
    const dialog = WB.dialog({
      title: preselected ? `Run /${preselected}` : 'Run a skill',
      wide: true,
      body: `
        ${preselected ? '' : `<div class="skills">${skills.map((s) => `<button type="button" class="ticket-skill${s === chosen ? ' on' : ''}" data-skill="${WB.esc(s.name)}">
          <span class="skill-name">/${WB.esc(s.name)}${s.source === 'personal' ? ' <span class="chip small">personal</span>' : ''}</span>
          <span class="skill-description muted small">${WB.esc(s.description)}</span></button>`).join('')}</div>`}
        ${preselected ? `<p class="muted small">${WB.esc(chosen.description)}</p>` : ''}
        <label class="field"><span>Arguments <em class="muted">(optional)</em></span>
          <input name="args" placeholder="${WB.esc(chosen.argumentHint || 'Leave empty to let the skill ask')}" spellcheck="false"></label>
        <p class="muted small">Sends <code data-preview>/${WB.esc(chosen.name)}</code> to this ticket's chat.</p>
      `,
      actions: [{
        label: 'Run',
        primary: true,
        run: async (handle) => {
          const args = handle.element.querySelector('[name="args"]').value.trim();
          await WB.sendToChat(`/${chosen.name}${args ? ` ${args}` : ''}`);
        },
      }],
    });

    const input = dialog.element.querySelector('[name="args"]');
    const preview = () => {
      dialog.element.querySelector('[data-preview]').textContent = `/${chosen.name}${input.value.trim() ? ` ${input.value.trim()}` : ''}`;
    };
    input.addEventListener('input', preview);
    dialog.element.querySelector('.skills')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-skill]');
      if (!button) return;
      chosen = skills.find((s) => s.name === button.dataset.skill);
      dialog.element.querySelectorAll('.ticket-skill').forEach((b) => b.classList.toggle('on', b === button));
      input.placeholder = chosen.argumentHint || 'Leave empty to let the skill ask';
      preview();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') dialog.element.querySelector('.button.primary').click();
    });
    input.focus();
  }

  function openStartDialog(ticket, ws) {
    const base = `origin/${ws.target}`;
    const dialog = WB.dialog({
      title: `Start work on #${ticket.iid}`,
      wide: true,
      bare: true,
      body: `
        <div class="start-form">
          ${ws.repo ? '' : `<span class="form-label">Clone</span>
          <div class="folder-pick form-control-row">
            <code data-repo-label class="muted">No clone of ${WB.esc(ticket.project)} found</code>
            <button type="button" class="button" data-pick-repo>Choose folder…</button>
          </div>`}
          <input type="hidden" name="repo" value="${WB.esc(ws.repo || '')}">
          <label class="form-label" for="start-branch">New branch</label>
          <input id="start-branch" class="form-control mono" name="branch" value="${WB.esc(ws.branch)}" spellcheck="false" autocomplete="off">
          <label class="form-label" for="start-base">Start from</label>
          <select id="start-base" class="form-control" name="base" data-base><option value="${WB.esc(base)}">${WB.esc(ws.target)} (default)</option></select>
          <label class="form-label" for="start-where">Work in</label>
          <select id="start-where" class="form-control" name="where">
            <option value="worktree">Its own worktree (your clone stays as it is)</option>
            <option value="clone">My clone (switches it to this branch)</option>
          </select>
          <label class="form-label" for="start-mode">Permissions</label>
          <select id="start-mode" class="form-control" name="mode">${WB.$('chat-mode').innerHTML}</select>
        </div>
        <div class="start-ticket">
          <div class="start-ticket-title">#${ticket.iid} ${WB.esc(ticket.title)}</div>
          <div class="muted small">Claude gets the ticket and works on this branch in its own worktree, so other tickets can go on
            at the same time; it gets your clone's local Claude settings and the files you list in Settings → Repos.</div>
        </div>
        <div id="start-shots" class="shot-strip" hidden></div>
        <form class="composer start-composer">
          <button type="button" class="composer-button attach" data-images-pick title="Add an image (or paste or drop one in)">${WB.icon('image')}</button>
          <textarea name="prompt" rows="1" class="grow" placeholder="Message Claude, or send empty to only create the branch" data-mentions data-images data-images-strip="start-shots"></textarea>
          <button type="submit" class="composer-button send" title="Create the branch (Enter)">${WB.icon('arrow-up')}</button>
        </form>
        <div class="composer-hint muted small" data-hint>Enter creates the branch · Shift+Enter for a new line</div>
      `,
    });

    const element = dialog.element;
    const message = element.querySelector('[name="prompt"]');
    const send = element.querySelector('.composer-button.send');
    const hint = element.querySelector('[data-hint]');
    const updateHint = () => {
      const starting = message.value.trim();
      hint.textContent = starting ? 'Enter creates the branch and sends this to Claude · Shift+Enter for a new line' : 'Enter creates the branch · Shift+Enter for a new line';
      send.title = starting ? 'Create the branch and start Claude (Enter)' : 'Create the branch (Enter)';
    };

    const start = async () => {
      if (send.disabled) return;
      dialog.showError(null);
      send.disabled = true;
      send.innerHTML = '<span class="spinner"></span>';
      try {
        const form = fields(element);
        const images = await WB.images.ready(message);
        const refs = WB.sendingRefs(message);
        const result = await WB.api('/api/start', WB.ticketBody(ticket, { ...form, images, refs, mode: WB.newChatMode() }));
        dialog.close();
        const where = form.where === 'clone' ? `Switched to <code>${WB.esc(form.branch)}</code>` : `Made a worktree for <code>${WB.esc(form.branch)}</code>`;
        WB.toast(`${where}${result.chatId ? '. Claude is on it.' : '.'}`);
        WB.reloadProjects?.();
        if (result.chatId) WB.emit('chat-started', result.chatId);
        tab = null;
        await reload();
        if (!result.chatId) WB.$('chat-input').focus();
      } catch (error) {
        dialog.showError(error);
        send.disabled = false;
        send.innerHTML = WB.icon('arrow-up');
      }
    };

    element.querySelector('.start-composer').addEventListener('submit', (event) => {
      event.preventDefault();
      start();
    });
    message.addEventListener('input', updateHint);
    message.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        start();
      }
    });
    loadBaseBranches(ticket, element.querySelector('[data-base]'));

    element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      if (event.metaKey || event.ctrlKey || event.target.name === 'branch') {
        event.preventDefault();
        start();
      }
    });

    element.querySelector('[data-pick-repo]')?.addEventListener('click', async (event) => {
      dialog.showError(null);
      event.target.disabled = true;
      try {
        const folder = await WB.pickFolder(`Choose your clone of ${ticket.project}`);
        if (folder) {
          element.querySelector('[name="repo"]').value = folder;
          const label = element.querySelector('[data-repo-label]');
          label.textContent = folder;
          label.classList.remove('muted');
        }
      } catch (error) {
        dialog.showError(error);
      }
      event.target.disabled = false;
      message.focus();
    });
    (ws.repo ? message : element.querySelector('[data-pick-repo]')).focus();
  }

  // The branches to start from: GitLab's (newest first, its default picked), then ones only on this Mac. The list
  // shows straight away from what the clone knows, then again after a fetch, keeping whatever was picked.
  async function loadBaseBranches(ticket, select) {
    const fill = ({ remote, local, default: fallback }) => {
      const picked = select.dataset.touched ? select.value : `origin/${fallback}`;
      const option = (value, label) => `<option value="${WB.esc(value)}"${value === picked ? ' selected' : ''}>${WB.esc(label)}${label === fallback && value.startsWith('origin/') ? ' (default)' : ''}</option>`;
      select.innerHTML = `<optgroup label="On GitLab">${remote.map((b) => option(`origin/${b}`, b)).join('')}</optgroup>`
        + (local.length ? `<optgroup label="Only on this Mac">${local.map((b) => option(b, b)).join('')}</optgroup>` : '');
      if (!select.value && remote.length) select.value = `origin/${remote[0]}`;
    };
    select.addEventListener('change', () => { select.dataset.touched = '1'; }, { once: true });
    try {
      fill(await WB.api(`/api/branches?${WB.ticketQuery(ticket)}`));
      fill(await WB.api(`/api/branches?${WB.ticketQuery(ticket)}&fetch=1`));
    } catch {
    }
  }

  function openSwitchDialog(ticket, ws) {
    WB.dialog({
      title: 'Switch branch',
      body: `<p>Switch <code title="${WB.esc(ws.repo)}">${WB.esc(ws.repo.split('/').pop())}</code> from <span class="branch">${WB.esc(ws.currentBranch || 'detached HEAD')}</span>
        to <span class="branch">${WB.esc(ws.branch)}</span>?</p>
        <p class="muted small">Your working tree must be clean. A running app or debug session will see the files change.</p>`,
      actions: [{
        label: 'Switch',
        busyLabel: 'Switching…',
        primary: true,
        run: async () => {
          await WB.api('/api/switch', WB.ticketBody(ticket));
          WB.toast(`Switched to <code>${WB.esc(ws.branch)}</code>.`);
          tab = null;
          await reload();
        },
      }],
    });
  }

  // Moving the branch between its worktree and your clone. When something's in the way (uncommitted files, Claude
  // working there), the dialog says what, with the files.
  async function moveBranch(ticket, path, toast) {
    try {
      await WB.api(path, WB.ticketBody(ticket));
      WB.toast(toast);
    } catch (error) {
      WB.dialog({
        title: "Couldn't move the branch",
        body: `<p>${WB.esc(error.message)}</p>${error.details?.length ? `<ul class="ticket-commits">${error.details.map((d) => `<li><code>${WB.esc(d)}</code></li>`).join('')}</ul>` : ''}`,
        actions: [],
      });
    }
    tab = null;
    await reload();
    WB.reloadProjects?.();
  }

  // Opens the ticket's worktree: a new one, or the branch handed back from your clone (or moved out of it).
  function openWorktree(ticket, ws) {
    const toast = ws.place === 'clone' && ws.worktree
      ? `Handed <code>${WB.esc(ws.branch)}</code> back to Claude's worktree.`
      : `<code>${WB.esc(ws.branch)}</code> is in its own worktree now.`;
    return moveBranch(ticket, '/api/worktree/open', toast);
  }

  function openLendDialog(ticket, ws) {
    WB.dialog({
      title: 'Try it in my clone',
      body: `<p>Move <span class="branch">${WB.esc(ws.branch)}</span> into <code title="${WB.esc(ws.repo)}">${WB.esc(ws.repo.split('/').pop())}</code>,
        which is on <span class="branch">${WB.esc(ws.currentBranch || 'a detached HEAD')}</span> now, to build and run it there?</p>
        <p class="muted small">The worktree waits, and its chats with it, until you press Hand back to Claude; your clone then goes
        back to <span class="branch">${WB.esc(ws.currentBranch || ws.target)}</span>. Both need their work committed first: the branch moves
        with its commits, not with uncommitted files.</p>`,
      actions: [{
        label: 'Move it to my clone',
        primary: true,
        run: () => moveBranch(ticket, '/api/worktree/lend', `<code>${WB.esc(ws.branch)}</code> is in your clone. Hand it back when you're done.`),
      }],
    });
  }

  function openWhereDialog(ticket, ws) {
    const folder = ws.folder || ws.worktree?.path || ws.repo;
    const about = ws.place === 'worktree' ? 'Claude works on this ticket in its own worktree, so your clone stays as it is.'
      : ws.worktree ? `The branch is in your clone, to try it. Claude's worktree (<code>${WB.esc(ws.worktree.path)}</code>) waits until you hand it back.`
        : 'The branch is checked out in your clone, so Claude works there.';
    const open = (app) => () => WB.api('/api/folder/open', { path: folder, app });
    WB.dialog({
      title: `Where #${ticket.iid} is worked on`,
      wide: true,
      body: `<p><code>${WB.esc(folder)}</code></p><p class="muted small">${about}</p>`,
      closeLabel: 'Close',
      actions: [
        ...(ws.worktree ? [{ label: 'Remove worktree', danger: true, run: () => confirmRemove(ticket, ws) }] : []),
        { label: 'Show in Finder', run: open('finder') },
        { label: 'Open in VS Code', primary: true, run: open('vscode') },
      ],
    });
  }

  function confirmRemove(ticket, ws) {
    WB.dialog({
      title: 'Remove the worktree?',
      body: `<p>Deletes <code>${WB.esc(ws.worktree.path)}</code>. The branch <span class="branch">${WB.esc(ws.branch)}</span> and its commits stay,
        so you can open a worktree for it again later.</p>
        <p class="muted small">Only when nothing there is uncommitted and Claude isn't working in it. Its chats stay readable.</p>`,
      actions: [{
        label: 'Remove',
        busyLabel: 'Removing…',
        primary: true,
        run: async () => {
          await WB.api('/api/worktree/remove', { path: ws.worktree.path });
          WB.toast('Removed the worktree.');
          await reload();
          WB.reloadProjects?.();
        },
      }],
    });
  }

  function openSetupLog(ticket, ws) {
    const setup = ws.worktree.setup;
    WB.dialog({
      title: setup.state === 'failed' ? 'The worktree\'s setup failed' : 'The worktree\'s setup was cut short',
      wide: true,
      body: `<p class="muted small"><code>${WB.esc(setup.command)}</code> ${setup.state === 'failed' ? 'failed' : 'stopped when Workbench did'}.
        Run it again in the worktree, or change it in Settings → Repos.</p><pre class="setup-log">${WB.esc(setup.log || '(no output)')}</pre>`,
      actions: [],
    });
  }

  function openMergeRequestDialog(ticket, ws) {
    const uncommittedNote = ws.uncommitted.length
      ? `<div class="note warn mr-note">${ws.uncommitted.length} uncommitted file${ws.uncommitted.length === 1 ? '' : 's'} won't be in the MR.
          <button type="button" class="button small" data-commit>Commit them</button></div>`
      : '';
    const dialog = WB.dialog({
      title: `Create MR for #${ticket.iid}`,
      wide: true,
      body: `
        ${uncommittedNote}
        <div class="start-form mr-form">
          <label class="form-label" for="mr-title">Title</label>
          <input id="mr-title" class="form-control" name="title" value="${WB.esc(ticket.title)}">
          <span class="form-label">Branches</span>
          <div class="form-control-row mr-branches">
            <code class="branch" title="The ticket's branch">${WB.esc(ws.branch)}</code>
            <span class="muted">→</span>
            <select id="mr-target" class="form-control" name="target" title="The branch it merges into"><option value="${WB.esc(ws.target)}">${WB.esc(ws.target)}</option></select>
          </div>
          <div class="form-label mr-description-label">
            <label for="mr-description">Description</label>
            <button type="button" class="link-button small" data-redraft>Redraft</button>
            <span class="muted small" data-redraft-hint hidden>New target: redraft?</span>
          </div>
          <textarea id="mr-description" class="form-control mr-description" name="description" rows="12" placeholder="Claude is drafting the description from the branch…" disabled></textarea>
          <span class="form-label mr-commits-label">Commits</span>
          <div class="mr-commits muted small" data-commits>Reading the branch…</div>
        </div>
        <p class="muted small mr-footnote">Pushes <span class="branch">${WB.esc(ws.branch)}</span> to origin, then opens the MR, assigned to you. Nothing happens until you press the button.</p>
      `,
      actions: [{
        label: 'Push and create MR',
        busyLabel: 'Creating…',
        primary: true,
        run: async (handle) => {
          const form = fields(handle.element);
          const created = await WB.api('/api/mr/create', WB.ticketBody(ticket, form));
          WB.toast(`Created <a href="${WB.esc(created.webUrl)}" target="_blank" rel="noopener">!${created.iid}</a>.`
            + (created.descriptionSaved ? '' : ' GitLab did not save the whole description: check it.'), created.descriptionSaved ? 'info' : 'error');
          await WB.reloadTickets();
          await reload();
        },
      }],
    });

    const element = dialog.element;
    const textarea = element.querySelector('textarea[name="description"]');
    const commits = element.querySelector('[data-commits]');
    const redraftHint = element.querySelector('[data-redraft-hint]');
    let drafted = '';
    let drafting = 0;
    const showCommits = (list) => {
      commits.innerHTML = list.length
        ? `<ul class="mr-commit-list">${list.map((c) => `<li><code>${WB.esc(c.hash)}</code> ${WB.esc(c.subject)}</li>`).join('')}</ul>`
        : '<span class="error-text">The branch has no commits yet: commit first.</span>';
    };
    const draft = async () => {
      const call = ++drafting;
      textarea.disabled = true;
      textarea.value = '';
      textarea.placeholder = 'Claude is drafting the description from the branch…';
      try {
        const result = await WB.api('/api/mr/draft', WB.ticketBody(ticket, { target: fields(element).target }));
        if (call !== drafting) return;
        textarea.value = drafted = result.description;
        redraftHint.hidden = true;
        showCommits(result.commits);
      } catch (error) {
        if (call !== drafting) return;
        dialog.showError(error);
        textarea.placeholder = 'Write the description.';
      }
      textarea.disabled = false;
      textarea.focus();
    };
    // A different target changes which commits go in. The list follows it straight away from git; the description
    // is only redrafted when you press Redraft, so changing your mind about the target costs no Claude request.
    element.querySelector('[name="target"]').addEventListener('change', async () => {
      try {
        const result = await WB.api('/api/mr/draft', WB.ticketBody(ticket, { target: fields(element).target, draft: false }));
        showCommits(result.commits);
        if (textarea.value === drafted && drafted) redraftHint.hidden = false;
      } catch (error) {
        dialog.showError(error);
      }
    });
    element.querySelector('[data-redraft]').addEventListener('click', draft);
    element.querySelector('[data-commit]')?.addEventListener('click', () => {
      dialog.close();
      openCommitDialog(ticket, ws, false);
    });
    loadTargetBranches(ticket, ws, element.querySelector('[name="target"]'));
    draft();
  }

  // The branches an MR can go into: GitLab's, newest first, keeping the ticket's target (or whatever you picked).
  // Shows what the clone knows straight away, then again after a fetch.
  async function loadTargetBranches(ticket, ws, select) {
    const fill = ({ remote }) => {
      const picked = select.value || ws.target;
      const names = remote.filter((b) => b !== ws.branch);
      if (!names.includes(picked)) names.unshift(picked);
      select.innerHTML = names.map((b) => `<option value="${WB.esc(b)}"${b === picked ? ' selected' : ''}>${WB.esc(b)}${b === ws.target ? ' (target)' : ''}</option>`).join('');
    };
    try {
      fill(await WB.api(`/api/branches?${WB.ticketQuery(ticket)}`));
      fill(await WB.api(`/api/branches?${WB.ticketQuery(ticket)}&fetch=1`));
    } catch {
    }
  }

  function openPushDialog(ticket, ws) {
    WB.dialog({
      title: `Push ${ws.unpushedCommits.length} commit${ws.unpushedCommits.length === 1 ? '' : 's'}`,
      body: `<p>Push <span class="branch">${WB.esc(ws.branch)}</span> to origin:</p>
        <ul class="ticket-commits">${ws.unpushedCommits.map((c) => `<li><code>${WB.esc(c.hash)}</code> ${WB.esc(c.subject)}</li>`).join('')}</ul>
        ${ws.uncommitted.length ? `<p class="muted small">${ws.uncommitted.length === 1 ? '1 uncommitted file stays' : `${ws.uncommitted.length} uncommitted files stay`} on this Mac.</p>` : ''}`,
      actions: [{
        label: 'Push',
        busyLabel: 'Pushing…',
        primary: true,
        run: async () => {
          await WB.api('/api/push', WB.ticketBody(ticket));
          WB.toast(`Pushed <code>${WB.esc(ws.branch)}</code>.`);
          await reload();
        },
      }],
    });
  }

  function fields(element) {
    const values = {};
    element.querySelectorAll('[name]').forEach((input) => { values[input.name] = input.value; });
    return values;
  }

  WB.on('ticket-selected', () => {
    if (WB.state.tickets) selectTicket();
  });

  // Another view asked for a tab: switch now if that ticket is already open, otherwise once it loads.
  WB.on('want-tab', (wanted) => {
    if (WB.state.workspace?.key === wanted.key && WB.$('ws-ticket')) {
      showTab(wanted.tab);
      return;
    }
    wantedTab = wanted;
  });
  WB.on('tickets-loaded', () => {
    if (!WB.state.workspace || WB.state.workspace.key !== WB.state.selectedKey) selectTicket();
  });
  WB.on('chat-turn-ended', reload);
  // Coming back to the window checks the branch again, unless it was checked in the last half minute.
  window.addEventListener('focus', () => {
    if (WB.state.workspace && Date.now() - lastLoadedAt > FOCUS_RELOAD_MS) reload();
  });
})();

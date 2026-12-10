// What the ticket page's buttons and menu do (WB.runWorkspaceAction(id), WB.tickets.run(id)): moving the branch
// between its worktree and your clone, switching to it, pushing, where it's worked on, the worktree's setup log and
// skills. Committing, the MR (ws-commit.js) and Start work (ws-start.js) add theirs to WB.tickets.actions.

(() => {
  const { html, signal, useState, useEffect, useRef } = WB.ui;
  const T = WB.tickets;
  T.moving = signal({});  // ticket key -> true while its branch is being moved

  // Each action gets the selected ticket and its workspace as last answered; a promise when it does the work itself.
  T.run = (id) => {
    const ticket = WB.selectedTicket();
    const ws = ticket && T.workspace(ticket).get().data;
    return ws ? T.actions[id]?.(ticket, ws) : undefined;
  };
  WB.runWorkspaceAction = T.run;

  // What a write changed, asked again; a failure there is the header's stale note, not the write's error.
  T.reloadAfter = (ticket) => T.workspace(ticket).reload().then(() => undefined, () => undefined);

  T.fields = (element) => {
    const values = {};
    element.querySelectorAll('[name]').forEach((input) => { values[input.name] = input.value; });
    return values;
  };

  const ticketCommits = (items) => (items?.length
    ? `<ul class="ticket-commits">${items.map((d) => `<li><code>${WB.esc(d)}</code></li>`).join('')}</ul>` : '');

  T.actions = {
    reload: (ticket) => {
      WB.state.forceRefresh = true;
      return T.workspace(ticket).reload({ show: true }).catch(() => undefined);
    },
    'open-mr': (ticket, ws) => window.open(ws.mr.webUrl, '_blank', 'noopener'),
    switch: openSwitchDialog,
    'worktree-open': openWorktree,
    lend: openLendDialog,
    where: openWhereDialog,
    'setup-log': openSetupLog,
    push: openPushDialog,
    skills: (ticket, ws) => openSkillsDialog(ws, null),
    tackle: (ticket, ws) => openSkillsDialog(ws, 'tackle'),
    testing: (ticket) => WB.testingSteps(ticket),
    close: (ticket) => WB.closeTicket(ticket, () => WB.reloadTickets()),
  };

  // Moving the branch between its worktree and your clone, once at a time. When something's in the way (uncommitted
  // files, Claude working there), a dialog says what, with the files; asked from a dialog, that dialog says it.
  async function moveBranch(ticket, path, toast, inDialog) {
    const key = WB.ticketKey(ticket);
    if (T.moving.value[key]) return;
    T.moving.value = { ...T.moving.value, [key]: true };
    try {
      await WB.api(path, WB.ticketBody(ticket));
      WB.toast(toast);
    } catch (error) {
      if (inDialog) throw error;
      WB.dialog({ title: "Couldn't move the branch", body: `<p>${WB.esc(error.message)}</p>${ticketCommits(error.details)}`, actions: [] });
    } finally {
      const { [key]: _done, ...rest } = T.moving.value;
      T.moving.value = rest;
      T.resetTab();
      await Promise.all([T.reloadAfter(ticket), WB.reloadProjects()]);
    }
  }

  // Opens the ticket's worktree: a new one, or the branch handed back from your clone (or moved out of it).
  function openWorktree(ticket, ws) {
    const toast = ws.place === 'clone' && ws.worktree
      ? `Handed <code>${WB.esc(ws.branch)}</code> back to Claude's worktree.`
      : `<code>${WB.esc(ws.branch)}</code> is in its own worktree now.`;
    return moveBranch(ticket, '/api/worktree/open', toast, false);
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
        busyLabel: 'Moving…',
        primary: true,
        run: () => moveBranch(ticket, '/api/worktree/lend', `<code>${WB.esc(ws.branch)}</code> is in your clone. Hand it back when you're done.`, true),
      }],
    });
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
          T.resetTab();
          await T.reloadAfter(ticket);
        },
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
          await Promise.all([T.reloadAfter(ticket), WB.reloadProjects()]);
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

  function openPushDialog(ticket, ws) {
    const count = ws.unpushedCommits.length;
    WB.dialog({
      title: `Push ${count} commit${count === 1 ? '' : 's'}`,
      body: `<p>Push <span class="branch">${WB.esc(ws.branch)}</span> to origin:</p>
        <ul class="ticket-commits">${ws.unpushedCommits.map((c) => `<li><code>${WB.esc(c.hash)}</code> ${WB.esc(c.subject)}</li>`).join('')}</ul>
        ${ws.uncommitted.length ? `<p class="muted small">${ws.uncommitted.length === 1 ? '1 uncommitted file stays' : `${ws.uncommitted.length} uncommitted files stay`} on this Mac.</p>` : ''}`,
      actions: [{
        label: 'Push',
        busyLabel: 'Pushing…',
        primary: true,
        run: () => push(ticket, ws),
      }],
    });
  }

  async function push(ticket, ws, pull = false) {
    const answer = await WB.api('/api/push', { ...WB.ticketBody(ticket), pull });
    if (answer.rejected) {
      openIncomingDialog(ticket, ws, answer.incoming);
      return true;
    }
    WB.toast(`Pushed <code>${WB.esc(ws.branch)}</code>.`);
    await T.reloadAfter(ticket);
    return true;
  }

  // GitLab refused the push: its copy of the branch has commits this one doesn't (pushed from elsewhere, or by Claude
  // in another folder). Pulling rebases your unpushed commits onto them, then pushes.
  function openIncomingDialog(ticket, ws, incoming) {
    const count = incoming.length;
    WB.dialog({
      title: 'GitLab has newer commits',
      body: `<p>GitLab's <span class="branch">${WB.esc(ws.branch)}</span> has ${count === 1 ? 'a commit' : `${count || 'some'} commits`}
        that ${count === 1 ? "isn't" : "aren't"} here, so the push was refused:</p>
        ${count ? `<ul class="ticket-commits">${incoming.map((c) => `<li><code>${WB.esc(c.hash)}</code> ${WB.esc(c.subject)}</li>`).join('')}</ul>` : ''}
        <p class="muted small">Pull and push puts your ${ws.unpushedCommits.length === 1 ? 'commit' : 'commits'} on top of
        ${count === 1 ? 'it' : 'them'} and pushes. If they conflict, nothing changes.</p>`,
      actions: [{
        label: 'Pull and push',
        busyLabel: 'Pulling…',
        primary: true,
        run: () => push(ticket, ws, true),
      }],
    });
  }

  // Runs one of the repo's skills (or your personal ones) in the ticket's chat as /<name> <arguments>. The list is
  // read from the repo each time the ticket loads, so new skills show up by themselves.
  function openSkillsDialog(ws, preselected) {
    const skills = ws.skills || [];
    const chosen = signal(skills.find((s) => s.name === preselected) || skills[0]);
    T.dialog({
      title: preselected ? `Run /${preselected}` : 'Run a skill',
      wide: true,
      body: '<div data-part></div>',
      actions: [{
        label: 'Run',
        primary: true,
        run: async (handle) => {
          const args = handle.element.querySelector('[name="args"]').value.trim();
          await WB.sendToChat(`/${chosen.value.name}${args ? ` ${args}` : ''}`);
        },
      }],
    }, Skills, { skills, chosen, preselected });
  }

  function Skills({ skills, chosen, preselected, dialog }) {
    const [args, setArgs] = useState('');
    const input = useRef(null);
    useEffect(() => input.current.focus(), []);
    const skill = chosen.value;
    return html`
      ${preselected ? html`<p class="muted small">${skill.description}</p>` : html`<div class="skills">${skills.map((s) => html`
        <button type="button" key=${s.name} class=${`ticket-skill${s === skill ? ' on' : ''}`} data-skill=${s.name} onClick=${() => { chosen.value = s; }}>
          <span class="skill-name">/${s.name}${s.source === 'personal' ? html` <span class="chip small">personal</span>` : null}</span>
          <span class="skill-description muted small">${s.description}</span></button>`)}</div>`}
      <label class="field"><span>Arguments <em class="muted">(optional)</em></span>
        <input ref=${input} name="args" placeholder=${skill.argumentHint || 'Leave empty to let the skill ask'} spellcheck="false"
          onInput=${(event) => setArgs(event.target.value.trim())}
          onKeyDown=${(event) => { if (event.key === 'Enter') dialog.element.querySelector('.button.primary').click(); }} /></label>
      <p class="muted small">Sends <code data-preview>/${skill.name}${args ? ` ${args}` : ''}</code> to this ticket's chat.</p>`;
  }
})();

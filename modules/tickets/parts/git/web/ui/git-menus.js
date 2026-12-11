// What the bar's cells open: the folder (opening it, its setup, lending, removing), the branch, what's new on the base; and ⋯ above the files.

(() => {
  const { html, Icon, Arm, GitLabLink, Loaded } = WB.ui;
  const T = WB.tickets;
  const G = T.git;
  if (!G) return;
  const { Menu, Copy, Item, plural } = G;
  const FOLDER_PX = 390;
  const BRANCH_PX = 430;
  const BASE_PX = 410;
  const KEPT_PX = 320;

  const short = (path) => path.replace(/^\/Users\/[^/]+/, '~');
  const shownPath = (path) => short(path).split('/').map((part, index) => (index ? html`/<wbr />${part}` : part));

  // The folder

  function SetupLog({ ticket }) {
    return html`<header class="tg-log-head"><b>Setup</b><button type="button" class="icon-button" title="Close" aria-label="Close" onClick=${WB.sidePanel.close}><${Icon} name="x" /></button></header>
      <${Loaded} resource=${G.setupLog(ticket)} skeleton="text" failed="Couldn't read the setup's log">
        ${({ log, setup }) => html`${setup?.command ? html`<p class="tg-log-command"><code>${setup.command}</code></p>` : null}<pre class="tg-log">${log || 'It printed nothing.'}</pre>`}<//>`;
  }

  function Setup({ ticket, facts, busy, close }) {
    const { setup, setupCommand } = facts;
    if (facts.place !== 'worktree' || facts.merged || !(setup || setupCommand)) return null;
    const command = setup?.command || setupCommand;
    const again = () => G.do(ticket, 'setUp');
    const log = () => { close(); WB.sidePanel.open({ label: 'Setup log', component: SetupLog, props: { ticket }, class: 'tg-log-panel' }); };
    if (setup?.state === 'failed' || setup?.state === 'interrupted') {
      return html`<section><h2 class="tg-warn">${setup.state === 'failed' ? 'Setup failed' : 'Setup was cut off'}</h2>
        <p><code>${command}</code> ${setup.state === 'failed' ? 'stopped with an error' : "didn't finish"}, so the app may not build here.</p>
        <div class="tg-row"><${Arm} job="fix" about="the failed setup" line="Finds out why the setup failed and fixes it, on this Mac" disabled=${Boolean(busy || facts.working)}
          task=${() => { close(); return G.hand(ticket, 'setup'); }} />
          <button type="button" class="button" disabled=${Boolean(busy || facts.off.setUp)} onClick=${again}>Run again</button><button type="button" class="button" onClick=${log}>Log</button></div></section>`;
    }
    const running = setup?.state === 'running';
    return html`<section class="tg-row">${running ? html`<span class="spinner"></span>` : html`<span class=${setup ? 'tg-ok' : 'tg-small'}><${Icon} name=${setup ? 'check' : 'wrench'} /></span>`}
      <span class="tg-grow">${running ? 'Running' : setup ? 'Set up with' : 'Its setup is'} <code>${command}</code></span>
      ${running ? null : html`<button type="button" class="link-button" disabled=${Boolean(busy)} onClick=${again}>${setup ? 'Run again' : 'Run it'}</button>`}
      ${setup ? html`<button type="button" class="link-button" onClick=${log}>Log</button>` : null}</section>`;
  }

  function FolderMenu({ ticket, facts, busy, at, close }) {
    const inClone = facts.place === 'clone';
    const open = (app) => G.openIn(ticket, app);
    const press = (act) => () => { close(); G.do(ticket, act); };
    const path = facts.folder || facts.repo;
    return html`<${Menu} at=${at} label="Folder" width=${FOLDER_PX} close=${close}>
      <section><h2>${facts.place === 'worktree' ? "This ticket's worktree" : 'Your clone'}</h2>
        <div class="tg-row"><code class="tg-grow tg-path">${shownPath(path)}</code><${Copy} text=${path} what="Path" /></div>
        <div class="tg-row"><button type="button" class="button" onClick=${() => open('vscode')}>VS Code</button><button type="button" class="button" onClick=${() => open('finder')}>Finder</button>
          <button type="button" class="button" onClick=${() => open('terminal')}>Terminal</button></div></section>
      <${Setup} ticket=${ticket} facts=${facts} busy=${busy} close=${close} />
      <div class="tg-items">
        ${inClone ? html`<${Item} label=${facts.lent ? 'Hand the branch back to its worktree' : 'Move the branch to a worktree'} off=${facts.off.handBack} press=${press('handBack')}
          line=${`The clone goes ${facts.lent ? 'back ' : ''}to ${facts.back}.`} />` : null}
        ${facts.place === 'worktree' && !facts.merged ? html`<${Item} label="Lend the branch to your clone" off=${facts.off.lend} press=${press('lend')}
          line=${`To build and run it in your own folder. The clone is on ${facts.clone.branch || 'no branch'} now.`} />` : null}
        ${facts.place ? null : html`<${Item} label="Open a worktree" off=${facts.off.open} press=${press('open')} line="Checks the branch out in a folder of its own." />`}
        ${facts.worktree ? html`<${Item} label="Remove worktree…" off=${facts.off.remove} press=${() => { close(); askRemove(ticket, facts, at); }} line="The branch stays." />` : null}
      </div><//>`;
  }

  // Asks first, and names the edited files a copy is kept of. What was looked at when you pressed is what goes.
  async function askRemove(ticket, facts, at) {
    let about;
    try {
      about = await G.removing(ticket);
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      return;
    }
    if (T.selectedKey.peek() !== WB.ticketKey(ticket)) return;
    const files = about.kept.map((path) => `<p><code>${WB.esc(path)}</code> differs from your clone's. A copy is kept.</p>`).join('');
    const dialog = WB.dialog({
      title: 'Remove this worktree?',
      body: `<p>Removes the folder <code>${WB.esc(short(facts.worktree.path))}</code>, with what was built in it. The branch and its commits stay.</p>${files}`,
      closeLabel: 'Keep it',
      actions: [{ label: 'Remove worktree', danger: true, busyLabel: 'Removing…', run: async () => {
        const key = WB.ticketKey(ticket);
        if (!await G.do(ticket, 'remove')) {
          const problem = G.problem(key);
          G.clearProblem(key);
          throw new Error(problem?.message || 'Something else is being done. Try again in a moment.');
        }
      } }],
    });
    dialog.buttons[0].focus();
    dialog.onClose(() => { if (at.isConnected) at.focus({ preventScroll: true }); });
  }

  // The branch

  const gitlabOf = (ticket) => ticket.webUrl.split('/-/')[0];
  function BranchMenu({ ticket, facts, at, close }) {
    const mr = facts.mr || facts.merged;
    const from = facts.merged ? `With !${facts.merged.iid}.` : facts.mr ? `Set by !${facts.mr.iid}.` : 'There is no merge request yet.';
    return html`<${Menu} at=${at} label="Branch" width=${BRANCH_PX} close=${close}>
      <section class="tg-row tg-top"><code class="tg-grow tg-path">${facts.branch}</code><${Copy} text=${facts.branch} what="Branch name" />
        ${facts.onGitLab ? html`<${GitLabLink} href=${`${gitlabOf(ticket)}/-/tree/${facts.branch.split('/').map(encodeURIComponent).join('/')}`} name="Branch" />` : null}</section>
      <section><h2>${facts.merged ? 'Merged' : 'Goes'} into ${facts.target}</h2><p>${from}</p>
        ${mr ? html`<button type="button" class="button tg-below" onClick=${() => { close(); T.frame.show('merge-request'); }}>See !${mr.iid}</button>` : null}</section><//>`;
  }

  // What's new on the base

  // Your uncommitted files stay where they are (rule 11); one the merge would touch has to be stashed first, and Stash is right there.
  function BaseMenu({ ticket, facts, busy, at, close }) {
    const { conflicts, target, off } = facts;
    const files = facts.files.length;
    const merge = (resolve) => () => { close(); G.do(ticket, 'merge', resolve ? { resolve: true } : {}); };
    const hand = () => { close(); return G.hand(ticket, 'merge'); };
    const stash = () => { close(); G.stash(ticket); };
    const clean = conflicts && !conflicts.length;
    const inTheWay = facts.mergeTouches.length > 0;
    const yours = files && !off.merge ? html`<p>Your ${plural(files, 'uncommitted file')} ${files === 1 ? 'stays' : 'stay'} as ${files === 1 ? 'it is' : 'they are'}: the merge doesn't touch ${files === 1 ? 'it' : 'them'}.</p>` : null;
    const why = off.merge && off.merge !== 'Merging now' ? html`<p class="tg-warn">${off.merge}</p>${inTheWay && !facts.off.stash ? html`<div class="tg-row tg-below">
      <button type="button" class="button" disabled=${Boolean(busy)} onClick=${stash}>Stash ${plural(files, 'file')}</button><span class="tg-small">Restore them after the merge.</span></div>` : null}` : null;
    return html`<${Menu} at=${at} label=${`New on ${target}`} width=${BASE_PX} close=${close}>
      <section class="tg-incoming"><h2>New on ${target}</h2><${Loaded} resource=${G.incoming(ticket, facts)} skeleton="rows" failed="Couldn't read the new commits">
        ${({ rows }) => html`${rows.map((row) => html`<div class="tg-new" key=${row.id}><code>${row.id.slice(0, 7)}</code><span title=${row.subject}>${row.subject}</span></div>`)}
          ${facts.behind > rows.length && rows.length ? html`<p class="tg-small">${plural(facts.behind, 'commit')} in all.</p>` : null}`}<//></section>
      <section>${clean ? html`<div class="tg-row"><span class="tg-ok"><${Icon} name="check" /></span>No conflicts</div>`
        : html`<h2 class="tg-warn">${conflicts ? `${plural(conflicts.length, 'file')} will conflict` : off.merge}</h2>${(conflicts || []).map((path) => html`<code class="tg-conflict" key=${path} title=${path}>${path}</code>`)}`}
        ${why || yours}
        ${clean ? html`<div class="tg-row tg-below"><button type="button" class="button primary" disabled=${Boolean(busy || off.merge)} onClick=${merge(false)}>Merge ${target} into this branch</button></div>`
          : conflicts ? html`<div class="tg-row tg-below"><button type="button" class="button primary" disabled=${Boolean(busy || off.merge)} title=${off.merge} onClick=${merge(true)}>Merge and resolve</button>
            <${Arm} job="fix" about=${`merge ${target} and resolve the conflicts`} disabled=${Boolean(busy || off.merge || facts.working)} task=${hand}
              line=${`Merges ${target} in and resolves the conflicts, on this Mac. You check it and commit the merge.`} /></div>` : null}
        <p class="tg-small">Nothing is pushed.</p></section><//>`;
  }

  // ⋯ above the files: stash or discard them all, and put back what a kept copy has.

  function MoreMenu({ ticket, facts, busy, at, close }) {
    const one = busy ? 'One moment' : null;
    const files = facts.files.length;
    const stash = () => { close(); G.stash(ticket); };
    const discardAll = () => { close(); G.askDiscardAll(ticket, facts, at); };
    return html`<${Menu} at=${at} label="Stash, discard or restore" width=${KEPT_PX} close=${close}><div class="tg-items">
      <${Item} label="Stash all changes" off=${one || facts.off.stash} press=${stash} line=${files ? `Sets ${plural(files, 'file')} aside, to restore later` : 'Sets them aside, to restore later'} />
      <${Item} label="Discard all changes…" off=${one || facts.off.discard} press=${discardAll} line="Asks first. Workbench keeps a copy." /></div>
      ${facts.kept.length ? html`<div class="tg-items tg-kept"><h2 class="tg-items-head">Restore</h2>${facts.kept.map((copy) => html`<${Item} key=${copy.id} label=${G.named(copy.files)}
        off=${one || facts.off.restore} line=${G.keptLine(copy)} press=${() => { close(); G.restoreCopy(ticket, copy.id); }} />`)}</div>` : null}<//>`;
  }

  Object.assign(G, { FolderMenu, BranchMenu, BaseMenu, MoreMenu, short });
})();

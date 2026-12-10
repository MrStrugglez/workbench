// The Loose ends view: your unfinished work (uncommitted changes, commits not pushed, draft MRs), open MRs waiting
// for your review, and, folded away, worktrees of finished tickets, each clone's leftover branches and old chats to clean up. The
// first two parts count towards the sidebar badge, asked again every few minutes (the badge watches it always).

(() => {
  const { html, useState, useAction, useResource, Loaded, ActButton, Ago } = WB.ui;
  const BADGE_EVERY_MS = 5 * 60 * 1000;
  const MARKS = { uncommitted: '●', unpushed: '↑', draft: '✎', review: '◎', finished: '✓', branches: '⑂', chats: '◷' };

  // "Check again" asks the server to look at every clone and GitLab afresh, not from its cache.
  let thorough = false;
  const loose = WB.resource('loose ends', {
    every: BADGE_EVERY_MS,
    load(signal) {
      const url = `/api/loose${thorough ? '?refresh=1' : ''}`;
      thorough = false;
      return WB.api(url, undefined, { signal });
    },
  });
  const checkAgain = () => {
    thorough = true;
    return loose.reload({ show: true }).catch((error) => WB.quiet(error, 'checking loose ends again'));
  };

  let cleanupOpen = false;

  const shortProject = (project) => (project || '').split('/').pop();
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  function openFolder(folder, app) {
    return WB.api('/api/folder/open', { path: folder, app });
  }

  function removeWorktree(path) {
    WB.dialog({
      title: 'Remove the worktree?',
      body: `<p>Deletes <code>${WB.esc(path)}</code>. Its branch and commits stay.</p>
        <p class="muted small">Only when nothing there is uncommitted and Claude isn't working in it.</p>`,
      actions: [{
        label: 'Remove',
        busyLabel: 'Removing…',
        primary: true,
        run: async () => {
          await WB.api('/api/worktree/remove', { path });
          WB.toast('Removed the worktree.');
          WB.emit('folders-changed');
          await checkAgain();
        },
      }],
    });
  }

  // Only branches whose work is safe on GitLab are offered, and the server checks each again before deleting it.
  function deleteBranches(row) {
    WB.dialog({
      title: `Delete ${row.what} in ${shortProject(row.project)}?`,
      body: `<p class="muted small">Local branches only. Each one's work is on GitLab (pushed, or in its merged MR) and none is checked out.</p>
        <pre class="code loose-branch-list">${row.branches.map(WB.esc).join('\n')}</pre>`,
      actions: [{
        label: 'Delete',
        busyLabel: 'Deleting…',
        primary: true,
        run: async () => {
          const { deleted, kept } = await WB.api('/api/loose/delete-branches', { repo: row.repo, branches: row.branches });
          WB.toast(`Deleted ${deleted} branch${deleted === 1 ? '' : 'es'}${kept ? `; kept ${kept} that changed since` : ''}.`);
          await checkAgain();
        },
      }],
    });
  }

  // The server clears only chats still old and quiet, so one picked up again since this list was drawn stays.
  function clearChats(row) {
    const lines = row.chats.map((chat) => `${WB.timeAgo(chat.at)} · ${chat.title}`);
    WB.dialog({
      title: `Clear ${row.what.split(' untouched')[0]}?`,
      body: `<p class="muted small">Gone from Workbench for good, with Claude Code's own logs of them. Chats of your open tickets stay.</p>
        <pre class="code loose-branch-list">${lines.map(WB.esc).join('\n')}</pre>`,
      actions: [{
        label: 'Clear',
        busyLabel: 'Clearing…',
        primary: true,
        run: async () => {
          const { cleared, kept } = await WB.api('/api/loose/clear-chats', { ids: row.chats.map((chat) => chat.id) });
          WB.toast(`Cleared ${plural(cleared, 'chat')}${kept ? `; kept ${kept} picked up since` : ''}.`);
          WB.emit('chats-changed');
          await checkAgain();
        },
      }],
    });
  }

  const rowKey = (row) => `${row.kind} ${row.folder || row.repo || row.webUrl || row.what}`;

  function Where({ row }) {
    const parts = [
      shortProject(row.project),
      row.branch && html`<span class="branch">${row.branch}</span>`,
      row.author && `by ${row.author}`,
      row.ticket && `#${row.ticket.iid} ${row.ticket.title}`,
      row.at && html`<${Ago} at=${row.at} />`,
    ].filter(Boolean);
    return html`<div class="loose-where">${parts.map((part, index) => html`${index ? ' · ' : ''}${part}`)}</div>`;
  }

  function Actions({ row }) {
    const { ticket } = row;
    const button = (label, run, title) => html`<button class="button small" title=${title} onClick=${run}>${label}</button>`;
    return html`<div class="loose-actions">
      ${ticket && button('Open ticket', () => WB.openTicket(ticket.projectId, ticket.iid))}
      ${row.removable && button('Remove worktree', () => removeWorktree(row.folder))}
      ${row.kind === 'branches' && button('Delete them', () => deleteBranches(row))}
      ${row.kind === 'chats' && button('Clear them', () => clearChats(row))}
      ${row.kind === 'uncommitted' && html`<${ActButton} class="button small" task=${() => openFolder(row.folder, 'vscode')}>VS Code<//>`}
      ${row.folder && html`<${ActButton} class="button small" title=${row.folder} task=${() => openFolder(row.folder, 'finder')}>Show folder<//>`}
      ${row.webUrl && html`<a class="button small" href=${row.webUrl} target="_blank" rel="noopener">${row.kind === 'review' ? 'Open on GitLab' : 'GitLab'}</a>`}
    </div>`;
  }

  function Row({ row }) {
    return html`<div class=${`loose-row kind-${row.kind}`}>
      <span class="loose-mark" aria-hidden="true">${MARKS[row.kind]}</span>
      <div class="loose-text">
        <div class="loose-what">${row.what}${row.draft ? html` <span class="badge draft">Draft</span>` : null}${
          row.hint ? html` <span class="badge working">${row.hint}</span>` : null}</div>
        <${Where} row=${row} />
      </div>
      <${Actions} row=${row} />
    </div>`;
  }

  function Card({ title, rows, calm }) {
    return html`<section class="loose-card"><h2>${title}<span class="loose-sub">${rows.length || ''}</span></h2>
      ${rows.length ? rows.map((row) => html`<${Row} key=${rowKey(row)} row=${row} />`) : html`<p class="loose-calm">${calm}</p>`}</section>`;
  }

  function Cleanup({ data }) {
    const [open, setOpen] = useState(cleanupOpen);
    const toggle = (event) => {
      cleanupOpen = event.currentTarget.open;
      setOpen(cleanupOpen);
    };
    return html`<details class="loose-card loose-cleanup" open=${open} onToggle=${toggle}>
      <summary>Clean up <span class="loose-sub">worktrees of finished tickets, and branches merged, deleted on GitLab,
        or untouched for ${data.staleDays} days, and chats untouched for ${data.staleChatDays}</span></summary>
      ${data.cleanup.map((row) => html`<${Row} key=${rowKey(row)} row=${row} />`)}</details>`;
  }

  function Body({ data }) {
    return html`<div id="loose-body">
      ${data.gitlabError ? html`<p class="loose-note">Couldn't ask GitLab, so some MRs and closed tickets may be missing: ${data.gitlabError}</p>` : null}
      <${Card} title="Your unfinished work" rows=${data.mine} calm="Everything is committed and pushed, and no MR of yours is a draft." />
      <${Card} title="Waiting for your review" rows=${data.review} calm="Nobody is waiting on your review." />
      ${data.cleanup.length ? html`<${Cleanup} data=${data} />` : null}
    </div>`;
  }

  function LooseView() {
    const { data } = useResource(loose);
    const check = useAction(checkAgain);
    return html`<div class="loose">
      <div class="loose-head"><span class="loose-sub" id="loose-sub">${data ? `across ${plural(data.clones, 'clone')}` : ''}</span>
        <button class="button small" id="loose-refresh" title="Look at every clone and GitLab again" aria-busy=${check.busy ? 'true' : null}
          disabled=${check.busy} onClick=${() => check.run()}>${check.busy ? html`<span class="spinner"></span>Checking…` : 'Check again'}</button></div>
      <${Loaded} resource=${loose} skeleton="cards" failed="Couldn't look through your clones">${(found) => html`<${Body} data=${found} />`}<//>
    </div>`;
  }

  WB.registerView('loose', { component: LooseView });

  // The sidebar badge: watched from the start, so it's asked again every few minutes, the view open or not.
  WB.on('ready', () => {
    loose.watch(({ data }) => {
      if (!data) return;
      const { count } = data;
      WB.rail.count('loose', count, 'quiet', `${count} loose end${count === 1 ? '' : 's'}: unfinished work and reviews waiting for you`);
    });
  });
})();

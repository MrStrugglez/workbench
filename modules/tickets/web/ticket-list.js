// The ticket list: your tickets by project, each project with the branch its clone is on (switchable right there), each
// ticket a card with its MR, your review, whether a Claude chat on it is working or waiting for you, and where its
// branch is checked out. Also the badges other parts of the module draw (WB.tickets.MrBadge…).

(() => {
  const { html, useState, useResource, useAction, Loaded, Icon, Ago } = WB.ui;
  const T = WB.tickets;

  function MrBadge({ mr }) {
    if (!mr) return html`<span class="badge none">No MR</span>`;
    const look = T.mrLook(mr);
    return html`<span class=${`badge ${look.className}`} title=${look.title}>${look.text}</span>`;
  }

  function ChatBadge({ ticketKey }) {
    const look = T.chatLook(ticketKey);
    if (look === 'needs') return html`<span class="badge needs-you">Needs you</span>`;
    if (look === 'working') return html`<span class="badge working"><span class="spinner"></span>Working</span>`;
    return null;
  }

  // Your own review of the MR, from WB.state.reviewStates (filled by whatever works them out; empty without it): done
  // (every file reviewed, with what's left before colleagues can look), or done and pushed and out of draft.
  function ReviewBadge({ review }) {
    if (!review) return null;
    if (review.state === 'awaiting') return html`<span class="badge awaiting" title=${T.AWAITING}>✓ Awaiting review</span>`;
    return html`<span class="badge approved" title=${T.reviewedTitle(review)}>✓ Reviewed · ${review.left[0]}</span>`;
  }

  function PlaceIcon({ ticket, clones }) {
    const [icon, title] = T.PLACES[T.placeOf(ticket, clones)] || [];
    return icon ? html`<span class="ticket-place" title=${title}><${Icon} name=${icon} /></span>` : null;
  }

  Object.assign(T, { MrBadge, ChatBadge, ReviewBadge, PlaceIcon });

  function TicketList() {
    const state = useResource(T.list);
    const clones = useResource(T.projects).data || [];
    if (state.data === undefined && state.status === 'failed') return html`<p class="empty">No tickets.</p>`;
    return html`<${Loaded} resource=${T.list} skeleton="cards" empty=${(tickets) => !tickets.length && 'No open tickets assigned to you.'}>
      ${(tickets) => html`<${Groups} tickets=${tickets} clones=${clones} />`}<//>`;
  }
  T.TicketList = TicketList;

  function Groups({ tickets, clones }) {
    const needle = T.filter.value.trim().toLowerCase();
    const visible = tickets.filter((t) => !needle || `#${t.iid} ${t.title} ${t.project}`.toLowerCase().includes(needle));
    if (!visible.length) return html`<p class="empty">No tickets match.</p>`;
    const byProject = new Map();
    for (const ticket of visible) {
      if (!byProject.has(ticket.project)) byProject.set(ticket.project, []);
      byProject.get(ticket.project).push(ticket);
    }
    return [...byProject].flatMap(([project, list]) => [
      html`<${ProjectHead} key=${`project ${project}`} project=${project} clone=${clones.find((p) => p.project === project)} />`,
      ...list.map((ticket) => html`<${TicketCard} key=${WB.ticketKey(ticket)} ticket=${ticket} clones=${clones} />`),
    ]);
  }

  function ProjectHead({ project, clone }) {
    return html`<div class="ticket-project">
      <div class="project-name" title=${project}>${project.split('/').pop()}</div>
      ${clone ? html`<${BranchSelect} project=${project} clone=${clone} />` : null}
    </div>`;
  }

  // The branch the project's clone is on, switchable right here (same checks as Start work: no uncommitted changes, and
  // Claude not working in that clone). A branch in a ticket's worktree is moved here (lent) instead, after asking.
  function BranchSelect({ project, clone }) {
    const [picked, setPicked] = useState(null);
    const checkout = useAction((branch, quiet) => switchTo(project, branch, quiet));
    const branches = clone.current && !clone.branches.includes(clone.current) ? [clone.current, ...clone.branches] : clone.branches;
    const inWorktree = new Set(clone.worktrees.map((w) => w.branch));

    async function change(event) {
      const branch = event.target.value;
      setPicked(branch);
      if (!inWorktree.has(branch)) {
        await checkout.run(branch, false);
        setPicked(null);
        return;
      }
      T.dialog({
        title: 'Move the branch into your clone?',
        body: '<div data-part></div><p class="muted small">The worktree\'s chats wait until you press Hand back to Claude on the ticket. Both need their work committed first.</p>',
        actions: [{ label: 'Move it here', primary: true, run: () => switchTo(project, branch, true) }],
      }, MoveQuestion, { branch, repo: clone.repo }, () => setPicked(null));
    }

    return html`<label class="branch-picker" title=${`${clone.repo}: the branch checked out. Pick another to switch.`}>
      <span class="branch-icon"><${Icon} name="branch" /></span>
      <select class="branch-select" data-project=${project} value=${picked ?? clone.current ?? '(detached HEAD)'}
          disabled=${checkout.busy} onChange=${change}>
        ${clone.current ? null : html`<option>(detached HEAD)</option>`}
        ${branches.map((b) => html`<option key=${b} value=${b}>${b}${inWorktree.has(b) ? ' · in a worktree' : ''}</option>`)}
      </select>
    </label>`;
  }

  const MoveQuestion = ({ branch, repo }) => html`<p><span class="branch">${branch}</span> is in a ticket's worktree. Move it into <code>${repo.split('/').pop()}</code> to build and run it there?</p>`;

  // Switches (or lends) the clone's branch. From the select itself a failure opens a dialog saying why; asked from a
  // dialog (`inDialog`), it shows in that one.
  async function switchTo(project, branch, inDialog) {
    try {
      const result = await WB.api('/api/checkout', { project, branch });
      WB.toast(result.lent ? `Moved <code>${WB.esc(branch)}</code> into ${WB.esc(project.split('/').pop())}. Hand it back from its ticket when you're done.`
        : `Switched ${WB.esc(project.split('/').pop())} to <code>${WB.esc(branch)}</code>.`);
    } catch (error) {
      if (inDialog) throw error;
      WB.dialog({
        title: "Couldn't switch branch",
        body: `<p>${WB.esc(error.message)}</p>${error.details?.length ? `<ul class="ticket-commits">${error.details.map((d) => `<li><code>${WB.esc(d)}</code></li>`).join('')}</ul>` : ''}`,
        actions: [],
      });
    } finally {
      await WB.reloadProjects();
      if (WB.state.workspace) await WB.reloadWorkspace();
    }
  }

  // Every card has the same shape and height; its state shows as a coloured edge. With your colleagues for review is
  // the last step Workbench takes a ticket to, so that card is tinted green and carries a check instead of a badge.
  function TicketCard({ ticket, clones }) {
    const key = WB.ticketKey(ticket);
    const mr = ticket.mergeRequests.find((m) => m.state === 'opened') || ticket.mergeRequests[0];
    const review = mr?.state === 'opened' ? T.reviews.value[key] : null;
    const blocked = T.mrBlock(mr)?.blocked;
    const state = mr?.state === 'merged' ? 'merged' : blocked ? 'blocked' : review?.state || '';
    const done = state === 'awaiting';
    const on = T.selectedKey.value === key;
    return html`<a href=${`#t/${ticket.projectId}/${ticket.iid}`} class=${`ticket-card${state ? ` st-${state}` : ''}${on ? ' on' : ''}`}
        title=${`#${ticket.iid} ${ticket.title}`}>
      <div class="ticket-title">
        <span class="ticket-name-line"><span class="muted">#${ticket.iid}</span> ${ticket.title}</span>
        <${PlaceIcon} ticket=${ticket} clones=${clones} />
        ${done ? html`<span class="ticket-done" title=${T.AWAITING}><${Icon} name="check" /></span>` : null}
      </div>
      <div class="ticket-meta">
        <${MrBadge} mr=${mr} />
        ${done ? html`<span class="ticket-done-text">With reviewers</span>` : html`<${ReviewBadge} review=${review} />`}
        <${ChatBadge} ticketKey=${key} />
        <span class="ticket-when muted"><${Ago} at=${ticket.updatedAt} /></span>
      </div>
    </a>`;
  }
})();

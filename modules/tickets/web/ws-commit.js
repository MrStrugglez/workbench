// Committing and the merge request, from the ticket page. Committing is plain git: everything uncommitted goes into one
// commit with your message. Claude only drafts (the commit message, the MR's description), with one small request.

(() => {
  const { html, useState, useEffect, useRef, useAction } = WB.ui;
  const T = WB.tickets;

  // Submits the dialog the field is in on ⌘Enter.
  const submitOnCommandEnter = (dialog) => (event) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    dialog.element.querySelector('.dialog-actions .button.primary').click();
  };

  // The branches GitLab has (and only this Mac has): what the clone knows straight away, then again after a fetch.
  // A failure says so in the dialog, keeping what was shown.
  T.useBranches = (ticket, dialog) => {
    const [branches, setBranches] = useState(null);
    useEffect(() => {
      let live = true;
      const ask = (fetch) => WB.api(`/api/branches?${WB.ticketQuery(ticket)}${fetch ? '&fetch=1' : ''}`).then((found) => { if (live) setBranches(found); });
      ask(false).then(() => ask(true)).catch((error) => {
        if (live) dialog.showError({ message: `Couldn't list the branches: ${error.message}`, details: error.details });
      });
      return () => { live = false; };
    }, []);
    return branches;
  };

  function openCommitDialog(ticket, ws, push) {
    T.dialog({
      title: push ? 'Commit and push' : 'Commit',
      wide: true,
      body: '<div data-part></div>',
      actions: [{
        label: push ? 'Commit and push' : 'Commit',
        busyLabel: push ? 'Pushing…' : 'Committing…',
        primary: true,
        run: async (handle) => {
          const { message } = T.fields(handle.element);
          const result = await WB.api('/api/commit', WB.ticketBody(ticket, { message, push }));
          WB.toast(`Committed <code>${WB.esc(result.hash)}</code> ${WB.esc(result.subject)}${push ? ' and pushed.' : '.'}`);
          await Promise.all([push ? WB.reloadTickets() : null, T.reloadAfter(ticket)]);
        },
      }],
    }, CommitForm, { ticket, ws, push });
  }

  function CommitForm({ ticket, ws, push, dialog }) {
    const files = ws.uncommitted;
    const message = useRef(null);
    useEffect(() => message.current.focus(), []);
    const draft = useAction(async () => {
      dialog.showError(null);
      try {
        message.current.value = (await WB.api('/api/commit/draft', WB.ticketBody(ticket))).message;
      } catch (error) {
        dialog.showError(error);
      }
      message.current.focus();
    });
    return html`<div class="start-form commit-form">
        <div class="form-label mr-description-label">
          <label for="commit-message">Message</label>
          <button type="button" class="link-button small" data-draft title="Claude writes a message from the diff (one small request)"
            disabled=${draft.busy} onClick=${() => draft.run()}>${draft.busy ? 'Drafting…' : 'Draft'}</button>
        </div>
        <textarea ref=${message} id="commit-message" class="form-control mr-description commit-message" name="message" rows="4"
          placeholder="What this commit does, e.g. Add the forgot password screen" onKeyDown=${submitOnCommandEnter(dialog)}></textarea>
        <span class="form-label mr-commits-label">Files</span>
        <div class="mr-commits">
          <ul class="mr-commit-list">${files.slice(0, 200).map((f) => html`<li key=${f}><code>${f}</code></li>`)}</ul>
          ${files.length > 200 ? html`<div class="muted small">and more</div>` : null}
        </div>
      </div>
      <p class="muted small mr-footnote">${files.length} file${files.length === 1 ? '' : 's'}, new ones included, go into one commit on <span class="branch">${ws.branch}</span>${push ? ', then it\'s pushed to origin' : ''}. ⌘Enter commits.</p>`;
  }

  function openMergeRequestDialog(ticket, ws) {
    T.dialog({
      title: `Create MR for #${ticket.iid}`,
      wide: true,
      body: '<div data-part></div>',
      actions: [{
        label: 'Push and create MR',
        busyLabel: 'Creating…',
        primary: true,
        run: async (handle) => {
          const created = await WB.api('/api/mr/create', WB.ticketBody(ticket, T.fields(handle.element)));
          WB.toast(`Created <a href="${WB.esc(created.webUrl)}" target="_blank" rel="noopener">!${created.iid}</a>.`
            + (created.descriptionSaved ? '' : ' GitLab did not save the whole description: check it.'), created.descriptionSaved ? 'info' : 'error');
          await Promise.all([WB.reloadTickets(), T.reloadAfter(ticket)]);
        },
      }],
    }, MergeRequestForm, { ticket, ws });
  }

  // A different target changes which commits go in. The list follows it straight away from git; the description is
  // only redrafted when you press Redraft, so changing your mind about the target costs no Claude request. Only the
  // latest ask of each kind is drawn.
  function MergeRequestForm({ ticket, ws, dialog }) {
    const [target, setTarget] = useState(ws.target);
    const [commits, setCommits] = useState(null);
    const [drafting, setDrafting] = useState(false);
    const [drafted, setDrafted] = useState('');
    const [redraftHint, setRedraftHint] = useState(false);
    const [placeholder, setPlaceholder] = useState('Claude is drafting the description from the branch…');
    const description = useRef(null);
    const asked = useRef({ draft: 0, commits: 0, target: ws.target });
    const branches = T.useBranches(ticket, dialog);
    asked.current.target = target;

    async function draft() {
      const call = ++asked.current.draft;
      const listed = asked.current.commits;
      setDrafting(true);
      description.current.value = '';
      setPlaceholder('Claude is drafting the description from the branch…');
      try {
        const result = await WB.api('/api/mr/draft', WB.ticketBody(ticket, { target: asked.current.target }));
        if (call !== asked.current.draft) return;
        description.current.value = result.description;
        setDrafted(result.description);
        setRedraftHint(false);
        if (listed === asked.current.commits) setCommits(result.commits);
      } catch (error) {
        if (call !== asked.current.draft) return;
        dialog.showError(error);
        setPlaceholder('Write the description.');
      }
      setDrafting(false);
      setTimeout(() => description.current?.focus());
    }
    useEffect(() => { draft(); }, []);

    async function changeTarget(event) {
      const picked = event.target.value;
      setTarget(picked);
      const call = ++asked.current.commits;
      try {
        const result = await WB.api('/api/mr/draft', WB.ticketBody(ticket, { target: picked, draft: false }));
        if (call !== asked.current.commits) return;
        setCommits(result.commits);
        if (description.current.value === drafted && drafted) setRedraftHint(true);
      } catch (error) {
        if (call === asked.current.commits) dialog.showError(error);
      }
    }

    const names = (branches?.remote || []).filter((b) => b !== ws.branch);
    if (!names.includes(target)) names.unshift(target);
    const uncommitted = ws.uncommitted.length;
    return html`
      ${uncommitted ? html`<div class="note warn mr-note">${uncommitted} uncommitted file${uncommitted === 1 ? '' : 's'} won't be in the MR.
        <button type="button" class="button small" data-commit onClick=${() => { dialog.close(); openCommitDialog(ticket, ws, false); }}>Commit them</button></div>` : null}
      <div class="start-form mr-form">
        <label class="form-label" for="mr-title">Title</label>
        <input id="mr-title" class="form-control" name="title" defaultValue=${ticket.title} />
        <span class="form-label">Branches</span>
        <div class="form-control-row mr-branches">
          <code class="branch" title="The ticket's branch">${ws.branch}</code>
          <span class="muted">→</span>
          <select id="mr-target" class="form-control" name="target" title="The branch it merges into" value=${target} onChange=${changeTarget}>
            ${names.map((b) => html`<option key=${b} value=${b}>${b}${b === ws.target ? ' (target)' : ''}</option>`)}
          </select>
        </div>
        <div class="form-label mr-description-label">
          <label for="mr-description">Description</label>
          <button type="button" class="link-button small" data-redraft disabled=${drafting} onClick=${draft}>Redraft</button>
          <span class="muted small" data-redraft-hint hidden=${!redraftHint}>New target: redraft?</span>
        </div>
        <textarea ref=${description} id="mr-description" class="form-control mr-description" name="description" rows="12"
          placeholder=${placeholder} disabled=${drafting}></textarea>
        <span class="form-label mr-commits-label">Commits</span>
        <div class="mr-commits muted small" data-commits>${commits === null ? 'Reading the branch…' : commits.length
          ? html`<ul class="mr-commit-list">${commits.map((c) => html`<li key=${c.hash}><code>${c.hash}</code> ${c.subject}</li>`)}</ul>`
          : html`<span class="error-text">The branch has no commits yet: commit first.</span>`}</div>
      </div>
      <p class="muted small mr-footnote">Pushes <span class="branch">${ws.branch}</span> to origin, then opens the MR, assigned to you. Nothing happens until you press the button.</p>`;
  }

  Object.assign(T.actions, {
    commit: (ticket, ws) => openCommitDialog(ticket, ws, false),
    'commit-push': (ticket, ws) => openCommitDialog(ticket, ws, true),
    mr: openMergeRequestDialog,
  });
})();

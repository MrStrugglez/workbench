// Writing tickets on GitLab from Workbench: a new ticket Claude drafts from a few words, closing one with a note, and
// testing steps for testers in its description. Claude only drafts; nothing reaches GitLab until you press the button.
//   WB.newTicket(project, columns, done, { title, mine })   WB.closeTicket(ticket, done, undo)   WB.testingSteps(ticket)

(() => {
  const { html, signal } = WB.ui;

  // New ticket

  WB.fill('palette.actions', {
    id: 'new-ticket', order: 30,
    items: () => [...new Set((WB.state.tickets || []).map((t) => t.project))].map((project) => ({
      id: `new-ticket:${project}`, label: `New ticket in ${project.split('/').pop()}`, hint: project, icon: 'plus',
      run: () => WB.newTicket(project, [], () => WB.reloadTickets()),
    })),
  });

  // The labels picked, and the project's to pick from: drawn by Labels, set by Draft too.
  function Labels({ picked, names }) {
    const left = (Array.isArray(names.value) ? names.value : []).filter((name) => !picked.value.has(name));
    const pick = (name) => { picked.value = new Set([...picked.value, name]); };
    const unpick = (name) => { picked.value = new Set([...picked.value].filter((each) => each !== name)); };
    return html`${[...picked.value].map((name) => html`<span key=${name} class="chip small nt-label">${name}<button type="button"
        class="link-button" title="Remove" onClick=${() => unpick(name)}>×</button></span>`)}
      ${left.length ? html`<span key=${left.join('|')}><select class="form-control nt-add" data-pick value="" onChange=${(event) => event.target.value && pick(event.target.value)}>
        <option value="">Add a label…</option>${left.map((name) => html`<option key=${name}>${name}</option>`)}</select></span>` : null}
      ${names.value === null ? html`<span class="muted small">Loading…</span>` : null}
      ${names.value?.length === 0 ? html`<span class="muted small">The project has no labels.</span>` : null}
      ${names.value instanceof Error ? html`<span class="error-text small">${names.value.message}</span>` : null}`;
  }

  WB.newTicket = (project, columns, done, { title = '', mine = false } = {}) => {
    const picked = signal(new Set());
    const names = signal(null);  // null while asking, then the names, or the Error
    const dialog = WB.tickets.dialog({
      title: `New ticket in ${project.split('/').pop()}`,
      wide: true,
      body: `
        <div class="start-form nt-form">
          <div class="form-label mr-description-label">
            <label for="nt-ask">What's it about?</label>
            <button type="button" class="link-button small" data-draft title="Claude writes the title, description and labels from this (one small request)">${WB.icon('sparkle')} Draft</button>
          </div>
          <textarea id="nt-ask" class="form-control nt-ask" rows="3" placeholder="A few words or a pasted message, e.g. Export to CSV breaks when a name has a comma"></textarea>
          <label class="form-label" for="nt-title">Title</label>
          <input id="nt-title" class="form-control" name="title">
          <label class="form-label mr-description-label" for="nt-description">Description</label>
          <textarea id="nt-description" class="form-control mr-description" name="description" rows="10"></textarea>
          <span class="form-label">Labels</span>
          <div class="nt-labels" data-labels data-part></div>
          <label class="form-label" for="nt-column">Column</label>
          <div class="form-control-row">
            <select id="nt-column" class="form-control" name="column">
              <option value="open">Open</option>
              ${columns.map((c) => `<option value="${WB.esc(c.name)}">${WB.esc(c.name)}</option>`).join('')}
            </select>
            <label class="small check-label nt-assign"><input type="checkbox" data-assign> Assign to me</label>
          </div>
        </div>
        <p class="muted small mr-footnote">Nothing is created until you press Create ticket.</p>`,
      actions: [{
        label: 'Create ticket',
        busyLabel: 'Creating…',
        primary: true,
        run: async (handle) => {
          const form = handle.element;
          const created = await WB.api('/api/boards/create-ticket', {
            project,
            title: form.querySelector('[name="title"]').value,
            description: form.querySelector('[name="description"]').value,
            column: form.querySelector('[name="column"]').value,
            labels: [...picked.value],
            assignMe: form.querySelector('[data-assign]').checked,
          });
          WB.toast(`Created <a href="${WB.esc(created.webUrl)}" target="_blank" rel="noopener">#${created.iid}</a>.`
            + (created.mine ? ` <a href="#t/${created.projectId}/${created.iid}">Open it</a>` : ''));
          if (created.mine) await WB.reloadTickets();
          done?.(created);
        },
      }],
    }, Labels, { picked, names });

    const element = dialog.element;
    element.querySelector('[name="title"]').value = title;
    element.querySelector('[data-assign]').checked = mine;
    WB.api(`/api/boards/labels?project=${encodeURIComponent(project)}`).then((found) => { names.value = found; }, (error) => { names.value = error; });

    const ask = element.querySelector('#nt-ask');
    const draftButton = element.querySelector('[data-draft]');
    draftButton.addEventListener('click', async () => {
      const title = element.querySelector('[name="title"]');
      const description = element.querySelector('[name="description"]');
      draftButton.disabled = title.disabled = description.disabled = true;
      dialog.busy(true);
      description.value = '';
      description.placeholder = 'Claude is drafting the ticket…';
      dialog.showError(null);
      try {
        const draft = await WB.api('/api/boards/draft-ticket', { project, text: ask.value });
        title.value = draft.title;
        description.value = draft.description;
        picked.value = new Set([...picked.value, ...draft.labels]);
      } catch (error) {
        dialog.showError(error);
      }
      description.placeholder = '';
      dialog.busy(false);
      draftButton.disabled = title.disabled = description.disabled = false;
      title.focus();
    });
    ask.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        draftButton.click();
      }
    });
    ask.focus();
  };

  // Closing

  WB.closeTicket = (ticket, done, undo) => {
    WB.dialog({
      title: `Close #${ticket.iid}?`,
      body: `<p>${WB.esc(ticket.title)}</p>
        <textarea class="form-control close-note" name="note" rows="3" placeholder="A closing note for the ticket, e.g. Fixed in !123 (optional)"></textarea>
        <p class="muted small">Closes the ticket on GitLab, with the note as a comment if you wrote one. You can reopen it on GitLab.</p>`,
      actions: [{
        label: 'Close ticket',
        busyLabel: 'Closing…',
        primary: true,
        run: async (handle) => {
          const note = handle.element.querySelector('[name="note"]').value;
          await WB.api('/api/tickets/close', { projectId: ticket.projectId, iid: ticket.iid, note });
          WB.toast(`Closed <a href="${WB.esc(ticket.webUrl)}" target="_blank" rel="noopener">#${ticket.iid}</a>.`, 'info', { undo });
          await done?.();
        },
      }],
    });
  };

  // The Board's New ticket and close (its slot; a no-op when the Board is off).
  WB.fill('board.writes', { id: 'ticket-writes', order: 10, newTicket: WB.newTicket, closeTicket: WB.closeTicket });

  // Testing steps: shows the ticket's current checklist to edit or write. Claude drafts only when you press Draft.

  WB.testingSteps = (ticket) => {
    const dialog = WB.dialog({
      title: `Testing steps for #${ticket.iid}`,
      wide: true,
      body: `
        <div class="form-label ts-head">
          <span data-source class="muted small"></span>
          <button type="button" class="link-button small" data-redraft disabled title="Claude writes the steps from the ticket and its changes (one small request)">${WB.icon('sparkle')} <span data-redraft-label>Draft</span></button>
        </div>
        <textarea class="form-control mr-description ts-steps" name="steps" rows="16" disabled placeholder="Reading the ticket…"></textarea>
        <p class="muted small mr-footnote">Saved as the Testing section of the ticket's description, for testers to tick off on GitLab.
          Saving again replaces it, ticks included.</p>`,
      actions: [{
        label: 'Save to ticket',
        busyLabel: 'Saving…',
        primary: true,
        run: async (handle) => {
          await WB.api('/api/testing/save', WB.ticketBody(ticket, { steps: handle.element.querySelector('[name="steps"]').value }));
          WB.toast(`Saved the testing steps to <a href="${WB.esc(ticket.webUrl)}" target="_blank" rel="noopener">#${ticket.iid}</a>.`);
          await WB.reloadTickets();
          if (WB.state.selectedKey === WB.ticketKey(ticket)) WB.showWorkspaceTab();
        },
      }],
    });

    const element = dialog.element;
    const steps = element.querySelector('[name="steps"]');
    const source = element.querySelector('[data-source]');
    const redraftButton = element.querySelector('[data-redraft]');
    const redraftLabel = element.querySelector('[data-redraft-label]');
    let lastFilled = '';
    let confirming = null;
    const fill = (text, label) => {
      steps.value = lastFilled = text;
      redraftLabel.textContent = text ? 'Redraft' : 'Draft';
      source.textContent = label;
    };
    const draft = async () => {
      redraftButton.disabled = steps.disabled = true;
      dialog.busy(true);
      steps.value = '';
      steps.placeholder = 'Claude is writing the steps from the ticket and its changes…';
      dialog.showError(null);
      try {
        const result = await WB.api('/api/testing/draft', WB.ticketBody(ticket));
        fill(result.steps, result.fromChanges ? 'Drafted from the ticket and its changes' : 'Drafted from the ticket alone: it has no changes yet');
      } catch (error) {
        dialog.showError(error);
        steps.value = lastFilled;
      }
      steps.placeholder = 'Write the steps, or press Draft for Claude to write them.';
      dialog.busy(false);
      redraftButton.disabled = steps.disabled = false;
      steps.focus();
    };
    // Redrafting over text you've changed asks once more first: the button reads "Replace your edits?" for a few seconds.
    const askToReplace = () => {
      redraftLabel.textContent = 'Replace your edits?';
      confirming = setTimeout(() => {
        confirming = null;
        redraftLabel.textContent = lastFilled ? 'Redraft' : 'Draft';
      }, 4000);
    };
    redraftButton.addEventListener('click', () => {
      const edited = steps.value.trim() && steps.value !== lastFilled;
      if (edited && !confirming) return askToReplace();
      clearTimeout(confirming);
      confirming = null;
      draft();
    });
    const saveButton = dialog.buttons[dialog.buttons.length - 1];
    saveButton.disabled = true;
    WB.api(`/api/testing?${WB.ticketQuery(ticket)}`).then((current) => {
      fill(current.steps || '', current.steps ? 'On the ticket now' : 'The ticket has no testing steps yet');
    }).catch((error) => {
      dialog.showError(error);
    }).finally(() => {
      steps.placeholder = 'Write the steps, or press Draft for Claude to write them.';
      redraftButton.disabled = steps.disabled = saveButton.disabled = false;
    });
  };
})();

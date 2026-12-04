// Branch health: a chip on the ticket header (slot ticket.header) when the branch is behind its target ("3 behind
// develop · conflicts in 2 files"), nothing when it isn't, and the dialog it opens: the details, a fetch to check
// again, and "Bring in <target>", which only puts a request in the chat's box for you to send.

(() => {
  const known = new Map();  // ticket key -> the branch's health, as last asked
  let chip = null;  // where the header shows the chip: { key, ticket, element }
  let dialog = null;  // the open dialog: { key, ticket, handle }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const dialogOpen = (key) => dialog?.key === key && dialog.handle.element.isConnected;

  WB.fill('ticket.header', {
    id: 'branch-health', order: 20,
    render(element, ticket, ws) {
      if (!ws.repo) return;
      chip = { key: ws.key, ticket, element };
      renderChip(ws.key);
      load(ticket, ws.key).catch(() => {});
    },
  });

  async function load(ticket, key, fetch = false) {
    const { health } = fetch
      ? await WB.api('/api/branch-health/fetch', WB.ticketBody(ticket))
      : await WB.api(`/api/branch-health?${WB.ticketQuery(ticket)}`);
    known.set(key, health);
    if (chip?.key === key) renderChip(key);
    if (dialogOpen(key)) renderDialog();
  }

  function renderChip(key) {
    const slot = chip.element;
    if (!slot.isConnected) return;
    const health = known.get(key);
    if (!health?.behind) {
      slot.innerHTML = '';
      return;
    }
    const conflicts = health.conflicts?.length;
    slot.innerHTML = `<button type="button" class="chip chip-button ${conflicts ? 'bad' : 'warn'}" title="How the branch stands against ${WB.esc(health.target)}. Press for more.">
      ${WB.icon('branch')}${health.behind} behind ${WB.esc(health.target)}${conflicts ? ` · conflicts in ${plural(conflicts, 'file')}` : ''}</button>`;
    slot.firstElementChild.addEventListener('click', () => openDialog(key));
  }

  function openDialog(key) {
    const handle = WB.dialog({ title: 'Branch health', wide: true, bare: true, body: '<div class="branch-health" data-branch-body></div>' });
    dialog = { key, ticket: chip.ticket, handle };
    handle.element.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-do]');
      if (button?.dataset.do === 'fetch') fetchAgain(button);
      if (button?.dataset.do === 'bring-in') fillChat(bringInRequest(known.get(key)));
    });
    renderDialog();
  }

  function renderDialog() {
    const health = known.get(dialog.key);
    const fetchButton = `<button class="button small" data-do="fetch" title="git fetch the target and this branch from origin, then check again">${WB.icon('refresh')} Fetch and check again</button>`;
    const fetchError = health.fetchError ? `<p class="error-text small">Fetching didn't work: ${WB.esc(health.fetchError)}</p>` : '';
    const body = dialog.handle.element.querySelector('[data-branch-body]');
    if (!health.targetRef) {
      body.innerHTML = `<p class="muted small">Can't compare the branch with ${WB.esc(health.target || 'its target')} yet: one of them isn't here.</p>
        ${fetchError}<div class="set-actions">${fetchButton}</div>`;
      return;
    }
    const { conflicts, target } = health;
    const conflictText = !health.behind ? ''
      : !conflicts ? '<p class="muted small">Git couldn\'t tell whether merging it would conflict.</p>'
        : !conflicts.length ? `<p class="muted small">${WB.esc(target)} would merge in cleanly.</p>`
          : `<p><strong>Merging ${WB.esc(target)} in would conflict in ${plural(conflicts.length, 'file')}:</strong></p>
            <ul class="branch-health-files" data-file-root="${WB.esc(WB.state.workspace?.folder || WB.state.workspace?.repo || '')}">
              ${conflicts.map((f) => `<li><a class="file-link" href="#" data-file="${WB.esc(f)}"><code>${WB.esc(f)}</code></a></li>`).join('')}</ul>`;
    body.innerHTML = `<p><span class="branch">${WB.esc(health.head)}</span> is <strong>${plural(health.behind, 'commit')} behind</strong> and
        ${plural(health.ahead, 'commit')} ahead of <span class="branch">${WB.esc(health.targetRef)}</span>, as of the last fetch.</p>
      ${conflictText}${fetchError}
      <div class="set-actions">${fetchButton}
        ${health.behind ? `<button class="button small primary" data-do="bring-in" title="Puts a request in the chat's message box, for you to send">Bring in ${WB.esc(target)}</button>` : ''}
      </div>`;
  }

  async function fetchAgain(button) {
    button.disabled = true;
    button.textContent = 'Fetching…';
    dialog.handle.busy(true);
    try {
      await load(dialog.ticket, dialog.key, true);
    } catch (error) {
      dialog.handle.showError(error);
      button.disabled = false;
    }
    dialog.handle.busy(false);
  }

  function bringInRequest(health) {
    const conflicts = health.conflicts?.length
      ? ` It will conflict in ${health.conflicts.map((f) => `\`${f}\``).join(', ')}: resolve those keeping both sides' intent, and ask me if a conflict isn't clear.`
      : '';
    return `Please bring the latest ${health.target} into this branch: fetch origin and merge ${health.targetRef} into ${health.head}.${conflicts} `
      + 'Then run the tests, and commit the merge. Don\'t push.';
  }

  // The chat's message box gets the text (after anything already typed there); nothing is sent until you press Send.
  function fillChat(text) {
    dialog.handle.close();
    WB.togglePanel('chat', false);
    const input = WB.$('chat-input');
    input.value = input.value.trim() ? `${input.value.trimEnd()}\n\n${text}` : text;
    WB.fitHeight(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
})();

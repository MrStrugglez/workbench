// Start work on a ticket: its branch, where it starts from, whether it gets its own worktree or your clone, and a first
// message to Claude (empty only creates the branch; `prompt` fills it in, as handing the ticket over does).

(() => {
  const { html, useState, useEffect, useRef, useAction, Icon } = WB.ui;
  const T = WB.tickets;

  function openStartDialog(ticket, ws, { prompt = '' } = {}) {
    T.dialog({ title: `Start work on #${ticket.iid}`, wide: true, bare: true, body: '<div data-part></div>' }, StartForm, { ticket, ws, prompt });
  }

  // The branches to start from: GitLab's (newest first, its default picked), then ones only on this Mac, keeping
  // whatever you picked when the list comes again after a fetch.
  function BaseSelect({ ticket, ws, dialog }) {
    const branches = T.useBranches(ticket, dialog);
    const [picked, setPicked] = useState(null);
    const { remote = [], local = [], default: fallback = ws.target } = branches || {};
    const values = [...remote.map((b) => `origin/${b}`), ...local];
    let value = picked || `origin/${fallback}`;
    if (branches && !values.includes(value) && remote.length) value = `origin/${remote[0]}`;
    const option = (branch, label) => html`<option key=${branch} value=${branch}>${label}${label === fallback && branch.startsWith('origin/') ? ' (default)' : ''}</option>`;
    return html`<select id="start-base" class="form-control" name="base" data-base value=${value} onChange=${(event) => setPicked(event.target.value)}>
      ${branches ? html`<optgroup label="On GitLab">${remote.map((b) => option(`origin/${b}`, b))}</optgroup>
        ${local.length ? html`<optgroup label="Only on this Mac">${local.map((b) => option(b, b))}</optgroup>` : null}`
        : option(`origin/${ws.target}`, ws.target)}
    </select>`;
  }

  function StartForm({ ticket, ws, prompt, dialog }) {
    const [repo, setRepo] = useState(ws.repo || '');
    const [typed, setTyped] = useState(!!prompt);
    const [mode, setMode] = useState(WB.newChatMode());
    const message = useRef(null);
    const form = useRef(null);
    const pickButton = useRef(null);
    useEffect(() => (ws.repo ? message.current : pickButton.current).focus(), []);

    const start = useAction(async () => {
      dialog.showError(null);
      try {
        const fields = T.fields(form.current);
        const images = await WB.images.ready(message.current);
        const refs = WB.sendingRefs(message.current);
        const result = await WB.api('/api/start', WB.ticketBody(ticket, { ...fields, images, refs, mode: WB.newChatMode() }));
        dialog.close();
        const where = fields.where === 'clone' ? `Switched to <code>${WB.esc(fields.branch)}</code>` : `Made a worktree for <code>${WB.esc(fields.branch)}</code>`;
        WB.toast(`${where}${result.chatId ? '. Claude is on it.' : '.'}`);
        WB.reloadProjects();
        if (result.chatId) WB.emit('chat-started', { id: result.chatId, key: WB.ticketKey(ticket) });
        T.resetTab();
        await T.reloadAfter(ticket);
        if (!result.chatId) WB.$('chat-input')?.focus();
      } catch (error) {
        dialog.showError(error);
      }
    });

    const pick = useAction(async () => {
      dialog.showError(null);
      try {
        const folder = await WB.pickFolder(`Choose your clone of ${ticket.project}`);
        if (folder) setRepo(folder);
      } catch (error) {
        dialog.showError(error);
      }
      message.current.focus();
    });

    // Enter starts from the message and the branch name (Shift+Enter is a new line); ⌘Enter from anywhere.
    function onKeyDown(event) {
      if (event.key !== 'Enter' || event.isComposing || event.defaultPrevented) return;
      const fromMessage = event.target === message.current && !event.shiftKey;
      if (fromMessage || event.metaKey || event.ctrlKey || event.target.name === 'branch') {
        event.preventDefault();
        start.run();
      }
    }

    const modes = [...(WB.$('chat-mode')?.options || [])];
    return html`<div ref=${form} onKeyDown=${onKeyDown}>
      <div class="start-form">
        ${ws.repo ? null : html`<span class="form-label">Clone</span>
          <div class="folder-pick form-control-row">
            <code data-repo-label class=${repo ? null : 'muted'}>${repo || `No clone of ${ticket.project} found`}</code>
            <button type="button" class="button" data-pick-repo ref=${pickButton} disabled=${pick.busy} onClick=${() => pick.run()}>Choose folder…</button>
          </div>`}
        <input type="hidden" name="repo" value=${repo} />
        <label class="form-label" for="start-branch">New branch</label>
        <input id="start-branch" class="form-control mono" name="branch" defaultValue=${ws.branch} spellcheck="false" autocomplete="off" />
        <label class="form-label" for="start-base">Start from</label>
        <${BaseSelect} ticket=${ticket} ws=${ws} dialog=${dialog} />
        <label class="form-label" for="start-where">Work in</label>
        <select id="start-where" class="form-control" name="where">
          <option value="worktree">Its own worktree (your clone stays as it is)</option>
          <option value="clone">My clone (switches it to this branch)</option>
        </select>
        <label class="form-label" for="start-mode">Permissions</label>
        <select id="start-mode" class="form-control" name="mode" value=${mode} onChange=${(event) => setMode(event.target.value)}>
          ${modes.map((option) => html`<option key=${option.value} value=${option.value}>${option.textContent}</option>`)}
        </select>
      </div>
      <div class="start-ticket">
        <div class="start-ticket-title">#${ticket.iid} ${ticket.title}</div>
        <div class="muted small">Claude gets the ticket and works on this branch in its own worktree, so other tickets can go on
          at the same time; it gets your clone's local Claude settings and the files you list in Settings → Repos.</div>
      </div>
      <div id="start-shots" class="shot-strip" hidden></div>
      <form class="composer start-composer" onSubmit=${(event) => { event.preventDefault(); start.run(); }}>
        <button type="button" class="composer-button attach" data-images-pick title="Add an image (or paste or drop one in)"><${Icon} name="image" /></button>
        <textarea ref=${message} name="prompt" rows="1" defaultValue=${prompt} class="grow" placeholder="Message Claude, or send empty to only create the branch"
          data-mentions data-images data-images-strip="start-shots" onInput=${(event) => setTyped(!!event.target.value.trim())}></textarea>
        <button type="submit" class="composer-button send" disabled=${start.busy} aria-busy=${start.busy ? 'true' : null}
          title=${typed ? 'Create the branch and start Claude (Enter)' : 'Create the branch (Enter)'}>
          ${start.busy ? html`<span class="spinner"></span>` : html`<${Icon} name="arrow-up" />`}</button>
      </form>
      <div class="composer-hint muted small" data-hint>${typed ? 'Enter creates the branch and sends this to Claude' : 'Enter creates the branch'} · Shift+Enter for a new line</div>
    </div>`;
  }

  T.actions.start = openStartDialog;
})();

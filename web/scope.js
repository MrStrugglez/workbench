// Chat scopes (server/wb_scopes.py), on the page:
//   the chip in the chat header: what kind of chat it is and whether it changes things; clicking it shows the whole of
//   it, with everything the chat is told, part by part
//   WB.editTold: rewriting what every chat, or one scope's chats, are told, by hand or redrafted by Claude (also used
//   by Settings → Chats)

(() => {
  const catalogue = WB.resource('core scopes', { url: '/api/scopes', fresh: Infinity });

  const load = (fresh = false) => (fresh ? catalogue.reload() : catalogue.state.peek().data || catalogue.load());
  WB.loadScopes = async (fresh) => load(fresh);

  const kindOf = async (scope) => (await load()).scopes.find((s) => s.scope === scope);

  // The chip says nothing until the kinds are in; failing to get them only leaves it hidden.
  async function render() {
    const { scope, folder } = WB.chatWhere();
    const chip = WB.$('chat-scope');
    let kind;
    try {
      kind = await kindOf(scope);
    } catch (error) {
      WB.quiet(error, 'listing the kinds of chat');
    }
    if (WB.chatWhere().scope !== scope) return;
    chip.hidden = !kind;
    if (!kind) return;
    chip.textContent = `${kind.label} · ${kind.access}`;
    chip.title = `${kind.purpose}\nRuns in ${folder || '(no folder yet)'}\nClick to see everything this chat is told`;
  }

  // The chat's scope card

  const row = (label, html) => `<div class="scope-row"><span class="muted">${label}</span><div>${html}</div></div>`;

  function toldPart(part, index) {
    const editable = part.part !== 'facts' && part.part !== 'started';
    return `<div class="told-part">
      <div class="told-head"><strong>${WB.esc(part.label)}</strong>${part.edited ? '<span class="set-tag">Rewritten</span>' : ''}
        ${editable ? `<button type="button" class="button small" data-told="${index}">Rewrite…</button>` : ''}</div>
      ${part.text ? `<pre class="code told-text">${WB.esc(part.text)}</pre>` : '<p class="muted small">Nothing yet.</p>'}
    </div>`;
  }

  async function open() {
    const { scope, folder, chatId } = WB.chatWhere();
    let kind;
    try {
      kind = chatId ? await WB.api(`/api/chat/scope?chat=${encodeURIComponent(chatId)}`) : await kindOf(scope);
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      return;
    }
    const parts = kind.parts || [];
    const card = WB.dialog({ title: `${kind.label} chat`, wide: true, body: `<div class="scope-card">
      ${row('For', WB.esc(kind.purpose))}
      ${row('Runs in', `<code>${WB.esc(chatId ? kind.folder : folder || '(no folder yet)')}</code>`)}
      ${row('Changes', WB.esc(kind.accessNote))}
      ${kind.mode ? row('Permission mode', WB.esc(kind.mode)) : ''}
      ${row('Told', parts.length ? parts.map(toldPart).join('') : '<span class="muted">Set when you send the first message.</span>')}
    </div>` });
    card.element.addEventListener('click', (event) => {
      const button = event.target.closest('[data-told]');
      if (!button) return;
      const part = parts[Number(button.dataset.told)];
      WB.editTold(part, () => {
        card.close();
        open();
      });
    });
  }

  // Rewriting a part: { part, label, text, edited }. onSaved runs once it's saved.

  WB.editTold = ({ part, label, text, edited }, onSaved) => {
    const editor = WB.dialog({
      title: `What ${label.toLowerCase()} are told`,
      wide: true,
      body: `<div class="told-editor">
        <textarea class="told-input" spellcheck="false">${WB.esc(text)}</textarea>
        <input class="told-note" type="text" placeholder="What should be better? (optional, for Redraft)">
        <p class="muted small">New chats get this, and so do running chats the next time they start (after a Restart, say).
          Facts filled in for each chat, like its ticket, are added after it.</p>
      </div>`,
      actions: [
        ...(edited ? [{ label: 'Back to default', run: () => save(null) }] : []),
        { label: 'Redraft with Claude', busyLabel: 'Redrafting…', run: redraft },
        { label: 'Save', primary: true, run: () => save(input().value) },
      ],
    });
    const input = () => editor.element.querySelector('.told-input');

    async function redraft() {
      const note = editor.element.querySelector('.told-note').value;
      const draft = await WB.api('/api/scopes/redraft', { part, text: input().value, note });
      input().value = draft.text;
      return false;
    }

    async function save(value) {
      catalogue.set(await WB.api('/api/scopes/save', { part, text: value }));
      onSaved?.();
    }
  };

  WB.renderScopeChip = render;
  WB.on('ready', () => WB.$('chat-scope').addEventListener('click', open));
})();

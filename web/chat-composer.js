// The chat panel's message box: sending (Enter; Shift+Enter for a new line), Stop while Claude works, the hint under
// it, and the blocker over it when the place keeps its chat from taking messages for now, saying why and offering a
// way out (a ticket whose branch moved, say). What you've typed stays with its place (that ticket, that view), also after
// a reload.

(() => {
  const { html, Html, useEffect, useLayoutEffect, useMemo } = WB.ui;
  const panel = WB.chatPanel;
  const working = (state) => state === 'working' || state === 'starting';

  // Half-written messages: the place's key → its text.
  const DRAFTS_KEY = 'workbench.chat.drafts';
  const DRAFTS_KEPT = 60;
  const drafts = new Map(readDrafts());
  const shots = new Map(); // the place's key → the images in its half-written message (until a reload)
  let draftOf = null;

  function readDrafts() {
    try {
      return Object.entries(JSON.parse(localStorage.getItem(DRAFTS_KEY)) || {});
    } catch (error) {
      WB.quiet(error, 'reading half-written messages');
      return [];
    }
  }

  function keepDraft() {
    if (!draftOf) return;
    const text = WB.$('chat-input').value;
    if (text === (drafts.get(draftOf) || '')) return;
    keep(draftOf, text);
  }

  // Beside what another window wrote meanwhile at other places.
  function keep(key, text) {
    const all = new Map(readDrafts());
    for (const each of [drafts, all]) {
      each.delete(key);
      if (text) each.set(key, text);
    }
    while (all.size > DRAFTS_KEPT) all.delete(all.keys().next().value);
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(all)));
  }

  const both = (first, then) => [first, then].filter(Boolean).join('\n\n');

  // Gives a message back to its place's box, before anything typed there since.
  WB.giveBack = (key, text, images = []) => {
    giveItems(key, WB.images.made(images));
    giveText(key, text);
  };
  function giveItems(key, items) {
    if (key === draftOf) WB.images.give(WB.$('chat-input'), items);
    else shots.set(key, [...(shots.get(key) || []), ...items]);
  }
  function giveText(key, text) {
    if (key !== draftOf) {
      keep(key, both(text, drafts.get(key)));
      return;
    }
    const input = WB.$('chat-input');
    input.value = both(text, input.value);
    keepDraft();
    WB.fitHeight(input);
  }

  function showDraft(key) {
    if (!key || key === draftOf) return;
    keepDraft();
    const input = WB.$('chat-input');
    // Typed before the first place was known: it's that place's.
    if (draftOf || !input.value) input.value = drafts.get(key) || '';
    if (draftOf) shots.set(draftOf, WB.images.take(input));
    draftOf = key;
    WB.images.give(input, shots.get(key) || []);
    shots.delete(key);
    WB.fitHeight(input);
  }

  function Blocker() {
    panel.tick.value;
    const { key } = panel.context();
    useEffect(() => showDraft(key), [key]);
    const id = panel.id.value;
    const blocker = panel.ask('blocker', id) || null;
    // Asked while drawing, so words that follow signals (a ticket's start) is drawn again when they change.
    const placed = panel.place()?.placeholder;
    const placeholder = typeof placed === 'function' ? panel.ask('placeholder', panel.context()) : placed || 'Message Claude';
    const sendLine = panel.ask('sendLine', id);
    // In the same drawing as the rest of the page, never a moment behind it.
    useLayoutEffect(() => {
      const input = WB.$('chat-input');
      input.disabled = !!blocker;
      input.placeholder = blocker ? blocker.text : placeholder;
      WB.$('chat-blocker').hidden = !blocker;
      sayOnSend(sendLine);
    });
    if (!blocker) return null;
    const act = () => (blocker.action === 'new-chat' ? WB.newChat() : panel.ask('blockerAction', blocker.action));
    return html`<span>${blocker.text}</span>${blocker.label ? html`<button type="button" class="button small primary" data-blocker=${blocker.action} onClick=${act}>${blocker.label}</button>` : null}`;
  }

  function sayOnSend(line) {
    const send = WB.$('chat-form').querySelector('.send');
    if (line) send.dataset.line = line;
    else delete send.dataset.line;
    send.title = line ? '' : 'Send (Enter)';
    send.setAttribute('aria-label', line ? `Send. ${line}` : 'Send');
  }

  function Hint() {
    const busy = working(panel.state.value);
    const gloop = useMemo(() => WB.gloop.html('tool', { size: 16 }), [busy]);
    useEffect(() => { WB.$('chat-stop').hidden = !busy; }, [busy]);
    if (!busy) return null;
    return html`<${Html} tag="span" class="chat-part" html=${gloop} /> Claude is working. You can still send messages.`;
  }

  async function onSubmit(event) {
    event.preventDefault();
    const input = WB.$('chat-input');
    const text = input.value.trim();
    if (!text && !WB.images.count(input)) return;
    const refs = WB.sendingRefs(input);
    const sentFrom = draftOf || panel.context().key;
    const from = panel.here();
    const items = WB.images.take(input);
    input.value = '';
    keepDraft();
    WB.fitHeight(input);
    panel.followFromBottom();
    try {
      const images = await WB.images.idsOf(items);
      if (!text && !images.length) return;
      await WB.sendToChat(text, images, refs, from);
      items.forEach((item) => URL.revokeObjectURL(item.preview));
    } catch (error) {
      // WB.sendToChat said what failed; the message goes back in the box to send again.
      WB.quiet(error, 'sending a message');
      giveItems(sentFrom, items);
      giveText(sentFrom, text);
    }
  }

  function wireComposer() {
    const form = WB.$('chat-form');
    form.addEventListener('submit', onSubmit);
    WB.$('chat-input').addEventListener('input', keepDraft);
    WB.$('chat-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    const stop = WB.$('chat-stop');
    stop.addEventListener('click', () => WB.act(stop, () => WB.api('/api/chat/stop', { chatId: panel.id.peek() })));
  }

  panel.parts = { ...panel.parts, Blocker, Hint, wireComposer };
})();

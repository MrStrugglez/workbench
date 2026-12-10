// The chat panel's message box: sending (Enter; Shift+Enter for a new line), Stop while Claude works, the hint under
// it, and the blocker over it when the place keeps its chat from taking messages for now, saying why and offering a
// way out (a ticket whose branch moved, say). What you've typed stays with its place (that ticket, that view), also after
// a reload.

(() => {
  const { html, Html, useEffect, useMemo } = WB.ui;
  const panel = WB.chatPanel;
  const working = (state) => state === 'working' || state === 'starting';

  // Half-written messages: the place's key → its text.
  const DRAFTS_KEY = 'workbench.chat.drafts';
  const DRAFTS_KEPT = 60;
  const drafts = new Map(readDrafts());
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

  function showDraft(key) {
    if (!key || key === draftOf) return;
    keepDraft();
    const input = WB.$('chat-input');
    // Typed before the first place was known: it's that place's.
    if (draftOf || !input.value) input.value = drafts.get(key) || '';
    draftOf = key;
    WB.fitHeight(input);
  }

  function Blocker() {
    panel.tick.value;
    const { key } = panel.context();
    useEffect(() => showDraft(key), [key]);
    const id = panel.id.value;
    const blocker = panel.ask('blocker', id) || null;
    useEffect(() => {
      const input = WB.$('chat-input');
      const placeholder = panel.place()?.placeholder;
      input.disabled = !!blocker;
      input.placeholder = blocker ? blocker.text
        : typeof placeholder === 'function' ? panel.ask('placeholder', panel.context()) : placeholder || 'Message Claude';
      WB.$('chat-blocker').hidden = !blocker;
    });
    if (!blocker) return null;
    const act = () => (blocker.action === 'new-chat' ? WB.newChat() : panel.ask('blockerAction', blocker.action));
    return html`<span>${blocker.text}</span><button type="button" class="button small primary" data-blocker=${blocker.action} onClick=${act}>${blocker.label}</button>`;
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
    const sentFrom = draftOf;
    input.value = '';
    keepDraft();
    WB.fitHeight(input);
    panel.followFromBottom();
    try {
      const images = await WB.images.ready(input);
      if (!text && !images.length) return;
      await WB.sendToChat(text, images, refs);
      WB.images.clear(input);
    } catch (error) {
      // WB.sendToChat said what failed; the message goes back in the box to send again.
      WB.quiet(error, 'sending a message');
      if (draftOf !== sentFrom) {
        if (sentFrom) keep(sentFrom, both(text, drafts.get(sentFrom)));
        return;
      }
      input.value = both(text, input.value);
      keepDraft();
      WB.fitHeight(input);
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

// The chat panel's header: the picker of the place's chats, the chat's state (its Gloop, which keeps living and only
// changes mood, or "Reconnecting…" while its stream is down), its scope chip (scope.js), its permission mode and New
// chat. The picker redraws only when the place's chats change, and never while its list is open; the mode select
// shows the chat's mode, and goes back to it when saving a new one fails.

(() => {
  const { html, Html, effect, untracked, useEffect, useMemo, useRef, useState } = WB.ui;
  const panel = WB.chatPanel;
  const STATES = { starting: 'Starting…', working: 'Working…', idle: 'Ready', stopped: 'Stopped' };

  function when(millis) {
    const date = new Date(millis);
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString([], { timeStyle: 'short' })
      : date.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  function options(chats, id) {
    const listed = chats.map((c) => ({
      value: c.id,
      label: `${panel.chatName(c, chats).slice(0, 50)} · ${when(c.createdAt)}`,
    }));
    return id && listed.length ? listed : [{ value: '', label: 'New chat' }, ...listed];
  }

  // The <select>'s options (dropdown.js draws it as its dropdown).
  function Picker() {
    panel.tick.value;
    const id = panel.id.value;
    const select = WB.$('chat-picker');
    const { chats } = panel.context();
    const held = useRef(null);
    const [, wake] = useState(0);
    useEffect(() => {
      const closed = () => wake((n) => n + 1);
      select.addEventListener('dropdown-closed', closed);
      return () => select.removeEventListener('dropdown-closed', closed);
    }, []);
    const open = WB.dropdown.isOpen(select);
    const shown = open && held.current ? held.current : { list: options(chats, id), id, empty: !chats.length };
    held.current = shown;
    useEffect(() => {
      if (open) return;
      select.value = shown.id || '';
      select.disabled = shown.empty;
    });
    return shown.list.map((option) => html`<option key=${option.value} value=${option.value}>${option.label}</option>`);
  }

  function StateMark() {
    const reconnecting = panel.reconnecting.value;
    const label = reconnecting ? 'Reconnecting…' : STATES[panel.state.value];
    const mood = panel.mood.value;
    const host = useRef(null);
    const gloop = useMemo(() => WB.gloop.html(panel.mood.peek(), { size: 20 }), [Boolean(label)]);
    useEffect(() => {
      const found = host.current?.querySelector('.gloop');
      if (found) WB.gloop.setMood(found, mood);
    }, [mood, gloop]);
    if (!label) return null;
    return html`<span class="chat-part" ref=${host}><${Html} tag="span" class="chat-part" html=${gloop} /></span>
      <span class=${`chat-state-label${reconnecting ? ' warn-text' : ''}`} title=${reconnecting ? "Lost the chat's stream; picking it up again" : null}>${label}</span>`;
  }

  // The mode new chats start in, or this chat's (as set here or heard from it, else as listed).
  function modeShown() {
    panel.tick.value;
    const id = panel.id.value;
    const fallback = panel.newChatMode.value;
    if (!id) return fallback;
    const set = panel.modes.value[id];
    return set || panel.context().chats.find((c) => c.id === id)?.mode || fallback;
  }

  async function changeMode(select) {
    const mode = select.value;
    const id = panel.id.peek();
    const before = { modes: panel.modes.peek(), newChat: panel.newChatMode.peek() };
    WB.setNewChatMode(mode);
    if (!id) return;
    panel.modes.value = { ...before.modes, [id]: mode };
    select.disabled = true;
    try {
      await WB.api('/api/chat/mode', { chatId: id, mode });
    } catch (error) {
      panel.modes.value = before.modes;
      WB.setNewChatMode(before.newChat);
      WB.toast(`Couldn't change the mode: ${WB.esc(error.message)}`, 'error');
    } finally {
      select.disabled = false;
    }
  }

  function wireHead({ connect }) {
    const mode = WB.$('chat-mode');
    effect(() => {
      const shown = modeShown();
      if (mode.value !== shown) mode.value = shown;
    });
    effect(() => {
      panel.tick.value;
      panel.id.value;
      untracked(() => WB.renderScopeChip());
    });
    mode.addEventListener('change', () => changeMode(mode));
    WB.$('chat-picker').addEventListener('change', (event) => connect(event.target.value || null));
    WB.$('chat-new').addEventListener('click', WB.newChat);
  }

  panel.parts = { ...panel.parts, Picker, StateMark, wireHead };
})();

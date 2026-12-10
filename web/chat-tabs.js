// Which chat you're on, at a glance: a strip of tabs under the chat panel's header, one per chat of the place (newest
// first, with a dot for working or waiting on you), and above the message box the chat a message goes to. Only in
// places that are one view's chats (Workbench, the general Chat): a ticket's chats are few and its page says which
// ticket. The tabs show once the place has a chat; the "to" line once there's more than one to choose from.

(() => {
  const { html, useRef, useLayoutEffect, useResource } = WB.ui;
  const panel = WB.chatPanel;

  // A chat's name: its title, or "Chat 3" (counting from the oldest) when it has none of its own.
  function chatName(chat, chats) {
    if (chat.title && !chat.title.startsWith('#')) return chat.title;
    return `Chat ${chats.length - chats.indexOf(chat)}`;
  }

  // What a chat is doing, from the page's chat list (fresher than the place's), the shown one from its own stream.
  function useStateOf() {
    const all = useResource(WB.chats).data || [];
    const id = panel.id.value;
    const live = panel.state.value;
    return (chat) => {
      const found = all.find((c) => c.id === chat.id) || chat;
      if (found.waiting) return 'waiting';
      const state = chat.id === id && live ? live : found.state;
      return state === 'working' || state === 'starting' ? 'working' : 'idle';
    };
  }

  // The place's chats, when it's one that has tabs.
  function tabbedChats() {
    return panel.place()?.many ? [] : panel.context().chats;
  }

  const STATE_TITLES = { waiting: 'Waiting on you', working: 'Working', idle: '' };

  function Tabs({ connect }) {
    panel.tick.value;
    const id = panel.id.value;
    const chats = tabbedChats();
    const stateOf = useStateOf();
    const strip = useRef(null);
    useLayoutEffect(() => {
      WB.$('chat-tabs').hidden = !chats.length;
      const on = strip.current?.querySelector('.chat-tab.on');
      if (!on) return;
      const box = strip.current;
      if (on.offsetLeft < box.scrollLeft) box.scrollLeft = on.offsetLeft - 8;
      else if (on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = on.offsetLeft + on.offsetWidth - box.clientWidth + 8;
    });
    if (!chats.length) return null;
    const tab = (key, on, name, state, title, pick) => html`<button key=${key} type="button" role="tab" aria-selected=${on ? 'true' : 'false'}
        class=${`chat-tab${on ? ' on' : ''}`} title=${title} onClick=${pick}>
      <span class=${`chat-tab-dot st-${state}`}></span><span class="chat-tab-name">${name}</span></button>`;
    return html`<div class="chat-tab-strip" ref=${strip}>
      ${id ? null : tab('new', true, 'New chat', 'new', 'Your next message starts a new chat', null)}
      ${chats.map((chat) => {
        const state = stateOf(chat);
        const title = [chatName(chat, chats), STATE_TITLES[state], `started ${new Date(chat.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`].filter(Boolean).join(' · ');
        return tab(chat.id, chat.id === id, chatName(chat, chats), state, title, () => chat.id !== id && connect(chat.id));
      })}
    </div>`;
  }

  // Above the message box: the chat what you type goes to.
  function To() {
    panel.tick.value;
    const id = panel.id.value;
    const chats = tabbedChats();
    const chat = chats.find((c) => c.id === id);
    const many = chats.length > 1 || (!id && chats.length > 0);
    useLayoutEffect(() => { WB.$('chat-to').hidden = !many; });
    if (!many) return null;
    return html`<span class="muted">To</span>
      <span class="chat-to-name">${chat ? chatName(chat, chats) : 'a new chat'}</span>
      ${chat && chat !== chats[0] ? html`<span class="muted">· not your newest</span>` : null}`;
  }

  panel.chatName = chatName;
  panel.parts = { ...panel.parts, Tabs, To };
})();

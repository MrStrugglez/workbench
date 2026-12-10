// The chat panel: a Claude chat, live. Messages, tool calls with their results, permission prompts, Claude's
// questions (AskUserQuestion) and plans to approve, all answered here. It serves one place at a time (a chat.places
// fill: the Workbench view, the general Chat view, the selected ticket): the view that shows it borrows the panel from
// its home in the frame (WB.borrowChat) and gives it back when it closes.
//
// A place is { id (its chats' scope), view, label, about, icon, placeholder (text, or (context) → text) } and, for
// one that isn't simply its view's list of chats (`many`: the ticket place), its own context(chatId) → { key, chats,
// folder, label }, owns(key), open(key), start(message) → chat id, and optional blocker(chatId), blockerAction(action),
// empty(), canSend(), sent(), sendLine(chatId) (one line on the send button, when it does more than send) and doneTitle();
// keyOf(chat) → its key, or null when the chat isn't this place's, and where(chat) → which of its keys, in words. Any place
// may give newLabel, what starting a chat there is called. It may draw more itself, with components: Welcome in place of
// empty(), and Above({ chatId }) over the messages, also with no chat. start() may answer null: there's no chat yet, and the
// place shows it once there is. A blocker without a label has no button. Its
// view tells the panel when its chats came in ('place-loaded', { scope }) or its key changed ('chat-place-cleared', scope).
//
// The panel is a static shell (index.html) whose parts are components: chat-events.js turns the chat's stream into
// what the log shows, chat-log.js and chat-cards.js draw it, chat-head.js the header, chat-tabs.js the strip of chats
// and the "to" line, and chat-composer.js the message box. They share WB.chatPanel, the panel's signals. This file connects, follows the place, and sends.

(() => {
  const { signal, batch, mount } = WB.ui;
  const NEW_CHAT = 'new';  // chosenByKey's value when you pressed New chat and haven't sent yet
  const RETRY_MS = [1000, 2000, 4000, 8000, 15000];

  const panel = WB.chatPanel = {
    id: signal(null),           // the chat shown
    state: signal(null),        // its state: starting, working, idle, stopped; 'none' with no chat
    mood: signal('idle'),       // what the header's Gloop shows
    replaying: signal(false),   // its history is still coming in
    reconnecting: signal(false),
    tick: signal(0),            // the place, its key or its chats changed
    modes: signal({}),          // a chat's mode as set here or heard from it, ahead of the chats list
    newChatMode: signal(localStorage.getItem('workbench.newChatMode') || 'auto'),
    following: true,            // the log keeps to its bottom (chat-log.js)
  };
  const chosenByKey = new Map();
  const stream = { source: null, lastSeq: 0, connectedAt: 0, failures: 0, retry: 0 };

  WB.activeChatId = () => panel.id.value;
  const touch = () => { panel.tick.value = panel.tick.peek() + 1; };

  // Places: a place that's one view's chats gets these, so it only has to say what it is.
  function withDefaults(item) {
    return {
      context: () => {
        const info = WB.state[item.id] || {};
        return { key: item.id, chats: info.chats || [], folder: info.root, label: item.label };
      },
      owns: (key) => key === item.id,
      open: () => {
        if (location.hash === `#${item.view}`) return true;
        location.hash = `#${item.view}`;
        return false;
      },
      start: async (message) => (await WB.api(`/api/${item.id}/chat`, message)).chatId,
      ...item,
    };
  }

  const places = () => WB.slotItems('chat.places').map(withDefaults);
  WB.chatPlace = (scope) => places().find((p) => p.id === scope) || null;
  // The places that are one view's chats, by scope (the ticket place has a key per ticket, so it isn't here).
  Object.defineProperty(WB, 'CHAT_PLACES', {
    get: () => Object.fromEntries(places().filter((p) => !p.many).map((p) => [p.id, p])),
  });

  // Where the panel is: the place of the view holding it, or none while it's at home.
  WB.chatScope = null;
  const place = () => WB.chatPlace(WB.chatScope);
  const ask = (name, ...args) => (place() ? WB.callFill('chat.places', place(), name, ...args) : undefined);

  function context() {
    const found = ask('context', panel.id.peek()) || { key: null, chats: [], folder: null, label: '' };
    return { ...found, repo: found.folder };
  }

  // A path in the chat's repo, from the repo.
  function relative(path) {
    const { repo } = context();
    return repo && path?.startsWith(`${repo}/`) ? path.slice(repo.length + 1) : path || '';
  }
  Object.assign(panel, { place, ask, context, relative });

  // Where the chat runs, for its scope chip (scope.js).
  WB.chatWhere = () => ({ scope: WB.chatScope, folder: context().repo, chatId: panel.id.peek() });
  // Whether the panel is on screen (not at home, in a hidden view, or folded away).
  WB.chatVisible = () => !!place() && !document.hidden && WB.$('chat').getClientRects().length > 0;

  // Connecting: the chat's events stream in from the first (its history) on; after a dropped connection it says
  // "Reconnecting…" and carries on from the last event it had.

  function close() {
    stream.source?.close();
    stream.source = null;
    clearTimeout(stream.retry);
  }

  function connect(id) {
    close();
    Object.assign(stream, { lastSeq: 0, connectedAt: Date.now(), failures: 0 });
    panel.following = true;
    batch(() => {
      panel.id.value = id;
      panel.replaying.value = !!id;
      panel.reconnecting.value = false;
      panel.log.reset(id ? 'chat' : 'empty');
      panel.log.setState(id ? null : 'none');
      touch();
    });
    if (!id) return;
    chosenByKey.set(context().key, id);
    listen(id);
  }

  function listen(id) {
    const source = new EventSource(`/api/chat/events?chat=${encodeURIComponent(id)}&after=${stream.lastSeq}`);
    stream.source = source;
    const mine = () => stream.source === source;
    source.onopen = () => {
      if (!mine()) return;
      stream.failures = 0;
      panel.reconnecting.value = false;
    };
    source.onmessage = (message) => {
      const event = JSON.parse(message.data);
      if (!mine() || event.seq <= stream.lastSeq) return;
      stream.lastSeq = event.seq;
      panel.log.handle(event, event.at >= stream.connectedAt - 1500);
    };
    // The first 'live' comes after the history, so the chat is shown whole from then on.
    source.addEventListener('live', (message) => {
      if (!mine()) return;
      panel.replaying.value = false;
      panel.log.showLive(JSON.parse(message.data));
    });
    source.onerror = () => {
      if (!mine()) return;
      close();
      batch(() => {
        panel.reconnecting.value = true;
        panel.replaying.value = false;
      });
      const wait = RETRY_MS[Math.min(stream.failures, RETRY_MS.length - 1)];
      stream.failures += 1;
      stream.retry = setTimeout(() => {
        if (panel.id.peek() === id && !stream.source) listen(id);
      }, wait);
    };
  }

  function disconnect() {
    close();
    batch(() => {
      panel.id.value = null;
      panel.replaying.value = false;
      panel.reconnecting.value = false;
      panel.log.reset('cleared');
      panel.log.setState(null);
      touch();
    });
  }

  // Sending

  // A message sent while the first one is still starting a new chat waits for it and goes to that chat.
  let starting = null;
  async function startChat(text, images, refs) {
    const scope = WB.chatScope;
    const { key } = context();
    const chatId = await place().start({ text, images, refs, mode: panel.newChatMode.peek() });
    if (chatId && WB.chatScope === scope && context().key === key) connect(chatId);
    else if (chatId) chosenByKey.set(key, chatId);
    WB.emit('place-chat-started', scope);
  }

  // What a message typed in `textarea` carries besides its text and images: each chat.sending fill's refs(textarea).
  WB.sendingRefs = (textarea) => WB.slotItems('chat.sending')
    .flatMap((item) => WB.callFill('chat.sending', item, 'refs', textarea) || []);

  // `images` are ids of pasted images (images.js) to send with the text; `refs` what it carries besides
  // (WB.sendingRefs), which the server's chat.incoming fills check and keep with the message.
  // `from`: where it was written (panel.here(), before anything was waited for). It goes to that chat, also when you've gone elsewhere
  // since; with no chat there yet it isn't sent: it would start one at the wrong place.
  const here = () => ({ scope: WB.chatScope, key: context().key, id: panel.id.peek() });
  panel.here = here;
  const stillAt = (from) => WB.chatScope === from.scope && context().key === from.key;
  WB.sendToChat = async (text, images = [], refs = [], from = here()) => {
    if ((!text.trim() && !images.length) || (!from.id && (!place() || (stillAt(from) && ask('canSend') === false)))) return;
    try {
      if (!from.id && starting) await starting.catch((error) => WB.quiet(error, 'starting the chat'));
      if (!from.id && !stillAt(from)) throw new Error('Your message wasn’t sent, because you went somewhere else first. It’s back in its box there.');
      const chatId = from.id || panel.id.peek();
      if (chatId) {
        await WB.api('/api/chat/send', { chatId, text, images, refs });
      } else {
        starting = startChat(text, images, refs);
        try {
          await starting;
        } finally {
          starting = null;
        }
      }
      if (stillAt(from)) ask('sent');
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      throw error;
    }
  };

  // A new chat in the panel's place, started by the first message (the + button, and New chat actions elsewhere).
  WB.newChat = () => {
    if (!place()) return;
    connect(null);
    chosenByKey.set(context().key, NEW_CHAT);
    WB.$('chat-input').focus();
  };

  // Shows a chat of the panel's place that was just started elsewhere (Start work).
  WB.connectChat = (id) => {
    if (id !== panel.id.peek()) connect(id);
  };

  // The mode you pick last is what new chats start in, here and from Start work.
  WB.newChatMode = () => panel.newChatMode.peek();
  WB.setNewChatMode = (mode) => {
    panel.newChatMode.value = mode;
    localStorage.setItem('workbench.newChatMode', mode);
  };

  // Another view (the agent map) opens one chat: its place (and ticket) first, then that chat once its list is in.
  // target: { key: a place's scope or a key it owns ('<projectId>-<iid>'), chatId }
  let pending = null;
  WB.openChat = (target) => {
    pending = target;
    WB.togglePanel('chat', false);
    const at = places().find((p) => WB.callFill('chat.places', p, 'owns', target.key));
    if (at && WB.callFill('chat.places', at, 'open', target.key)) applyPending();
  };

  function applyPending() {
    const wanted = pending;
    const { key, chats } = context();
    if (!wanted || wanted.key !== key) return false;
    // A chat asked for from another view may not be in the list yet: keep asking until it is.
    if (wanted.chatId && !chats.some((c) => c.id === wanted.chatId)) return false;
    pending = null;
    if (wanted.chatId) {
      if (panel.id.peek() !== wanted.chatId) connect(wanted.chatId);
      return true;
    }
    return false;
  }

  // The place's key changed (another ticket): its chats come with its next 'place-loaded'.
  WB.on('chat-place-cleared', (scope) => {
    if (scope === WB.chatScope) disconnect();
  });

  // The panel moved to another place: show that place's chosen (or latest) chat.
  WB.on('chat-scope-changed', () => {
    if (!place()) return disconnect();
    if (applyPending()) return undefined;
    const { key, chats } = context();
    const wanted = chosenByKey.get(key);
    const next = wanted === NEW_CHAT ? null : chats.find((c) => c.id === wanted) || chats[0];
    return connect(next ? next.id : null);
  });

  // The panel's home is in the frame; a view borrows it while open, and gives it back when it closes. Something
  // else may take it then ('chat-returned'); if nothing does, it rests at home with no place.
  WB.borrowChat = (slot, scope) => {
    slot.append(WB.$('chat'));
    WB.chatScope = scope;
    WB.emit('chat-scope-changed');
  };

  WB.returnChat = () => {
    WB.$('chat-home').append(WB.$('chat'));
    WB.chatScope = null;
    WB.emit('chat-returned');
    if (!WB.chatScope) WB.emit('chat-scope-changed');
  };

  // The place's chat list came in: keep the chat you chose, or show its latest.
  WB.on('place-loaded', ({ scope }) => {
    if (WB.chatScope !== scope) return undefined;
    if (applyPending()) return undefined;
    const { key, chats } = context();
    const wanted = chosenByKey.get(key);
    const id = panel.id.peek();
    if (!id && wanted === NEW_CHAT) return touch();
    if (id && (chats.some((c) => c.id === id) || wanted === id)) return touch();
    const next = chats.find((c) => c.id === wanted) || chats[0];
    if (next) return connect(next.id);
    if (!id && panel.log.shown.peek() === 'cleared') return connect(null);
    return touch();
  });

  WB.on('ready', () => {
    const parts = panel.parts;
    mount(WB.$('chat-log'), parts.Log, {}, 'the chat log');
    mount(WB.$('chat-picker'), parts.Picker, {}, 'the chat picker');
    mount(WB.$('chat-state'), parts.StateMark, {}, "the chat's state");
    mount(WB.$('chat-tabs'), parts.Tabs, { connect }, 'the chat tabs');
    mount(WB.$('chat-to'), parts.To, {}, 'where a message goes');
    mount(WB.$('chat-blocker'), parts.Blocker, {}, 'the chat blocker');
    mount(WB.$('chat-hint'), parts.Hint, {}, 'the chat hint');
    parts.wireHead({ connect });
    parts.wireComposer();
    parts.wireCards();
  });
})();

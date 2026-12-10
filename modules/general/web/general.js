// The Chat view: everyday chats that aren't about one ticket. The chat panel moves here while this view is open;
// Claude starts in the folder holding your clones, so the agent map shows these chats on their own, not on a ticket.
// Its sidebar link comes from module.json (view `general`, still opened by the old address #chat). It also adds the
// general chat folder to Settings → Chats.

(() => {
  const { html, useEffect, useRef, useResource, ErrorPanel, StaleNote } = WB.ui;
  const INFO_EVERY_MS = 3000;

  // The place's chats, asked again every few seconds while the view is open.
  const info = WB.resource('general info', { url: '/api/general', every: INFO_EVERY_MS });

  // The welcome before the first message: a greeting and a few ways in, each filling the message box to edit.
  const STARTERS = [
    { label: 'Catch me up', text: 'What changed across my repos since yesterday? Summarise it by repo.' },
    { label: 'Find it', text: 'Where across my repos is ' },
    { label: 'Explain', text: 'Explain how optimi-app and optimi-app-api talk to each other.' },
    { label: 'Think it through', text: 'Help me think through an approach for ' },
  ];

  function greeting() {
    const hour = new Date().getHours();
    return hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }

  // Drawn by the chat panel (a chat.places `empty`), so it's HTML.
  const welcome = () => `<div class="chat-empty general-welcome">
      <div class="general-welcome-gloop">${WB.gloop.html('ready', { size: 104 })}</div>
      <h1 class="general-welcome-title">${greeting()}</h1>
      <p class="general-welcome-sub">Ask about any of your repos, or anything at all. Claude can read every clone and asks before changing one.</p>
      <div class="general-starters">${STARTERS.map((s) => `<button type="button" class="general-starter" data-starter="${WB.esc(s.text)}">
        <span class="general-starter-label">${WB.esc(s.label)}</span><span class="general-starter-text">${WB.esc(s.text.trim())}…</span></button>`).join('')}</div>
    </div>`;

  function pickStarter(event) {
    const starter = event.target.closest('[data-starter]');
    if (!starter) return;
    const input = WB.$('chat-input');
    input.value = starter.dataset.starter;
    WB.fitHeight(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  // The welcome's Gloop looks up, eyes wide, while you write to it.
  function attend(event) {
    if (event.target.id !== 'chat-input') return;
    WB.gloop.setMood(document.querySelector('.general-welcome-gloop .gloop'), event.type === 'focusin' ? 'waiting' : 'ready');
  }

  // ...and nods along while you type.
  let noddedAt = 0;
  function nod(event) {
    if (event.target.id !== 'chat-input' || Date.now() - noddedAt < 320) return;
    noddedAt = Date.now();
    WB.gloop.play(document.querySelector('.general-welcome-gloop .gloop'), 'nod');
  }

  WB.fill('chat.places', {
    id: 'general', view: 'general', label: 'Chat', about: 'Everyday chats, about any repo or none', icon: 'chat', newLabel: 'New chat',
    placeholder: 'Ask Claude anything, about any of your repos or not', empty: welcome,
  });

  // Settings → Chats: where general chats start, chosen or worked out.
  WB.fill('settings.rows.chats', {
    id: 'general-folder',
    order: 20,
    open: (kit) => ({
      html() {
        const c = kit.config();
        const chosen = Boolean(c.generalFolder);
        return kit.row(`General chat folder <span class="set-tag">${chosen ? 'Chosen' : 'Automatic'}</span>`,
          `Where chats in the Chat view start. Pick the folder with your clones so Claude sees every repo.
           <code title="${WB.esc(c.generalFolderNow)}">${kit.short(c.generalFolderNow)}</code>`,
          `<button class="button small" data-pick-general>Change…</button>
           ${chosen ? '<button class="button small" data-general-auto>Use automatic</button>' : ''}${kit.reveal(c.generalFolderNow)}`);
      },
      click(button) {
        if (button.hasAttribute('data-general-auto')) {
          WB.act(button, () => kit.save({ generalFolder: '' }));
          return true;
        }
        if (!button.hasAttribute('data-pick-general')) return false;
        WB.act(button, async () => {
          const folder = await kit.pick('Choose where general chats start (the folder that holds your clones)');
          const { home } = kit.config();
          if (folder) await kit.save({ generalFolder: home && folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder });
        });
        return true;
      },
    }),
  });

  // The rail's Chat link shows a Gloop while a general chat works, or needs you.
  function showWorking(chats) {
    const general = chats.filter((c) => c.scope === 'general');
    const waiting = general.filter((c) => c.waiting > 0).length;
    const working = general.filter((c) => c.state === 'working' || c.state === 'starting').length;
    WB.rail.gloop('general', waiting ? 'waiting' : working ? 'thinking' : null, waiting || working,
      waiting ? 'A chat needs you' : `${working} chat${working === 1 ? ' is' : 's are'} working`);
  }

  WB.on('chats-loaded', showWorking);
  WB.on('place-chat-started', (scope) => {
    if (scope === 'general') info.reload().catch((error) => WB.quiet(error, 'the Chat view\'s list'));
  });

  // The chat panel's picker reads a place's chats from WB.state[its id], and redraws on 'place-loaded': only when
  // they changed (the resource's data is a new object only then), and once when the view opens.
  function useTellChatPanel(data) {
    useEffect(() => {
      if (data === undefined) return;
      WB.state.general = data;
      WB.emit('place-loaded', { scope: 'general', info: data });
    }, [data]);
  }

  // Borrows the chat panel into its slot while open; its starters and Gloop answer what happens inside it.
  function useBorrowedChat(room, slot) {
    useEffect(() => {
      const element = room.current;
      element.addEventListener('click', pickStarter);
      element.addEventListener('focusin', attend);
      element.addEventListener('focusout', attend);
      element.addEventListener('input', nod);
      WB.borrowChat(slot.current, 'general');
      return () => {
        element.removeEventListener('click', pickStarter);
        element.removeEventListener('focusin', attend);
        element.removeEventListener('focusout', attend);
        element.removeEventListener('input', nod);
        WB.returnChat();
      };
    }, []);
  }

  function Trouble({ state }) {
    const retry = () => info.reload({ show: true });
    if (state.status === 'failed') {
      return html`<div class="general-trouble"><${ErrorPanel} error=${state.error} title="Couldn't load your chats" retry=${retry} /></div>`;
    }
    if (state.stale) return html`<div class="general-trouble"><${StaleNote} at=${state.at} error=${state.error} retry=${retry} /></div>`;
    return null;
  }

  function GeneralView() {
    const state = useResource(info);
    const room = useRef(null);
    const slot = useRef(null);
    useTellChatPanel(state.data);
    useBorrowedChat(room, slot);
    // The slot's only child is the chat panel, moved in by borrowChat: nothing here draws into it.
    return html`<div class="general-room" ref=${room}>
      <${Trouble} state=${state} />
      <div class="general-slot" id="general-chat-slot" ref=${slot}></div>
    </div>`;
  }

  WB.registerView('general', { component: GeneralView });
})();

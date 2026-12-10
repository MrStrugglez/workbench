// The selected ticket as a chat place (chat.places): its chats, the folder they run in, what keeps one from taking
// messages, and starting one. The Tickets view holds the chat panel whenever no other view has it, so the ticket's
// chat keeps streaming while you look elsewhere.

(() => {
  const { html } = WB.ui;
  const layout = () => document.querySelector('[data-pane="tickets"]');
  const T = WB.tickets;
  const isTicketKey = (key) => /^\d+-\d+$/.test(key || '');

  function context(chatId) {
    const ws = WB.state.workspace;
    const chats = ws?.chats || [];
    const folder = chats.find((c) => c.id === chatId)?.cwd || ws?.folder || ws?.repo;
    return { key: WB.state.selectedKey, chats, folder, label: `#${WB.selectedTicket()?.iid ?? ''}` };
  }

  // A ticket's chat stays in the folder it started in (the ticket's worktree or your clone), so it only takes messages
  // while the ticket's branch is checked out there.
  function blocker(chatId) {
    const ws = WB.state.workspace;
    if (!ws) return null;
    const hasBranch = ws.localBranch || ws.remoteBranch;
    const folder = ws.chats.find((c) => c.id === chatId)?.cwd;
    if (!hasBranch) return { text: 'Start work first, so Claude has a branch to work on.', action: 'start', label: 'Start work' };
    if (!ws.folder) return { text: `${ws.branch} isn't checked out anywhere.`, action: 'worktree-open', label: 'Open worktree' };
    return folder && folder !== ws.folder ? movedAway(ws, folder) : null;
  }

  // The new page starts the ticket in the chat's own place (ui/start-welcome.js), so nothing there waits for Start work.
  function newPageBlocker(chatId) {
    const ticket = WB.selectedTicket();
    const ws = WB.state.workspace;
    const stage = ticket && T.starting.stageOf(ticket);
    if (!ws || !stage || stage === 'starting') return null;
    if (stage !== 'new') return blocker(chatId);
    if (!chatId) return null;
    return ws.merged ? { text: `#${ticket.iid} is merged, and its branch isn’t checked out any more.`, action: 'new-chat', label: 'Start more work' }
      : { text: 'This chat’s branch is gone.', action: 'new-chat', label: 'Start again' };
  }

  function movedAway(ws, folder) {
    if (ws.place === 'clone' && folder === ws.worktree?.path) {
      return { text: 'The branch is in your clone, so this chat waits until you hand it back.', action: 'worktree-open', label: 'Hand back to Claude' };
    }
    return { text: `This chat worked in ${folder.split('/').pop()}, and the branch is in ${ws.place === 'clone' ? 'your clone' : 'its worktree'} now.`,
             action: 'new-chat', label: 'New chat there' };
  }

  // Handing the whole ticket over: the skill the ticket's chats load from the tickets module's plugin.
  const HANDOFF = '/handle-ticket';
  T.HANDOFF = HANDOFF;

  function empty() {
    const ticket = WB.selectedTicket();
    if (!ticket) return '<div class="chat-empty"><p><strong>No chat yet.</strong></p></div>';
    return `<div class="chat-empty handoff">
      <div class="handoff-glow">${WB.gloop.html('ready', { size: 76 })}</div>
      <p class="handoff-title">Let Claude handle this one <span class="handoff-hand" aria-hidden="true">✋</span></p>
      <p class="muted small">Hand over #${ticket.iid} whole. Claude reads it, works it through on its branch, and comes back
        to you when a call is yours to make.</p>
      <button type="button" class="button primary handoff-button" data-handoff>Hand it over</button>
      <p class="muted small">or write your own first message below</p>
    </div>`;
  }

  // Without a branch the hand-off waits in Start work's message; with one it's the chat's first message.
  async function handOver(button) {
    const blocked = blocker(null);
    if (blocked?.action === 'start') return WB.tickets.actions.start(WB.selectedTicket(), WB.state.workspace, { prompt: HANDOFF });
    if (blocked) return WB.runWorkspaceAction(blocked.action);
    WB.gloop.play(button.closest('.handoff').querySelector('.gloop'), 'celebrate');
    button.disabled = true;
    button.textContent = 'Handing it over…';
    try {
      await WB.sendToChat(HANDOFF);
    } catch {
      button.disabled = false;
      button.textContent = 'Hand it over';
    }
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-handoff]');
    if (button && !T.newPage) handOver(button);
  });

  async function start(message) {
    const { chatId } = await WB.api('/api/chat/new', WB.ticketBody(WB.selectedTicket(), message));
    return chatId;
  }

  // On the new page your own words start the ticket too; its chat comes when there's a folder to work in ('chat-started').
  async function startHere(message) {
    const ticket = WB.selectedTicket();
    const stage = T.starting.stageOf(ticket);
    if (stage === 'starting') throw new Error('It’s still being started. Your message stays here until you send it again.');
    if (stage !== 'new') return start(message);
    await T.starting.begin(ticket, 'own', message);
    return null;
  }

  const startsIt = (chatId) => !chatId && WB.selectedTicket() && T.starting.stageOf(WB.selectedTicket()) === 'new';
  const onNewPage = {
    blocker: newPageBlocker, start: startHere, Welcome: () => html`<${T.StartWelcome} />`, Above: ({ chatId }) => html`<${T.StartAbove} chatId=${chatId} />`,
    placeholder: (found) => (startsIt(WB.activeChatId()) ? 'Or start with your own words' : `Message Claude about ${found.label}`),
    sendLine: (chatId) => (startsIt(chatId) ? T.startWords.ownLine(T.starting.how(WB.selectedTicket())) : null),
  };

  function open(key) {
    if (WB.tickets.address.read(location.hash)?.key !== key) location.hash = WB.tickets.address.write(key, '');
    return WB.state.workspace?.key === key;
  }

  WB.fill('chat.places', {
    id: 'ticket', view: 'tickets', label: 'Ticket', about: 'A ticket\'s chats', icon: 'tickets', many: true,
    context, blocker, empty, start, open, owns: isTicketKey,
    placeholder: (found) => `Message Claude about ${found.label}`,
    blockerAction: (action) => WB.runWorkspaceAction(action),
    canSend: () => !!WB.selectedTicket(),
    // Chats from before scopes were saved have none: those were all ticket chats.
    keyOf: (chat) => ((!chat.scope || chat.scope === 'ticket') && chat.ticket) || null,
    where: (chat) => {
      const ticket = WB.state.tickets?.find((t) => WB.ticketKey(t) === chat.ticket);
      return ticket ? `#${ticket.iid} ${ticket.title}` : `Ticket ${chat.ticket}`;
    },
    sent: () => WB.togglePanel('chat', false),
    doneTitle: () => WB.selectedTicket()?.title || '',
    ...(T.newPage ? onNewPage : {}),
  });

  // The hand-over's message is a command; on the new page it reads as what you asked.
  if (T.newPage) {
    WB.fill('chat.userText', { id: 'hand-over', order: -10, html: (text) => (text === HANDOFF ? 'Handle this ticket.' : null) });
  }

  WB.fill('palette.actions', {
    id: 'new-ticket-chat', order: 20,
    items() {
      const ticket = WB.selectedTicket();
      return ticket ? [{ id: 'new-ticket-chat', label: `New chat for #${ticket.iid}`, hint: ticket.title, icon: 'plus',
                         run: (menu) => newChatFor(ticket, menu) }] : [];
    },
  });

  function newChatFor(ticket, menu) {
    WB.openTicket(ticket.projectId, ticket.iid);
    menu.whenView('tickets', () => {
      WB.togglePanel('chat', false);
      WB.newChat();
    });
  }

  const hold = () => WB.borrowChat(layout(), 'ticket');

  WB.on('ready', () => {
    if (!WB.chatScope) hold();
  });
  WB.on('chat-returned', hold);
  WB.on('view-shown', (name) => {
    if (name === 'tickets' && WB.chatScope !== 'ticket') hold();
  });

  WB.on('ticket-selected', () => WB.emit('chat-place-cleared', 'ticket'));
  WB.on('workspace-loaded', () => WB.emit('place-loaded', { scope: 'ticket' }));
  WB.on('place-chat-started', (scope) => {
    if (scope === 'ticket') WB.reloadWorkspace();
  });
  // A chat began on a ticket, or heard something: shown if that's still the ticket you're on.
  WB.on('chat-started', ({ id, key }) => {
    if (WB.chatScope !== 'ticket' || key !== WB.tickets.selectedKey.peek()) return;
    WB.togglePanel('chat', false);
    WB.connectChat(id);
    WB.reloadWorkspace();
  });
})();

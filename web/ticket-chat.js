// The selected ticket as a chat place (chat.places): its chats, the folder they run in, what keeps one from taking
// messages, and starting one. The Tickets view holds the chat panel whenever no other view has it, so the ticket's
// chat keeps streaming while you look elsewhere.

(() => {
  const layout = () => document.querySelector('[data-pane="tickets"]');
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

  function movedAway(ws, folder) {
    if (ws.place === 'clone' && folder === ws.worktree?.path) {
      return { text: 'The branch is in your clone, so this chat waits until you hand it back.', action: 'worktree-open', label: 'Hand back to Claude' };
    }
    return { text: `This chat worked in ${folder.split('/').pop()}, and the branch is in ${ws.place === 'clone' ? 'your clone' : 'its worktree'} now.`,
             action: 'new-chat', label: 'New chat there' };
  }

  function empty() {
    const ticket = WB.selectedTicket();
    return `<div class="chat-empty">
      <p><strong>No chat yet${ticket ? ` for #${ticket.iid}` : ''}.</strong></p>
      <p class="muted small">Start work from the ticket, or write below: your first message starts a chat in the ticket's clone.
      Reviews you send to Claude from the Changes or Review tab arrive here.</p>
    </div>`;
  }

  async function start(message) {
    const { chatId } = await WB.api('/api/chat/new', WB.ticketBody(WB.selectedTicket(), message));
    return chatId;
  }

  function open(key) {
    const [projectId, iid] = key.split('-');
    const hash = `#t/${projectId}/${iid}`;
    if (location.hash !== hash) location.hash = hash;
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
  });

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
  // Start work began a chat on the ticket.
  WB.on('chat-started', (id) => {
    if (WB.chatScope !== 'ticket') return;
    WB.togglePanel('chat', false);
    WB.connectChat(id);
    WB.reloadWorkspace();
  });
})();

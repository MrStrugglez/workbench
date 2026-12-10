// Every chat's summary, for the whole page: the 'core chats' resource (asked every few seconds, and at once after
// 'chats-changed'), mirrored into WB.state.chats and announced as 'chats-loaded' when it changed (the sidebar's
// badges, the ticket list, the dashboard and pop-ups listen). It also sets the app's badge: how many prompts and
// questions are waiting on you, whatever else is on or off.

(() => {
  const chats = WB.resource('core chats', { url: '/api/chats', every: 4000 });
  WB.chats = chats;

  // Heard inside the resource's effect: what listeners read mustn't tie them to it.
  function heard(state) {
    if (state.status !== 'ready' || state.data === WB.state.chats) return;
    WB.state.chats = state.data;
    WB.setBadge(state.data.reduce((sum, chat) => sum + (chat.waiting || 0), 0));
    WB.ui.untracked(() => WB.emit('chats-loaded', state.data));
  }

  WB.on('ready', () => chats.watch(heard));
  WB.on('chats-changed', () => chats.reload().catch((error) => WB.quiet(error, 'asking for the chats')));
})();

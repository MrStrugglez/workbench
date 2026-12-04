// Every chat's summary, for the whole page: polled into WB.state.chats and announced as 'chats-loaded' (the sidebar's
// badges, the ticket list, the dashboard and pop-ups listen), sooner after 'chats-changed'. It also sets the app's
// badge: how many prompts and questions are waiting on you, whatever else is on or off.

(() => {
  const POLL_MS = 4000;

  async function load() {
    try {
      const chats = await WB.api('/api/chats');
      WB.state.chats = chats;
      WB.setBadge(chats.reduce((sum, chat) => sum + (chat.waiting || 0), 0));
      WB.emit('chats-loaded', chats);
    } catch {
    }
  }

  WB.on('ready', () => {
    load();
    setInterval(load, POLL_MS);
  });
  WB.on('chats-changed', load);
})();

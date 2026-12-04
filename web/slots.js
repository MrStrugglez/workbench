// Page slots: named places where the owner of a part of the page lets others add to it, so the owner never names
// who fills it. A fill is an object with an `id` and an `order`, plus whatever the slot asks for:
//
//   WB.fill('ticket.header', { id: 'branch-health', order: 20, render(element, ticket) { … } });
//   WB.slotItems('rail')                                // what's been filled, in order, for the owner to use
//   WB.renderSlot('ticket.header', container, ticket)   // each fill draws into its own child element
//
// Slots core offers: rail (the views, from modules' manifests and from features not yet moved), chat.places (where a
// chat lives: its view, its chats, how a new one starts), settings.sections, settings.rows.notifications and settings.rows.chats (sections
// of Settings and rows in its Notifications and Chats, drawn by settings.js, which says what a fill gives), bar (buttons in the header bar, drawn by views.js), chat.sending (refs(textarea):
// what a message carries besides its text and images, drawn on by WB.sendingRefs) and chat.userText (html(text, refs):
// a sent message drawn in the chat; the first fill that answers a string wins), both used by chat.js.
// Modules that are on come in as window.WB_MODULES (put in by the server); their views fill the rail.

(() => {
  const filled = {};

  WB.modules = () => window.WB_MODULES || [];

  WB.fill = (slot, item) => {
    (filled[slot] = filled[slot] || []).push({ order: 0, ...item });
  };

  WB.slotItems = (slot) => [...(filled[slot] || [])].sort((a, b) => a.order - b.order);

  // Runs one fill's function; one that throws is reported like a failed listener, and the others still run.
  WB.callFill = (slot, item, name, ...args) => {
    try {
      return item[name]?.(...args);
    } catch (error) {
      WB.listenerFailed(`${slot} (${item.id})`, error);
      return undefined;
    }
  };

  WB.renderSlot = (slot, container, ...args) => {
    container.innerHTML = '';
    for (const item of WB.slotItems(slot)) {
      const element = document.createElement('div');
      element.dataset.fill = item.id;
      container.append(element);
      WB.callFill(slot, item, 'render', element, ...args);
    }
  };

  for (const module of WB.modules()) {
    for (const view of module.views || []) WB.fill('rail', { ...view, module: module.name });
  }
})();

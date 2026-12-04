// The sidebar: the views with what's live in each. Dashboard counts the chats waiting for you, Chat shows a Gloop
// while a general chat works (or needs you), Tickets counts your open tickets, Agents shows how many chats are
// working, Loose ends counts your unfinished work and the MRs waiting for your review. It folds down to icons with
// the button at the bottom (remembered), and on narrow windows by itself.

(() => {
  const STORE = 'workbench.rail.collapsed';

  const badge = (name) => document.querySelector(`.rail-badge[data-badge="${name}"]`);

  function setCount(name, count, className, title) {
    const element = badge(name);
    element.textContent = count ? String(count) : '';
    element.className = `rail-badge${count ? ` ${className}` : ''}`;
    element.title = count ? title : '';
  }

  // A Gloop in the badge, kept between updates so he keeps moving smoothly and only changes mood.
  function setGloop(name, mood, count, title) {
    const element = badge(name);
    if (!mood) {
      element.innerHTML = '';
      element.className = 'rail-badge';
      return;
    }
    if (!element.querySelector('.gloop')) element.innerHTML = `${WB.gloop.html(mood, { size: 18 })}<span class="rail-count"></span>`;
    WB.gloop.setMood(element.querySelector('.gloop'), mood);
    element.querySelector('.rail-count').textContent = count > 1 ? String(count) : '';
    element.className = `rail-badge has-gloop${mood === 'waiting' ? ' needs-you' : ''}`;
    element.title = title;
  }

  function renderChats(chats) {
    const waiting = chats.filter((c) => c.waiting > 0);
    const working = chats.filter((c) => c.state === 'working' || c.state === 'starting');
    setCount('dashboard', waiting.length, 'needs-you', `${waiting.length} chat${waiting.length === 1 ? ' needs' : 's need'} you`);

    const general = chats.filter((c) => c.scope === 'general');
    const generalWaiting = general.filter((c) => c.waiting > 0).length;
    const generalWorking = general.filter((c) => c.state === 'working' || c.state === 'starting').length;
    setGloop('chat', generalWaiting ? 'waiting' : generalWorking ? 'thinking' : null, generalWaiting || generalWorking,
      generalWaiting ? 'A chat needs you' : `${generalWorking} chat${generalWorking === 1 ? ' is' : 's are'} working`);

    setGloop('agents', working.length ? 'tool' : null, working.length, `${working.length} Workbench chat${working.length === 1 ? ' is' : 's are'} working`);
  }

  function renderTickets() {
    const count = WB.state.tickets?.length || 0;
    setCount('tickets', count, 'quiet', `${count} open ticket${count === 1 ? '' : 's'} assigned to you`);
  }

  function setCollapsed(collapsed) {
    document.body.classList.toggle('rail-collapsed', collapsed);
    localStorage.setItem(STORE, collapsed ? '1' : '0');
    const toggle = WB.$('rail-toggle');
    toggle.title = collapsed ? 'Expand the sidebar' : 'Collapse the sidebar';
  }

  WB.on('ready', () => {
    setCollapsed(localStorage.getItem(STORE) === '1');
    WB.$('rail-toggle').addEventListener('click', () => setCollapsed(!document.body.classList.contains('rail-collapsed')));
  });
  WB.on('loose-loaded', (loose) => setCount('loose', loose.count, 'quiet', `${loose.count} loose end${loose.count === 1 ? '' : 's'}: unfinished work and reviews waiting for you`));
  WB.on('chats-loaded', renderChats);
  WB.on('tickets-loaded', renderTickets);
})();

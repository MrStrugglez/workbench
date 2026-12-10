// The sidebar: a link for each view in the rail slot ({ id, label, icon, group, order, title }), grouped (top, Work,
// Watch, and the bottom), with what's live in each: the view's owner sets it with WB.rail.count (a number),
// WB.rail.gloop (a Gloop in a mood) or WB.rail.mark (a class on the link). It folds down to icons with the button at
// the bottom (remembered), and on narrow windows by itself. A view that needs the width says so (`roomFor(px)`: whether it
// can give up that much): without room the rail stays folded there, and the button opens it over the page for one press.

(() => {
  const { html, signal, useEffect, useMemo, useRef, Html, Icon, mount } = WB.ui;
  const STORE = 'workbench.rail.collapsed';
  const OPEN_PX = 136;  // how much wider the open rail is
  const GROUPS = [['top', ''], ['work', 'Work'], ['watch', 'Watch'], ['bottom', '']];
  // What each link shows: badges { view: { count, className, title } | { mood, value, title } } and marks
  // { view: Set of classes }. Set before the rail is drawn too.
  const badges = signal({});
  const marks = signal({});
  const shownView = signal(null);

  const setBadge = (name, badge) => { badges.value = { ...badges.peek(), [name]: badge }; };

  function count(name, value, className, title) {
    setBadge(name, value ? { count: value, className, title } : null);
  }

  function gloop(name, mood, value, title) {
    setBadge(name, mood ? { mood, value, title } : null);
  }

  function mark(name, className, on) {
    const classes = new Set(marks.peek()[name] || []);
    if (classes.has(className) === on) return;
    if (on) classes.add(className);
    else classes.delete(className);
    marks.value = { ...marks.peek(), [name]: classes };
  }

  WB.rail = { count, gloop, mark, items: () => WB.slotItems('rail') };

  // A Gloop in the badge, kept between updates so he keeps moving smoothly and only changes mood.
  function GloopBadge({ mood, value, title }) {
    const host = useRef(null);
    const drawn = useMemo(() => WB.gloop.html(mood, { size: 18 }), []);
    useEffect(() => {
      const found = host.current?.querySelector('.gloop');
      if (found) WB.gloop.setMood(found, mood);
    }, [mood]);
    return html`<span class=${`rail-badge has-gloop${mood === 'waiting' ? ' needs-you' : ''}`} title=${title} ref=${host}>
      <${Html} tag="span" class="chat-part" html=${drawn} /><span class="rail-count">${value > 1 ? String(value) : ''}</span></span>`;
  }

  function Badge({ badge }) {
    if (badge?.mood) return html`<${GloopBadge} ...${badge} />`;
    if (!badge) return html`<span class="rail-badge"></span>`;
    return html`<span class=${`rail-badge ${badge.className || ''}`} title=${badge.title || ''}>${String(badge.count)}</span>`;
  }

  function Link({ item }) {
    const classes = [...(marks.value[item.id] || [])];
    if (shownView.value === item.id) classes.push('on');
    return html`<a href=${`#${item.id}`} data-view=${item.id} title=${item.title || item.label} class=${classes.join(' ') || null}>
      <${Icon} name=${item.icon} /><span class="rail-label">${item.label}</span><${Badge} badge=${badges.value[item.id]} /></a>`;
  }

  function Links() {
    const items = WB.rail.items();
    return GROUPS.map(([group, heading]) => {
      const inGroup = items.filter((item) => (item.group || 'work') === group);
      const links = inGroup.map((item) => html`<${Link} key=${item.id} item=${item} />`);
      if (group === 'bottom') return html`<div class="rail-gap" key="gap"></div>${links}`;
      if (!inGroup.length) return null;
      return html`${heading ? html`<div class="rail-section" key=${group}>${heading}</div>` : null}${links}`;
    });
  }

  const current = () => WB.rail.items().find((item) => item.id === shownView.peek());
  // A choice of its own for the views that fill the window, where the sidebar is folded until you open it.
  const storeKey = () => (current()?.wholeWindow ? `${STORE}.whole` : STORE);
  const isFolded = () => (localStorage.getItem(storeKey()) ?? (current()?.wholeWindow ? '1' : '0')) === '1';
  const hasRoom = () => {
    const view = current();
    // Asked as if the rail were folded, so opening it doesn't change the answer.
    return !view?.roomFor || WB.callFill('rail', view, 'roomFor', OPEN_PX) !== false;
  };

  // The rail as it should be now: folded by choice, or because the view has no room for it.
  function fit() {
    const folded = isFolded() || !hasRoom();
    document.body.classList.toggle('rail-collapsed', folded && !document.body.classList.contains('rail-over'));
    WB.$('rail-toggle').title = folded ? 'Expand the sidebar' : 'Collapse the sidebar';
  }

  function setOver(on) {
    if (document.body.classList.contains('rail-over') === on) return false;
    document.body.classList.toggle('rail-over', on);
    fit();
    return true;
  }

  function toggle() {
    if (setOver(false)) return;
    if (document.body.classList.contains('rail-collapsed') && !hasRoom()) {
      setOver(true);
      return;
    }
    localStorage.setItem(storeKey(), isFolded() ? '0' : '1');
    fit();
  }

  WB.onEscape(WB.ESCAPE.list, () => setOver(false));
  // Open over the page, it's for one press: anywhere, once that press has done its work.
  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('#rail-toggle')) setOver(false);
  });
  window.addEventListener('resize', fit);

  WB.on('view-shown', (name) => {
    shownView.value = name;
    fit();
  });
  WB.on('ready', () => {
    const host = document.createElement('div');
    host.className = 'rail-links';
    WB.$('open-settings').before(host);
    mount(host, Links, {}, 'the sidebar');
    fit();
    WB.$('rail-toggle').addEventListener('click', toggle);
  });
})();

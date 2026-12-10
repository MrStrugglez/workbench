// The sidebar: a link for each view in the rail slot ({ id, label, icon, group, order, title }), grouped (top, Work,
// Watch, and the bottom), with what's live in each: the view's owner sets it with WB.rail.count (a number),
// WB.rail.gloop (a Gloop in a mood) or WB.rail.mark (a class on the link). It folds down to icons with the button at
// the bottom (remembered), and on narrow windows by itself.

(() => {
  const { html, signal, useEffect, useMemo, useRef, Html, Icon, mount } = WB.ui;
  const STORE = 'workbench.rail.collapsed';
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

  function setCollapsed(collapsed) {
    document.body.classList.toggle('rail-collapsed', collapsed);
    localStorage.setItem(STORE, collapsed ? '1' : '0');
    const toggle = WB.$('rail-toggle');
    toggle.title = collapsed ? 'Expand the sidebar' : 'Collapse the sidebar';
  }

  WB.on('view-shown', (name) => { shownView.value = name; });
  WB.on('ready', () => {
    const host = document.createElement('div');
    host.className = 'rail-links';
    WB.$('open-settings').before(host);
    mount(host, Links, {}, 'the sidebar');
    setCollapsed(localStorage.getItem(STORE) === '1');
    WB.$('rail-toggle').addEventListener('click', () => setCollapsed(!document.body.classList.contains('rail-collapsed')));
  });
})();

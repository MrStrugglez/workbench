// The sidebar: a link for each view in the rail slot ({ id, label, icon, group, order, title }), grouped (top, Work,
// Watch, and the bottom), with what's live in each: the view's owner sets it with WB.rail.count (a number),
// WB.rail.gloop (a Gloop in a mood) or WB.rail.mark (a class on the link). It folds down to icons with the button at
// the bottom (remembered), and on narrow windows by itself.

(() => {
  const STORE = 'workbench.rail.collapsed';
  const GROUPS = [['top', ''], ['work', 'Work'], ['watch', 'Watch'], ['bottom', '']];
  // What was set before the rail was drawn, applied once it is: 'view kind' → apply(link)
  const waiting = new Map();

  const link = (name) => document.querySelector(`.rail a[data-view="${CSS.escape(name)}"]`);

  function apply(name, kind, change) {
    const element = link(name);
    if (element) change(element);
    else waiting.set(`${name} ${kind}`, [name, change]);
  }

  function count(name, value, className, title) {
    apply(name, 'badge', (element) => {
      const badge = element.querySelector('.rail-badge');
      badge.textContent = value ? String(value) : '';
      badge.className = `rail-badge${value ? ` ${className}` : ''}`;
      badge.title = value ? title : '';
    });
  }

  // A Gloop in the badge, kept between updates so he keeps moving smoothly and only changes mood.
  function gloop(name, mood, value, title) {
    apply(name, 'badge', (element) => {
      const badge = element.querySelector('.rail-badge');
      if (!mood) {
        badge.innerHTML = '';
        badge.className = 'rail-badge';
        return;
      }
      if (!badge.querySelector('.gloop')) badge.innerHTML = `${WB.gloop.html(mood, { size: 18 })}<span class="rail-count"></span>`;
      WB.gloop.setMood(badge.querySelector('.gloop'), mood);
      badge.querySelector('.rail-count').textContent = value > 1 ? String(value) : '';
      badge.className = `rail-badge has-gloop${mood === 'waiting' ? ' needs-you' : ''}`;
      badge.title = title;
    });
  }

  function mark(name, className, on) {
    apply(name, `mark ${className}`, (element) => element.classList.toggle(className, on));
  }

  WB.rail = { count, gloop, mark, items: () => WB.slotItems('rail') };

  function linkHtml(item) {
    return `<a href="#${WB.esc(item.id)}" data-view="${WB.esc(item.id)}" title="${WB.esc(item.title || item.label)}">${WB.icon(item.icon)}`
      + `<span class="rail-label">${WB.esc(item.label)}</span><span class="rail-badge"></span></a>`;
  }

  function render() {
    const items = WB.rail.items();
    const html = GROUPS.map(([group, heading]) => {
      const inGroup = items.filter((item) => (item.group || 'work') === group);
      if (!inGroup.length) return group === 'bottom' ? '<div class="rail-gap"></div>' : '';
      const links = inGroup.map(linkHtml).join('');
      if (group === 'bottom') return `<div class="rail-gap"></div>${links}`;
      return `${heading ? `<div class="rail-section">${heading}</div>` : ''}${links}`;
    }).join('');
    WB.$('open-settings').insertAdjacentHTML('beforebegin', html);
    for (const [name, change] of waiting.values()) {
      if (link(name)) change(link(name));
    }
    waiting.clear();
  }

  function setCollapsed(collapsed) {
    document.body.classList.toggle('rail-collapsed', collapsed);
    localStorage.setItem(STORE, collapsed ? '1' : '0');
    const toggle = WB.$('rail-toggle');
    toggle.title = collapsed ? 'Expand the sidebar' : 'Collapse the sidebar';
  }

  WB.on('ready', () => {
    render();
    setCollapsed(localStorage.getItem(STORE) === '1');
    WB.$('rail-toggle').addEventListener('click', () => setCollapsed(!document.body.classList.contains('rail-collapsed')));
  });
})();

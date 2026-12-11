// The phone in Workbench's bar, on every view, and its panel (docs/ticket-revamp/specs/devices.md, "The panel"): the devices that are on, the
// usual ones that are off, and what's on each, with a camera, Stop app or Start. Beside the phone, how many devices have an app on them.
// Esc or a press beside it closes the panel, and the focus goes back to the phone.

(() => {
  const { html, signal, useRef, useState, useEffect, useLayoutEffect, useResource, useEscape, mount, Icon, Skeleton } = WB.ui;
  const D = WB.devices;
  const G = WB.devicesGroups;
  const WIDTH = 460;
  const open = signal(null); // the phone's button while the panel is open

  function Panel({ at }) {
    const box = useRef(null);
    const search = useRef(null);
    const [query, setQuery] = useState('');
    const state = useResource(D.list(null));
    const close = () => {
      open.value = null;
      if (at.isConnected) at.focus({ preventScroll: true });
    };
    useEscape(WB.ESCAPE.list, () => {
      if (search.current === document.activeElement && query) {
        setQuery('');
        return true;
      }
      close();
      return true;
    });
    useLayoutEffect(() => {
      const place = () => {
        const button = at.getBoundingClientRect();
        box.current.style.left = `${Math.max(8, Math.min(button.right - WIDTH, window.innerWidth - WIDTH - 12, button.left))}px`;
        box.current.style.top = `${button.bottom + 6}px`;
      };
      place();
      box.current.focus({ preventScroll: true });
      window.addEventListener('resize', place);
      return () => window.removeEventListener('resize', place);
    }, []);
    useEffect(() => {
      const beside = (event) => {
        if (!box.current?.contains(event.target) && !at.contains(event.target) && !event.target.closest('.backdrop, .toast, .menu')) open.value = null;
      };
      document.addEventListener('pointerdown', beside, true);
      return () => document.removeEventListener('pointerdown', beside, true);
    }, []);
    const filter = D.filter.value;
    const devices = state.data?.devices || [];
    const hits = query.trim() ? G.found(devices, query) : null;
    const view = hits ? null : G.panel(devices, { filter });
    const rows = (list, title = '') => list.map((device, n) => html`<${D.PanelRow} key=${device.id} device=${device} place=${`${title} ${n}`} close=${close} />`);
    let body = html`<${Skeleton} kind="rows" />`;
    if (state.data && hits) body = html`${rows(hits.rows)}${hits.more ? html`<p class="dv-note">${hits.more} more. Add a version, like "iphone 17 pro 26.5".</p>` : null}`;
    else if (state.data) {
      body = html`${view.sections.map((section) => html`<div class="dv-section" key=${section.title}><div class="dv-head">${section.title}</div>${rows(section.rows, section.title)}</div>`)}
        ${view.others ? html`<p class="dv-note">${view.others} others are off. Type a name to find one.</p>` : null}`;
    }
    return html`<div class="dv-panel" role="dialog" aria-label="Devices" tabindex="-1" ref=${box} style=${{ width: `${WIDTH}px` }}>
      <${D.Tools} filters=${G.filters(null)} filter=${filter} setFilter=${(id) => { D.filter.value = id; }} query=${query} setQuery=${setQuery} search=${search} />
      <div class="dv-list">${body}${Object.values(state.data?.errors || {}).map((words) => html`<p class="dv-note dv-failed" key=${words}>${words}</p>`)}</div></div>`;
  }

  function Phone() {
    const used = useResource(D.used).data;
    const count = Object.keys(used?.users || {}).length;
    const button = useRef(null);
    const shown = open.value;
    return html`<button type="button" class=${`icon-button dv-phone${shown ? ' open' : ''}`} ref=${button} aria-expanded=${shown ? 'true' : 'false'} aria-haspopup="dialog"
        title=${count ? `Devices: ${count} running an app` : 'Devices'} onClick=${() => { open.value = shown ? null : button.current; }}>
        <${Icon} name="device-phone" />${count ? html`<span class="dv-count">${count}</span>` : null}</button>
      ${shown ? html`<${Panel} at=${shown} />` : null}`;
  }

  WB.fill('bar', { id: 'devices', order: 45, always: true, render: (element) => mount(element, Phone, {}, 'the devices button') });
})();

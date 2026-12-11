// The device list on a ticket's Run screen (docs/ticket-revamp/specs/devices.md, "The picker"):
//   <WB.devices.Picker platforms chosen mine onChoose(device) onRun(device, { double }) />
// platforms: those the app builds for; chosen: the device Run will use; mine: the one this ticket's app is on. A press chooses, a double press
// or ↩ runs (Run decides whether it may), ↑ ↓ move and choose, also from the search box, / finds.

(() => {
  const { html, useState, useRef, useLayoutEffect, useResource, Icon, Skeleton } = WB.ui;
  const D = WB.devices;
  const G = WB.devicesGroups;

  function Tools({ filters, filter, setFilter, query, setQuery, search, look, made }) {
    return html`<div class="dv-tools">
      <div class="seg dv-seg" role="group" aria-label="Platform">${filters.map(([id, label]) => html`<button type="button" key=${id} class=${filter === id && !query ? 'on' : ''}
        aria-pressed=${filter === id && !query ? 'true' : 'false'} onClick=${() => { setFilter(id); setQuery(''); }}>${label}</button>`)}</div>
      <label class="dv-find"><${Icon} name="search" /><input ref=${search} placeholder="Find a device" aria-label="Find a device" title="/" value=${query}
        onInput=${(event) => setQuery(event.target.value)} /></label>
      ${look ? html`<button type="button" class="icon-button" title="Look for devices again" aria-label="Look for devices again" onClick=${look}><${Icon} name="refresh" /></button>` : null}
      <button type="button" class="button dv-new-button" title="New emulator or simulator" onClick=${() => D.openNew(filter === 'ios' ? 'ios' : 'android', made)}>
        <${Icon} name="plus" />New</button></div>`;
  }

  const NAMES = { android: 'Android', ios: 'iOS', macos: 'macOS', web: 'the web' };

  function NoDevices({ platforms, made }) {
    const said = (platforms || []).map((each) => NAMES[each]).filter(Boolean);
    const list = said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0] || 'no platform';
    return html`<div class="dv-none"><h2>No device to run on</h2><p>This app builds for ${list}. A device shows up here as soon as there is one.</p>
      <div class="dv-way"><span class="dv-glyph"><${Icon} name="device-phone" /></span><p>Plug a phone in<span>Android: turn on USB debugging in its developer options first.</span></p></div>
      <div class="dv-way"><span class="dv-glyph"><${Icon} name="plus" /></span><p>Make an emulator or a simulator<span>From the Android and iOS versions on this Mac.</span></p>
        <button type="button" class="button" onClick=${() => D.openNew(platforms?.includes('android') ? 'android' : 'ios', made)}>New device</button></div></div>`;
  }

  // ↑ ↓ move and choose; ↩ on a row runs.
  function useKeys(root, search, rows, chosen, onChoose, onRun, setQuery) {
    const latest = useRef({});
    latest.current = { rows, chosen, onChoose, onRun };
    useLayoutEffect(() => {
      const element = root.current;
      const press = (event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
        const { rows: now, chosen: at, onChoose: choose, onRun: run } = latest.current;
        const inSearch = event.target === search.current;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!now.length) return;
          event.preventDefault();
          const here = now.findIndex((device) => device.id === at);
          const next = now[Math.max(0, Math.min(now.length - 1, here + (event.key === 'ArrowDown' ? 1 : -1)))];
          choose(next);
          if (!inSearch) requestAnimationFrame(() => element.querySelector(`[data-device="${CSS.escape(next.id)}"] .dv-main`)?.focus());
        } else if (event.key === 'Enter' && !event.repeat && (inSearch || event.target.closest('.dv-main'))) {
          const device = now.find((each) => each.id === at);
          if (device) {
            event.preventDefault();
            run(device, { double: false });
          }
        } else if (event.key === 'Escape' && inSearch && search.current.value) {
          event.preventDefault();
          event.stopPropagation();
          setQuery('');
        }
      };
      element.addEventListener('keydown', press);
      return () => element.removeEventListener('keydown', press);
    }, []);
  }

  // `/` finds, while the focus is on the screen and not in a box.
  function useSlash(root, search) {
    useLayoutEffect(() => {
      const screen = root.current.closest('.tf-screen') || root.current;
      const press = (event) => {
        if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input, textarea, select, [contenteditable]')) return;
        event.preventDefault();
        event.stopPropagation();
        search.current?.focus();
      };
      screen.addEventListener('keydown', press);
      return () => screen.removeEventListener('keydown', press);
    }, []);
  }

  function Section({ section, rowProps, version, versions, setVersion }) {
    const rows = (list, small, column = '') => list.map((device, n) => html`<${D.PickRow} key=${device.id} ...${rowProps} device=${device} small=${small} place=${`${section.title} ${column}${n}`}
      chosen=${device.id === rowProps.chosen} />`);
    return html`<div class="dv-section"><div class="dv-head">${section.title}${section.columns && versions.length ? html`<span class="dv-versions" role="group" aria-label="iOS version">
        <span>iOS</span>${versions.map((each) => html`<button type="button" key=${each} class=${each === version ? 'on' : ''} onClick=${() => setVersion(each)}>${each.replace('iOS ', '')}</button>`)}</span>` : null}</div>
      ${section.columns ? html`<div class="dv-two">${section.columns.map((column, n) => html`<div key=${n}>${rows(column, true, `${n}:`)}</div>`)}</div>` : rows(section.rows, false)}</div>`;
  }

  function Picker({ platforms, chosen, mine, onChoose, onRun }) {
    const resource = D.list(platforms);
    const state = useResource(resource);
    const [query, setQuery] = useState('');
    const [version, setVersion] = useState(null);
    const root = useRef(null);
    const search = useRef(null);
    const filters = G.filters(platforms);
    const filter = filters.some(([id]) => id === D.filter.value) ? D.filter.value : 'all';
    const devices = state.data?.devices || [];
    const view = query.trim() ? null : G.picker(devices, { filter, version, chosen });
    const hits = query.trim() ? G.found(devices, query) : null;
    const rows = hits ? hits.rows : view.sections.flatMap((section) => section.rows);
    const made = (id) => onChoose({ id });
    useKeys(root, search, rows, chosen, onChoose, onRun, setQuery);
    useSlash(root, search);
    const rowProps = { chosen, mine, onChoose, onRun };
    const errors = Object.values(state.data?.errors || {});
    let body;
    if (!state.data) body = html`<${Skeleton} kind="rows" />`;
    else if (hits) {
      body = html`${hits.rows.map((device, n) => html`<${D.PickRow} key=${device.id} ...${rowProps} device=${device} place=${`found ${n}`} chosen=${device.id === chosen} />`)}
        ${hits.more ? html`<p class="dv-note">${hits.more} more. Add a version, like "iphone 17 pro 26.5".</p>` : hits.rows.length ? null : html`<p class="dv-note">No device has all those words.</p>`}`;
    } else if (!devices.length && !state.data.looking.length) body = html`<${NoDevices} platforms=${platforms} made=${made} />`;
    else {
      body = html`${view.sections.map((section) => html`<${Section} key=${section.title} section=${section} rowProps=${rowProps} version=${view.version} versions=${view.versions} setVersion=${setVersion} />`)}
        ${view.more.length ? html`<div class="dv-more-row">${view.more.map((each) => html`<button type="button" class="button" key=${each.platform} onClick=${() => { D.filter.value = each.platform; }}>${each.label}</button>`)}</div>` : null}`;
    }
    return html`<section class="dv-picker" aria-label="Devices" ref=${root}>
      <${Tools} filters=${filters} filter=${filter} setFilter=${(id) => { D.filter.value = id; }} query=${query} setQuery=${setQuery} search=${search} look=${D.lookAgain} made=${made} />
      <div class="dv-list">${body}${errors.map((words) => html`<p class="dv-note dv-failed" key=${words}>${words} <button type="button" class="link-button" onClick=${D.lookAgain}>Look again</button></p>`)}</div>
    </section>`;
  }

  Object.assign(D, { Picker, Tools });
})();

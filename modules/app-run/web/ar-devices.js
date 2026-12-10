// The device picker in the Run app bar (ar-pick.js): a quiet button in the bar's sentence ("Run dev on  iPhone 17 Pro")
// that opens a panel with My devices (the ones you starred, the same in every project) and a tab per platform the app
// builds for, where every device is and where you star them. Android lists what's plugged in, then its emulators; iOS
// what's plugged in, then a fold per iOS version (newest first, iPhones before iPads). Typing searches every platform.
// Keys: ↑↓ move, ←→ change tab, ↵ picks, ⇧↵ stars, Esc clears the search, then closes. The search box keeps the focus
// throughout, so the rows are options of its listbox (aria-activedescendant). An emulator or simulator's ⋯ menu starts,
// shuts down, cold-restarts or wipes it.

(() => {
  const { html, Icon, useSignal, useRef, useEffect, useLayoutEffect, useAction } = WB.ui;
  const A = WB.appRun;
  const TABS = { mine: ['My devices', 'star'], android: ['Android', 'android'], ios: ['iOS', 'apple'],
    desktop: ['Desktop', 'laptop'], web: ['Web', 'browser'] };
  const PLATFORM_TABS = Object.keys(TABS).slice(1);
  const BOOTS = ['emulator', 'simulator'];
  const KIND = { phone: 'Phone', iPhone: 'iPhone', emulator: 'Emulator', simulator: 'Simulator', Mac: 'This Mac',
    Windows: 'This PC', Linux: 'This PC', browser: 'Browser' };
  const PANEL_WIDTH = 440;
  const PANEL_HEIGHT = 460;

  const tabOf = (d) => (['macos', 'windows', 'linux'].includes(d.platform) ? 'desktop' : d.platform);
  const live = (d) => BOOTS.includes(d.kind) && d.running;
  const cold = (d) => BOOTS.includes(d.kind) && !d.running;
  const glyph = (d) => ({ tablet: 'tablet', browser: 'browser', desktop: d.platform === 'macos' ? 'laptop' : 'monitor' })[d.form] || 'phone';
  const detailOf = (d, inVersion) => [...new Set([KIND[d.kind] || d.kind, inVersion ? null : d.detail])].filter(Boolean).join(' · ');
  const cls = (...names) => names.filter(Boolean).join(' ');
  const keep = (event) => event.preventDefault();  // on mousedown: the search box keeps the focus

  const Glyph = ({ d }) => html`<span class="ar-dp-glyph" data-platform=${tabOf(d)}>
    <${Icon} name=${glyph(d)} />${live(d) ? html`<i class="ar-dp-live"></i>` : null}</span>`;

  function DevicePicker({ ticket, opts, found, choice }) {
    const open = useSignal(false);
    const seed = useSignal('');
    const trigger = useRef();
    const looking = !found.data && found.status !== 'failed';
    const device = found.data?.devices.find((d) => d.id === choice.device);
    const show = (query = '') => { seed.value = query; open.value = true; };
    const onKey = (event) => {
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) show();
      else if (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) show(event.key);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    const close = (refocus) => {
      open.value = false;
      if (refocus) trigger.current?.focus();
    };
    return html`<span class="ar-word">on</span>
      <button type="button" ref=${trigger} class=${cls('ar-dp-trigger', open.value && 'open')} aria-haspopup="listbox"
        aria-expanded=${open.value ? 'true' : 'false'} title="Where to run the app" onKeyDown=${onKey}
        onClick=${() => (open.value ? close(false) : show())}>
        ${device ? html`<${Glyph} d=${device} /><span class="ar-dp-tname">${device.name}</span><span class="ar-dp-tdetail">${device.detail}</span>`
          : html`<span class="ar-dp-tname ar-dim">${looking ? 'Looking for devices…' : 'Pick a device'}</span>`}
        ${looking ? html`<span class="spinner"></span>` : html`<${Icon} name="chevron" />`}
      </button>
      ${open.value ? html`<${Panel} ticket=${ticket} opts=${opts} found=${found} choice=${choice} seed=${seed.value}
        trigger=${trigger} onClose=${close} />` : null}`;
  }

  // My devices with what the listing says about them now; a starred one it no longer has is "missing".
  function myDevices(opts, list) {
    return A.pins.value.filter((p) => opts.platforms.includes(p.platform))
      .map((p) => list?.find((d) => d.id === p.id) || { ...p, running: false, missing: Boolean(list) });
  }

  function tabsFor(opts, list) {
    const has = (t) => (list ? list.some((d) => tabOf(d) === t) : opts.platforms.some((p) => tabOf({ platform: p }) === t));
    return ['mine', ...PLATFORM_TABS.filter(has)];
  }

  function Panel({ ticket, opts, found, choice, seed, trigger, onClose }) {
    const list = found.data?.devices;
    const mine = myDevices(opts, list);
    const tabs = tabsFor(opts, list);
    const chosen = list?.find((d) => d.id === choice.device);
    const tab = useSignal(mine.length ? 'mine' : (chosen && tabs.includes(tabOf(chosen)) ? tabOf(chosen) : tabs[1] || 'mine'));
    const query = useSignal(seed);
    const active = useSignal(null);
    const opened = useSignal({});
    const panel = useRef();
    const search = useRef();
    const again = useAction(() => A.devices(opts.folder).reload());
    const chore = (d, what) => A.manage(opts.folder, d, what);
    chore.closePanel = () => onClose(true);  // the wipe dialog sits under the panel
    usePlacement(panel, trigger, search);
    useCloseFromOutside(panel, trigger, onClose);

    const q = query.value.trim().toLowerCase();
    const rows = rowsOf(groupsFor(q ? 'search' : tab.value, list || [], q, mine, choice.device), q, opened.value);
    const keys = rows.filter((r) => !r.head).map((r) => r.key);
    const current = keys.includes(active.value) ? active.value : keys.includes(choice.device) ? choice.device : keys[0];
    useEffect(() => panel.current.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }), [current]);

    const pick = (d) => {
      if (d.missing) return;
      A.pick(ticket.project, 'device', d.id);
      onClose(true);
    };
    const fold = (group, isOpen) => { opened.value = { ...opened.value, [group.label]: !isOpen }; };
    const toTab = (t) => { tab.value = t; query.value = ''; active.value = null; };
    const onKey = (event) => {
      const at = keys.indexOf(current);
      const row = rows.find((r) => r.key === current);
      const n = keys.length;
      if (event.key === 'ArrowDown' && n) active.value = keys[(at + 1) % n];
      else if (event.key === 'ArrowUp' && n) active.value = keys[(at - 1 + n) % n];
      else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !query.value) {
        toTab(tabs[(tabs.indexOf(tab.value) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]);
      } else if (event.key === 'Enter' && row?.fold) fold(row.fold, row.isOpen);
      else if (event.key === 'Enter' && row?.d && event.shiftKey) A.togglePin(row.d);
      else if (event.key === 'Enter' && row?.d) pick(row.d);
      else if (event.key === 'Escape') {
        if (query.value) query.value = '';
        else onClose(true);
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };

    const refreshing = again.busy || (!list && found.status !== 'failed');
    return html`<div ref=${panel} class=${cls('ar-dp-panel', refreshing && 'is-refreshing')} data-tab=${q ? 'search' : tab.value}>
      <div class="ar-dp-search"><${Icon} name="search" />
        <input ref=${search} role="combobox" aria-expanded="true" aria-controls="ar-dp-list" aria-label="Search devices"
          aria-activedescendant=${current ? `ar-dp-${current}` : null} placeholder=${list ? `Search ${list.length} devices` : 'Search devices'}
          value=${query.value} onInput=${(event) => { query.value = event.target.value; active.value = null; }} onKeyDown=${onKey} /></div>
      <div class=${cls('ar-dp-tabs', q && 'is-searching')} role="tablist">${tabs.map((t) => html`
        <button type="button" role="tab" key=${t} class="ar-dp-tab" data-platform=${t} aria-selected=${t === tab.value ? 'true' : 'false'}
          onMouseDown=${keep} onClick=${() => toTab(t)}>
          <${Icon} name=${TABS[t][1]} />${TABS[t][0]}
          <span class="ar-dp-count">${t === 'mine' ? mine.length : list ? list.filter((d) => tabOf(d) === t).length : '·'}</span></button>`)}</div>
      <div class="ar-dp-list" id="ar-dp-list" role="listbox" aria-label="Devices">
        <${Body} found=${found} list=${list} mine=${mine} tab=${tab.value} q=${q} query=${query} rows=${rows} current=${current}
          active=${active} choice=${choice} pick=${pick} fold=${fold} chore=${chore} />
      </div>
      <div class="ar-dp-foot"><span><kbd>↑↓</kbd>move</span><span><kbd>↵</kbd>pick</span><span><kbd>⇧↵</kbd>star</span><span><kbd>esc</kbd>close</span>
        <button type="button" class="icon-button" title="Look for devices again" disabled=${again.busy} onMouseDown=${keep} onClick=${() => again.run()}>
          ${again.busy ? html`<span class="spinner"></span>` : html`<${Icon} name="refresh" />`}</button></div>
    </div>`;
  }

  function Body({ found, list, mine, tab, q, query, rows, current, active, choice, pick, fold, chore }) {
    if (found.status === 'failed' && !list) {
      return html`<div class="ar-dp-note error-text">Couldn't list the devices: ${found.error.message}</div>`;
    }
    if (!list && !(tab === 'mine' && mine.length) && !q) {
      return html`<div class="ar-dp-skel">${[1, 2, 3, 4, 5].map((i) => html`<span class="skeleton skeleton-row" key=${i}></span>`)}
        <span class="ar-dim small">Looking for devices… this takes a few seconds.</span></div>`;
    }
    if (q && !rows.length) {
      return html`<div class="ar-dp-note">No device matches “${query.value}”.
        <button type="button" class="link-button" onMouseDown=${keep} onClick=${() => { query.value = ''; }}>Clear the search</button></div>`;
    }
    if (tab === 'mine' && !mine.length && !q) return html`<${Welcome} list=${list || []} choice=${choice} pick=${pick} chore=${chore} />`;
    return rows.map((r) => {
      if (r.head) {
        return html`<div class="ar-dp-head" key=${r.key} data-platform=${r.head.platform}>
          ${r.head.platform ? html`<${Icon} name=${TABS[r.head.platform][1]} />` : null}${r.head.label}</div>`;
      }
      if (r.fold) {
        return html`<button type="button" tabindex="-1" role="option" id=${`ar-dp-${r.key}`} key=${r.key} aria-expanded=${r.isOpen ? 'true' : 'false'}
          class=${cls('ar-dp-fold', r.key === current && 'is-active')} onMouseDown=${keep}
          onMouseMove=${() => { active.value = r.key; }} onClick=${() => fold(r.fold, r.isOpen)}>
          <${Icon} name="chevron" />${r.fold.label}${r.fold.items.some(live) ? html`<i class="ar-dp-dot" title="One is running"></i>` : null}
          <span class="ar-dp-count">${r.fold.items.length}</span></button>`;
      }
      return html`<${Row} key=${r.key} d=${r.d} inVersion=${r.inVersion} active=${r.key === current} selected=${r.d.id === choice.device}
        onHover=${() => { active.value = r.key; }} onPick=${() => pick(r.d)} chore=${chore} />`;
    });
  }

  function Row({ d, inVersion, active, selected, onHover, onPick, chore }) {
    const pinned = A.isPinned(d.id);
    const doing = A.chores.value[d.id];
    const star = (event) => {
      event.stopPropagation();
      A.togglePin(d);
    };
    return html`<div role="option" id=${`ar-dp-${d.id}`} aria-selected=${selected ? 'true' : 'false'} aria-disabled=${d.missing ? 'true' : null}
        data-platform=${tabOf(d)} onMouseDown=${keep} onMouseMove=${onHover} onClick=${onPick}
        class=${cls('ar-dp-row', active && 'is-active', selected && 'is-selected', cold(d) && 'is-cold', d.missing && 'is-missing')}>
      <${Glyph} d=${d} />
      <span class="ar-dp-text"><span class="ar-dp-name">${d.name}</span>
        <span class="ar-dp-detail">${d.missing ? 'Not found on this Mac' : detailOf(d, inVersion)}</span></span>
      ${doing ? html`<span class="ar-dp-state is-doing"><span class="spinner"></span>${doing}</span>`
        : live(d) ? html`<span class="ar-dp-state is-up">Running</span>`
        : cold(d) && !d.missing ? html`<span class="ar-dp-state is-boot"><${Icon} name="power" />Boots first</span>` : null}
      ${BOOTS.includes(d.kind) && !d.missing && chore ? html`<${ChoreMenu} d=${d} busy=${Boolean(doing)} chore=${chore} />` : null}
      <button type="button" tabindex="-1" class=${cls('ar-dp-pin', pinned && 'is-pinned', A.justPinned.value === d.id && 'is-pop')}
        aria-pressed=${pinned ? 'true' : 'false'} title=${pinned ? 'Remove from My devices (⇧↵)' : 'Add to My devices (⇧↵)'}
        onMouseDown=${keep} onClick=${star}><${Icon} name="star" /></button>
      <span class="ar-dp-check">${selected ? html`<${Icon} name="check" />` : null}</span>
    </div>`;
  }

  // Start or shut down, restart from cold, or wipe (after asking): what Android Studio's Device Manager and Xcode's
  // Devices window do, one click from the device.
  function ChoreMenu({ d, busy, chore }) {
    const open = (event) => {
      event.stopPropagation();
      const up = d.running;
      WB.menu(event.currentTarget, [
        up ? { label: 'Shut down', icon: 'power', run: () => chore(d, 'stop') }
          : { label: 'Start', hint: 'Boots it without running the app', icon: 'play', run: () => chore(d, 'start') },
        { label: up ? 'Restart' : 'Cold boot', hint: up ? 'From cold: shut down, then a full boot' : 'A full boot, not from its snapshot',
          icon: 'refresh', run: () => chore(d, 'restart') },
        '-',
        { label: 'Wipe data…', hint: 'Back to as new', icon: 'x', danger: true, run: () => confirmWipe(d, chore) },
      ]);
    };
    return html`<button type="button" tabindex="-1" class="ar-dp-more" title=${`Start, shut down, restart or wipe this ${KIND[d.kind].toLowerCase()}`}
      aria-haspopup="menu" disabled=${busy} onMouseDown=${keep} onClick=${open}><${Icon} name="more" /></button>`;
  }

  function confirmWipe(d, chore) {
    const emulator = d.kind === 'emulator';
    chore.closePanel();
    WB.dialog({
      title: `Wipe ${WB.esc(d.name)}?`,
      body: `<p>Everything on it goes: installed apps, accounts, settings and files. It's back to as new.</p>
        <p class="muted small">${emulator ? 'The emulator shuts down, then starts again wiped.' : 'The simulator shuts down and is erased; it stays off until you run on it.'}</p>`,
      actions: [{ label: 'Wipe', danger: true, primary: true, run: () => { chore(d, 'wipe'); } }],
    });
  }

  // Before any star: what My devices is, and a few likely ones (the current, the running, the newest iPhone).
  function Welcome({ list, choice, pick, chore }) {
    const current = list.find((d) => d.id === choice.device);
    const newestIphone = list.find((d) => d.kind === 'simulator' && d.newest && d.form === 'phone');
    const picks = [...new Set([current, ...list.filter((d) => d.running), newestIphone])].filter(Boolean).slice(0, 4);
    return html`<div class="ar-dp-welcome">
        <span class="ar-dp-fan">${['phone', 'tablet', 'laptop'].map((form, i) => html`<span class="ar-dp-glyph" key=${form}
          data-platform=${['android', 'ios', 'desktop'][i]}><${Icon} name=${form} /></span>`)}</span>
        <strong>Keep the devices you build to here</strong>
        <p>Star a device in any platform tab and it shows up here, in every project.</p></div>
      ${picks.length ? html`<div class="ar-dp-head">Suggested</div>${picks.map((d) => html`<${Row} key=${d.id} d=${d}
        selected=${d.id === choice.device} onPick=${() => pick(d)} chore=${chore} />`)}` : null}`;
  }

  // The panel's groups: [{ label, platform?, fold?, open?, items }].
  function groupsFor(tab, list, q, mine, selected) {
    const byPlatform = (items) => PLATFORM_TABS.map((t) => ({ label: TABS[t][0], platform: t, items: items.filter((d) => tabOf(d) === t) }))
      .filter((g) => g.items.length);
    if (tab === 'search') {
      const words = q.split(/\s+/);
      const text = (d) => `${d.name} ${d.detail} ${KIND[d.kind] || ''} ${TABS[tabOf(d)][0]}`.toLowerCase();
      return byPlatform(list.filter((d) => words.every((w) => text(d).includes(w))));
    }
    if (tab === 'mine') {
      const groups = byPlatform(mine);
      return groups.length > 1 ? groups : groups.map((g) => ({ ...g, label: null }));
    }
    const here = list.filter((d) => tabOf(d) === tab);
    const plugged = { label: 'Plugged in', items: here.filter((d) => d.kind === 'phone' || d.kind === 'iPhone') };
    if (tab === 'android') return [plugged, { label: 'Emulators', items: here.filter((d) => d.kind === 'emulator') }].filter((g) => g.items.length);
    if (tab !== 'ios') return [{ items: here }];
    const sims = here.filter((d) => d.kind === 'simulator');
    const versions = [...new Set(sims.map((d) => d.detail))].map((version, i) => {
      const items = sims.filter((d) => d.detail === version).sort((a, b) => (a.form === 'tablet') - (b.form === 'tablet'));
      return { label: version, fold: true, items, open: i === 0 || items.some((d) => d.running || d.id === selected || A.isPinned(d.id)) };
    });
    return [plugged, ...versions].filter((g) => g.items.length);
  }

  // The groups as the list's rows: a heading or fold, then its devices (a fold's only while it's open, or searching).
  function rowsOf(groups, q, opened) {
    const rows = [];
    groups.forEach((g) => {
      const isOpen = !g.fold || Boolean(q) || (opened[g.label] ?? g.open);
      if (g.fold) rows.push({ key: `v:${g.label}`, fold: g, isOpen });
      else if (g.label) rows.push({ key: `h:${g.label}`, head: g });
      if (isOpen) g.items.forEach((d) => rows.push({ key: d.id, d, inVersion: g.fold }));
    });
    return rows;
  }

  // Under the trigger, its left edge with it; above it when there's more room there. Fixed height, so changing tab
  // never makes it jump.
  function usePlacement(panel, trigger, search) {
    useLayoutEffect(() => {
      const rect = trigger.current.getBoundingClientRect();
      const style = panel.current.style;
      const below = innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const up = below < 360 && above > below;
      style.left = `${Math.max(8, Math.min(rect.left - 6, innerWidth - PANEL_WIDTH - 8))}px`;
      style.height = `${Math.min(PANEL_HEIGHT, up ? above : below)}px`;
      if (up) {
        style.bottom = `${innerHeight - rect.top + 4}px`;
        panel.current.classList.add('is-up');
      } else {
        style.top = `${rect.bottom + 4}px`;
      }
      search.current.focus();
      search.current.setSelectionRange(search.current.value.length, search.current.value.length);
    }, []);
  }

  function useCloseFromOutside(panel, trigger, onClose) {
    useEffect(() => {
      // A device's ⋯ menu and the wipe dialog are drawn outside the panel, but they belong to it.
      const outside = (target) => !panel.current?.contains(target) && !trigger.current?.contains(target)
        && !target.closest?.('.menu, .backdrop');
      const press = (event) => outside(event.target) && onClose(false);
      const scroll = (event) => !panel.current?.contains(event.target) && onClose(false);
      const resize = () => onClose(false);
      document.addEventListener('mousedown', press);
      document.addEventListener('scroll', scroll, true);
      window.addEventListener('resize', resize);
      return () => {
        document.removeEventListener('mousedown', press);
        document.removeEventListener('scroll', scroll, true);
        window.removeEventListener('resize', resize);
      };
    }, []);
  }

  A.DevicePicker = DevicePicker;
})();

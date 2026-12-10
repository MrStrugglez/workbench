// The dropdown of My tickets: the filter, the groups, tickets nobody has, and its footer. Its other pages: my-tickets-pages.js.

(() => {
  const { html, useEffect, useRef, useResource, ActButton, ErrorPanel, Icon, Ago } = WB.ui;
  const T = WB.tickets;
  if (!T.newPage) return;
  const drop = T.drop;
  const { GROUPS, STATE_NAMES, projectOf, kindOf, beside, matchesFree, toHand } = T.my;
  const MOST_FREE = 5;
  const FREE_FROM = 2;
  const idOf = (key) => `mt-row-${key}`;
  const hasBoard = () => WB.slotItems('rail').some((view) => view.id === 'board');
  const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

  // Which rows show: all that match, but merged ones only unfolded (or the open one).
  const unfolded = () => drop.unfolded.value || Boolean(drop.typed.value);
  const isShown = (row) => row.group !== 'merged' || unfolded() || row.key === T.selectedKey.value;
  const inGroup = (id) => drop.shown().filter((row) => row.group === id);
  const choices = () => {
    const rows = GROUPS.flatMap(([id]) => inGroup(id)).filter(isShown).map((row) => row.key);
    return rows.length || !drop.typed.value ? rows : ['!new', ...(hasBoard() ? ['!board'] : [])];
  };

  // Choosing

  const inSight = (key, box) => {
    const row = document.getElementById(idOf(key))?.getBoundingClientRect();
    return Boolean(row) && row.bottom > box.top + 30 && row.top < box.bottom;
  };

  function move(by) {
    const keys = choices();
    if (!keys.length) return;
    const box = document.querySelector('.mt-scroll').getBoundingClientRect();
    const now = drop.chosen.peek();
    const lost = !keys.includes(now) || !inSight(now, box);
    const next = lost ? keys.find((key) => inSight(key, box)) || keys[0] : beside(keys, now, by);
    drop.chosen.value = next;
    document.getElementById(idOf(next))?.scrollIntoView({ block: 'nearest' });
  }

  function onKeyDown(event) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.isComposing) return;
    if (by) {
      event.preventDefault();
      move(by);
    } else if (event.key === 'Enter' && event.target.matches('.mt-filter input')) {
      event.preventDefault();
      if (choices().includes(drop.chosen.peek())) document.getElementById(idOf(drop.chosen.peek()))?.click();
    }
  }

  // Only a pointer that really moves chooses: rows also slide under one that's still.
  let pointer = '';
  function pointAt(event, key) {
    const now = `${event.screenX} ${event.screenY}`;
    if (now === pointer) return;
    pointer = now;
    drop.chosen.value = key;
  }

  function Choice({ id, class: className = '', onClick, children }) {
    const on = drop.chosen.value === id;
    return html`<button type="button" role="option" tabindex="-1" id=${idOf(id)} class=${`mt-row${on ? ' is-chosen' : ''} ${className}`} aria-selected=${on ? 'true' : 'false'}
      onPointerMove=${(event) => pointAt(event, id)} onClick=${onClick}>${children}</button>`;
  }

  // Rows

  function Row({ row, projects }) {
    const typed = drop.typed.value;
    const small = row.group === 'assigned' || row.group === 'merged';
    const project = projects ? html`<span class="mt-project"><${T.Found} text=${projectOf(row)} typed=${typed} /></span>` : null;
    const old = Boolean(T.mine.state.value.data?.problem);
    const enter = drop.chosen.value === row.key ? html`<span class="mt-enter" aria-hidden="true">↩</span>` : null;
    const open = row.key === T.selectedKey.value;
    return html`<${Choice} id=${row.key} class=${`${small ? 'is-small' : ''}${open ? ' is-open' : ''}`} onClick=${() => drop.go(row.key)}>
      ${small ? null : html`<span class="mt-top"><${T.StateChips} state=${row.state} old=${old}><${T.Found} text=${STATE_NAMES[row.state]} typed=${typed} /><//>${project}</span>`}
      <span class="mt-title"><em><${T.Found} text=${`#${row.iid}`} typed=${typed} /></em> <${T.Found} text=${row.title} typed=${typed} />${small ? project : null}</span>
      ${row.group === 'assigned' ? enter : html`<span class="mt-foot"><${T.NextStep} row=${row} typed=${typed} />${small ? null : html`<${T.Running} row=${row} typed=${typed} />`}${enter}</span>`}<//>`;
  }

  function Merged({ rows, all, problem }) {
    const ready = toHand(T.rows());
    const waiting = all.length && all.every((row) => kindOf(row) === 'testing');
    const open = unfolded();
    const name = html`<${T.StateChips} state="merged" old=${Boolean(problem)} /><span class="mt-count">${all.length}</span>`;
    return html`<div class="mt-heading mt-merged">${drop.typed.value ? html`<span class="mt-fold">${name}</span>` : html`<button type="button" class="mt-fold" aria-expanded=${open ? 'true' : 'false'}
        onClick=${() => { drop.unfolded.value = !open; }}><${Icon} name="chevron" />${name}</button>`}
      ${drop.typed.value ? null : ready.length ? html`<button type="button" class="link-button" disabled=${Boolean(problem)} title=${problem ? 'Can’t reach GitLab now' : null}
        onClick=${() => { drop.page.value = 'hand'; }}>Hand ${ready.length} to testing…</button>` : waiting ? html`<span class="muted">All handed over</span>` : null}</div>
      ${rows}`;
  }

  function Groups({ problem }) {
    const projects = new Set(T.rows().filter((row) => row.group).map((row) => row.project)).size > 1;
    return GROUPS.map(([id, name]) => {
      const all = inGroup(id);
      if (!all.length) return null;
      const rows = all.filter(isShown).map((row) => html`<${Row} key=${row.key} row=${row} projects=${projects} />`);
      if (id === 'merged') return html`<section key=${id} role="group" aria-label=${name} class="mt-last"><${Merged} rows=${rows} all=${all} problem=${problem} /></section>`;
      return html`<section key=${id} role="group" aria-label=${name}><div class="mt-heading">${id === 'assigned' ? html`<${T.StateChips} state="assigned" old=${Boolean(problem)} />` : html`<b>${name}</b>`}
        <span class="mt-count">${all.length}</span></div>${rows}</section>`;
    });
  }

  // New ticket, in the one project your tickets are in, else in the one you pick.

  function newTicket(button, title = '') {
    const found = T.rows().length ? T.rows() : T.projects.get().data || [];
    const projects = [...new Set(found.map((each) => each.project).filter(Boolean))];
    const write = (project) => {
      drop.hide();
      WB.newTicket(project, [], null, { title, mine: true });
    };
    if (!projects.length) WB.toast('No project to make it in: add a clone in Settings first.');
    else if (projects.length === 1) write(projects[0]);
    else WB.menu(button, projects.map((project) => ({ label: `In ${project.split('/').pop()}`, hint: project, icon: 'plus', run: () => write(project) })));
  }
  const toBoard = () => {
    drop.hide();
    location.hash = '#board';
  };

  function Nothing() {
    const typed = drop.typed.value.trim();
    return html`<p class="mt-says-so">None of your tickets match “${typed}”.</p>
      <${Choice} id="!new" class="is-act" onClick=${(event) => newTicket(event.currentTarget, typed)}><${Icon} name="plus" /><span>New ticket “${typed}”</span><//>
      ${hasBoard() ? html`<${Choice} id="!board" class="is-act" onClick=${toBoard}><${T.Columns} /><span>Look on the Board</span><//>` : null}`;
  }

  // Tickets nobody has

  function Free({ problem }) {
    const typed = drop.typed.value;
    const state = useResource(T.free);
    const mine = new Set(T.rows().map((row) => row.key));
    const found = (state.data || []).filter((ticket) => !mine.has(WB.ticketKey(ticket)) && matchesFree(ticket, typed)).slice(0, MOST_FREE);
    if (state.status === 'failed') return html`<p class="mt-says-so">Couldn’t look for tickets nobody has.</p>`;
    if (!found.length) return null;
    const take = async (ticket) => {
      await T.take(ticket);
      await WB.reloadTickets();
      drop.arrange();
      drop.chosen.value = WB.ticketKey(ticket);
      T.free.reload().catch((error) => WB.quiet(error, 'looking for tickets nobody has'));
      document.querySelector('.mt-filter input')?.focus();
    };
    return html`<section aria-label="On the Board, not yours"><div class="mt-heading"><b>On the Board, not yours</b></div>
      ${found.map((ticket) => html`<div class="mt-free" key=${WB.ticketKey(ticket)}><span class="mt-title"><em><${T.Found} text=${`#${ticket.iid}`} typed=${typed} /></em> <${T.Found} text=${ticket.title} typed=${typed} /></span>
        <${ActButton} class="button small mt-take" task=${() => take(ticket)} busy="Assigning…" error="below" disabled=${Boolean(problem)} title=${problem ? 'Can’t reach GitLab now' : 'On GitLab, where everyone sees it'}>Assign to me<//></div>`)}</section>`;
  }

  // Trouble and first load

  const TROUBLE = { network: 'Can’t reach GitLab.', login: 'Not logged in to GitLab.' };

  function OldNote({ problem, at }) {
    const today = new Date(at).toDateString() === new Date().toDateString();
    return html`<div class="mt-old" role="status"><${Icon} name="cloud-off" /><span title=${problem.message}>${TROUBLE[problem.kind] || 'GitLab didn’t answer.'} States are from ${today ? clock(at) : new Date(at).toLocaleDateString()}, <${Ago} at=${at} />.
      ${problem.command ? html` Run <code>${problem.command}</code>` : null}</span><${ActButton} class="link-button" task=${() => WB.reloadTickets()}>Try again<//></div>`;
  }

  const Getting = () => html`<div aria-busy="true"><p class="mt-says-so">Getting your tickets from GitLab</p>
    ${[[88, 300], [96, 210], [80, 320], [90, 250], [84, 280]].map(([state, title]) => html`<div class="mt-ghost" key=${title}><i style=${{ width: `${state}px` }}></i><i style=${{ width: `${title}px` }}></i><i></i></div>`)}</div>`;

  function Body({ state }) {
    const { data } = state;
    const failed = data && !data.at ? data.problem : state.status === 'failed' && !data ? state.error : null;
    if (failed) return html`<div class="mt-failed"><${ErrorPanel} error=${failed} title="Couldn’t get your tickets" retry=${() => WB.reloadTickets()} /></div>`;
    if (!data?.at || !drop.ready()) return html`<${Getting} />`;
    const typed = drop.typed.value;
    const rows = drop.shown();
    const { problem } = data;
    return html`${problem ? html`<${OldNote} problem=${problem} at=${data.at} />` : null}
      <div role="listbox" id="mt-list" aria-label="My tickets">
        ${typed ? null : !rows.length ? html`<p class="mt-says-so">No open tickets assigned to you.</p>` : inGroup('yours').length ? null : html`<p class="mt-says-so">Nothing needs you.</p>`}
        ${typed && !rows.length ? html`<${Nothing} />` : html`<${Groups} problem=${problem} />`}</div>
      ${typed.trim().length >= FREE_FROM ? html`<${Free} problem=${problem} />` : null}`;
  }

  function Filter() {
    const input = useRef(null);
    const previous = drop.previous();
    const { chosen, typed } = drop;
    useEffect(() => input.current.focus({ preventScroll: true }), []);
    const clear = () => {
      drop.type('');
      input.current.focus();
    };
    return html`<div class="mt-filter"><${Icon} name="search" /><input ref=${input} type="text" role="combobox" aria-expanded="true" aria-controls="mt-list" aria-label="Filter your tickets"
        aria-activedescendant=${chosen.value ? idOf(chosen.value) : null} autocomplete="off" spellcheck=${false} placeholder=${previous ? `Filter, or Return to go back to #${previous.iid}` : 'Filter'}
        value=${typed.value} onInput=${(event) => drop.type(event.target.value)} />
      ${typed.value ? html`<button type="button" class="icon-button" title="Clear (Esc)" onClick=${clear}><${Icon} name="x" /></button>` : null}</div>`;
  }

  function List() {
    const state = useResource(T.mine);
    useResource(T.projects);
    const known = Boolean(state.data?.at);
    const nothing = known && drop.typed.value && !drop.shown().length;
    return html`<div class="mt-page" onKeyDown=${onKeyDown}><${Filter} /><div class="mt-scroll"><${Body} state=${state} /></div>
      ${nothing ? null : html`<footer class="mt-footer"><button type="button" disabled=${!known} title=${known ? null : 'Once GitLab has answered'} onClick=${(event) => newTicket(event.currentTarget)}><${Icon} name="plus" />New ticket</button>
        ${hasBoard() ? html`<button type="button" onClick=${toBoard}><${T.Columns} />Board</button>` : null}<span class="spacer"></span>
        <button type="button" class="mt-quiet" title="Use the old page" onClick=${T.switchPage}>Old page</button>
        <button type="button" onClick=${() => { drop.page.value = 'how'; }}>How states work</button></footer>`}</div>`;
  }

  T.DropPage = () => html`<${{ list: List, hand: T.HandPage, how: T.HowPage }[drop.page.value]} />`;
})();

// The Board view: a project's board with everyone's open tickets, to see how work is moving and pick up tickets
// nobody has yet. Drag a card to another column to move it (its column label swaps, as on GitLab), or onto Closed (or
// press its ×) to close it. New ticket drafts one with Claude. Every project shows its own board, read from GitLab.
// Once the board has drawn, each card's age in its column arrives (WB.boardAges). New ticket and closing come from
// the board.writes slot (tickets fills it); a change to one of your tickets is told with 'tickets-changed'.

(() => {
  const PROJECT_KEY = 'workbench.boardProject';
  const REFRESH_MS = 60000;
  const state = { element: null, projects: [], project: null, data: null, who: 'all', filter: '', busy: new Set(), timer: 0, call: 0, ages: null };

  // Loading

  async function loadProjects() {
    state.projects = await WB.api('/api/boards/projects');
    const selected = WB.selectedTicket()?.project;
    const saved = localStorage.getItem(PROJECT_KEY);
    state.project = [saved, selected, state.projects[0]].find((p) => p && state.projects.includes(p)) || null;
    renderBar();
    await loadBoard();
  }

  async function loadBoard() {
    if (!state.project) return renderColumnsMessage('No projects yet: tickets assigned to you and your clones show up here.');
    const call = ++state.call;
    if (!state.data) renderColumnsMessage('<span class="spinner"></span> Reading the board…');
    try {
      const data = await WB.api(`/api/boards/tickets?project=${encodeURIComponent(state.project)}`);
      if (call !== state.call || !state.element) return;
      state.data = data;
      renderColumns();
      loadAges(call);
    } catch (error) {
      if (call === state.call) renderColumnsMessage(`<span class="error-text">${WB.esc(error.message)}</span>`);
    }
  }

  // Ages come after the board, so they never hold it up; ages are extra, so the board works without them.
  async function loadAges(call) {
    try {
      const ages = await WB.boardAges.load(state.project);
      if (call !== state.call || !state.element) return;
      state.ages = ages;
      renderColumns();
    } catch {
    }
  }

  // Rendering

  function renderBar() {
    const bar = state.element.querySelector('.bv-bar');
    bar.innerHTML = `
      <select class="bv-project" data-project title="Project">${state.projects.map((p) => `<option value="${WB.esc(p)}"${p === state.project ? ' selected' : ''}>${WB.esc(projectLabel(p))}</option>`).join('')}</select>
      <div class="seg" data-who>
        ${[['all', 'Everyone'], ['mine', 'Mine'], ['free', 'Unassigned']].map(([key, label]) => `<button type="button" data-who="${key}" class="${state.who === key ? 'on' : ''}">${label}</button>`).join('')}
      </div>
      <input type="search" class="bv-filter" data-filter placeholder="Filter" value="${WB.esc(state.filter)}" autocomplete="off">
      <span class="spacer"></span>
      <span class="muted small" data-summary></span>
      ${writes() ? `<button type="button" class="button small primary" data-new-ticket${state.project ? '' : ' disabled'}>${WB.icon('plus')} New ticket</button>` : ''}
      <button type="button" class="icon-button" data-refresh title="Reload the board from GitLab">${WB.icon('refresh')}</button>`;
  }

  // A project shows by its name, with its group when another project has the same name.
  function projectLabel(path) {
    const name = path.split('/').pop();
    const twins = state.projects.filter((p) => p.split('/').pop().toLowerCase() === name.toLowerCase());
    return twins.length > 1 ? `${name} · ${path.split('/').slice(0, -1).join('/')}` : name;
  }

  function renderColumnsMessage(html) {
    const columns = state.element?.querySelector('.bv-columns');
    if (columns) columns.innerHTML = `<p class="empty">${html}</p>`;
  }

  const shown = (ticket) => (state.who === 'all' || (state.who === 'mine' ? ticket.mine : !ticket.assignees.length))
    && (!state.filter || `#${ticket.iid} ${ticket.title} ${ticket.assignees.map((a) => a.name).join(' ')}`.toLowerCase().includes(state.filter));

  function renderColumns() {
    const { columns, issues: tickets } = state.data;
    const steps = [{ name: 'open', label: 'Open', color: null }, ...columns.map((c) => ({ name: c.name, label: c.name, color: c.color }))];
    const visible = tickets.filter(shown);
    state.element.querySelector('.bv-columns').innerHTML = steps.map((step) => {
      const cards = visible.filter((t) => t.column === step.name);
      return `<section class="bv-col" data-column="${WB.esc(step.name)}"${step.color ? ` style="--col: ${WB.esc(step.color)}"` : ''}>
          <header class="bv-col-head"><span class="bv-dot"></span><span class="bv-col-name" title="${WB.esc(step.label)}">${WB.esc(step.label)}</span><span class="bv-count">${cards.length}</span></header>
          <div class="bv-cards">${cards.map(cardHtml).join('') || '<p class="bv-empty">Nothing here</p>'}</div>
        </section>`;
    }).join('') + `<section class="bv-col bv-closed" data-column="closed">
        <header class="bv-col-head">${WB.icon('x')}<span class="bv-col-name">Closed</span></header>
        <div class="bv-cards"><p class="bv-empty">Drop a ticket here to close it</p></div>
      </section>`;
    const free = tickets.filter((t) => !t.assignees.length).length;
    state.element.querySelector('[data-summary]').textContent = `${tickets.length} open · ${free} unassigned`;
  }

  function cardHtml(ticket) {
    const key = `${ticket.projectId}-${ticket.iid}`;
    const busy = state.busy.has(key);
    const who = ticket.assignees.length
      ? ticket.assignees.map((a) => `<span class="bv-avatar${ticket.mine ? ' bv-me' : ''}" title="${WB.esc(a.name)}">${WB.esc(initials(a.name))}</span>`).join('')
        + `<span class="bv-who">${WB.esc(ticket.mine ? 'You' : ticket.assignees[0].name)}${ticket.assignees.length > 1 ? ` +${ticket.assignees.length - 1}` : ''}</span>`
      : '<span class="bv-who muted">Unassigned</span>';
    const action = busy ? '<span class="spinner"></span>'
      : !ticket.assignees.length ? '<button type="button" class="button small primary" data-take>Pick up</button>'
      : ticket.mine ? '<button type="button" class="link-button small" data-open-ticket>Open</button>' : '';
    return `<article class="bv-card${ticket.mine ? ' bv-mine' : ''}${busy ? ' bv-busy' : ''}" draggable="${busy ? 'false' : 'true'}" data-key="${key}" title="#${ticket.iid} ${WB.esc(ticket.title)}">
        <div class="bv-top"><div class="bv-title"><span class="muted">#${ticket.iid}</span> ${WB.esc(ticket.title)}</div>${WB.boardAges.html(state.ages, ticket)}</div>
        ${busy || !writes() ? '' : `<button type="button" class="icon-button bv-close" data-close title="Close #${ticket.iid}">${WB.icon('x')}</button>`}
        ${ticket.labels.length ? `<div class="bv-labels">${ticket.labels.slice(0, 3).map(WB.labelChip).join('')}${ticket.labels.length > 3 ? `<span class="muted small">+${ticket.labels.length - 3}</span>` : ''}</div>` : ''}
        <footer class="bv-foot">${who}<span class="bv-when muted">${WB.esc(WB.timeAgo(ticket.updatedAt))}</span>${action}</footer>
      </article>`;
  }

  const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('');
  const ticketByKey = (key) => state.data?.issues.find((t) => `${t.projectId}-${t.iid}` === key);

  // Actions

  async function move(ticket, column) {
    if (ticket.column === column) return;
    if (column === 'closed') return confirmClose(ticket);
    const key = `${ticket.projectId}-${ticket.iid}`;
    const from = ticket.column;
    ticket.column = column;
    state.busy.add(key);
    renderColumns();
    try {
      await WB.api('/api/board/move', { projectId: ticket.projectId, iid: ticket.iid, column });
      if (ticket.mine) WB.emit('tickets-changed');
    } catch (error) {
      ticket.column = from;
      WB.toast(WB.esc(error.message), 'error');
      loadBoard();
    }
    state.busy.delete(key);
    if (state.element) renderColumns();
  }

  // Tickets' New ticket and close, when something fills board.writes.
  const writes = () => WB.slotItems('board.writes')[0];

  function confirmClose(ticket) {
    if (!writes()) return;
    WB.callFill('board.writes', writes(), 'closeTicket', ticket, () => {
      if (state.data) state.data.issues = state.data.issues.filter((t) => t !== ticket);
      if (state.element) renderColumns();
      if (ticket.mine) WB.emit('tickets-changed');
    });
  }

  function newTicket() {
    WB.callFill('board.writes', writes(), 'newTicket', state.project, state.data?.columns || [], () => loadBoard());
  }

  async function take(ticket) {
    const key = `${ticket.projectId}-${ticket.iid}`;
    state.busy.add(key);
    renderColumns();
    try {
      await WB.api('/api/boards/take', { projectId: ticket.projectId, iid: ticket.iid });
      Object.assign(ticket, { mine: true, assignees: [{ name: 'You' }] });
      WB.toast(`#${ticket.iid} is yours. <a href="#t/${ticket.projectId}/${ticket.iid}">Open it</a>`);
      WB.emit('tickets-changed');
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
      loadBoard();
    }
    state.busy.delete(key);
    if (state.element) renderColumns();
  }

  // Events

  function onClick(event) {
    const target = event.target;
    const who = target.closest('[data-who]');
    if (who?.dataset.who && who.tagName === 'BUTTON') {
      state.who = who.dataset.who;
      state.element.querySelectorAll('[data-who] button').forEach((b) => b.classList.toggle('on', b === who));
      return state.data && renderColumns();
    }
    if (target.closest('[data-refresh]')) return loadBoard();
    if (target.closest('[data-new-ticket]')) return state.project && writes() && newTicket();
    const card = target.closest('.bv-card');
    if (!card) return;
    const ticket = ticketByKey(card.dataset.key);
    if (!ticket || state.busy.has(card.dataset.key)) return;
    if (target.closest('[data-take]')) return take(ticket);
    if (target.closest('[data-close]')) return confirmClose(ticket);
    if (ticket.mine) return WB.openTicket(ticket.projectId, ticket.iid);
    window.open(ticket.webUrl, '_blank', 'noopener');
  }

  function onChange(event) {
    if (!event.target.matches('[data-project]')) return;
    state.project = event.target.value;
    localStorage.setItem(PROJECT_KEY, state.project);
    Object.assign(state, { data: null, ages: null });
    loadBoard();
  }

  function onInput(event) {
    if (!event.target.matches('[data-filter]')) return;
    state.filter = event.target.value.trim().toLowerCase();
    if (state.data) renderColumns();
  }

  // Dragging a card: the column under it lights up; dropping moves the ticket there.
  function onDragStart(event) {
    const card = event.target.closest?.('.bv-card');
    if (!card) return;
    event.dataTransfer.setData('text/plain', card.dataset.key);
    event.dataTransfer.effectAllowed = 'move';
    requestAnimationFrame(() => card.classList.add('bv-dragging'));
  }

  function onDragOver(event) {
    const column = event.target.closest?.('.bv-col');
    if (!column) return;
    event.preventDefault();
    state.element.querySelectorAll('.bv-col.bv-drop').forEach((c) => c !== column && c.classList.remove('bv-drop'));
    column.classList.add('bv-drop');
  }

  function onDragEnd() {
    state.element?.querySelectorAll('.bv-col.bv-drop, .bv-card.bv-dragging').forEach((e) => e.classList.remove('bv-drop', 'bv-dragging'));
  }

  function onDrop(event) {
    const column = event.target.closest?.('.bv-col');
    onDragEnd();
    if (!column) return;
    event.preventDefault();
    const ticket = ticketByKey(event.dataTransfer.getData('text/plain'));
    if (ticket) move(ticket, column.dataset.column);
  }

  const LISTENERS = { click: onClick, change: onChange, input: onInput, dragstart: onDragStart, dragover: onDragOver, dragend: onDragEnd, drop: onDrop };

  WB.registerView('board', {
    mount(element) {
      state.element = element;
      element.innerHTML = '<div class="bv"><div class="bv-bar"></div><div class="bv-columns"><p class="empty"><span class="spinner"></span> Loading projects…</p></div></div>';
      Object.entries(LISTENERS).forEach(([name, fn]) => element.addEventListener(name, fn));
      loadProjects().catch((error) => renderColumnsMessage(`<span class="error-text">${WB.esc(error.message)}</span>`));
      state.timer = setInterval(() => {
        if (!document.hidden && !state.busy.size) loadBoard();
      }, REFRESH_MS);
    },
    unmount(element) {
      clearInterval(state.timer);
      Object.entries(LISTENERS).forEach(([name, fn]) => element.removeEventListener(name, fn));
      Object.assign(state, { element: null, data: null, ages: null, call: state.call + 1 });
    },
  });
})();

// The dashboard: a strip of headline numbers (needs you, in review, Claude's time and spend today), what needs you,
// every agent (and subagent) with what it is doing now and a strip of its last hour, token usage with breakdowns, and
// where your tickets stand (with your review of each MR, and what the dashboard.ticketRow slot adds to each). Mounted only while open; it asks for agents every few
// seconds and for the rest every fifteen, and stops when you leave.

(() => {
  WB.fill('rail', { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', group: 'top', order: 10,
                    title: 'Dashboard: what needs you, usage and ticket stages' });

  // The rail's Dashboard link counts the chats waiting for you.
  WB.on('chats-loaded', (chats) => {
    const waiting = chats.filter((c) => c.waiting > 0).length;
    WB.rail.count('dashboard', waiting, 'needs-you', `${waiting} chat${waiting === 1 ? ' needs' : 's need'} you`);
  });

  const AGENTS_EVERY_MS = 3000;
  const DASHBOARD_EVERY_MS = 15000;
  const AGENTS_WINDOW_MS = 3 * 3600 * 1000;
  const STRIP_MINUTES = 60;
  const RECENT_SUBAGENT_MS = 10 * 60 * 1000;
  const USAGE_RANGES = [['fiveHours', '5 hours'], ['today', 'Today'], ['week', '7 days']];
  const STAGES = [['todo', 'To do'], ['working', 'In progress'], ['review', 'Your review'], ['awaiting', 'With reviewers'], ['merged', 'Merged']];
  const PIPELINE_TAGS = { failed: ['bad', '✕ Pipeline'], running: ['busy', '● Pipeline'], pending: ['busy', '● Pipeline'] };

  const state = { element: null, timers: [], agents: [], now: Date.now(), dash: null,
    usageRange: localStorage.getItem('workbench.dash.usage') || 'today' };

  // Formatting

  function duration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))}s`;
    if (minutes < 60) return `${minutes}m`;
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  const money = (value) => (value >= 100 ? `$${Math.round(value)}` : `$${value.toFixed(2)}`);
  const tokens = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
  const ticketOf = (key) => WB.state.tickets?.find((t) => WB.ticketKey(t) === key);
  const ticketLabel = (key) => {
    const ticket = ticketOf(key);
    return ticket ? `#${ticket.iid} ${ticket.title}` : null;
  };
  const isLive = (agent) => agent.state !== 'idle';

  // Loading

  async function loadAgents() {
    try {
      const result = await WB.api(`/api/dashboard/agents?window=${AGENTS_WINDOW_MS}`);
      state.agents = result.list;
      state.now = result.now;
      renderAgents();
      renderKpis();
    } catch {
    }
  }

  async function loadDashboard() {
    loadRowFills();
    try {
      state.dash = await WB.api('/api/dashboard');
      renderAttention();
      renderUsage();
      renderTickets();
      renderKpis();
    } catch (error) {
      WB.$('dash-attention').innerHTML = `<p class="error-text">${WB.esc(error.message)}</p>`;
    }
  }

  // What fills add to each ticket row ({ id, order, load(), html(ticketKey) }) is extra: each row part fills in when
  // its load is done, and the tickets draw without it.
  function loadRowFills() {
    for (const item of WB.slotItems('dashboard.ticketRow')) {
      Promise.resolve(WB.callFill('dashboard.ticketRow', item, 'load')).then(() => {
        if (state.dash && WB.$('dash-tickets')) renderTickets();
      }).catch(() => {});
    }
  }

  // Headline numbers

  function renderKpis() {
    const host = WB.$('dash-kpis');
    if (!host) return;
    const waiting = state.dash?.attention.length ?? 0;
    const inReview = (state.dash?.stages || []).filter((s) => s.stage === 'review');
    const reviews = inReview.map((s) => WB.state.reviewStates[s.ticket]?.state);
    const awaiting = reviews.filter((r) => r === 'awaiting').length;
    const approved = reviews.filter((r) => r === 'approved').length;
    const onYou = inReview.length - awaiting - approved;
    const today = state.dash?.today;
    const usage = state.dash?.usage;
    const worked = today ? Object.values(today.minutes).reduce((sum, m) => sum + m, 0) : 0;
    const kpi = (tone, label, value, note) => `<div class="kpi tone-${tone}"><div class="kpi-label">${label}</div>
      <div class="kpi-value">${value}</div><div class="kpi-note">${note}</div></div>`;
    host.innerHTML = [
      state.dash ? kpi(waiting ? 'warn' : 'ok', 'Needs you', waiting ? `${waiting}` : 'All clear',
        waiting ? `${waiting === 1 ? 'thing is' : 'things are'} waiting on you` : 'nothing is waiting on you') : kpi('', 'Needs you', '…', ''),
      kpi(inReview.length && !onYou && !approved ? 'ok' : '', 'In review', state.dash ? `${inReview.length}` : '…',
        state.dash ? [awaiting && `${awaiting} awaiting colleagues`, approved && `${approved} ready to push`, onYou && `${onYou} to review yourself`]
          .filter(Boolean).join(' · ') || 'no open merge requests' : ''),
      kpi('', 'Claude worked today', today ? duration(worked * 60000) : '…',
        today ? `${today.sessions} chat${today.sessions === 1 ? '' : 's'} · ${today.filesEdited} file${today.filesEdited === 1 ? '' : 's'} edited` : ''),
      kpi('', 'Spent today', usage ? money(usage.today.cost) : '…', usage ? `${money(usage.fiveHours.cost)} in the last 5 hours` : ''),
    ].join('');
  }

  // Needs you

  function renderAttention() {
    const items = state.dash.attention;
    const card = WB.$('dash-attention-card');
    card.hidden = !items.length;
    WB.$('dash-attention').innerHTML = items.map((item) => {
      const where = WB.CHAT_PLACES[item.scope]?.label || ticketLabel(item.ticket) || item.title;
      const answer = (behavior, label, primary) => `<button class="button small${primary ? ' primary' : ''}" data-answer="${behavior}"
        data-chat="${WB.esc(item.chat)}" data-request="${WB.esc(item.requestId)}">${label}</button>`;
      const actions = {
        permission: answer('allow', 'Allow', true) + answer('deny', 'Deny', false),
        pipeline: `<a class="button small" href="${WB.esc(item.webUrl)}" target="_blank" rel="noopener">Open !${item.mr}</a>`,
      }[item.kind] || '';
      const what = {
        permission: `Wants to use ${WB.esc(item.tool)}: ${WB.esc(item.label)}`,
        ask: item.tool === 'ExitPlanMode' ? 'Has a plan for you to approve' : 'Is asking you a question',
        pipeline: `Pipeline failed on !${item.mr}`,
        question: `Asked about a review comment: ${WB.esc(item.label)}`,
      }[item.kind];
      return `<div class="need kind-${item.kind}">
        <span class="need-mark" aria-hidden="true">${item.kind === 'pipeline' ? '✕' : item.kind === 'permission' ? '!' : '?'}</span>
        <div class="need-text"><div class="need-what">${what}</div>
          <div class="need-where">${WB.esc(where || '')}${item.at ? ` · ${WB.esc(WB.timeAgo(item.at))}` : ''}</div></div>
        <div class="need-actions">${actions}<button class="button small" data-open="${WB.esc(WB.CHAT_PLACES[item.scope] ? item.scope : item.ticket || '')}">Open</button></div>
      </div>`;
    }).join('');
  }

  // Agents: working and waiting ones first, each with its last hour as a strip; idle ones folded underneath.

  function renderAgents() {
    const live = state.agents.filter(isLive).sort((a, b) => (a.state === 'waiting' ? -1 : 0) - (b.state === 'waiting' ? -1 : 0));
    const idle = state.agents.filter((a) => !isLive(a));
    WB.$('dash-agents-count').textContent = state.agents.length ? `${live.length} working · ${idle.length} idle` : '';
    WB.$('dash-agents').innerHTML = (live.length ? live.map(agentRow).join('') : '<p class="dash-calm">No agent is working right now.</p>')
      + (idle.length ? `<details class="idle-agents"${state.idleOpen ? ' open' : ''}><summary>Idle in the last 3 hours (${idle.length})</summary>
        ${idle.map(agentRow).join('')}</details>` : '');
  }

  function agentRow(agent) {
    const ticket = agent.ticket ? ticketLabel(agent.ticket) : null;
    const where = ticket || WB.CHAT_PLACES[agent.scope]?.label || (agent.project || agent.cwd || '').split('/').pop();
    const now = agent.state === 'waiting'
      ? `<span class="agent-doing waiting">Waiting for you: ${WB.esc(agent.waiting?.[0]?.label || 'a prompt')}</span>`
      : agent.state === 'working' && agent.activity
        ? `<span class="agent-doing">${WB.esc(agent.activity.label)}</span><span class="agent-for">${duration(state.now - agent.activity.at)}</span>`
        : `<span class="agent-doing idle">Idle ${WB.esc(WB.timeAgo(agent.lastAt))}</span>`;
    const subagents = agent.subagents.filter((s) => isLive(s) || state.now - (s.lastAt || 0) < RECENT_SUBAGENT_MS);
    const traced = WB.opensView(`#agents/${agent.id}`);
    return `<div class="agent state-${agent.state}${traced ? ' traced' : ''}" data-trace="${WB.esc(agent.id)}"${traced ? ' title="Show what it did, step by step"' : ''}>
      <div class="agent-main">
        ${WB.gloop.html(WB.gloop.moodOf(agent), { size: 22, seed: WB.gloop.seedOf(agent.id) })}
        <div class="agent-name"><div class="agent-title" title="${WB.esc(agent.title)}">${WB.esc(agent.title)}</div>
          <div class="agent-where">${WB.esc(where || '')}<span class="app-tag">${WB.esc(agent.source || 'Claude')}</span></div></div>
        <div class="agent-now">${now}</div>
        ${strip(agent)}
      </div>
      ${subagents.map((s) => `<div class="subagent state-${s.state}" data-trace="${WB.esc(agent.id)}" data-sub="${WB.esc(s.id)}">
        ${WB.gloop.html(WB.gloop.moodOf(s), { size: 16, kind: 'sub', seed: WB.gloop.seedOf(s.id) })}
        <span class="sub-title" title="${WB.esc(s.title)}">${WB.esc(s.title)}</span>
        <span class="sub-now">${s.state === 'done' ? 'Done' : WB.esc(s.activity?.label || '')}</span></div>`).join('')}
    </div>`;
  }

  // One cell per minute of the last hour: filled while the agent (or any of its subagents) was busy that minute.
  function strip(agent) {
    const end = state.now;
    const start = end - STRIP_MINUTES * 60000;
    const busy = new Array(STRIP_MINUTES).fill(0);
    const segments = [...agent.segments, ...agent.subagents.flatMap((s) => s.segments)];
    for (const [from, to] of segments) {
      for (let t = Math.max(from, start); t < Math.min(to, end); t += 60000) busy[Math.floor((t - start) / 60000)] = 1;
    }
    if (agent.state === 'waiting' && agent.waiting?.[0]?.at) {
      for (let t = Math.max(agent.waiting[0].at, start); t < end; t += 60000) busy[Math.floor((t - start) / 60000)] = 2;
    }
    const active = busy.filter(Boolean).length;
    return `<div class="strip" title="Busy ${active} of the last ${STRIP_MINUTES} minutes">${busy.map((b) =>
      `<i class="${b === 2 ? 'w' : b ? 'b' : ''}"></i>`).join('')}</div>`;
  }

  // Usage

  function renderUsage() {
    const usage = state.dash.usage;
    const range = usage[state.usageRange];
    state.element.querySelectorAll('[data-usage]').forEach((b) => b.classList.toggle('on', b.dataset.usage === state.usageRange));
    const series = state.usageRange === 'week' ? usage.days : state.usageRange === 'today' ? usage.hours : lastHours(usage.hours, 5);
    WB.$('dash-usage').innerHTML = `
      <div class="usage-head">
        <div><div class="usage-total">${money(range.cost)}</div><div class="usage-note">at API prices · ${range.replies} replies</div></div>
        ${columns(series)}
      </div>
      <div class="usage-tokens">
        <span><strong>${tokens(range.output)}</strong> written</span>
        <span><strong>${tokens(range.input)}</strong> read new</span>
        <span><strong>${tokens(range.cacheRead)}</strong> from cache</span>
      </div>
      ${breakdown('By model', range.byModel, range.cost)}
      ${breakdown('By app', range.bySource, range.cost)}
      ${breakdown('By ticket or project', range.byWork.slice(0, 6), range.cost)}`;
  }

  const lastHours = (hours, count) => {
    const now = new Date().getHours();
    return hours.slice(Math.max(0, now - count + 1), now + 1);
  };

  function columns(series) {
    const most = Math.max(...series, 0.01);
    return `<div class="usage-columns" aria-hidden="true">${series.map((value) =>
      `<i style="height:${Math.max(value > 0 ? 8 : 3, (value / most) * 100)}%" title="${money(value)}"></i>`).join('')}</div>`;
  }

  function breakdown(title, rows, total) {
    if (!rows.length) return '';
    return `<div class="usage-group"><div class="usage-group-title">${title}</div>${rows.map(([name, cost]) => {
      const share = total ? (cost / total) * 100 : 0;
      return `<div class="usage-row" title="${WB.esc(name)}: ${money(cost)}">
        <span class="usage-name">${WB.esc(name)}</span>
        <span class="usage-bar"><i style="width:${Math.max(2, share)}%"></i></span>
        <span class="usage-share">${share < 1 ? '<1' : Math.round(share)}%</span><span class="usage-cost">${money(cost)}</span></div>`;
    }).join('')}</div>`;
  }

  const rerenderTickets = () => {
    if (!state.dash || !WB.$('dash-tickets')) return;
    renderTickets();
    renderKpis();
  };
  WB.on('review-states-loaded', rerenderTickets);
  WB.on('chats-loaded', rerenderTickets);

  // Tickets by stage, each line made of the same badges as the ticket list. With reviewers is the last step
  // Workbench takes a ticket to, so it's tinted green as there.

  const stageOf = (s) => (s.stage === 'review' && WB.state.reviewStates[s.ticket]?.state === 'awaiting' ? 'awaiting' : s.stage);

  function renderTickets() {
    const stages = state.dash.stages;
    WB.$('dash-tickets').innerHTML = STAGES.map(([stage, title]) => {
      const lines = stages.filter((s) => stageOf(s) === stage);
      if (!lines.length) return '';
      return `<div class="stage-group"><div class="stage-title stage-${stage}">${title}<span>${lines.length}</span></div>
        ${lines.map((line) => ticketLine(line, stage)).join('')}</div>`;
    }).join('') || '<p class="dash-calm">No tickets assigned to you.</p>';
  }

  function ticketLine(line, stage) {
    const ticket = ticketOf(line.ticket);
    const mr = ticket && (ticket.mergeRequests.find((m) => m.state === 'opened') || ticket.mergeRequests[0]);
    const [tone, label] = PIPELINE_TAGS[line.pipeline] || [];
    return `<button class="ticket-line st-${stage}" data-open="${WB.esc(line.ticket)}" data-tab="${stage === 'todo' ? 'ticket' : 'changes'}" title="#${line.iid} ${WB.esc(line.title)} · ${WB.esc(line.project)}">
      <span class="ticket-iid">#${line.iid}</span><span class="ticket-name">${WB.esc(line.title)}</span>
      ${ticket ? WB.ticketPlaceIcon?.(ticket) || '' : ''}
      ${WB.chatBadge(line.ticket)}
      ${stage === 'review' ? WB.reviewBadge(WB.state.reviewStates[line.ticket]) : ''}
      ${stage === 'awaiting' ? `<span class="ticket-done" title="Waiting on your colleagues' review">${WB.icon('check')}</span>` : ''}
      ${label ? `<span class="pipeline ${tone}">${label}</span>` : ''}
      ${mr ? WB.mrBadge(mr) : ''}
      ${WB.slotItems('dashboard.ticketRow').map((item) => WB.callFill('dashboard.ticketRow', item, 'html', line.ticket) || '').join('')}
      <span class="ticket-when muted">${WB.esc(WB.timeAgo(line.updatedAt))}</span>
    </button>`;
  }

  // Actions

  function open(target, tab) {
    if (!target) return;
    const place = WB.CHAT_PLACES[target];
    if (place) {
      location.hash = `#${place.view}`;
      return;
    }
    const [projectId, iid] = target.split('-');
    WB.openTicket(projectId, iid, tab);
  }

  async function onClick(event) {
    const answer = event.target.closest('[data-answer]');
    if (answer) {
      const pair = answer.parentElement.querySelectorAll(`[data-answer][data-request="${CSS.escape(answer.dataset.request)}"]`);
      pair.forEach((button) => { button.disabled = true; });
      try {
        await WB.api('/api/chat/answer', { chatId: answer.dataset.chat, requestId: answer.dataset.request, behavior: answer.dataset.answer });
      } catch (error) {
        WB.toast(WB.esc(error.message), 'error');
      }
      return loadDashboard();
    }
    const range = event.target.closest('[data-usage]');
    if (range) {
      state.usageRange = range.dataset.usage;
      localStorage.setItem('workbench.dash.usage', state.usageRange);
      return renderUsage();
    }
    if (event.target.closest('summary')) {
      state.idleOpen = !event.target.closest('details').open;
      return;
    }
    if (event.target.closest('a')) return;
    const trace = event.target.closest('[data-trace]');
    const traceHash = trace && `#agents/${trace.dataset.trace}${trace.dataset.sub ? `/${trace.dataset.sub}` : ''}`;
    if (traceHash && WB.opensView(traceHash)) {
      location.hash = traceHash;
      return;
    }
    const target = event.target.closest('[data-open]');
    if (target) open(target.dataset.open, target.dataset.tab);
  }

  // Mounting

  WB.registerView('dashboard', {
    mount(element) {
      state.element = element;
      element.innerHTML = `<div class="dash">
        <div class="kpis" id="dash-kpis"></div>
        <div class="dash-grid">
          <div class="dash-col">
            <section class="dash-card needs-card" id="dash-attention-card" hidden>
              <h2>Needs you</h2><div id="dash-attention"></div>
            </section>
            <section class="dash-card">
              <h2>Agents <span class="card-sub" id="dash-agents-count"></span></h2>
              <div id="dash-agents"><p class="dash-calm"><span class="spinner"></span> Looking for agents…</p></div>
            </section>
            <section class="dash-card">
              <h2>Your tickets</h2>
              <div id="dash-tickets"><p class="dash-calm"><span class="spinner"></span> Loading…</p></div>
            </section>
          </div>
          <div class="dash-col">
            <section class="dash-card">
              <div class="card-head"><h2>Usage</h2>
                <div class="seg">${USAGE_RANGES.map(([key, label]) => `<button data-usage="${key}">${label}</button>`).join('')}</div></div>
              <div id="dash-usage"><p class="dash-calm"><span class="spinner"></span> Counting tokens…</p></div>
            </section>
          </div>
        </div>
      </div>`;
      element.addEventListener('click', onClick);
      renderKpis();
      loadAgents();
      loadDashboard();
      WB.reloadReviewStates?.();
      state.timers = [setInterval(loadAgents, AGENTS_EVERY_MS), setInterval(loadDashboard, DASHBOARD_EVERY_MS)];
    },
    unmount(element) {
      state.timers.forEach(clearInterval);
      state.timers = [];
      element.removeEventListener('click', onClick);
      state.element = null;
    },
  });
})();

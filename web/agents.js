// The Agents view: a map of every agent of the last day, or a trace. The trace has a tree on the left (repo → ticket
// or branch → chat → subagents; arrow keys move through it) and the one you pick on the right: its turns, folded, each
// with the tool calls it made, how long they took and which failed, and subagents as cards at the call that started
// them. Chats are orange and subagents blue everywhere, as on the map. The pick lives in the address
// (#agents/<session> or #agents/<session>/<subagent>), so a link and Back open it. Mounted only while open.

(() => {
  WB.fill('rail', { id: 'agents', label: 'Agents', icon: 'agents', group: 'watch', order: 10, hash: ['agents/'],
                    title: "Agents: a map of every agent, and each one's trace" });

  // The rail's Agents link shows a Gloop while any Workbench chat works.
  WB.on('chats-loaded', (chats) => {
    const working = chats.filter((c) => c.state === 'working' || c.state === 'starting').length;
    WB.rail.gloop('agents', working ? 'tool' : null, working, `${working} Workbench chat${working === 1 ? ' is' : 's are'} working`);
  });

  const EVERY_MS = 3000;
  const WINDOW_MS = 24 * 3600 * 1000;
  const STORE = 'workbench.agents.filters';

  const state = {
    element: null, timers: [], agents: [], hidden: [], now: Date.now(), trace: null, traceKey: null, traceVersion: null,
    openTurns: new Set(), subOpen: {}, filters: { live: false, repo: '', search: '', ...JSON.parse(localStorage.getItem(STORE) || '{}') },
  };

  // Formatting

  function duration(ms) {
    if (ms == null || ms < 0) return '';
    if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const money = (value) => (value >= 100 ? `$${Math.round(value)}` : `$${value.toFixed(2)}`);
  const repoOf = (agent) => (agent.project || agent.cwd || 'Elsewhere').split('/').pop();
  const ticketOf = (key) => WB.state.tickets?.find((t) => WB.ticketKey(t) === key);
  const workOf = (agent) => {
    const place = WB.CHAT_PLACES[agent.scope];
    if (place) return { key: agent.scope, label: place.label, ticket: false };
    if (agent.ticket) {
      const ticket = ticketOf(agent.ticket);
      return { key: `t:${agent.ticket}`, label: ticket ? `#${ticket.iid} ${ticket.title}` : `#${agent.ticket.split('-')[1]} ${agent.branch || ''}`, ticket: true };
    }
    return { key: `b:${agent.branch || ''}`, label: agent.branch || 'No branch', ticket: false };
  };
  const isLive = (agent) => agent.state !== 'idle' && agent.state !== 'done';

  // The pick in the address

  // #agents is the map, #agents/trace the trace with nothing picked, #agents/<session>[/<subagent>] a pick.
  function modeFromHash() {
    return location.hash.slice(1).split('/')[1] ? 'trace' : 'map';
  }

  function pickFromHash() {
    const [, id, sub] = location.hash.slice(1).split('/');
    return { id: id && id !== 'trace' ? id : null, sub: sub || null };
  }

  function pick(id, sub) {
    const hash = `#agents/${id ? `${id}${sub ? `/${sub}` : ''}` : 'trace'}`;
    if (location.hash !== hash) location.hash = hash;
  }

  function onPickChanged() {
    const mode = modeFromHash();
    if (mode !== state.mode) showMode(mode);
    if (mode === 'map') return;
    const { id, sub } = pickFromHash();
    const key = id ? `${id}/${sub || ''}` : null;
    if (key) state.lastPick = { id, sub };
    if (key === state.traceKey) return;
    state.traceKey = key;
    closePreview();
    state.trace = null;
    state.traceVersion = null;
    state.openTurns = new Set();
    state.subOpen = {};
    renderTree();
    renderTrace();
    loadTrace(true);
  }

  // Loading

  async function loadAgents() {
    try {
      const result = await WB.api(`/api/agents?window=${WINDOW_MS}`);
      state.agents = result.agents;
      state.hidden = result.hidden || [];
      state.now = result.now;
      state.loaded = true;
      renderRepoOptions();
      renderCount();
      if (state.mode === 'map') renderMap();
      else {
        renderTree();
        renderTraceHead();
      }
    } catch {
    }
  }

  async function loadTrace(first) {
    const key = state.traceKey;
    if (!key) return;
    const [id, sub] = key.split('/');
    try {
      const trace = await WB.api(`/api/agents/trace?id=${encodeURIComponent(id)}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}`);
      if (key !== state.traceKey) return;
      const working = trace.turns.some((t) => t.status === 'working');
      if (!first && trace.version === state.traceVersion && !working) return;
      const previousCount = state.trace?.turns.length ?? 0;
      const lastWasOpen = state.openTurns.has(previousCount - 1);
      state.trace = trace;
      state.traceVersion = trace.version;
      if (first || (lastWasOpen && trace.turns.length > previousCount)) state.openTurns.add(trace.turns.length - 1);
      renderTrace(first);
    } catch (error) {
      if (key !== state.traceKey) return;
      state.trace = { error: error.message };
      renderTrace();
    }
  }

  // Map or trace

  function showMode(mode) {
    state.mode = mode;
    const host = WB.$('ag-body');
    if (!host) return;
    state.map?.destroy();
    state.map = null;
    state.element.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    if (mode === 'map') {
      host.className = 'ag-body map';
      state.map = WB.agentMap(host);
      state.traceKey = undefined;
      renderMap();
      return;
    }
    host.className = 'ag-body trace';
    host.innerHTML = `<aside class="ag-side"><div class="ag-tree" id="ag-tree" tabindex="0" aria-label="Agents (arrow keys move)">
        <p class="dash-calm ag-calm"><span class="spinner"></span> Looking for agents…</p></div></aside>
      <section class="ag-main">
        <header class="ag-trace-head" id="ag-trace-head"></header>
        <div class="ag-trace-body" id="ag-trace-body"></div>
        <button class="ag-jump" id="ag-jump" hidden>↓ Jump to now</button>
        <aside class="ag-preview" id="ag-preview" hidden></aside>
      </section>`;
    WB.$('ag-trace-body').addEventListener('scroll', renderJump);
    WB.$('ag-tree').addEventListener('keydown', onTreeKey);
    renderTree();
  }

  function renderCount() {
    const host = WB.$('ag-count');
    if (!host) return;
    const live = state.agents.filter(isLive).length;
    const hidden = state.hidden.length
      ? ` · <button class="link-button" data-unhide title="Show the chats you hid again">Show ${state.hidden.length} hidden</button>` : '';
    host.innerHTML = `${state.agents.length ? `${live} working · ${state.agents.length} in the last day` : ''}${hidden}`;
  }

  // Hiding a chat you don't care about (a quick test, say); the list lives in Workbench's config.
  async function setHidden(ids) {
    try {
      await WB.api('/api/config', { hiddenAgents: ids });
      await loadAgents();
    } catch (error) {
      WB.toast(WB.esc(error.message), 'error');
    }
  }

  // The map: tickets or branches in the middle (labelled with their repo), chats and subagents growing out of them,
  // with where each bubble takes you.

  function renderMap() {
    if (!state.map || !state.loaded) return;
    state.map.update(mapGraph(visibleAgents()));
  }

  const worst = (states) => (states.includes('waiting') ? 'waiting' : states.includes('working') ? 'working' : 'idle');

  function mapGraph(agents) {
    const nodes = [];
    const hubs = new Map();
    for (const agent of agents) {
      const repo = repoOf(agent);
      const work = workOf(agent);
      // A place's chats (the general Chat, Workbench) share one hub whatever folder they looked in.
      const hubId = WB.CHAT_PLACES[work.key] ? `h:${work.key}` : `h:${repo}|${work.key}`;
      if (!hubs.has(hubId)) hubs.set(hubId, { repo, work, agents: [] });
      hubs.get(hubId).agents.push(agent);

      const chatId = `c:${agent.id}`;
      nodes.push({
        id: chatId, kind: 'chat', parent: hubId, order: agent.startedAt, state: agent.state === 'done' ? 'idle' : agent.state,
        mood: moodOf(agent), tool: agent.activity?.kind, sublabel: nowLabel(agent),
        label: agent.title, title: agent.title,
        lines: [`<span class="app-tag">${WB.esc(agent.source || 'Claude')}</span> chat · ${WB.esc(work.label)}`, doingLine(agent),
          agent.subagents.length ? `${agent.subagents.length} subagent${agent.subagents.length === 1 ? '' : 's'}` : ''].filter(Boolean),
        actions: chatActions(agent),
      });
      for (const sub of agent.subagents) {
        nodes.push({
          id: `s:${agent.id}/${sub.id}`, kind: 'sub', parent: chatId, order: sub.startedAt, state: sub.state === 'done' ? 'idle' : sub.state,
          mood: moodOf(sub), tool: sub.activity?.kind,
          label: sub.title, title: sub.title,
          lines: [`${sub.type ? `<span class="app-tag">${WB.esc(sub.type)}</span> ` : ''}subagent of ${WB.esc(agent.title)}`, doingLine(sub)],
          actions: [{ label: 'Show trace', run: () => pick(agent.id, sub.id) }],
        });
      }
    }
    const hubOrder = [...hubs].sort(([, a], [, b]) => a.repo.localeCompare(b.repo)
      || Math.min(...a.agents.map((x) => x.startedAt || 0)) - Math.min(...b.agents.map((x) => x.startedAt || 0)));
    for (const [index, [hubId, hub]] of hubOrder.entries()) {
      const [projectId, iid] = hub.work.ticket ? hub.work.key.slice(2).split('-') : [];
      const ticket = hub.work.ticket ? ticketOf(hub.work.key.slice(2)) : null;
      const live = hub.agents.filter(isLive).length;
      const place = WB.CHAT_PLACES[hub.work.key];
      const hubState = worst(hub.agents.map((a) => a.state));
      nodes.push({
        id: hubId, kind: 'hub', order: index, sublabel: place ? `${hub.agents.length} chat${hub.agents.length === 1 ? '' : 's'}` : hub.repo, state: hubState,
        inner: iid ? `#${iid}` : '', icon: iid ? 'ticket' : place ? place.icon : 'branch',
        label: ticket ? ticket.title : hub.work.label, title: hub.work.label,
        lines: [place ? WB.esc(place.about) : `${iid ? 'Ticket' : 'Branch'} in ${WB.esc(hub.repo)}`,
          `${hub.agents.length} chat${hub.agents.length === 1 ? '' : 's'}${live ? ` · <strong>${live} working</strong>` : ''}`],
        actions: iid ? [{ label: 'Open ticket', run: () => WB.openTicket(projectId, iid, 'ticket') }]
          : place ? [{ label: `Open ${place.label}`, run: () => { location.hash = `#${place.view}`; } }] : [],
      });
    }
    const emptyText = state.agents.length ? 'No agent matches these filters.' : 'No agent has run in the last day.';
    return { nodes, emptyText };
  }

  // How a bubble on the map moves: by what the agent is doing right now.
  const moodOf = WB.gloop.moodOf;

  // The short line under a working chat's name on the map.
  function nowLabel(agent) {
    if (agent.state === 'waiting') return 'Waiting for you';
    if (agent.state !== 'working' || !agent.activity) return '';
    return `${agent.activity.label} · ${duration(state.now - agent.activity.at)}`;
  }

  function doingLine(agent) {
    if (agent.state === 'waiting') return `<span class="ag-doing waiting">Waiting for you: ${WB.esc(agent.waiting?.[0]?.label || 'a prompt')}</span>`;
    if (agent.state === 'working' && agent.activity) return `${WB.esc(agent.activity.label)} · ${duration(state.now - agent.activity.at)}`;
    if (agent.state === 'done') return 'Done';
    return `Idle ${WB.esc(WB.timeAgo(agent.lastAt))}`;
  }

  // Where the agent's chat opens in Workbench, or null when it has none here.
  function chatTarget(agent) {
    if (WB.CHAT_PLACES[agent.scope] && agent.chat) return { key: agent.scope, chatId: agent.chat };
    if (agent.ticket && agent.chat) return { key: agent.ticket, chatId: agent.chat };
    return null;
  }

  function chatActions(agent) {
    const actions = [{ label: 'Show trace', run: () => pick(agent.id) }];
    const target = chatTarget(agent);
    if (target) actions.push({ label: 'Open chat', run: () => WB.openChat(target) });
    actions.push({ label: 'Hide', run: () => setHidden([...state.hidden, agent.id]) });
    return actions;
  }

  // The tree

  function visibleAgents() {
    const { live, repo, search } = state.filters;
    const words = search.trim().toLowerCase();
    return state.agents.filter((agent) => {
      if (live && !isLive(agent)) return false;
      if (repo && repoOf(agent) !== repo) return false;
      if (!words) return true;
      const text = [agent.title, agent.branch, repoOf(agent), workOf(agent).label, agent.source,
        ...agent.subagents.map((s) => s.title)].join(' ').toLowerCase();
      return text.includes(words);
    });
  }

  function renderRepoOptions() {
    const select = WB.$('ag-repo');
    if (!select) return;
    const repos = [...new Set(state.agents.map(repoOf))].sort();
    if (state.filters.repo && !repos.includes(state.filters.repo)) repos.unshift(state.filters.repo);
    const wanted = ['', ...repos].join('\n');
    if (select.dataset.options !== wanted) {
      select.dataset.options = wanted;
      select.innerHTML = `<option value="">All repos</option>${repos.map((r) => `<option value="${WB.esc(r)}">${WB.esc(r)}</option>`).join('')}`;
    }
    select.value = state.filters.repo;
    select.ddSync?.();
  }

  function renderTree() {
    const host = WB.$('ag-tree');
    if (!host || !state.loaded) return;
    const agents = visibleAgents();
    if (!agents.length) {
      host.innerHTML = `<p class="dash-calm ag-calm">${state.agents.length ? 'No agent matches.' : 'No agent has run in the last day.'}</p>`;
      return;
    }
    const repos = new Map();
    for (const agent of agents) {
      const repo = repoOf(agent);
      const work = workOf(agent);
      if (!repos.has(repo)) repos.set(repo, new Map());
      const works = repos.get(repo);
      if (!works.has(work.key)) works.set(work.key, { ...work, agents: [] });
      works.get(work.key).agents.push(agent);
    }
    host.innerHTML = [...repos].map(([repo, works]) => `<div class="ag-repo">
      <div class="ag-repo-head"><span>${WB.esc(repo)}</span><span class="ag-n">${[...works.values()].reduce((n, w) => n + w.agents.length, 0)}</span></div>
      ${[...works.values()].map((work) => `<div class="ag-work">
        <div class="ag-work-head" title="${WB.esc(work.label)}">${work.ticket ? '' : '<span class="branch-icon"><svg class="icon"><use href="#i-branch"/></svg></span>'}<span>${WB.esc(work.label)}</span></div>
        ${work.agents.map(agentNode).join('')}
      </div>`).join('')}
    </div>`).join('');
  }

  function agentNode(agent) {
    const { id, sub } = pickFromHash();
    const subagents = agent.subagents.map((s) => node(s, agent.id, s.id === sub && agent.id === id, true)).join('');
    return node(agent, agent.id, agent.id === id && !sub, false) + (subagents ? `<div class="ag-subs">${subagents}</div>` : '');
  }

  function node(agent, sessionId, picked, isSub) {
    let now;
    if (agent.state === 'waiting') now = `<span class="ag-doing waiting">Waiting for you: ${WB.esc(agent.waiting?.[0]?.label || 'a prompt')}</span>`;
    else if (agent.state === 'working' && agent.activity) {
      now = `<span class="ag-doing">${WB.esc(agent.activity.label)}</span><span class="ag-for">${duration(state.now - agent.activity.at)}</span>`;
    } else if (agent.state === 'done') now = '<span class="ag-doing idle">Done</span>';
    else now = `<span class="ag-doing idle">Idle ${WB.esc(WB.timeAgo(agent.lastAt))}</span>`;
    const kind = isSub ? `<span class="kind-tag k-sub">${WB.esc(agent.type || 'Subagent')}</span>` : `<span class="kind-tag k-chat">${WB.esc(agent.source || 'Claude')}</span>`;
    return `<button class="ag-node${isSub ? ' sub' : ''}${picked ? ' on' : ''}" data-pick="${WB.esc(sessionId)}"${isSub ? ` data-sub="${WB.esc(agent.id)}"` : ''} tabindex="-1">
      ${orb(isSub ? 'sub' : 'chat', moodOf(agent))}
      <span class="ag-node-text">
        <span class="ag-title" title="${WB.esc(agent.title)}">${WB.esc(agent.title)}</span>
        <span class="ag-now">${kind}${now}</span>
      </span>
    </button>`;
  }

  // The small orb for a chat (orange) or subagent (blue), moving with what it's doing, as on the map.
  const orb = (kind, mood) => WB.gloop.html(mood, { size: kind === 'sub' ? 16 : 20, kind: kind === 'sub' ? 'sub' : 'agent' });

  // Arrow keys in the tree: up and down move between agents, left goes to a subagent's chat, right to a chat's first
  // subagent.
  function onTreeKey(event) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const items = [...WB.$('ag-tree').querySelectorAll('[data-pick]')];
    const index = items.findIndex((item) => item.classList.contains('on'));
    const current = items[index];
    let next = null;
    if (event.key === 'ArrowDown') next = items[Math.min(items.length - 1, index + 1)];
    else if (event.key === 'ArrowUp') next = items[Math.max(0, index - 1)];
    else if (event.key === 'ArrowLeft' && current?.dataset.sub) next = items.find((item) => item.dataset.pick === current.dataset.pick && !item.dataset.sub);
    else if (event.key === 'ArrowRight' && current && !current.dataset.sub) next = items[index + 1]?.dataset.sub ? items[index + 1] : null;
    if (index === -1) next = items[0];
    if (!next || next === current) return;
    next.scrollIntoView({ block: 'nearest' });
    pick(next.dataset.pick, next.dataset.sub);
  }

  // The trace

  function picked() {
    const { id, sub } = pickFromHash();
    const agent = state.agents.find((a) => a.id === id);
    const subagent = sub ? agent?.subagents.find((s) => s.id === sub) : null;
    return { id, sub, agent, subagent };
  }

  function renderTraceHead() {
    const host = WB.$('ag-trace-head');
    if (!host) return;
    const { id, sub, agent, subagent } = picked();
    if (!id) {
      host.innerHTML = '';
      return;
    }
    const shown = sub ? subagent : agent;
    const title = shown?.title || state.trace?.title || (sub ? 'Subagent' : 'Agent');
    const turns = state.trace?.turns || [];
    const busy = turns.reduce((sum, t) => sum + Math.max(0, t.end - t.at), 0);
    const failures = turns.reduce((sum, t) => sum + t.failures + subFailures(t.steps), 0);
    const facts = [
      shown?.source && !sub ? `<span class="app-tag">${WB.esc(shown.source)}</span>` : '',
      shown?.type ? `<span class="app-tag">${WB.esc(shown.type)}</span>` : '',
      agent && !sub ? WB.esc(`${repoOf(agent)} · ${workOf(agent).label}`) : '',
      turns.length ? `${turns.length} turn${turns.length === 1 ? '' : 's'} · busy ${duration(busy)}` : '',
      failures ? `<span class="error-text">${failures} failed call${failures === 1 ? '' : 's'}</span>` : '',
      shown?.cost ? money(shown.cost) : '',
      shown?.startedAt ? `started ${WB.esc(WB.timeAgo(shown.startedAt))}` : '',
    ].filter(Boolean).join('<span class="ag-sep">·</span>');
    const place = agent && WB.CHAT_PLACES[agent.scope];
    const open = agent && !sub && (place || agent.ticket)
      ? `<button class="button small" data-open="${WB.esc(place ? agent.scope : agent.ticket)}">Open ${place ? WB.esc(place.label) : 'ticket'}</button>` : '';
    host.innerHTML = `${breadcrumb(agent, subagent)}<div class="ag-head-row">
      ${orb(sub ? 'sub' : 'chat', shown ? moodOf(shown) : 'idle')}
      <span class="kind-tag ${sub ? 'k-sub' : 'k-chat'}">${sub ? 'Subagent' : 'Claude chat'}</span>
      <h2 title="${WB.esc(title)}">${WB.esc(title)}</h2>
      <div class="spacer"></div>${filesButton()}${open}
    </div><div class="ag-facts">${facts}</div>${sub ? '' : waitingBanner(agent)}`;
  }

  // The trace only reads the agent's log, so what it's waiting on is answered in its chat.
  function waitingBanner(agent) {
    if (agent?.state !== 'waiting' || !agent.chat || !chatTarget(agent)) return '';
    const labels = (agent.waiting || []).map((w) => w.label).filter(Boolean);
    return `<div class="ag-waiting">
      <span>Waiting for you: ${WB.esc(labels.join(' · ') || 'a prompt')}</span>
      <button class="button small primary" data-answer>Answer</button>
    </div>`;
  }

  // Where the picked agent sits: repo › ticket or branch › chat › subagent. Each step you can go to is a link.
  function breadcrumb(agent, subagent) {
    if (!agent) return '';
    const work = workOf(agent);
    const ticket = agent.ticket && !WB.CHAT_PLACES[agent.scope] ? agent.ticket : null;
    const parts = [
      `<button class="crumb" data-crumb-repo="${WB.esc(repoOf(agent))}" title="Show only this repo">${WB.esc(repoOf(agent))}</button>`,
      ticket ? `<button class="crumb" data-open="${WB.esc(ticket)}" title="Open the ticket">${WB.esc(work.label)}</button>`
        : `<span class="crumb plain">${WB.esc(work.label)}</span>`,
      subagent ? `<button class="crumb c-chat" data-pick="${WB.esc(agent.id)}" title="The chat that started this subagent">${WB.esc(agent.title)}</button>`
        : `<span class="crumb c-chat here">${WB.esc(agent.title)}</span>`,
      subagent ? `<span class="crumb c-sub here">${WB.esc(subagent.title)}</span>` : '',
    ].filter(Boolean);
    return `<nav class="crumbs" aria-label="Where this agent is">${parts.join('<span class="crumb-sep">›</span>')}</nav>`;
  }

  // "Jump to now" shows while the agent works and you've scrolled up from its latest step.
  function renderJump() {
    const button = WB.$('ag-jump');
    const host = WB.$('ag-trace-body');
    if (!button || !host) return;
    const working = state.trace?.turns?.some((t) => t.status === 'working');
    button.hidden = !working || host.scrollHeight - host.scrollTop - host.clientHeight < 160;
  }

  function jumpToNow() {
    const turns = state.trace?.turns || [];
    if (turns.length) state.openTurns.add(turns.length - 1);
    renderTrace();
    const host = WB.$('ag-trace-body');
    host.scrollTo({ top: host.scrollHeight, behavior: 'smooth' });
  }

  const subFailures = (steps) => steps.reduce((sum, s) => sum + (s.subagent
    ? s.subagent.steps.filter((x) => x.error).length + subFailures(s.subagent.steps) : 0), 0);

  function renderTrace(scrollToEnd) {
    renderTraceHead();
    const host = WB.$('ag-trace-body');
    if (!host) return;
    if (!state.traceKey) {
      host.innerHTML = '<p class="empty">Pick an agent on the left to see what it did.</p>';
      return;
    }
    if (!state.trace) {
      host.innerHTML = '<p class="dash-calm ag-calm"><span class="spinner"></span> Reading its log…</p>';
      return;
    }
    if (state.trace.error) {
      host.innerHTML = `<p class="empty error-text">${WB.esc(state.trace.error)}</p>`;
      return;
    }
    const atEnd = host.scrollHeight - host.scrollTop - host.clientHeight < 40;
    host.innerHTML = state.trace.turns.length
      ? state.trace.turns.map(turnBlock).join('')
      : '<p class="empty">Nothing in its log yet.</p>';
    if (scrollToEnd || atEnd) host.scrollTop = host.scrollHeight;
    renderJump();
  }

  const STATUS = {
    done: ['✓', 'Finished'], working: ['', 'Working'], interrupted: ['■', 'Stopped by you'], stopped: ['–', 'Ended without a reply'],
  };

  function turnBlock(turn, index) {
    const open = state.openTurns.has(index);
    const [mark, word] = STATUS[turn.status] || STATUS.stopped;
    const failures = turn.failures + subFailures(turn.steps);
    const calls = turn.steps.filter((s) => s.id).length;
    return `<div class="tr-turn st-${turn.status}${failures ? ' has-fail' : ''}">
      <button class="tr-turn-head" data-turn="${index}" aria-expanded="${open}">
        <span class="chev${open ? '' : ' collapsed'}"><svg class="icon"><use href="#i-chevron"/></svg></span>
        <span class="tr-mark st-${turn.status}" title="${word}">${turn.status === 'working' ? '<span class="spinner"></span>' : mark}</span>
        <span class="tr-prompt" title="${WB.esc(turn.prompt || '')}">${turn.prompt ? WB.esc(turn.prompt) : '<span class="muted">Carried on</span>'}</span>
        ${failures ? `<span class="tr-badge bad">${failures} failed</span>` : ''}
        <span class="tr-badge">${calls} call${calls === 1 ? '' : 's'}</span>
        <span class="tr-time" title="${WB.esc(new Date(turn.at).toLocaleString())}">${clock(turn.at)}</span>
        <span class="tr-dur">${duration(turn.end - turn.at)}</span>
      </button>
      ${open ? `<div class="tr-steps">${turn.prompt ? `<div class="tr-ask">${WB.esc(turn.prompt)}</div>` : ''}${turn.steps.map(stepRow).join('') || '<div class="tr-step muted">No tool calls.</div>'}</div>` : ''}
    </div>`;
  }

  function stepRow(step) {
    if (step.kind === 'compact') return `<div class="tr-step tr-note">${WB.esc(step.label)}</div>`;
    if (step.kind === 'write') return `<div class="tr-step tr-reply" title="${WB.esc(step.label)}"><span class="tr-kind k-write"></span><span class="tr-label">${WB.esc(step.label)}</span></div>`;
    const sub = step.subagent;
    const subOpen = sub && (state.subOpen[step.id] ?? sub.status === 'working');
    const mark = step.running ? '<span class="spinner"></span>' : step.error ? '<span class="tr-x">✕</span>' : step.interrupted ? '<span class="muted">■</span>' : '';
    const time = step.end != null ? duration(step.end - step.at) : '';
    const label = step.file
      ? `<button class="tr-label tr-file" data-preview="${WB.esc(step.file)}" title="Preview ${WB.esc(step.file)}">${fileIcon(step.file)}${WB.esc(step.label)}</button>`
      : `<span class="tr-label" title="${WB.esc(step.label)}">${WB.esc(sub ? `${sub.title || 'Subagent'}` : step.label)}</span>`;
    const head = `<span class="tr-kind k-${step.kind}" title="${WB.esc(step.name || step.kind)}"></span>
      ${label}
      ${sub ? `<span class="app-tag">${WB.esc(sub.type || 'subagent')}</span><span class="tr-badge">${sub.steps.filter((s) => s.id).length} calls</span>` : ''}
      <span class="tr-step-mark">${mark}</span>
      <span class="tr-time" title="${WB.esc(new Date(step.at).toLocaleString())}">${clock(step.at)}</span>
      <span class="tr-dur">${time}</span>`;
    const error = step.error ? `<pre class="tr-error">${WB.esc(step.error)}</pre>` : '';
    if (!sub) return `<div class="tr-step${step.error ? ' failed' : ''}">${head}</div>${error}`;
    return subCard(step, sub, subOpen, time, error);
  }

  // A subagent inside a chat's trace: its own blue card, so it's clear where it starts and ends.
  function subCard(step, sub, open, time, error) {
    const calls = sub.steps.filter((s) => s.id).length;
    const failed = sub.steps.filter((s) => s.error).length + subFailures(sub.steps);
    const status = sub.status === 'working' ? '<span class="spinner"></span>'
      : failed ? `<span class="tr-badge bad">${failed} failed</span>` : sub.status === 'done' ? '<span class="tr-ok">✓</span>' : '';
    return `<div class="tr-subcard${open ? ' open' : ''}${sub.status === 'working' ? ' live' : ''}">
      <button class="tr-subcard-head" data-sub-step="${WB.esc(step.id)}" aria-expanded="${open}">
        <span class="chev${open ? '' : ' collapsed'}"><svg class="icon"><use href="#i-chevron"/></svg></span>
        ${orb('sub', sub.status === 'working' ? 'tool' : 'idle')}
        <span class="kind-tag k-sub">${WB.esc(sub.type || 'Subagent')}</span>
        <span class="tr-subcard-title" title="${WB.esc(sub.title || '')}">${WB.esc(sub.title || 'Subagent')}</span>
        <span class="tr-badge">${calls} call${calls === 1 ? '' : 's'}</span>
        ${status}
        <span class="tr-time" title="${WB.esc(new Date(step.at).toLocaleString())}">${clock(step.at)}</span>
        <span class="tr-dur">${time}</span>
      </button>
      ${error}
      ${open ? `<div class="tr-subcard-body">${sub.steps.map(stepRow).join('') || '<div class="tr-step muted">No tool calls yet.</div>'}
        <a class="tr-subcard-open" href="#agents/${WB.esc(pickFromHash().id)}/${WB.esc(sub.id)}">Open this subagent on its own →</a></div>` : ''}
    </div>`;
  }

  // Previewing files the agent used: click a file step (or pick from Files) to see it beside the trace. Markdown is
  // rendered, images shown (click one to view it full-window), anything else as plain text. It's the file as it is
  // now, not as it was at that step.

  const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
  const MARKDOWN = /\.(md|markdown|mdx)$/i;
  const baseName = (path) => path.split('/').pop();
  const fileIcon = (path) => `<span class="file-glyph ${IMAGE.test(path) ? 'img' : MARKDOWN.test(path) ? 'md' : 'txt'}" aria-hidden="true"></span>`;

  // Every file in the trace (subagents' too), with how often it was read and changed, images and markdown first.
  function traceFiles() {
    const files = new Map();
    const walk = (steps) => {
      for (const step of steps) {
        if (step.file) {
          const entry = files.get(step.file) || { path: step.file, reads: 0, edits: 0, at: 0 };
          if (step.name === 'Read') entry.reads += 1;
          else entry.edits += 1;
          entry.at = Math.max(entry.at, step.at);
          files.set(step.file, entry);
        }
        if (step.subagent) walk(step.subagent.steps);
      }
    };
    for (const turn of state.trace?.turns || []) walk(turn.steps);
    const rank = (path) => (IMAGE.test(path) ? 0 : MARKDOWN.test(path) ? 1 : 2);
    return [...files.values()].sort((a, b) => rank(a.path) - rank(b.path) || b.at - a.at);
  }

  function filesButton() {
    const count = state.trace?.turns ? traceFiles().length : 0;
    return count ? `<button class="button small" data-files title="Preview the files this agent read or changed">Files <span class="ag-files-n">${count}</span></button>` : '';
  }

  function touched(entry) {
    return [entry.reads ? `read ${entry.reads}×` : '', entry.edits ? `changed ${entry.edits}×` : ''].filter(Boolean).join(' · ');
  }

  function showFiles() {
    const panel = WB.$('ag-preview');
    if (!panel) return;
    const files = traceFiles();
    state.preview = { list: true };
    panel.hidden = false;
    panel.innerHTML = `<div class="pv-head"><div class="pv-title"><strong>Files</strong><span class="muted small">${files.length} this agent used</span></div>
        <button class="icon-button" data-preview-close title="Close (Esc)"><svg class="icon"><use href="#i-x"/></svg></button></div>
      <div class="pv-body pv-list">${files.map((f) => `<button class="pv-file" data-preview="${WB.esc(f.path)}" title="${WB.esc(f.path)}">
        ${fileIcon(f.path)}<span class="pv-file-name">${WB.esc(baseName(f.path))}</span>
        <span class="pv-file-dir">${WB.esc(f.path.slice(0, -baseName(f.path).length).replace(/^\/Users\/[^/]+/, '~'))}</span>
        <span class="pv-file-use">${touched(f)}</span></button>`).join('') || '<p class="empty">No files yet.</p>'}</div>`;
  }

  async function showPreview(path) {
    const panel = WB.$('ag-preview');
    const { id, sub } = pickFromHash();
    if (!panel || !id) return;
    const entry = traceFiles().find((f) => f.path === path);
    state.preview = { path };
    const url = `/api/agents/file?id=${encodeURIComponent(id)}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}&path=${encodeURIComponent(path)}`;
    panel.hidden = false;
    panel.innerHTML = `<div class="pv-head">
        <button class="icon-button" data-files title="All files"><svg class="icon"><use href="#i-back"/></svg></button>
        <div class="pv-title">${fileIcon(path)}<strong title="${WB.esc(path)}">${WB.esc(baseName(path))}</strong>
          <span class="muted small" title="${WB.esc(path)}">${WB.esc(path.replace(/^\/Users\/[^/]+/, '~'))}${entry ? ` · ${touched(entry)}` : ''}</span></div>
        <a class="icon-button" href="vscode://file${encodeURI(path)}" title="Open in VS Code"><svg class="icon"><use href="#i-external"/></svg></a>
        <button class="icon-button" data-preview-close title="Close (Esc)"><svg class="icon"><use href="#i-x"/></svg></button>
      </div><div class="pv-body"><p class="dash-calm"><span class="spinner"></span> Loading…</p></div>`;
    const body = panel.querySelector('.pv-body');
    if (IMAGE.test(path)) {
      body.innerHTML = `<div class="markdown pv-image"><img src="${WB.esc(url)}" alt="${WB.esc(baseName(path))}"></div>`;
      return;
    }
    try {
      const response = await fetch(url, { cache: 'no-store' });
      const text = await response.text();
      if (state.preview?.path !== path) return;
      if (!response.ok) {
        body.innerHTML = `<p class="empty">${WB.esc(JSON.parse(text).error || 'Could not load it.')}</p>`;
        return;
      }
      body.innerHTML = MARKDOWN.test(path)
        ? `<div class="markdown pv-md">${WB.markdown(text)}</div>`
        : `<pre class="pv-code">${WB.esc(text)}</pre>`;
    } catch (error) {
      body.innerHTML = `<p class="empty error-text">${WB.esc(error.message)}</p>`;
    }
  }

  function closePreview() {
    state.preview = null;
    const panel = WB.$('ag-preview');
    if (panel) { panel.hidden = true; panel.innerHTML = ''; }
  }

  function onKey(event) {
    if (event.key === 'Escape' && state.preview && !document.querySelector('.viewer')) closePreview();
  }

  // Actions

  function saveFilters() {
    localStorage.setItem(STORE, JSON.stringify(state.filters));
    if (state.mode === 'map') renderMap();
    else renderTree();
  }

  function setFilter(name, value) {
    state.filters[name] = value;
    renderRepoOptions();
    saveFilters();
  }

  function onClick(event) {
    if (event.target.closest('[data-unhide]')) return setHidden([]);
    const preview = event.target.closest('[data-preview]');
    if (preview) return showPreview(preview.dataset.preview);
    if (event.target.closest('[data-files]')) return showFiles();
    if (event.target.closest('[data-preview-close]')) return closePreview();
    if (event.target.closest('#ag-jump')) return jumpToNow();
    const crumbRepo = event.target.closest('[data-crumb-repo]');
    if (crumbRepo) return setFilter('repo', crumbRepo.dataset.crumbRepo);
    const mode = event.target.closest('[data-mode]');
    if (mode) {
      if (mode.dataset.mode === 'map') location.hash = '#agents';
      else if (state.mode !== 'trace') pick(state.lastPick?.id, state.lastPick?.sub);
      return;
    }
    const node = event.target.closest('[data-pick]');
    if (node) {
      if (node.closest('#ag-tree')) WB.$('ag-tree').focus({ preventScroll: true });
      return pick(node.dataset.pick, node.dataset.sub);
    }
    const turn = event.target.closest('[data-turn]');
    if (turn) {
      const index = Number(turn.dataset.turn);
      if (state.openTurns.has(index)) state.openTurns.delete(index);
      else state.openTurns.add(index);
      return renderTrace();
    }
    const subStep = event.target.closest('[data-sub-step]');
    if (subStep) {
      state.subOpen[subStep.dataset.subStep] = subStep.getAttribute('aria-expanded') !== 'true';
      return renderTrace();
    }
    if (event.target.closest('[data-answer]')) return WB.openChat(chatTarget(picked().agent));
    const open = event.target.closest('[data-open]');
    if (open) {
      const place = WB.CHAT_PLACES[open.dataset.open];
      if (place) location.hash = `#${place.view}`;
      else WB.openTicket(...open.dataset.open.split('-'), 'ticket');
    }
  }

  function onInput(event) {
    if (event.target.id === 'ag-search') state.filters.search = event.target.value;
    else if (event.target.id === 'ag-live') state.filters.live = event.target.checked;
    else if (event.target.id === 'ag-repo') state.filters.repo = event.target.value;
    else return;
    saveFilters();
  }

  // Mounting

  WB.registerView('agents', {
    mount(element) {
      state.element = element;
      state.traceKey = undefined;
      state.mode = null;
      element.innerHTML = `<div class="ag">
        <div class="ag-toolbar">
          <div class="seg"><button data-mode="map">Map</button><button data-mode="trace">Trace</button></div>
          <input id="ag-search" type="search" placeholder="Search agents" autocomplete="off" value="${WB.esc(state.filters.search)}">
          <select id="ag-repo" title="Repo"><option value="">All repos</option></select>
          <label class="ag-live"><input id="ag-live" type="checkbox"${state.filters.live ? ' checked' : ''}> Live only</label>
          <div class="spacer"></div>
          <span class="muted small ag-count" id="ag-count"></span>
        </div>
        <div class="ag-body" id="ag-body"></div>
      </div>`;
      element.addEventListener('click', onClick);
      element.addEventListener('input', onInput);
      element.addEventListener('change', onInput);
      window.addEventListener('hashchange', onPickChanged);
      document.addEventListener('keydown', onKey);
      onPickChanged();
      loadAgents();
      state.timers = [setInterval(loadAgents, EVERY_MS), setInterval(() => loadTrace(false), EVERY_MS)];
    },
    unmount(element) {
      state.timers.forEach(clearInterval);
      state.timers = [];
      element.removeEventListener('click', onClick);
      element.removeEventListener('input', onInput);
      element.removeEventListener('change', onInput);
      window.removeEventListener('hashchange', onPickChanged);
      document.removeEventListener('keydown', onKey);
      state.preview = null;
      state.map?.destroy();
      state.map = null;
      state.element = null;
      state.trace = null;
      state.loaded = false;
    },
  });
})();

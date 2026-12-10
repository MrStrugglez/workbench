// The Agents view's Map mode: tickets or branches in the middle (labelled with their repo), chats and subagents
// growing out of them, with where each bubble takes you (agent-map.js draws it).

(() => {
  const { html, useState, useMemo, useEvery, Loaded } = WB.ui;
  const A = WB.agents;

  const worst = (states) => (states.includes('waiting') ? 'waiting' : states.includes('working') ? 'working' : 'idle');
  const waitingFor = (agent) => agent.waiting?.[0]?.label || 'a prompt';

  // The short line under a working chat's name on the map.
  function nowLabel(agent, now) {
    if (agent.state === 'waiting') return 'Waiting for you';
    if (agent.state !== 'working' || !agent.activity) return '';
    return `${agent.activity.label} · ${A.duration(now - agent.activity.at)}`;
  }

  function doingLine(agent, now) {
    if (agent.state === 'waiting') return html`<span class="ag-doing waiting">Waiting for you: ${waitingFor(agent)}</span>`;
    if (agent.state === 'working' && agent.activity) return `${agent.activity.label} · ${A.duration(now - agent.activity.at)}`;
    if (agent.state === 'done') return 'Done';
    return `Idle ${WB.timeAgo(agent.lastAt)}`;
  }

  function chatActions(agent, hidden) {
    const actions = [{ label: 'Show trace', run: () => A.pick(agent.id) }];
    const target = A.chatTarget(agent);
    if (target) actions.push({ label: 'Open chat', run: () => WB.openChat(target) });
    actions.push({ label: 'Hide', run: () => A.hide([...hidden, agent.id]) });
    return actions;
  }

  function agentNodes(agent, hubId, work, hidden, now) {
    const chatId = `c:${agent.id}`;
    const subs = agent.subagents;
    const nodes = [{
      id: chatId, kind: 'chat', parent: hubId, order: agent.startedAt, state: agent.state === 'done' ? 'idle' : agent.state,
      mood: A.moodOf(agent), tool: agent.activity?.kind, sublabel: nowLabel(agent, now), label: agent.title, title: agent.title,
      lines: [html`<span class="app-tag">${agent.source || 'Claude'}</span> chat · ${work.label}`, doingLine(agent, now),
        subs.length ? A.plural(subs.length, 'subagent') : ''].filter(Boolean),
      actions: chatActions(agent, hidden),
    }];
    for (const sub of subs) {
      nodes.push({
        id: `s:${agent.id}/${sub.id}`, kind: 'sub', parent: chatId, order: sub.startedAt, state: sub.state === 'done' ? 'idle' : sub.state,
        mood: A.moodOf(sub), tool: sub.activity?.kind, label: sub.title, title: sub.title,
        lines: [html`${sub.type ? html`<span class="app-tag">${sub.type}</span> ` : ''}subagent of ${agent.title}`, doingLine(sub, now)],
        actions: [{ label: 'Show trace', run: () => A.pick(agent.id, sub.id) }],
      });
    }
    return nodes;
  }

  function hubNode(hubId, hub, index) {
    const [projectId, iid] = hub.work.ticket ? hub.work.key.slice(2).split('-') : [];
    const ticket = hub.work.ticket ? A.ticketOf(hub.work.key.slice(2)) : null;
    const live = hub.agents.filter(A.isLive).length;
    const place = WB.CHAT_PLACES[hub.work.key];
    const chats = A.plural(hub.agents.length, 'chat');
    return {
      id: hubId, kind: 'hub', order: index, group: place ? '' : hub.repo, dock: !!place, sublabel: place ? chats : hub.repo, state: worst(hub.agents.map((a) => a.state)),
      inner: iid ? `#${iid}` : '', icon: iid ? 'ticket' : place ? place.icon : 'branch',
      label: ticket ? ticket.title : hub.work.label, title: hub.work.label,
      lines: [place ? place.about : `${iid ? 'Ticket' : 'Branch'} in ${hub.repo}`,
        html`${chats}${live ? html` · <strong>${live} working</strong>` : ''}`],
      actions: iid ? [{ label: 'Open ticket', run: () => WB.openTicket(projectId, iid, 'ticket') }]
        : place ? [{ label: `Open ${place.label}`, run: () => { location.hash = `#${place.view}`; } }] : [],
    };
  }

  function mapGraph(data, shown, now) {
    const nodes = [];
    const hubs = new Map();
    for (const agent of shown) {
      const repo = A.repoOf(agent);
      const work = A.workOf(agent);
      // A place's chats (the general Chat, Workbench) share one hub whatever folder they looked in.
      const hubId = WB.CHAT_PLACES[work.key] ? `h:${work.key}` : `h:${repo}|${work.key}`;
      if (!hubs.has(hubId)) hubs.set(hubId, { repo, work, agents: [] });
      hubs.get(hubId).agents.push(agent);
      nodes.push(...agentNodes(agent, hubId, work, data.hidden, now));
    }
    const first = (hub) => Math.min(...hub.agents.map((x) => x.startedAt || 0));
    const hubOrder = [...hubs].sort(([, a], [, b]) => a.repo.localeCompare(b.repo) || first(a) - first(b));
    for (const [index, [hubId, hub]] of hubOrder.entries()) nodes.push(hubNode(hubId, hub, index));
    const emptyText = data.agents.length ? 'No agent matches these filters.' : 'No agent has run in the last day.';
    return { nodes, emptyText };
  }

  // What working chats have been doing for ticks on while one works.
  function LiveMap({ data, tickets }) {
    const [tick, setTick] = useState(0);
    const filters = A.filters.value;
    const shown = useMemo(() => A.visibleAgents(data.agents), [data, filters]);
    useEvery(shown.some((a) => a.state === 'working') ? 3000 : 0, () => setTick((n) => n + 1));
    const graph = useMemo(() => mapGraph(data, shown, Date.now()), [data, shown, tick, tickets]);
    return html`<${A.AgentMap} graph=${graph} />`;
  }

  A.MapView = ({ tickets }) => html`<${Loaded} resource=${A.list} skeleton="cards" class="ag-map-loaded"
      failed="Couldn't look for agents">
    ${(data) => html`<${LiveMap} data=${data} tickets=${tickets} />`}
  <//>`;
})();

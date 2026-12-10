// The Dashboard's Agents card: working and waiting agents first, each with what it is doing now, its live subagents
// and its last hour as a strip; idle ones folded underneath. Each agent's Gloop is drawn once and only changes mood,
// so he keeps moving while the list refreshes every few seconds.

(() => {
  const { html, useState, useRef, useMemo, useEffect, Loaded, Html, Ago, Since } = WB.ui;
  const STRIP_MINUTES = 60;
  const RECENT_SUBAGENT_MS = 10 * 60 * 1000;
  const isLive = (agent) => agent.state !== 'idle';

  // Drawn once with the mood it had then; after that only setMood, so his animation never restarts.
  function Gloop({ agent, size, kind }) {
    const host = useRef(null);
    const mood = WB.gloop.moodOf(agent);
    const first = useMemo(() => WB.gloop.html(mood, { size, kind, seed: WB.gloop.seedOf(agent.id) }), []);
    useEffect(() => { WB.gloop.setMood(host.current?.querySelector('svg.gloop'), mood); }, [mood]);
    return html`<span class="dash-gloop" ref=${host}><${Html} tag="span" html=${first} /></span>`;
  }

  // One cell per minute of the last hour: filled while the agent (or any of its subagents) was busy that minute.
  function Strip({ agent, now }) {
    const start = now - STRIP_MINUTES * 60000;
    const busy = new Array(STRIP_MINUTES).fill(0);
    const segments = [...agent.segments, ...agent.subagents.flatMap((s) => s.segments)];
    for (const [from, to] of segments) {
      for (let t = Math.max(from, start); t < Math.min(to, now); t += 60000) busy[Math.floor((t - start) / 60000)] = 1;
    }
    if (agent.state === 'waiting' && agent.waiting?.[0]?.at) {
      for (let t = Math.max(agent.waiting[0].at, start); t < now; t += 60000) busy[Math.floor((t - start) / 60000)] = 2;
    }
    const active = busy.filter(Boolean).length;
    return html`<div class="dash-strip" title=${`Busy ${active} of the last ${STRIP_MINUTES} minutes`}>${busy.map((b) =>
      html`<i class=${b === 2 ? 'waiting' : b ? 'busy' : ''}></i>`)}</div>`;
  }

  function Doing({ agent }) {
    if (agent.state === 'waiting') return html`<span class="agent-doing waiting">Waiting for you: ${agent.waiting?.[0]?.label || 'a prompt'}</span>`;
    if (agent.state === 'working' && agent.activity) {
      return html`<span class="agent-doing">${agent.activity.label}</span><span class="agent-for"><${Since} at=${agent.activity.at} /></span>`;
    }
    return html`<span class="agent-doing is-idle">Idle <${Ago} at=${agent.lastAt} /></span>`;
  }

  // Its steps open in the Agents view's trace, when that view is on.
  function trace(agentId, subId) {
    const hash = `#agents/${agentId}${subId ? `/${subId}` : ''}`;
    if (WB.opensView(hash)) location.hash = hash;
  }

  function Subagent({ agent, sub }) {
    const click = (event) => {
      event.stopPropagation();
      trace(agent.id, sub.id);
    };
    return html`<div class=${`dash-sub state-${sub.state}`} data-trace=${agent.id} data-sub=${sub.id} onClick=${click}>
      <${Gloop} agent=${sub} size=${16} kind="sub" />
      <span class="sub-title" title=${sub.title}>${sub.title}</span>
      <span class="sub-now">${sub.state === 'done' ? 'Done' : sub.activity?.label || ''}</span></div>`;
  }

  function Agent({ agent, now }) {
    const ticket = agent.ticket ? WB.dashboard.ticketLabel(agent.ticket) : null;
    const where = ticket || WB.CHAT_PLACES[agent.scope]?.label || (agent.project || agent.cwd || '').split('/').pop();
    const subagents = agent.subagents.filter((s) => isLive(s) || now - (s.lastAt || 0) < RECENT_SUBAGENT_MS);
    const traced = WB.opensView(`#agents/${agent.id}`);
    return html`<div class=${`dash-agent state-${agent.state}${traced ? ' is-traced' : ''}`} data-trace=${agent.id}
        title=${traced ? 'Show what it did, step by step' : null} onClick=${() => trace(agent.id)}>
      <div class="agent-main">
        <${Gloop} agent=${agent} size=${22} kind="agent" />
        <div class="agent-name"><div class="agent-title" title=${agent.title}>${agent.title}</div>
          <div class="agent-where">${where || ''}<span class="app-tag">${agent.source || 'Claude'}</span></div></div>
        <div class="agent-now"><${Doing} agent=${agent} /></div>
        <${Strip} agent=${agent} now=${now} />
      </div>
      ${subagents.map((s) => html`<${Subagent} key=${s.id} agent=${agent} sub=${s} />`)}
    </div>`;
  }

  function AgentList({ list, now }) {
    // Open or shut by click or keyboard alike: the details element says which.
    const [idleOpen, setIdleOpen] = useState(false);
    const waitingFirst = (a, b) => (a.state === 'waiting' ? -1 : 0) - (b.state === 'waiting' ? -1 : 0);
    const live = list.filter(isLive).sort(waitingFirst);
    const idle = list.filter((a) => !isLive(a));
    return html`
      ${live.length ? live.map((a) => html`<${Agent} key=${a.id} agent=${a} now=${now} />`) : html`<p class="calm">No agent is working right now.</p>`}
      ${idle.length ? html`<details class="idle-agents" open=${idleOpen} onToggle=${(event) => setIdleOpen(event.currentTarget.open)}>
        <summary>Idle in the last 3 hours (${idle.length})</summary>
        ${idle.map((a) => html`<${Agent} key=${a.id} agent=${a} now=${now} />`)}</details>` : null}`;
  }

  function AgentsCard() {
    const agents = WB.dashboard.agents();
    const list = WB.ui.useResource(agents).data?.list;
    const live = list ? list.filter(isLive).length : 0;
    return html`<section class="card">
      <h2>Agents <span class="card-sub">${list?.length ? `${live} working · ${list.length - live} idle` : ''}</span></h2>
      <${Loaded} resource=${agents} skeleton="rows" failed="Couldn't look for agents">
        ${(result) => html`<${AgentList} list=${result.list} now=${result.now} />`}
      <//>
    </section>`;
  }

  WB.dashboard.AgentsCard = AgentsCard;
})();

// The Trace mode's tree: repo → ticket or branch → chat → subagents, the pick lit. Arrow keys move through it: up
// and down between agents, left from a subagent to its chat, right from a chat to its first subagent.

(() => {
  const { html, useRef, useEffect, useResource, Loaded, Ago, Since, Icon } = WB.ui;
  const A = WB.agents;

  // Agents grouped by repo, then by what they work on, in the order they came.
  function grouped(agents) {
    const repos = new Map();
    for (const agent of agents) {
      const repo = A.repoOf(agent);
      const work = A.workOf(agent);
      if (!repos.has(repo)) repos.set(repo, new Map());
      const works = repos.get(repo);
      if (!works.has(work.key)) works.set(work.key, { ...work, agents: [] });
      works.get(work.key).agents.push(agent);
    }
    return repos;
  }

  // Every row of the tree in order, as picks.
  const rows = (agents) => agents.flatMap((agent) => [{ id: agent.id, sub: null }, ...agent.subagents.map((s) => ({ id: agent.id, sub: s.id }))]);

  function Now({ agent }) {
    if (agent.state === 'waiting') return html`<span class="ag-doing waiting">Waiting for you: ${agent.waiting?.[0]?.label || 'a prompt'}</span>`;
    if (agent.state === 'working' && agent.activity) {
      return html`<span class="ag-doing">${agent.activity.label}</span><span class="ag-for"><${Since} at=${agent.activity.at} /></span>`;
    }
    if (agent.state === 'done') return html`<span class="ag-doing idle">Done</span>`;
    return html`<span class="ag-doing idle">Idle <${Ago} at=${agent.lastAt} /></span>`;
  }

  function Node({ agent, sessionId, sub, picked, onPick }) {
    const kind = sub ? html`<span class="kind-tag k-sub">${agent.type || 'Subagent'}</span>`
      : html`<span class="kind-tag k-chat">${agent.source || 'Claude'}</span>`;
    return html`<button type="button" class=${`ag-node${sub ? ' ag-sub' : ''}${picked ? ' on' : ''}`} tabindex="-1"
        data-pick=${sessionId} data-sub=${sub ? agent.id : undefined} onClick=${() => onPick(sessionId, sub ? agent.id : null)}>
      <${A.Orb} kind=${sub ? 'sub' : 'chat'} mood=${A.moodOf(agent)} id=${sub ? `${sessionId}/${agent.id}` : sessionId} />
      <span class="ag-node-text">
        <span class="ag-title" title=${agent.title}>${agent.title}</span>
        <span class="ag-now">${kind}<${Now} agent=${agent} /></span>
      </span>
    </button>`;
  }

  function Agent({ agent, chosen, onPick }) {
    const here = chosen.id === agent.id;
    return html`<${Node} agent=${agent} sessionId=${agent.id} picked=${here && !chosen.sub} onPick=${onPick} />
      ${agent.subagents.length ? html`<div class="ag-subs">${agent.subagents.map((s) => html`<${Node} key=${s.id} agent=${s}
        sessionId=${agent.id} sub picked=${here && chosen.sub === s.id} onPick=${onPick} />`)}</div>` : null}`;
  }

  function Groups({ data, shown, chosen, onPick }) {
    if (!shown.length) return html`<p class="calm ag-calm">${data.agents.length ? 'No agent matches.' : 'No agent has run in the last day.'}</p>`;
    return [...grouped(shown)].map(([repo, works]) => html`<div class="ag-repo" key=${repo}>
      <div class="ag-repo-head"><span>${repo}</span><span class="ag-n">${[...works.values()].reduce((n, w) => n + w.agents.length, 0)}</span></div>
      ${[...works.values()].map((work) => html`<div class="ag-work" key=${work.key}>
        <div class="ag-work-head" title=${work.label}>${work.ticket ? null : html`<span class="branch-icon"><${Icon} name="branch" /></span>`}<span>${work.label}</span></div>
        ${work.agents.map((agent) => html`<${Agent} key=${agent.id} agent=${agent} chosen=${chosen} onPick=${onPick} />`)}
      </div>`)}
    </div>`);
  }

  A.Tree = function Tree({ chosen }) {
    const { data } = useResource(A.list);
    A.filters.value;
    const tree = useRef(null);
    const byKey = useRef(false);
    const shown = data ? A.visibleAgents(data.agents) : [];

    // A pick made with the keys is scrolled to.
    useEffect(() => {
      if (byKey.current) tree.current?.querySelector('.ag-node.on')?.scrollIntoView({ block: 'nearest' });
      byKey.current = false;
    }, [chosen.id, chosen.sub]);

    function onPick(id, sub) {
      tree.current?.focus({ preventScroll: true });
      A.pick(id, sub);
    }

    function onKey(event) {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const items = rows(shown);
      const index = items.findIndex((item) => item.id === chosen.id && item.sub === chosen.sub);
      const current = items[index];
      let next = null;
      if (index === -1) next = items[0];
      else if (event.key === 'ArrowDown') next = items[Math.min(items.length - 1, index + 1)];
      else if (event.key === 'ArrowUp') next = items[Math.max(0, index - 1)];
      else if (event.key === 'ArrowLeft' && current.sub) next = { id: current.id, sub: null };
      else if (event.key === 'ArrowRight' && !current.sub) next = items[index + 1]?.sub ? items[index + 1] : null;
      if (!next || next === current) return;
      byKey.current = true;
      A.pick(next.id, next.sub);
    }

    return html`<aside class="ag-side"><div class="ag-tree" id="ag-tree" tabindex="0" aria-label="Agents (arrow keys move)" ref=${tree} onKeyDown=${onKey}>
      <${Loaded} resource=${A.list} skeleton="rows" failed="Couldn't look for agents">
        ${(loaded) => html`<${Groups} data=${loaded} shown=${shown} chosen=${chosen} onPick=${onPick} />`}
      <//>
    </div></aside>`;
  };
})();

// The agent map: a living web of your agents. Tickets (or branches) sit together in the middle as glass discs,
// Claude's chats hang off their ticket as Gloops (gloop.js) and subagents off their chat as Gloop's smaller blue
// siblings. General chats hang off one Chat hub. Links carry flowing particles while the agent at their end works;
// each repo's tickets gather in a zone of their own, joined by synapses like neurons.
// Hovering a bubble lights up its family and shows a card with its actions; clicking runs the first one.
// This is the frame and the card; the bubbles live in map-engine.js (moving), map-draw.js (drawing) and
// map-layout.js (where they belong).
//
// <AgentMap graph=…/>, or WB.agentMap(host) → { update(graph), destroy() } for code that isn't a component. A graph is
// { nodes, emptyText }: each node is { id, kind: 'hub' | 'chat' | 'sub', parent, order, group (a hub's repo), label,
// sublabel, inner, icon, mood, tool, title, state, lines (text or parts), actions: [{ label, run }] }.

(() => {
  const { html, signal, useRef, useState, useEffect, useLayoutEffect, useMemo, Html } = WB.ui;
  const { ICONS } = WB.agents.mapDraw;

  WB.agentColor = (id) => {
    const colours = ['#4493f8', '#3fb950', '#a371f7', '#db6d28', '#39c5cf', '#f778ba', '#d4a017', '#e5534b'];
    let hash = 0;
    for (const char of String(id)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return colours[hash % colours.length];
  };

  // The legend, drawn with what the map draws: Gloops in each mood, with the badge a bubble wears in that mood.
  function legendMarkup() {
    const badge = (icon, name) => (icon ? `<svg class="lg-badge lg-${name}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="${icon}"/></svg>` : '');
    const item = (mark, label) => `<span class="lg-item"><span class="lg-mark">${mark}</span>${label}</span>`;
    const mood = (name, label, icon) => item(`<span class="lg-gloop">${WB.gloop.html(name, { size: 32, seed: 3 })}${badge(icon, name)}</span>`, label);
    return `<span class="lg-title">On the map</span>
      ${item(WB.gloop.html('ready', { size: 32, seed: 5 }), 'Claude chat')}
      ${item(WB.gloop.html('ready', { size: 23, kind: 'sub', seed: 7 }), 'Subagent')}
      ${item(`<svg class="lg-hub" viewBox="-36 -36 72 72" aria-hidden="true"><circle class="hub-disc" r="30"/><circle class="hub-rim" r="26.5"/>
        <path class="hub-icon" d="${ICONS.ticket}" transform="translate(-16.8,-16.8) scale(1.4)"/></svg>`, 'Ticket, branch, Chat or Workbench')}
      <span class="lg-title">What it's doing</span>
      ${mood('thinking', 'Thinking')}${mood('tool', 'Using a tool', ICONS.tool)}${mood('talking', 'Replying')}
      ${mood('waiting', 'Waiting for you', ICONS.waiting)}${mood('idle', 'Idle', ICONS.idle)}`;
  }

  // The gradients the bubbles are filled with.
  const Defs = () => html`<defs>
    <radialGradient id="amh-claude"><stop offset="0.35" stop-color="#3fb950" stop-opacity="0.5"/><stop offset="1" stop-color="#3fb950" stop-opacity="0"/></radialGradient>
    <radialGradient id="amh-sub"><stop offset="0.35" stop-color="#5d9ef8" stop-opacity="0.5"/><stop offset="1" stop-color="#5d9ef8" stop-opacity="0"/></radialGradient>
    <radialGradient id="amh-wait"><stop offset="0.35" stop-color="#f2b33d" stop-opacity="0.65"/><stop offset="1" stop-color="#f2b33d" stop-opacity="0"/></radialGradient>
    <radialGradient id="amh-hub"><stop offset="0.4" class="hub-glow-a"/><stop offset="1" class="hub-glow-b"/></radialGradient>
    <radialGradient id="amg-hub" cx="35%" cy="25%" r="85%"><stop offset="0" class="hub-a"/><stop offset="1" class="hub-b"/></radialGradient>
    <linearGradient id="amg-spin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3fb950"/><stop offset="0.5" stop-color="#a5e3a0"/><stop offset="1" stop-color="#5d9ef8"/></linearGradient>
  </defs>`;

  function Card({ data, engine }) {
    const run = (action) => {
      engine.hideCard();
      action.run();
    };
    return html`<div class="amap-card-title">${data.title || data.label}</div>
      ${(data.lines || []).map((line, i) => html`<div class="amap-card-line" key=${i}>${line}</div>`)}
      ${data.actions?.length ? html`<div class="amap-card-actions">${data.actions.map((action, i) => html`
        <button key=${action.label} type="button" class=${`button small${i === 0 ? ' primary' : ''}`} onClick=${() => run(action)}>${action.label}</button>`)}
      </div>` : null}`;
  }

  function AgentMap({ graph }) {
    const root = useRef(null);
    const engine = useRef(null);
    const [hovered, setHovered] = useState(null);
    const legend = useMemo(legendMarkup, []);

    useEffect(() => {
      engine.current = WB.agents.mapEngine(root.current, { onHover: setHovered });
      return () => engine.current.destroy();
    }, []);
    useEffect(() => engine.current.update(graph), [graph]);

    const card = hovered ? graph.nodes.find((n) => n.id === hovered) : null;
    useLayoutEffect(() => engine.current?.positionCard(), [card]);

    // The bubbles' layers are the engine's: drawn here empty, filled and kept by it.
    return html`<div class="amap" ref=${root}>
      <svg class="amap-svg"><${Defs} /><g class="amap-zones"></g><g class="amap-edges"></g><g class="amap-nodes"></g></svg>
      <div class="amap-card" hidden=${!card} data-kind=${card?.kind} data-mood=${card?.mood || 'idle'}
        onPointerEnter=${() => engine.current.keepCard()} onPointerLeave=${() => engine.current.hideCardSoon()}>
        ${card ? html`<${Card} data=${card} engine=${engine.current} />` : null}
      </div>
      <div class="amap-tools">
        <button type="button" class="button small" title="Show everything (or double-click the background)" onClick=${() => engine.current.fitAgain()}>Fit</button>
      </div>
      <${Html} class="amap-legend" html=${legend} />
      <p class="amap-empty calm" hidden=${graph.nodes.length > 0}>${graph.emptyText || ''}</p>
    </div>`;
  }

  WB.agents.AgentMap = AgentMap;

  WB.agentMap = (host) => {
    const graph = signal({ nodes: [], emptyText: '' });
    const Bound = () => html`<${AgentMap} graph=${graph.value} />`;
    const stop = WB.ui.mount(host, Bound, {}, 'the agent map');
    return {
      update: (next) => { graph.value = next; },
      destroy: stop,
    };
  };
})();

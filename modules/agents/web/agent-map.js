// The agent map: a living web of your agents. Tickets (or branches) sit together in the middle as glass discs, Claude's chats hang off their ticket as
// Gloops (gloop.js) and subagents off their chat as Gloop's smaller blue siblings. General chats hang off one Chat hub.
// What a bubble is sets its look; what it's doing sets how it moves (its face shows it too):
//   thinking   the outline wobbles, the eyes drift up and thought-dots float up
//   using a tool   a dot orbits it and a badge shows the tool (reading, editing, running, the web, ...)
//   replying   it pulses like speech and ripples spread out
//   waiting for you   an amber glow breathes around it with a bobbing "?"
//   idle   it goes muted and still, breathing slowly
// Links carry flowing particles while the agent at their end works.
//
// Layout is a tree of fans: each ticket's chats close round it on a fan facing outward, subagents in rows on a fan
// beyond their chat, and the tickets on a ring, each in a slice of the circle sized by how much hangs off it, the
// ring just wide enough that families clear each other (labels included). Every bubble
// gets a spot from that; a short simulation then springs bubbles to their spots and nudges apart any that still
// touch, run to rest the moment something changes, and bubbles glide to their new places in under half a second.
// Drag a bubble to move it (its subagents follow; let go and it springs back), drag the background to pan, scroll to
// zoom, double-click the background (or Fit) to see it all; until you pan or zoom it keeps everything in view. Hovering a bubble lights up its family and shows a card with its actions; clicking runs the first one.
// Positions and zoom are remembered while Workbench is open, so coming back (or pressing Back) finds it as you left it.
//
// WB.agentMap(host) returns { update(graph), destroy() }. A graph is { nodes, emptyText }: each node is
// { id, kind: 'hub' | 'chat' | 'sub', parent, order, label, sublabel, inner, icon, mood, tool, title, state, lines,
//   actions: [{ label, run }] }.

(() => {
  const RADIUS = { hub: 30, chat: 19, sub: 10 };
  // The room each bubble takes, its label included (chat and ticket names sit below them): width, height, and how
  // far the middle of that room sits below the bubble's centre.
  const BOX = { hub: { w: 170, h: 96, dy: 10 }, chat: { w: 168, h: 74, dy: 13 }, sub: { w: 26, h: 26, dy: 0 } };
  const FIT_PAD = 24;
  const SVG = 'http://www.w3.org/2000/svg';
  const STILL = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Icons on a 24×24 grid, drawn as strokes.
  const ICONS = {
    read: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z M12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6z',
    edit: 'M4 20h4.2L19.4 8.8a2.4 2.4 0 0 0-3.4-3.4L4.8 16.6 4 20z M14.5 7l3.4 3.4',
    run: 'M4.5 6.5l5.5 5.5-5.5 5.5 M12.5 18h7',
    web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3.5 9h17 M3.5 15h17 M12 3c-2.8 3-2.8 15 0 18 M12 3c2.8 3 2.8 15 0 18',
    delegate: 'M6 4v7a4 4 0 0 0 4 4h9 M15 11l4 4-4 4',
    plan: 'M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01',
    ask: 'M9 9.2a3 3 0 1 1 4.3 2.7c-.9.5-1.3 1.1-1.3 2.3 M12 18h.01',
    skill: 'M13 2.5 4.5 13.5h6.5l-1 8 8.5-11h-6.5z',
    tool: 'M14.5 6.5a4.2 4.2 0 0 0-5.4 5.4L3.5 17.5l3 3 5.6-5.6a4.2 4.2 0 0 0 5.4-5.4l-2.7 2.7-2.7-2.7z',
    write: 'M4 5.5h16v10H9.5L5 19.5v-4H4z',
    chat: 'M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4H5A1.5 1.5 0 0 1 3.5 14V7A1.5 1.5 0 0 1 5 5.5z',
    waiting: 'M9 9.2a3 3 0 1 1 4.3 2.7c-.9.5-1.3 1.1-1.3 2.3 M12 18h.01',
    idle: 'M8 8h7l-7 8h7',
    done: 'M5 12.5l4.5 4.5L19 7.5',
    ticket: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4z M9.5 6v12',
    branch: 'M6 3.5v9 M6 12.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z M18 4a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z M18 9c0 4.5-6 4-10.5 5',
    workbench: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z',
  };

  const SETTLE_MS = 420;
  const HUB_GAP = 200;          // between neighbouring tickets on the ring
  const CHAT_DISTANCE = 115;    // the least from a ticket out to its chats
  const STAGGER_FROM = 4;       // from this many chats on a ticket, every other one sits further out
  const STAGGER = 62;           // by this much
  const SUB_FIRST = 62;         // from a chat out to its first row of subagents
  const SUB_FAN = 2.2;          // how wide (in radians) a chat's rows of subagents spread
  const SUB_ROW = 32;           // between rows of subagents
  const SUB_GAP = 30;           // between subagents in a row
  const SPRING = 0.16;
  const memory = { places: new Map(), view: null, autoFit: true };

  WB.agentColor = (id) => {
    const colours = ['#4493f8', '#3fb950', '#a371f7', '#db6d28', '#39c5cf', '#f778ba', '#d4a017', '#e5534b'];
    let hash = 0;
    for (const char of String(id)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return colours[hash % colours.length];
  };

  const make = (tag, attrs = {}) => {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    return element;
  };
  const clip = (text, size) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
  const seedOf = WB.gloop.seedOf;
  const f = (n) => n.toFixed(1);

  // The legend, drawn with what the map draws: Gloops in each mood, with the badge a bubble wears in that mood.
  function legend() {
    const badge = (icon, name) => (icon ? `<svg class="lg-badge lg-${name}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="${icon}"/></svg>` : '');
    const item = (mark, label) => `<span class="lg-item"><span class="lg-mark">${mark}</span>${label}</span>`;
    const mood = (name, label, icon) => item(`<span class="lg-gloop">${WB.gloop.html(name, { size: 32, seed: 3 })}${badge(icon, name)}</span>`, label);
    return `<span class="lg-title">On the map</span>
      ${item(WB.gloop.html('ready', { size: 32, seed: 5 }), 'Claude chat')}
      ${item(WB.gloop.html('ready', { size: 23, kind: 'sub', seed: 7 }), 'Subagent')}
      ${item(`<svg class="lg-hub" viewBox="-36 -36 72 72" aria-hidden="true"><circle class="hub-disc" r="30"/><circle class="hub-rim" r="26.5"/>
        <path class="hub-icon" d="${ICONS.ticket}" transform="translate(-16.8,-16.8) scale(1.4)"/></svg>`, 'Ticket, branch, Chat<br>or Workbench')}
      <span class="lg-title">What it's doing</span>
      ${mood('thinking', 'Thinking')}${mood('tool', 'Using a tool', ICONS.tool)}${mood('talking', 'Replying')}
      ${mood('waiting', 'Waiting for you', ICONS.waiting)}${mood('idle', 'Idle', ICONS.idle)}`;
  }

  WB.agentMap = (host) => {
    host.innerHTML = `<div class="amap">
      <svg class="amap-svg">
        <defs>
          <radialGradient id="amh-claude"><stop offset="0.35" stop-color="#3fb950" stop-opacity="0.5"/><stop offset="1" stop-color="#3fb950" stop-opacity="0"/></radialGradient>
          <radialGradient id="amh-sub"><stop offset="0.35" stop-color="#5d9ef8" stop-opacity="0.5"/><stop offset="1" stop-color="#5d9ef8" stop-opacity="0"/></radialGradient>
          <radialGradient id="amh-wait"><stop offset="0.35" stop-color="#f2b33d" stop-opacity="0.65"/><stop offset="1" stop-color="#f2b33d" stop-opacity="0"/></radialGradient>
          <radialGradient id="amh-hub"><stop offset="0.4" class="hub-glow-a"/><stop offset="1" class="hub-glow-b"/></radialGradient>
          <radialGradient id="amg-hub" cx="35%" cy="25%" r="85%"><stop offset="0" class="hub-a"/><stop offset="1" class="hub-b"/></radialGradient>
          <linearGradient id="amg-spin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3fb950"/><stop offset="0.5" stop-color="#a5e3a0"/><stop offset="1" stop-color="#5d9ef8"/></linearGradient>
        </defs>
        <g class="amap-edges"></g><g class="amap-nodes"></g>
      </svg>
      <div class="amap-card" hidden></div>
      <div class="amap-tools"><button class="button small" data-fit title="Show everything (or double-click the background)">Fit</button></div>
      <div class="amap-legend">${legend()}</div>
      <p class="amap-empty dash-calm"><span class="spinner"></span> Looking for agents…</p>
    </div>`;
    const root = host.querySelector('.amap');
    const svg = root.querySelector('svg');
    const edgeLayer = root.querySelector('.amap-edges');
    const nodeLayer = root.querySelector('.amap-nodes');
    const card = root.querySelector('.amap-card');
    const empty = root.querySelector('.amap-empty');

    const nodes = new Map();
    const edges = new Map();
    let view = null;
    let fitted = false;
    let autoFit = memory.autoFit;
    let tween = null;
    let alpha = 0;
    let frame = 0;
    let lastDraw = 0;
    let hovered = null;
    let hideTimer = 0;
    let pan = null;
    let held = null;

    // Where everything belongs. Each ticket's family is laid out round the ticket itself: its chats on a fan facing
    // away from the middle, as close as their labels allow (by a label's width where chats sit side by side, by its
    // height where they stack), and each chat's subagents in rows on a fan beyond it. A chat's weight grows with its
    // subagents and a ticket's is its chats' together; the tickets then sit on a ring, each in a slice sized by its
    // weight, the ring just wide enough that neighbouring families clear each other. A chat's spot is kept relative
    // to its ticket and a subagent's to its chat, so a dragged bubble takes its family along.
    function layout() {
      const byParent = new Map();
      for (const node of nodes.values()) {
        const key = node.data.parent || '';
        if (!byParent.has(key)) byParent.set(key, []);
        byParent.get(key).push(node);
      }
      const childrenOf = (node) => (byParent.get(node.data.id) || []).sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
      const hubs = [...nodes.values()].filter((n) => n.data.kind === 'hub').sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
      if (!hubs.length) return;

      const chatWeight = (chat) => 1 + Math.min(childrenOf(chat).length, 20) / 4;
      const slices = shares(hubs.map((hub) => Math.max(1, childrenOf(hub).reduce((sum, chat) => sum + chatWeight(chat), 0))), Math.PI * 2, 0.5);
      const count = hubs.length;

      // First each family round its ticket (facing roughly where its slice will be), then the ring: neighbours as far
      // apart as their families need (they face outward, so only partly towards each other), the radius the one
      // where those gaps go exactly once round.
      let angle = Math.PI - slices[0] / 2;
      hubs.forEach((hub, index) => {
        hub.angle = angle + slices[index] / 2;
        angle += slices[index];
        hub.reach = placeFamily(hub, childrenOf, chatWeight, count > 1 ? Math.min(Math.max(slices[index] * 1.5, 1.8), 3.6) : Math.PI * 2);
      });
      if (count === 1) {
        hubs[0].tx = 0;
        hubs[0].ty = 0;
        return;
      }
      const gaps = hubs.map((hub, i) => Math.max(HUB_GAP, (hub.reach + hubs[(i + 1) % count].reach) * 0.5));
      const ringRadius = ringFor(gaps);
      let at = Math.PI;
      hubs.forEach((hub, i) => {
        const turned = at - hub.angle;
        hub.angle = at;
        for (const chat of childrenOf(hub)) turnFamily(chat, turned, childrenOf);
        hub.tx = Math.cos(at) * ringRadius;
        hub.ty = Math.sin(at) * ringRadius;
        at += 2 * Math.asin(Math.min(1, gaps[i] / (2 * ringRadius)));
      });
    }

    // The radius at which chords of these lengths, laid end to end, go once round the circle.
    function ringFor(gaps) {
      let low = Math.max(...gaps) / 2;
      let high = gaps.reduce((a, b) => a + b, 0);
      for (let i = 0; i < 40; i += 1) {
        const mid = (low + high) / 2;
        const turn = gaps.reduce((sum, g) => sum + 2 * Math.asin(Math.min(1, g / (2 * mid))), 0);
        if (turn > Math.PI * 2) low = mid; else high = mid;
      }
      return high;
    }

    // Turns a chat's spot (and its subagents' with it) round its ticket by `by` radians.
    function turnFamily(node, by, childrenOf) {
      const cos = Math.cos(by);
      const sin = Math.sin(by);
      [node.rx, node.ry] = [node.rx * cos - node.ry * sin, node.rx * sin + node.ry * cos];
      node.angle = (node.angle ?? 0) + by;
      for (const child of childrenOf(node)) turnFamily(child, by, childrenOf);
    }

    // Lays out one ticket's chats and their subagents round it, facing hub.angle across `fan`; returns how far out
    // the family reaches.
    function placeFamily(hub, childrenOf, chatWeight, fan) {
      const chats = childrenOf(hub);
      if (!chats.length) return BOX.hub.w / 2;
      const chatSlices = shares(chats.map(chatWeight), fan, 0.6);
      let at = fan >= Math.PI * 2 ? -Math.PI / 2 - chatSlices[0] / 2 : hub.angle - fan / 2;
      // Four or more chats alternate between two distances, so a chat's label only has to clear the next-but-one.
      const staggered = chats.length >= STAGGER_FROM;
      let distance = CHAT_DISTANCE;
      for (const [i, chat] of chats.entries()) {
        chat.angle = chats.length === 1 ? hub.angle : at + chatSlices[i] / 2;
        at += chatSlices[i];
        const across = Math.abs(Math.sin(chat.angle)) * BOX.chat.w + Math.abs(Math.cos(chat.angle)) * BOX.chat.h;
        if (chats.length > 1) distance = Math.max(distance, across / (chatSlices[i] * (staggered ? 2 : 1)));
      }
      let reach = 0;
      for (const [i, chat] of chats.entries()) {
        const own = distance + (staggered && i % 2 ? STAGGER : 0);
        chat.rx = Math.cos(chat.angle) * own;
        chat.ry = Math.sin(chat.angle) * own;
        const rows = placeSubagents(chat, childrenOf(chat));
        reach = Math.max(reach, own + BOX.chat.h, rows ? own + SUB_FIRST + (rows - 1) * SUB_ROW + BOX.sub.h : 0);
      }
      return reach;
    }

    // A chat's subagents in rows on a fan beyond it (away from its ticket), each row as full as it fits, filled in
    // order; returns how many rows it took.
    function placeSubagents(chat, subs) {
      let row = 0;
      let placed = 0;
      while (placed < subs.length) {
        const radius = SUB_FIRST + row * SUB_ROW;
        const room = Math.max(1, Math.floor((radius * SUB_FAN) / SUB_GAP) + 1);
        const inRow = Math.min(room, subs.length - placed);
        const step = SUB_GAP / radius;
        for (let i = 0; i < inRow; i += 1) {
          const a = chat.angle + (i - (inRow - 1) / 2) * step;
          subs[placed + i].rx = Math.cos(a) * radius;
          subs[placed + i].ry = Math.sin(a) * radius;
        }
        placed += inRow;
        row += 1;
      }
      return row;
    }

    // Splits `total` between weights, each getting at least `floor` of an even share.
    function shares(weights, total, floor) {
      if (!weights.length) return [];
      const even = total / weights.length;
      const sum = weights.reduce((a, b) => a + b, 0);
      return weights.map((w) => even * floor + (total - even * floor * weights.length) * (w / sum));
    }

    // A bubble's spot right now: a ticket's own, a chat's or subagent's relative to where its parent is.
    function target(node) {
      if (node.data.kind === 'hub') return { x: node.tx ?? 0, y: node.ty ?? 0 };
      const parent = nodes.get(node.data.parent);
      if (!parent || node.rx == null) return null;
      return { x: parent.x + node.rx, y: parent.y + node.ry };
    }

    // Where a new bubble starts: at its parent, so it grows out of it.
    function birthplace(data) {
      const parent = data.parent && nodes.get(data.parent);
      if (!parent) return { x: 0, y: 0, vx: 0, vy: 0 };
      const angle = Math.random() * Math.PI * 2;
      return { x: parent.x + Math.cos(angle) * 6, y: parent.y + Math.sin(angle) * 6, vx: 0, vy: 0 };
    }

    function tick() {
      const list = [...nodes.values()];
      // Bubbles whose rooms overlap push apart along the shorter way out (a ticket only pushes, it never moves).
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i];
        const boxA = BOX[a.data.kind];
        for (let j = i + 1; j < list.length; j += 1) {
          const b = list[j];
          const boxB = BOX[b.data.kind];
          let dx = b.x - a.x;
          const dy = b.y + boxB.dy - (a.y + boxA.dy);
          if (!dx && !dy) dx = Math.random() - 0.5;
          const ox = (boxA.w + boxB.w) / 2 - Math.abs(dx);
          const oy = (boxA.h + boxB.h) / 2 - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          const [px, py] = ox < oy ? [Math.sign(dx) * ox * 0.3, 0] : [0, Math.sign(dy || 1) * oy * 0.3];
          const shareA = a.pinned || a === held ? 0 : b.pinned || b === held ? 1 : 0.5;
          a.vx -= px * shareA; a.vy -= py * shareA;
          b.vx += px * (1 - shareA); b.vy += py * (1 - shareA);
        }
      }
      // Each bubble springs to its spot.
      for (const node of list) {
        const spot = target(node);
        if (!spot) continue;
        node.vx += (spot.x - node.x) * SPRING * (0.4 + alpha);
        node.vy += (spot.y - node.y) * SPRING * (0.4 + alpha);
      }
      for (const node of list) {
        if (node === held || node.pinned) { node.vx = 0; node.vy = 0; continue; }
        node.vx *= 0.58; node.vy *= 0.58;
        node.x += node.vx; node.y += node.vy;
      }
    }

    // Settling: work out every spot, put each ticket on its own, run the rest of the simulation to rest in one go (a
    // few milliseconds, out of sight), then glide every bubble from where it was to where it settled. New bubbles
    // glide out of their parent.
    function settle(animate, heat) {
      const from = new Map([...nodes.values()].map((n) => [n, { x: n.x, y: n.y }]));
      layout();
      for (const node of nodes.values()) {
        if (node.data.kind !== 'hub') continue;
        node.x = node.tx;
        node.y = node.ty;
        node.pinned = true;
      }
      alpha = heat;
      for (let i = 0; i < 260; i += 1) { tick(); alpha *= 0.975; }
      alpha = 0;
      for (const node of nodes.values()) { node.vx = 0; node.vy = 0; }
      const viewTo = autoFit ? fitView() : null;
      if (!animate) {
        if (viewTo) setView(viewTo);
        return;
      }
      const to = new Map([...nodes.values()].map((n) => [n, { x: n.x, y: n.y }]));
      for (const [node, place] of from) { node.x = place.x; node.y = place.y; }
      tween = { from, to, start: performance.now(), viewFrom: view && { ...view }, viewTo };
    }

    function glide(time) {
      const t = Math.min(1, (time - tween.start) / SETTLE_MS);
      const ease = 1 - (1 - t) ** 3;
      for (const [node, a] of tween.from) {
        const b = tween.to.get(node);
        if (!b || !nodes.has(node.data.id)) continue;
        node.x = a.x + (b.x - a.x) * ease;
        node.y = a.y + (b.y - a.y) * ease;
      }
      const { viewFrom: v0, viewTo: v1 } = tween;
      if (v0 && v1) setView({ x: v0.x + (v1.x - v0.x) * ease, y: v0.y + (v1.y - v0.y) * ease, w: v0.w + (v1.w - v0.w) * ease, h: v0.h + (v1.h - v0.h) * ease });
      if (t >= 1) tween = null;
    }

    // Runs while the map is open: the glide after a change, live physics while you drag a bubble, and otherwise only
    // the bubbles' own shapes, about 30 times a second.
    function loop(time) {
      frame = requestAnimationFrame(loop);
      if (held) {
        alpha = 0.3;
        tick();
        draw(time);
        lastDraw = time;
      } else if (tween) {
        glide(time);
        draw(time);
        lastDraw = time;
      } else if (time - lastDraw > 33) {
        draw(time);
        lastDraw = time;
      }
    }

    // Building a bubble's parts once; draw() then only moves and reshapes them.

    function badge(r, scale) {
      const group = make('g', { class: 'an-badge', transform: `translate(${f(r * 0.74)},${f(-r * 0.74)})` });
      group.append(make('circle', { class: 'an-badge-bg', r: 9 * scale }),
        make('path', { class: 'an-badge-icon', transform: `scale(${0.5 * scale}) translate(-12,-12)` }));
      return group;
    }

    // Gloop's body (gloop.js): outline, gloss and face, moved and squashed as one.
    function gloopBody(r, fillUrl) {
      const body = make('g', { class: 'an-body' });
      body.append(make('path', { class: 'an-shell', ...(fillUrl ? { fill: fillUrl } : {}) }),
        make('ellipse', { class: 'an-light', cx: f(-r * 0.24), cy: f(-r * 0.4), rx: f(r * 0.7), ry: f(r * 0.53), fill: 'url(#gloop-light)' }),
        make('path', { class: 'an-blush' }), make('path', { class: 'an-eyes' }), make('path', { class: 'an-glints' }));
      return body;
    }

    function nodeElement(data) {
      const group = make('g');
      const r = RADIUS[data.kind];
      if (data.kind === 'hub') {
        const scale = make('g', { class: 'an-scale' });
        scale.append(
          make('circle', { class: 'hub-glow', r: r * 2.2 }),
          make('circle', { class: 'hub-spin', r: r + 7 }),
          make('circle', { class: 'hub-disc', r }),
          make('circle', { class: 'hub-rim', r: r - 3.5 }),
          make('path', { class: 'hub-icon' }),
          make('text', { class: 'an-inner', 'text-anchor': 'middle', y: 12 }),
        );
        group.append(scale, make('text', { class: 'an-label an-caption', 'text-anchor': 'middle', y: r + 21 }),
          make('text', { class: 'an-hub-repo', 'text-anchor': 'middle', y: r + 35 }));
        nodeLayer.append(group);
      } else {
        const scale = make('g', { class: 'an-scale' });
        const ripples = make('g', { class: 'an-ripples' });
        for (let i = 0; i < 3; i += 1) ripples.append(make('circle', { class: `rp rp${i}`, r }));
        const orbit = make('g', { class: 'an-orbit' });
        orbit.append(make('circle', { class: 'orb-track', r: r + 7 }), make('circle', { class: 'orb-dot', cx: r + 7, r: data.kind === 'sub' ? 1.8 : 2.6 }));
        const dots = make('g', { class: 'an-thoughts', transform: `translate(${f(r * 0.55)},${f(-r * 1.05)})` });
        dots.append(make('circle', { class: 'an-th an-th0', r: 1.8 }), make('circle', { class: 'an-th an-th1', cx: 5, cy: -6, r: 2.5 }),
          make('circle', { class: 'an-th an-th2', cx: 11, cy: -13, r: 3.4 }));
        scale.append(
          make('circle', { class: 'an-halo', r: r * 2.5 }),
          ripples, orbit,
          gloopBody(r),
          dots, badge(r, data.kind === 'sub' ? 0.72 : 1),
        );
        group.append(scale);
        if (data.kind === 'chat') group.append(make('text', { class: 'an-label' }), make('text', { class: 'an-sublabel' }));
        nodeLayer.append(group);
      }
      const hit = group;
      hit.addEventListener('pointerenter', () => showCard(data.id));
      hit.addEventListener('pointerleave', hideCardSoon);
      hit.addEventListener('pointerdown', (event) => grab(event, data.id));
      hit.addEventListener('click', (event) => {
        event.stopPropagation();
        if (hit.dataset.dragged) { delete hit.dataset.dragged; return; }
        nodes.get(data.id)?.data.actions?.[0]?.run();
      });
      return group;
    }

    function paint(node) {
      const { data, element } = node;
      const mood = data.mood || 'idle';
      element.setAttribute('class', `an-node an-${data.kind} st-${data.state || 'idle'} mood-${mood}${data.actions?.length ? ' can-open' : ''}`
        + `${node.isNew ? ' an-new' : ''}${element.classList.contains('amap-lit') ? ' amap-lit' : ''}`);
      if (data.kind === 'hub') {
        const icon = element.querySelector('.hub-icon');
        icon.setAttribute('d', ICONS[data.icon] || ICONS.branch);
        icon.setAttribute('transform', data.inner ? 'translate(-7.5,-17) scale(0.62)' : 'translate(-10.5,-10.5) scale(0.875)');
        element.querySelector('.an-inner').textContent = data.inner || '';
        element.querySelector('.an-caption').textContent = clip(data.label || '', 24);
        element.querySelector('.an-hub-repo').textContent = data.sublabel || '';
        return;
      }
      const shell = element.querySelector('.an-shell');
      const idle = mood === 'idle' || mood === 'done';
      shell.setAttribute('fill', `url(#gloop-${data.kind === 'sub' ? 'sub' : 'agent'}${idle ? '-idle' : ''})`);
      element.querySelector('.an-halo').setAttribute('fill', `url(#amh-${mood === 'waiting' ? 'wait' : data.kind === 'sub' ? 'sub' : 'claude'})`);
      const badgeIcon = mood === 'tool' ? ICONS[data.tool] || ICONS.tool : ICONS[mood];
      element.querySelector('.an-badge').style.display = badgeIcon && mood !== 'talking' && mood !== 'thinking' ? '' : 'none';
      if (badgeIcon) element.querySelector('.an-badge-icon').setAttribute('d', badgeIcon);
      if (data.kind === 'chat') {
        element.querySelector('.an-label').textContent = clip(data.label || '', 26);
        element.querySelector('.an-sublabel').textContent = clip(data.sublabel || '', 30);
      }
    }

    // Drawing each frame: each bubble at its place with its living shape, and the links.

    function shape(node, time) {
      const kind = node.data.kind;
      if (kind === 'hub') return;
      const mood = STILL ? 'done' : node.data.mood || 'idle';
      const t = STILL ? 0 : time / 1000;
      const r = RADIUS[kind];
      const at = WB.gloop.pose(mood, t, node.seed, node.moment);
      const face = WB.gloop.eyes(r, t, mood, node.seed, kind === 'sub', at);
      node.body.setAttribute('transform', WB.gloop.bodyTransform(at, r));
      node.body.style.filter = WB.gloop.bodyFilter(at);
      node.shell.setAttribute('d', WB.gloop.shell(r, t, mood, node.seed, at));
      node.eyes.setAttribute('d', face.eyes);
      node.glints.setAttribute('d', face.glints);
      node.blush.setAttribute('d', face.blush);
    }

    function draw(time = performance.now()) {
      const at = new Map();
      for (const node of nodes.values()) at.set(node, { x: node.x, y: node.y });
      for (const node of nodes.values()) {
        const p = at.get(node);
        node.sx = p.x;
        node.sy = p.y;
        node.element.setAttribute('transform', `translate(${f(p.x)},${f(p.y)})`);
        shape(node, time);
        if (node.data.kind === 'chat') placeLabel(node);
      }
      for (const edge of edges.values()) {
        const a = nodes.get(edge.from);
        const b = nodes.get(edge.to);
        if (!a || !b) continue;
        const d = curve(at.get(a), at.get(b), RADIUS[a.data.kind], RADIUS[b.data.kind]);
        edge.base.setAttribute('d', d);
        edge.flow.setAttribute('d', d);
      }
      if (hovered) positionCard();
    }

    // A link with a slight bend, from the parent's edge to the child's edge.
    function curve(a, b, ra, rb) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const sx = a.x + (dx / d) * (ra + 2);
      const sy = a.y + (dy / d) * (ra + 2);
      const ex = b.x - (dx / d) * (rb + 2);
      const ey = b.y - (dy / d) * (rb + 2);
      const cx = (sx + ex) / 2 - (ey - sy) * 0.14;
      const cy = (sy + ey) / 2 + (ex - sx) * 0.14;
      return `M${f(sx)},${f(sy)} Q${f(cx)},${f(cy)} ${f(ex)},${f(ey)}`;
    }

    // A chat's name (and what it's doing) sits centred under it, inside the room the layout keeps for it.
    function placeLabel(node) {
      if (node.labelPlaced) return;
      node.labelPlaced = true;
      for (const [label, y] of [[node.label, RADIUS.chat + 15], [node.sublabel, RADIUS.chat + 28]]) {
        label.setAttribute('x', 0);
        label.setAttribute('y', y);
        label.setAttribute('text-anchor', 'middle');
      }
    }

    // Updating from new data: bubbles that are still there stay put, new ones pop out of their parent.

    // The act Gloop plays when a bubble's mood changes: a celebration when its work is done, else a pop.
    function momentFor(before, mood) {
      const finished = ['thinking', 'tool', 'talking'].includes(before) && (mood === 'idle' || mood === 'done');
      return { name: finished ? 'celebrate' : mood === 'waiting' ? 'hello' : 'pop', at: WB.gloop.clock() };
    }

    function update(next) {
      const seen = new Set();
      let added = 0;
      const ordered = ['hub', 'chat', 'sub'].flatMap((kind) => next.nodes.filter((n) => n.kind === kind));
      for (const data of ordered) {
        seen.add(data.id);
        let node = nodes.get(data.id);
        if (!node) {
          const place = memory.places.get(data.id);
          node = { ...(place ? { ...place, vx: 0, vy: 0 } : birthplace(data)), data, seed: seedOf(data.id), size: 60, element: nodeElement(data) };
          node.shell = node.element.querySelector('.an-shell');
          node.body = node.element.querySelector('.an-body');
          node.eyes = node.element.querySelector('.an-eyes');
          node.glints = node.element.querySelector('.an-glints');
          node.blush = node.element.querySelector('.an-blush');
          node.label = node.element.querySelector('.an-label');
          node.sublabel = node.element.querySelector('.an-sublabel');
          node.pinned = data.kind === 'hub';
          node.isNew = !place && fitted;
          if (node.isNew) setTimeout(() => { node.isNew = false; paint(node); }, 700);
          nodes.set(data.id, node);
          if (!place) added += 1;
        }
        if (node.data !== data && node.data.mood && data.mood !== node.data.mood) node.moment = momentFor(node.data.mood, data.mood);
        node.data = data;
        paint(node);
      }
      let removed = 0;
      for (const [id, node] of nodes) {
        if (!seen.has(id)) { node.element.remove(); nodes.delete(id); removed += 1; }
      }

      const seenEdges = new Set();
      for (const data of next.nodes) {
        if (data.kind !== 'chat' && data.kind !== 'sub') continue;
        if (!nodes.has(data.parent)) continue;
        const key = `${data.parent}>${data.id}`;
        seenEdges.add(key);
        let edge = edges.get(key);
        if (!edge) {
          edge = { from: data.parent, to: data.id, element: make('g'), base: make('path', { class: 'ae-base' }), flow: make('path', { class: 'ae-flow' }) };
          edge.element.append(edge.base, edge.flow);
          edges.set(key, edge);
          edgeLayer.append(edge.element);
        }
        edge.element.setAttribute('class', `ae ae-${data.kind} mood-${data.mood || 'idle'}`);
      }
      for (const [key, edge] of edges) {
        if (!seenEdges.has(key)) { edge.element.remove(); edges.delete(key); }
      }
      if (hovered && nodes.has(hovered)) light(hovered);

      empty.hidden = nodes.size > 0;
      empty.textContent = next.emptyText || '';
      if (!fitted && nodes.size) {
        if (memory.view && !memory.autoFit) setView(memory.view);
        if (added) settle(false, 1);
        else if (autoFit) setView(fitView());
        draw();
        fitted = true;
      } else if ((added || removed) && !held) {
        settle(true, 0.5);
      }
      if (!frame) frame = requestAnimationFrame(loop);
      if (hovered) {
        if (nodes.has(hovered)) renderCard();
        else hideCard();
      }
    }

    // Pan and zoom by moving the viewBox. Fit never zooms in past actual size, so text stays its real size.

    function setView(next) {
      view = next;
      svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
      if (hovered) positionCard();
    }

    function fit() {
      const next = fitView();
      if (next) setView(next);
    }

    function fitView() {
      const box = svg.getBoundingClientRect();
      if (!nodes.size || !box.width) return null;
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const node of nodes.values()) {
        const r = RADIUS[node.data.kind] + FIT_PAD;
        minX = Math.min(minX, node.x - r - 80); maxX = Math.max(maxX, node.x + r + 80);
        minY = Math.min(minY, node.y - r - 30); maxY = Math.max(maxY, node.y + r + 20);
      }
      const scale = Math.max((maxX - minX) / box.width, (maxY - minY + 70) / box.height, 1);
      const w = box.width * scale;
      const h = box.height * scale;
      return { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - h / 2 + 15, w, h };
    }

    function toWorld(event) {
      const box = svg.getBoundingClientRect();
      return { x: view.x + ((event.clientX - box.left) / box.width) * view.w, y: view.y + ((event.clientY - box.top) / box.height) * view.h };
    }

    function onWheel(event) {
      if (!view) return;
      event.preventDefault();
      autoFit = false;
      const at = toWorld(event);
      const factor = Math.min(Math.max(Math.exp(event.deltaY * 0.0015), 0.8), 1.25);
      const box = svg.getBoundingClientRect();
      const w = Math.min(Math.max(view.w * factor, box.width / 3), box.width * 12);
      const scale = w / view.w;
      setView({ x: at.x - (at.x - view.x) * scale, y: at.y - (at.y - view.y) * scale, w, h: view.h * scale });
    }

    // Grabbing a bubble: it follows the pointer and pulls its family along; let go and the web settles again. A ticket
    // stays where you drop it.
    function grab(event, id) {
      if (event.button !== 0 || !view) return;
      event.stopPropagation();
      held = null;
      pan = { x: event.clientX, y: event.clientY, node: nodes.get(id), element: event.currentTarget, moved: false };
    }

    function onPointerDown(event) {
      if (event.button !== 0 || !view || event.target.closest('.an-node')) return;
      pan = { x: event.clientX, y: event.clientY, view: { ...view }, moved: false };
    }

    function onPointerMove(event) {
      if (!pan) return;
      const dx = event.clientX - pan.x;
      const dy = event.clientY - pan.y;
      if (!pan.moved && Math.hypot(dx, dy) < 4) return;
      if (!pan.moved) {
        pan.moved = true;
        if (!pan.node) autoFit = false;
        root.classList.add(pan.node ? 'amap-grabbing' : 'amap-panning');
        hideCard();
        if (pan.node) { held = pan.node; tween = null; }
      }
      if (pan.node) {
        const at = toWorld(event);
        held.x = at.x;
        held.y = at.y;
        return;
      }
      const box = svg.getBoundingClientRect();
      setView({ ...pan.view, x: pan.view.x - (dx / box.width) * pan.view.w, y: pan.view.y - (dy / box.height) * pan.view.h });
    }

    function onPointerUp() {
      if (!pan) return;
      if (pan.node && pan.moved) {
        pan.element.dataset.dragged = '1';
        held = null;
        settle(true, 0.35);
      }
      root.classList.remove('amap-panning', 'amap-grabbing');
      pan = null;
    }

    // Hovering: light up the bubble's family (its ticket, chat and subagents) and show its card.

    function light(id) {
      const family = new Set([id]);
      let up = nodes.get(id);
      while (up && up.data.parent) { family.add(up.data.parent); up = nodes.get(up.data.parent); }
      let grew = true;
      while (grew) {
        grew = false;
        for (const node of nodes.values()) {
          if (!family.has(node.data.id) && family.has(node.data.parent)) {
            family.add(node.data.id);
            grew = true;
          }
        }
      }
      for (const node of nodes.values()) node.element.classList.toggle('amap-lit', family.has(node.data.id));
      for (const edge of edges.values()) edge.element.classList.toggle('amap-lit', family.has(edge.from) && family.has(edge.to));
      root.classList.add('amap-focus');
    }

    function unlight() {
      root.classList.remove('amap-focus');
    }

    function showCard(id) {
      if (pan?.moved) return;
      clearTimeout(hideTimer);
      hovered = id;
      light(id);
      renderCard();
      card.hidden = false;
      positionCard();
    }

    function renderCard() {
      const data = nodes.get(hovered)?.data;
      if (!data) return;
      card.dataset.kind = data.kind;
      card.dataset.mood = data.mood || 'idle';
      card.innerHTML = `<div class="amap-card-title">${WB.esc(data.title || data.label)}</div>
        ${(data.lines || []).map((line) => `<div class="amap-card-line">${line}</div>`).join('')}
        ${data.actions?.length ? `<div class="amap-card-actions">${data.actions.map((a, i) =>
          `<button class="button small${i === 0 ? ' primary' : ''}" data-action="${i}">${WB.esc(a.label)}</button>`).join('')}</div>` : ''}`;
    }

    function positionCard() {
      const node = nodes.get(hovered);
      if (!node || !view) return;
      const box = svg.getBoundingClientRect();
      const outer = root.getBoundingClientRect();
      const scale = box.width / view.w;
      const point = { x: node.sx ?? node.x, y: node.sy ?? node.y };
      const x = box.left - outer.left + (point.x - view.x) * scale;
      const y = box.top - outer.top + (point.y - view.y) * scale;
      const r = (RADIUS[node.data.kind] + 8) * scale;
      const width = card.offsetWidth || 290;
      const right = x + r + 14;
      const left = right + width > outer.width - 8 ? Math.max(8, x - r - 14 - width) : right;
      card.style.left = `${left}px`;
      card.style.top = `${Math.min(Math.max(8, y - 26), outer.height - card.offsetHeight - 8)}px`;
    }

    function hideCardSoon() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hideCard, 220);
    }

    function hideCard() {
      clearTimeout(hideTimer);
      hovered = null;
      card.hidden = true;
      unlight();
    }

    card.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    card.addEventListener('pointerleave', hideCardSoon);
    card.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const data = nodes.get(hovered)?.data;
      hideCard();
      data?.actions?.[Number(button.dataset.action)]?.run();
    });
    const fitAgain = () => { autoFit = true; fit(); };
    root.querySelector('[data-fit]').addEventListener('click', fitAgain);
    svg.addEventListener('dblclick', (event) => { if (!event.target.closest('.an-node')) fitAgain(); });
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    let lastSize = '';
    const resize = new ResizeObserver(() => {
      const box = svg.getBoundingClientRect();
      const size = `${Math.round(box.width)}x${Math.round(box.height)}`;
      if (size !== lastSize && fitted && autoFit) fit();
      lastSize = size;
    });
    resize.observe(svg);

    return {
      update,
      destroy() {
        memory.places = new Map([...nodes].map(([id, n]) => [id, { x: n.x, y: n.y, size: n.size }]));
        memory.view = view;
        memory.autoFit = autoFit;
        cancelAnimationFrame(frame);
        frame = 0;
        clearTimeout(hideTimer);
        resize.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        host.innerHTML = '';
      },
    };
  };
})();

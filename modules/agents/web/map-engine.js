// The agent map's moving parts (WB.agents.mapEngine): bubbles kept by id and updated one by one, settling to the
// layout (map-layout.js) and gliding there in under half a second, the frame loop, pan and zoom, dragging, and which
// bubble is hovered. The map component (agent-map.js) draws the frame round it and the hover card.
// Drag a bubble to move it (its subagents follow; let go and it springs back), drag the background to pan, scroll to
// zoom, double-click the background (or Fit) to see it all; until you pan or zoom it keeps everything in view.
// Positions and zoom are remembered while Workbench is open, so coming back (or pressing Back) finds it as you left it.

(() => {
  const { RADIUS, layout, synapses, zoneOf, tick } = WB.agents.mapLayout;
  const { build, paint, shape, curve, arc, edge: makeEdge, zone: makeZone, momentFor, f } = WB.agents.mapDraw;
  const FIT_PAD = 24;
  const SETTLE_MS = 420;
  const memory = { places: new Map(), view: null, autoFit: true };

  // onHover(id | null): the bubble whose card shows.
  WB.agents.mapEngine = (root, { onHover }) => {
    const svg = root.querySelector('svg');
    const zoneLayer = root.querySelector('.amap-zones');
    const edgeLayer = root.querySelector('.amap-edges');
    const nodeLayer = root.querySelector('.amap-nodes');
    const card = root.querySelector('.amap-card');
    const legend = root.querySelector('.amap-legend');

    const nodes = new Map();
    const edges = new Map();
    const zones = new Map();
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

    // Settling: work out every spot, put every bubble on its own, run the simulation to rest in one go to nudge apart
    // any that still touch (a few milliseconds, out of sight), then glide every bubble from where it was to where it
    // settled. New bubbles glide out of their parent.
    function settle(animate, heat) {
      const from = new Map([...nodes.values()].map((n) => [n, { x: n.x, y: n.y }]));
      layout(nodes, viewAspect());
      for (const kind of ['hub', 'chat', 'sub']) {
        for (const node of nodes.values()) {
          if (node.data.kind !== kind) continue;
          const parent = nodes.get(node.data.parent);
          if (kind === 'hub') { node.x = node.tx; node.y = node.ty; node.pinned = true; }
          else if (parent && node.rx != null) { node.x = parent.x + node.rx; node.y = parent.y + node.ry; }
        }
      }
      alpha = heat;
      for (let i = 0; i < 260; i += 1) { tick(nodes, held, alpha); alpha *= 0.975; }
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
        tick(nodes, held, 0.3);
      } else if (tween) {
        glide(time);
      } else if (time - lastDraw <= 33) {
        return;
      }
      draw(time);
      lastDraw = time;
    }

    function draw(time = performance.now()) {
      for (const node of nodes.values()) {
        node.sx = node.x;
        node.sy = node.y;
        node.element.setAttribute('transform', `translate(${f(node.x)},${f(node.y)})`);
        shape(node, time);
      }
      const middles = new Map([...zones].map(([group, zone]) => [group, middleOf(zone)]));
      for (const link of edges.values()) {
        const a = nodes.get(link.from);
        const b = nodes.get(link.to);
        if (!a || !b) continue;
        const middle = link.synapse && middles.get(a.data.group);
        const d = (middle && arc(a, b, middle, RADIUS.hub)) || curve(a, b, RADIUS[a.data.kind], RADIUS[b.data.kind]);
        link.base.setAttribute('d', d);
        link.flow.setAttribute('d', d);
      }
      for (const [group, zone] of zones) {
        const middle = middles.get(group);
        zone.element.style.display = middle.tickets > 1 ? '' : 'none';
        zone.label.setAttribute('x', f(middle.x));
        zone.label.setAttribute('y', f(middle.y));
      }
      if (hovered) positionCard();
    }

    // The middle of a repo's ring of tickets, where its name floats and round which its synapses arc. A repo of one
    // ticket has no ring (the ticket already says its repo), so its name isn't shown.
    function middleOf(zone) {
      const tickets = zone.members.filter((n) => n.data.kind === 'hub');
      const mean = (pick) => tickets.reduce((sum, n) => sum + pick(n), 0) / Math.max(1, tickets.length);
      return { x: mean((n) => n.x), y: mean((n) => n.y), tickets: tickets.length };
    }

    // A zone for each repo, round every bubble whose ticket belongs to it.
    function syncZones() {
      const groupOf = (node) => {
        while (node && node.data.kind !== 'hub') node = nodes.get(node.data.parent);
        return node?.data.group || '';
      };
      const members = new Map();
      for (const node of nodes.values()) {
        const group = groupOf(node);
        if (!group) continue;
        if (!members.has(group)) members.set(group, []);
        members.get(group).push(node);
      }
      for (const [group, list] of members) {
        if (!zones.has(group)) zones.set(group, makeZone(group, zoneLayer));
        zones.get(group).members = list;
      }
      for (const [group, zone] of zones) {
        if (!members.has(group)) { zone.element.remove(); zones.delete(group); }
      }
    }

    // Where a new bubble starts: at its parent, so it grows out of it.
    function birthplace(data) {
      const parent = data.parent && nodes.get(data.parent);
      if (!parent) return { x: 0, y: 0, vx: 0, vy: 0 };
      const angle = Math.random() * Math.PI * 2;
      return { x: parent.x + Math.cos(angle) * 6, y: parent.y + Math.sin(angle) * 6, vx: 0, vy: 0 };
    }

    function addNode(data) {
      const place = memory.places.get(data.id);
      const node = { ...(place ? { ...place, vx: 0, vy: 0 } : birthplace(data)), data, seed: WB.gloop.seedOf(data.id) };
      const group = build(node, nodeLayer);
      group.addEventListener('pointerenter', () => showCard(data.id));
      group.addEventListener('pointerleave', hideCardSoon);
      group.addEventListener('pointerdown', (event) => grab(event, data.id));
      group.addEventListener('click', (event) => {
        event.stopPropagation();
        if (group.dataset.dragged) { delete group.dataset.dragged; return; }
        nodes.get(data.id)?.data.actions?.[0]?.run();
      });
      node.pinned = data.kind === 'hub';
      node.isNew = !place && fitted;
      if (node.isNew) setTimeout(() => { node.isNew = false; paint(node); }, 700);
      nodes.set(data.id, node);
      return !place;
    }

    // New data: bubbles that are still there stay put and are only repainted, new ones pop out of their parent.
    function update(next) {
      const seen = new Set();
      let added = 0;
      const ordered = ['hub', 'chat', 'sub'].flatMap((kind) => next.nodes.filter((n) => n.kind === kind));
      for (const data of ordered) {
        seen.add(data.id);
        if (!nodes.has(data.id) && addNode(data)) added += 1;
        const node = nodes.get(data.id);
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
        if ((data.kind !== 'chat' && data.kind !== 'sub') || !nodes.has(data.parent)) continue;
        const key = `${data.parent}>${data.id}`;
        seenEdges.add(key);
        if (!edges.has(key)) edges.set(key, makeEdge(data.parent, data.id, edgeLayer));
        edges.get(key).element.setAttribute('class', `ae ae-${data.kind} mood-${data.mood || 'idle'}`);
      }
      // Synapses: tickets of one repo joined in order, carrying a slow signal while either one's chats work.
      for (const [a, b] of synapses([...nodes.values()].filter((n) => n.data.kind === 'hub'))) {
        const key = `${a.data.id}~${b.data.id}`;
        seenEdges.add(key);
        if (!edges.has(key)) edges.set(key, { ...makeEdge(a.data.id, b.data.id, edgeLayer, true), synapse: true });
        const live = a.data.state === 'working' || b.data.state === 'working';
        edges.get(key).element.setAttribute('class', `ae ae-syn${live ? ' syn-live' : ''}`);
      }
      for (const [key, link] of edges) {
        if (!seenEdges.has(key)) { link.element.remove(); edges.delete(key); }
      }
      syncZones();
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
      if (hovered && nodes.has(hovered)) light(hovered);
      else if (hovered) hideCard();
    }

    // Pan and zoom by moving the viewBox. Fit never zooms in past actual size, so text stays its real size.

    function setView(next) {
      if (!next) return;
      view = next;
      svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
      if (hovered) positionCard();
    }

    // The width over height of the room the map shows in: the view, less the legend along its foot.
    function viewAspect() {
      const box = svg.getBoundingClientRect();
      const room = box.height - legendSpace();
      return box.width && room > 0 ? box.width / room : 1.6;
    }

    function legendSpace() {
      return legend && !legend.hidden ? legend.offsetHeight + 12 : 0;
    }

    function fitView() {
      const box = svg.getBoundingClientRect();
      const below = legendSpace();
      if (!nodes.size || !box.width || box.height <= below) return null;
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const node of nodes.values()) {
        const r = RADIUS[node.data.kind] + FIT_PAD;
        minX = Math.min(minX, node.x - r - 80); maxX = Math.max(maxX, node.x + r + 80);
        minY = Math.min(minY, node.y - r - 30); maxY = Math.max(maxY, node.y + r + 20);
      }
      for (const zone of zones.values()) {
        const { x, y, r } = zoneOf(zone.members.map((n) => ({ x: n.x, y: n.y, kind: n.data.kind })));
        minX = Math.min(minX, x - r - 8); maxX = Math.max(maxX, x + r + 8);
        minY = Math.min(minY, y - r - 8); maxY = Math.max(maxY, y + r + 8);
      }
      const scale = Math.max((maxX - minX) / box.width, (maxY - minY + 70) / (box.height - below), 1);
      const w = box.width * scale;
      const h = box.height * scale;
      return { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - (h - below * scale) / 2 + 15, w, h };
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

    // Grabbing a bubble: it follows the pointer and pulls its family along; let go and the web settles again.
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
      for (const link of edges.values()) link.element.classList.toggle('amap-lit', family.has(link.from) && family.has(link.to));
      root.classList.add('amap-focus');
    }

    function showCard(id) {
      if (pan?.moved) return;
      clearTimeout(hideTimer);
      hovered = id;
      light(id);
      onHover(id);
    }

    function positionCard() {
      const node = nodes.get(hovered);
      if (!node || !view || card.hidden) return;
      const box = svg.getBoundingClientRect();
      const outer = root.getBoundingClientRect();
      const scale = box.width / view.w;
      const x = box.left - outer.left + ((node.sx ?? node.x) - view.x) * scale;
      const y = box.top - outer.top + ((node.sy ?? node.y) - view.y) * scale;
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
      root.classList.remove('amap-focus');
      onHover(null);
    }

    function fitAgain() {
      autoFit = true;
      setView(fitView());
    }

    svg.addEventListener('dblclick', (event) => { if (!event.target.closest('.an-node')) fitAgain(); });
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    // A new size refits the view and, once it stops changing, packs the families again for the new shape.
    let lastSize = '';
    let repack = 0;
    const resize = new ResizeObserver(() => {
      const box = svg.getBoundingClientRect();
      const size = `${Math.round(box.width)}x${Math.round(box.height)}`;
      if (size !== lastSize && fitted && autoFit) {
        setView(fitView());
        clearTimeout(repack);
        repack = setTimeout(() => { if (!held) settle(true, 0.3); }, 200);
      }
      lastSize = size;
    });
    resize.observe(svg);

    return {
      update,
      fitAgain,
      positionCard,
      hideCard,
      hideCardSoon,
      keepCard: () => clearTimeout(hideTimer),
      destroy() {
        memory.places = new Map([...nodes].map(([id, n]) => [id, { x: n.x, y: n.y, tx: n.tx, ty: n.ty }]));
        memory.view = view;
        memory.autoFit = autoFit;
        cancelAnimationFrame(frame);
        frame = 0;
        clearTimeout(hideTimer);
        clearTimeout(repack);
        resize.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
      },
    };
  };
})();

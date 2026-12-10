// The agent map's bubbles and links as SVG (WB.agents.mapDraw): each bubble's parts are built once, then paint()
// gives them what the agent is now and shape() moves them every frame, so nothing is ever rebuilt.
// What a bubble is sets its look; what it's doing sets how it moves (its face shows it too):
//   thinking   the outline wobbles, the eyes drift up and thought-dots float up
//   using a tool   a dot orbits it and a badge shows the tool (reading, editing, running, the web, ...)
//   replying   it pulses like speech and ripples spread out
//   waiting for you   an amber glow breathes around it with a bobbing "?"
//   idle   it goes muted and still, breathing slowly

(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const STILL = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { RADIUS } = WB.agents.mapLayout;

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

  const make = (tag, attrs = {}) => {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    return element;
  };
  const clip = (text, size) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
  const f = (n) => n.toFixed(1);

  function badge(r, scale) {
    const group = make('g', { class: 'an-badge', transform: `translate(${f(r * 0.74)},${f(-r * 0.74)})` });
    group.append(make('circle', { class: 'an-badge-bg', r: 9 * scale }),
      make('path', { class: 'an-badge-icon', transform: `scale(${0.5 * scale}) translate(-12,-12)` }));
    return group;
  }

  // Gloop's body (gloop.js): outline, gloss and face, moved and squashed as one.
  function gloopBody(r) {
    const body = make('g', { class: 'an-body' });
    body.append(make('path', { class: 'an-shell' }),
      make('ellipse', { class: 'an-light', cx: f(-r * 0.24), cy: f(-r * 0.4), rx: f(r * 0.7), ry: f(r * 0.53), fill: 'url(#gloop-light)' }),
      make('path', { class: 'an-blush' }), make('path', { class: 'an-eyes' }), make('path', { class: 'an-glints' }));
    return body;
  }

  function hubParts(r) {
    const scale = make('g', { class: 'an-scale' });
    scale.append(
      make('circle', { class: 'hub-glow', r: r * 2.2 }),
      make('circle', { class: 'hub-spin', r: r + 7 }),
      make('circle', { class: 'hub-disc', r }),
      make('circle', { class: 'hub-rim', r: r - 3.5 }),
      make('path', { class: 'hub-icon' }),
      make('text', { class: 'an-inner', 'text-anchor': 'middle', y: 12 }),
    );
    return [scale, make('text', { class: 'an-label an-caption', 'text-anchor': 'middle', y: r + 21 }),
      make('text', { class: 'an-hub-repo', 'text-anchor': 'middle', y: r + 35 })];
  }

  function agentParts(kind, r) {
    const scale = make('g', { class: 'an-scale' });
    const ripples = make('g', { class: 'an-ripples' });
    for (let i = 0; i < 3; i += 1) ripples.append(make('circle', { class: `rp rp${i}`, r }));
    const orbit = make('g', { class: 'an-orbit' });
    orbit.append(make('circle', { class: 'orb-track', r: r + 7 }), make('circle', { class: 'orb-dot', cx: r + 7, r: kind === 'sub' ? 1.8 : 2.6 }));
    const dots = make('g', { class: 'an-thoughts', transform: `translate(${f(r * 0.55)},${f(-r * 1.05)})` });
    dots.append(make('circle', { class: 'an-th an-th0', r: 1.8 }), make('circle', { class: 'an-th an-th1', cx: 5, cy: -6, r: 2.5 }),
      make('circle', { class: 'an-th an-th2', cx: 11, cy: -13, r: 3.4 }));
    scale.append(make('circle', { class: 'an-halo', r: r * 2.5 }), ripples, orbit, gloopBody(r), dots, badge(r, kind === 'sub' ? 0.72 : 1));
    if (kind !== 'chat') return [scale];
    // A chat's name (and what it's doing) sits centred under it, inside the room the layout keeps for it.
    return [scale, make('text', { class: 'an-label', x: 0, y: r + 15, 'text-anchor': 'middle' }),
      make('text', { class: 'an-sublabel', x: 0, y: r + 28, 'text-anchor': 'middle' })];
  }

  // A bubble's group, added to the layer, with the parts draw() and paint() reach for kept on the node.
  function build(node, layer) {
    const { kind } = node.data;
    const group = make('g');
    group.append(...(kind === 'hub' ? hubParts(RADIUS.hub) : agentParts(kind, RADIUS[kind])));
    layer.append(group);
    const part = (name) => group.querySelector(name);
    Object.assign(node, {
      element: group, shell: part('.an-shell'), body: part('.an-body'), eyes: part('.an-eyes'), glints: part('.an-glints'),
      blush: part('.an-blush'), label: part('.an-label'), sublabel: part('.an-sublabel'),
    });
    return group;
  }

  // What the agent is now: its class (look and mood), fill, glow, badge and words.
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
    const idle = mood === 'idle' || mood === 'done';
    node.shell.setAttribute('fill', `url(#gloop-${data.kind === 'sub' ? 'sub' : 'agent'}${idle ? '-idle' : ''})`);
    element.querySelector('.an-halo').setAttribute('fill', `url(#amh-${mood === 'waiting' ? 'wait' : data.kind === 'sub' ? 'sub' : 'claude'})`);
    const badgeIcon = mood === 'tool' ? ICONS[data.tool] || ICONS.tool : ICONS[mood];
    element.querySelector('.an-badge').style.display = badgeIcon && mood !== 'talking' && mood !== 'thinking' ? '' : 'none';
    if (badgeIcon) element.querySelector('.an-badge-icon').setAttribute('d', badgeIcon);
    if (data.kind === 'chat') {
      node.label.textContent = clip(data.label || '', 26);
      node.sublabel.textContent = clip(data.sublabel || '', 30);
    }
  }

  // A bubble's living shape this frame.
  function shape(node, time) {
    const { kind } = node.data;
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

  // A synapse: the stretch of its repo's ring (round `middle`) from one ticket's edge to the next's, bowing outward
  // like the ring itself. Null when the tickets are too close for an arc between them.
  function arc(a, b, middle, r) {
    const from = Math.atan2(a.y - middle.y, a.x - middle.x);
    const to = Math.atan2(b.y - middle.y, b.x - middle.x);
    const radius = (Math.hypot(a.x - middle.x, a.y - middle.y) + Math.hypot(b.x - middle.x, b.y - middle.y)) / 2;
    if (radius < r * 2) return null;
    let turn = to - from;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn <= -Math.PI) turn += Math.PI * 2;
    // Two tickets: the half ring over the top, whichever way round they stand.
    if (Math.abs(Math.abs(turn) - Math.PI) < 1e-6) turn = Math.sin(from) < 0 || (Math.sin(from) === 0 && Math.cos(from) > 0) ? -Math.PI : Math.PI;
    const way = Math.sign(turn);
    const trim = (r + 2) / radius;
    if (Math.abs(turn) <= trim * 2) return null;
    const start = from + way * trim;
    const end = to - way * trim;
    const at = (angle) => `${f(middle.x + Math.cos(angle) * radius)},${f(middle.y + Math.sin(angle) * radius)}`;
    return `M${at(start)} A${f(radius)},${f(radius)} 0 0 ${way > 0 ? 1 : 0} ${at(end)}`;
  }

  // A link's line and its flowing particles; synapses go beneath the rest.
  function edge(from, to, layer, beneath) {
    const made = { from, to, element: make('g'), base: make('path', { class: 'ae-base' }), flow: make('path', { class: 'ae-flow' }) };
    made.element.append(made.base, made.flow);
    if (beneath) layer.prepend(made.element); else layer.append(made.element);
    return made;
  }

  // A repo's zone: its name in the repo's colour, floating in the middle of its ring of tickets, beneath everything else.
  function zone(group, layer) {
    const made = { element: make('g', { class: 'amap-zone' }), label: make('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central' }) };
    made.element.style.setProperty('--zone', WB.agentColor(group));
    made.label.textContent = group;
    made.element.append(made.label);
    layer.append(made.element);
    return made;
  }

  // The act Gloop plays when a bubble's mood changes: a celebration when its work is done, else a pop.
  function momentFor(before, mood) {
    const finished = ['thinking', 'tool', 'talking'].includes(before) && (mood === 'idle' || mood === 'done');
    return { name: finished ? 'celebrate' : mood === 'waiting' ? 'hello' : 'pop', at: WB.gloop.clock() };
  }

  WB.agents.mapDraw = { ICONS, build, paint, shape, curve, arc, edge, zone, momentFor, f };
})();

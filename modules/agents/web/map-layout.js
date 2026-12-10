// Where the agent map's bubbles belong (WB.agents.mapLayout), and the short simulation that springs them there.
//
// Layout is a cloud of zones: each ticket's chats close round it, subagents in rows on a fan beyond their chat, the
// tickets of one repo standing in a ring of their own (their chats fanning outward), and the zones floating together
// like cells, pressed into the shape of the window. The places' hubs (Workbench, the general Chat: `dock`) stand in a
// column of their own at the left, and new zones join the cloud on its right, so it grows away from them. Every bubble gets a spot from that; the simulation then springs bubbles to their spots and
// nudges apart any that still touch.
//
// A node here is the engine's: { data: { id, kind, parent, order, group, dock }, x, y, vx, vy, pinned } plus what layout()
// adds: tx, ty (a ticket's spot), rx, ry (a chat's spot from its ticket, a subagent's from its chat) and angle.

(() => {
  const RADIUS = { hub: 30, chat: 19, sub: 10 };
  // The room each bubble takes, its label included (chat and ticket names sit below them): width, height, and how
  // far the middle of that room sits below the bubble's centre.
  const BOX = { hub: { w: 170, h: 96, dy: 10 }, chat: { w: 168, h: 74, dy: 13 }, sub: { w: 26, h: 26, dy: 0 } };

  const CHAT_DISTANCE = 115;    // the least from a ticket out to its chats
  const STAGGER_FROM = 10;      // from this many chats on a ticket, every other one sits a label further out
  const SUB_FIRST = 62;         // from a chat out to its first row of subagents
  const SUB_FAN = 2.2;          // how wide (in radians) a chat's rows of subagents spread
  const SUB_ROW = 32;           // between rows of subagents
  const SUB_GAP = 30;           // between subagents in a row
  const HUB_GAP = 200;          // the least between neighbouring tickets on a repo's ring
  const FAMILY_GAP = 30;        // between neighbouring families' rooms on a ring
  const ZONE_PAD = 46;          // from a zone's outermost bubble to its rim (room for labels and the repo's name)
  const ZONE_GAP = 44;          // between neighbouring zones
  const DOCK_SHARE = 0.78;      // how much of the view's width the cloud is shaped to, beside the dock
  const SPRING = 0.16;

  // Each ticket's family is laid out round the ticket itself: its chats round it, as close as their labels allow, and
  // each chat's subagents in rows on a fan beyond it. The families of one repo (its `group`) stand in a ring (see
  // ring()); a ticket with no group is a zone of its own. Then the zones float as a cloud (see cloud())
  // shaped to a view of this `aspect` (width over height). A chat's spot is kept relative to its ticket and a
  // subagent's to its chat, so a dragged bubble takes its family along.
  function layout(nodes, aspect = 1.6) {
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
    const groups = new Map();
    for (const hub of hubs) {
      const key = hub.data.group || `\u0000${hub.data.id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ hub, was: hub.tx == null ? null : { x: hub.tx, y: hub.ty } });
    }
    const zones = [...groups.values()].map((families) => ring(families, childrenOf, chatWeight));
    const docked = zones.filter((zone) => zone.families.some((family) => family.hub.data.dock));
    const floating = zones.filter((zone) => !docked.includes(zone));
    if (floating.length) cloud(floating, docked.length ? aspect * DOCK_SHARE : aspect);
    dock(docked, floating);
    for (const zone of zones) {
      for (const family of zone.families) {
        family.hub.tx = zone.x + family.x - family.dx;
        family.hub.ty = zone.y + family.y - family.dy;
      }
    }
  }

  // Which tickets a synapse joins: each to the one after it in the same group (repo), in order, round its ring (the
  // last back to the first, from three on).
  function synapses(hubs) {
    const groups = new Map();
    for (const hub of [...hubs].sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0))) {
      if (!hub.data.group) continue;
      if (!groups.has(hub.data.group)) groups.set(hub.data.group, []);
      groups.get(hub.data.group).push(hub);
    }
    return [...groups.values()].flatMap((list) => {
      const pairs = list.slice(1).map((hub, i) => [list[i], hub]);
      if (list.length > 2) pairs.push([list[list.length - 1], list[0]]);
      return pairs;
    });
  }

  // Stands one repo's tickets in a ring, in order from the top, each in a slice sized by how much hangs off it and
  // its chats fanning outward, the ring just wide enough that neighbouring families clear each other. A repo of one
  // ticket has its chats all round it. Returns the zone that holds them: a circle (see zoneOf) with each family's
  // middle kept relative to its centre, where the zone was last time if its tickets were placed before.
  function ring(families, childrenOf, chatWeight) {
    const count = families.length;
    const weights = families.map(({ hub }) => Math.max(1, childrenOf(hub).reduce((sum, chat) => sum + chatWeight(chat), 0)));
    const slices = shares(weights, Math.PI * 2, 0.5);
    let at = -Math.PI / 2 - slices[0] / 2;
    families.forEach((family, i) => {
      family.angle = count === 1 ? -Math.PI / 2 : at + slices[i] / 2;
      at += slices[i];
      const fan = count === 1 ? Math.PI * 2 : Math.min(Math.max(slices[i] * 1.5, 1.8), 3.6);
      placeFamily(family.hub, childrenOf, chatWeight, family.angle, fan);
      // A family takes its room: w by h, its middle dx, dy from its ticket.
      const room = roomOf(family.hub, childrenOf);
      Object.assign(family, { w: room.right - room.left, h: room.bottom - room.top,
        dx: (room.left + room.right) / 2, dy: (room.top + room.bottom) / 2 });
    });
    let radius = count === 1 ? 0 : HUB_GAP / (2 * Math.sin(Math.PI / count));
    for (let grow = 0; grow < 80; grow += 1) {
      for (const family of families) {
        family.x = Math.cos(family.angle) * radius + family.dx;
        family.y = Math.sin(family.angle) * radius + family.dy;
      }
      const touching = families.some((a, i) => families.some((b, j) => j > i && boxClear(a, b, FAMILY_GAP) > 0));
      if (!touching) break;
      radius *= 1.06;
    }
    const points = families.flatMap((family) => pointsOf(family.hub, family.x - family.dx, family.y - family.dy, childrenOf));
    const zone = zoneOf(points);
    for (const family of families) { family.x -= zone.x; family.y -= zone.y; }
    const r = zone.r + ZONE_GAP / 2;
    const placed = families.filter((family) => family.was);
    const mean = (pick) => placed.reduce((sum, family) => sum + pick(family), 0) / placed.length;
    return { families, r, w: r * 2, h: r * 2,
      x: placed.length ? mean((f) => f.was.x - (f.x - f.dx)) : null, y: placed.length ? mean((f) => f.was.y - (f.y - f.dy)) : null };
  }

  // Where a ticket's bubbles sit, its own at (x, y): [{ x, y, kind }].
  function pointsOf(hub, x, y, childrenOf) {
    const points = [{ x, y, kind: 'hub' }];
    for (const chat of childrenOf(hub)) {
      points.push({ x: x + chat.rx, y: y + chat.ry, kind: 'chat' });
      for (const sub of childrenOf(chat)) points.push({ x: x + chat.rx + sub.rx, y: y + chat.ry + sub.ry, kind: 'sub' });
    }
    return points;
  }

  // The circle round some bubbles ([{ x, y, kind }]): about the smallest that holds them (found by stepping, less
  // each time, towards whichever is furthest out), reaching ZONE_PAD past the furthest.
  function zoneOf(points) {
    const reach = (p, x, y) => Math.hypot(p.x - x, p.y - y) + RADIUS[p.kind];
    let x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    let y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    for (let step = 1; step <= 60 && points.length > 1; step += 1) {
      let far = points[0];
      for (const p of points) if (reach(p, x, y) > reach(far, x, y)) far = p;
      x += (far.x - x) / (step + 1);
      y += (far.y - y) / (step + 1);
    }
    return { x, y, r: Math.max(...points.map((p) => reach(p, x, y))) + ZONE_PAD };
  }

  // Stands the docked zones in a column, in order from the top, just left of the cloud and level with its middle.
  function dock(docked, floating) {
    if (!docked.length) return;
    const left = floating.length ? Math.min(...floating.map((zone) => zone.x - zone.r)) : 0;
    const x = left - Math.max(...docked.map((zone) => zone.r));
    let y = -docked.reduce((sum, zone) => sum + zone.r * 2, 0) / 2;
    for (const zone of docked) {
      zone.x = x;
      zone.y = y + zone.r;
      y += zone.r * 2;
    }
  }

  // Floats the zones together. Each is pulled towards the middle, harder up and down than across, and pushed off any
  // it overlaps; how much harder is tuned over a few rounds towards the view's shape, and the round that would show
  // biggest in the view is kept (with few zones the shape can only be roughly right). Zones start where they were
  // last time; new ones on the cloud's right (on a sunflower spiral when none has a place yet).
  function cloud(zones, aspect) {
    const spread = zones.reduce((sum, zone) => sum + zone.r, 0) / zones.length;
    const placed = zones.filter((zone) => zone.x != null);
    let right = placed.length ? Math.max(...placed.map((zone) => zone.x + zone.r)) : 0;
    zones.forEach((zone, i) => {
      if (zone.x != null) return;
      if (placed.length) {
        zone.x = right + zone.r;
        zone.y = (i % 2 ? 1 : -1) * zone.r * 0.3;
        right += zone.r * 2;
        return;
      }
      const turn = i * 2.39996;
      const out = Math.sqrt(i + 0.5) * spread * 1.6;
      zone.x = Math.cos(turn) * out * Math.sqrt(aspect);
      zone.y = Math.sin(turn) * out / Math.sqrt(aspect);
    });
    let stretch = aspect * aspect;
    let best = null;
    for (let round = 0; round < 6; round += 1) {
      for (let step = 0; step < 250; step += 1) relax(zones, stretch, circleClear);
      const { width, height } = extentOf(zones);
      const size = Math.max(width, height * aspect);
      if (!best || size < best.size) best = { size, at: zones.map((zone) => [zone.x, zone.y]) };
      const shape = width / Math.max(1, height);
      if (zones.length < 3 || Math.abs(Math.log(shape / aspect)) < 0.08) break;
      stretch *= Math.min(Math.max((aspect / shape) ** 2, 0.25), 4);
    }
    zones.forEach((zone, i) => { [zone.x, zone.y] = best.at[i]; });
    for (let step = 0; step < 40; step += 1) relax(zones, Infinity, circleClear, false);
    // The cloud's middle back at the origin.
    const mx = zones.reduce((sum, zone) => sum + zone.x, 0) / zones.length;
    const my = zones.reduce((sum, zone) => sum + zone.y, 0) / zones.length;
    for (const zone of zones) { zone.x -= mx; zone.y -= my; }
  }

  // One step of floating: the pull to the middle (`stretch` times weaker across; none without `pull`, to finish
  // clearing overlaps), then any two that overlap pushed apart along the line between them (so it stays loose, not a
  // grid) by as much as `clear` says they must move.
  function relax(items, stretch, clear, pull = true) {
    for (const item of items) {
      if (!pull) break;
      item.x -= (item.x / stretch) * 0.03;
      item.y -= item.y * 0.03;
    }
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.x === b.x && a.y === b.y) { b.x += 0.1 * (j - i); b.y += 0.1; }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const move = clear(a, b, dx, dy, d);
        if (move <= 0) continue;
        const push = move / d / 2;
        a.x -= dx * push; a.y -= dy * push;
        b.x += dx * push; b.y += dy * push;
      }
    }
  }

  // How far apart two rooms must move along the line between them to leave `gap` between their edges.
  function boxClear(a, b, gap) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const ox = (a.w + b.w) / 2 + gap - Math.abs(dx);
    const oy = (a.h + b.h) / 2 + gap - Math.abs(dy);
    if (ox <= 0 || oy <= 0) return 0;
    return Math.min(dx ? ox / Math.abs(dx / d) : Infinity, dy ? oy / Math.abs(dy / d) : Infinity);
  }

  const circleClear = (a, b, dx, dy, d) => a.r + b.r - d;

  // The width and height of some rooms together.
  function extentOf(items) {
    const edge = (pick) => items.map(pick);
    const width = Math.max(...edge((f) => f.x + f.w / 2)) - Math.min(...edge((f) => f.x - f.w / 2));
    const height = Math.max(...edge((f) => f.y + f.h / 2)) - Math.min(...edge((f) => f.y - f.h / 2));
    return { width, height };
  }

  // The room a ticket's family takes, labels included, measured from the ticket.
  function roomOf(hub, childrenOf) {
    const room = { left: 0, right: 0, top: 0, bottom: 0 };
    const take = (kind, x, y) => {
      const box = BOX[kind];
      room.left = Math.min(room.left, x - box.w / 2);
      room.right = Math.max(room.right, x + box.w / 2);
      room.top = Math.min(room.top, y + box.dy - box.h / 2);
      room.bottom = Math.max(room.bottom, y + box.dy + box.h / 2);
    };
    take('hub', 0, 0);
    for (const chat of childrenOf(hub)) {
      take('chat', chat.rx, chat.ry);
      for (const sub of childrenOf(chat)) take('sub', chat.rx + sub.rx, chat.ry + sub.ry);
    }
    return room;
  }

  // Lays out one ticket's chats on a fan `fan` radians wide facing `facing` (all round it, the first straight above,
  // when the fan is a full circle), and their subagents beyond them. Labels are wide, so chats above and below the
  // ticket need more of the fan than those beside it: each chat's share is weighed by the room its label takes across
  // it there (settled in a few passes), which lets every chat sit at one distance, as close as the labels allow.
  function placeFamily(hub, childrenOf, chatWeight, facing, fan) {
    const chats = childrenOf(hub);
    if (!chats.length) return;
    const across = (angle) => Math.abs(Math.sin(angle)) * BOX.chat.w + Math.abs(Math.cos(angle)) * BOX.chat.h;
    const along = (angle) => Math.abs(Math.cos(angle)) * BOX.chat.w + Math.abs(Math.sin(angle)) * BOX.chat.h;
    const round = fan >= Math.PI * 2 - 0.01;
    const aim = (slices) => {
      let at = round ? -Math.PI / 2 - slices[0] / 2 : facing - fan / 2;
      for (const [i, chat] of chats.entries()) {
        chat.angle = at + slices[i] / 2;
        at += slices[i];
      }
    };
    let slices = shares(chats.map(chatWeight), fan, 0.6);
    for (let pass = 0; pass < 4; pass += 1) {
      aim(slices);
      slices = shares(chats.map((chat) => chatWeight(chat) * across(chat.angle)), fan, 0.5);
    }
    aim(slices);
    // Very many chats alternate between two distances, so a chat's label only has to clear the next-but-one.
    const staggered = chats.length >= STAGGER_FROM;
    let distance = CHAT_DISTANCE;
    if (chats.length > 1) {
      for (const [i, chat] of chats.entries()) distance = Math.max(distance, across(chat.angle) / (slices[i] * (staggered ? 2 : 1)));
    }
    for (const [i, chat] of chats.entries()) {
      const own = distance + (staggered && i % 2 ? along(chat.angle) + 8 : 0);
      chat.rx = Math.cos(chat.angle) * own;
      chat.ry = Math.sin(chat.angle) * own;
      placeSubagents(chat, childrenOf(chat));
    }
  }

  // A chat's subagents in rows on a fan beyond it (away from its ticket), each row as full as it fits, filled in
  // order.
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
  }

  // Splits `total` between weights, each getting at least `floor` of an even share.
  function shares(weights, total, floor) {
    if (!weights.length) return [];
    const even = total / weights.length;
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map((w) => even * floor + (total - even * floor * weights.length) * (w / sum));
  }

  // A bubble's spot right now: a ticket's own, a chat's or subagent's relative to where its parent is.
  function target(nodes, node) {
    if (node.data.kind === 'hub') return { x: node.tx ?? 0, y: node.ty ?? 0 };
    const parent = nodes.get(node.data.parent);
    if (!parent || node.rx == null) return null;
    return { x: parent.x + node.rx, y: parent.y + node.ry };
  }

  // One step of the simulation. Bubbles whose rooms overlap push apart along the shorter way out (a ticket only
  // pushes, it never moves; nor does the one you hold; a bubble and its parent, placed together, leave each other
  // be), then each springs to its spot.
  function tick(nodes, held, alpha) {
    const list = [...nodes.values()];
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      const boxA = BOX[a.data.kind];
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        if (a.data.parent === b.data.id || b.data.parent === a.data.id) continue;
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
    for (const node of list) {
      const spot = target(nodes, node);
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

  WB.agents.mapLayout = { RADIUS, BOX, layout, synapses, zoneOf, tick };
})();

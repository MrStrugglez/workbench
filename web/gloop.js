// Gloop: Workbench's own face for an AI agent, used wherever one appears (the chat header and welcome, a
// working chat's hint, the agent map, the dashboard, the trace). A soft, matte green blob (gently shaded, lit softly
// from the top left, never glossy) with a living outline, two eyes and a little blush. His mood shows what the agent is doing, all the time:
//   thinking   sways, eyes drift up and to the side, thought bubbles rise
//   tool       eyes narrow and look down at the work, a spark orbits him, he jitters as if typing
//   talking    pulses and bounces like speech
//   waiting    eyes wide, bobbing: he's looking at you
//   ready      calm, breathing, blinking (a chat waiting for your next message)
//   idle       sleepy, half-closed eyes, slow breaths
//   done       happy closed eyes (^ ^)
// Moments get a short act of their own (play()): he pops when his mood changes, celebrates with a hop and sparkles
// when work is done, sighs when stopped, says hello when he needs you, nods while you type to him, and boings when
// you poke him. Between work, every few seconds, he does something from his idle catalog: glances round, blinks twice,
// stretches, hops, jiggles, tilts his head, drips a drop of goo, twinkles, or (rarely) holds his breath until he
// bursts into a rainbow. Sleepy, he dozes off (z z) or yawns instead. Big ones watch your pointer.
// Subagents are his little blue siblings: rounder eyes set closer together, the same moods.
//
// WB.gloop.html(mood, { size, kind, label, seed }) returns an inline <svg>; one shared loop animates every Gloop on
// the page (paused while it's hidden, still when you've asked for reduced motion). A Gloop with an arm (gloop-arms.js) is
// html() with { view, width, height, limb: { svg, front } }, and his element's gloopLimb bends his pose and places the arm;
// he keeps calm between acts of his own. setMood(element, mood) changes
// one in place (with the fitting act); play(element, act) plays an act. The agent map draws its own bubbles with
// pose(), shell(), eyes() and bodyTransform().

(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const STILL = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FRAME_MS = 16;
  const R = 34;
  const FX_FROM_SIZE = 36;
  const FOLLOW_FROM_SIZE = 48;
  const ACTIVE = ['thinking', 'tool', 'talking'];

  // How each mood bends the outline: wobble (amp, speed) and the speech pulse.
  const MOTION = {
    thinking: { amp: 0.085, speed: 1.9, pulse: 0 },
    tool: { amp: 0.045, speed: 3.2, pulse: 0 },
    talking: { amp: 0.03, speed: 2.4, pulse: 0.075 },
    waiting: { amp: 0.035, speed: 1.2, pulse: 0 },
    ready: { amp: 0.022, speed: 0.7, pulse: 0 },
    idle: { amp: 0.018, speed: 0.6, pulse: 0 },
    done: { amp: 0.008, speed: 0.4, pulse: 0 },
  };
  const f = (n) => n.toFixed(1);
  const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
  const ease = (p) => p * p * (3 - 2 * p);
  const bell = (p) => Math.sin(Math.PI * clamp(p));
  const span = (p, a, b) => clamp((p - a) / (b - a));
  // 1 between a and b, easing in and out over `edge` either side.
  const plateau = (p, a, b, edge) => ease(span(p, a - edge, a)) * (1 - ease(span(p, b, b + edge)));

  const seedOf = (id) => {
    let hash = 7;
    for (const char of String(id)) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
    return (hash % 1000) / 37;
  };

  // Acts

  // Each act moves him over its duration: progress p (0 to 1) -> changes to his pose. Squash and stretch keep his
  // volume (taller is thinner), and he squashes from his bottom, like a blob sitting on a table.
  function squash(pose, k) {
    pose.sy += k;
    pose.sx -= k * 0.7;
  }

  function hop(pose, p, height) {
    squash(pose, -0.1 * bell(span(p, 0, 0.36)));
    pose.ty -= height * bell(span(p, 0.18, 0.72));
    squash(pose, 0.07 * bell(span(p, 0.2, 0.6)));
    squash(pose, -0.13 * bell(span(p, 0.7, 0.9)));
  }

  const ACTS = {
    // Idle catalog
    glance: { seconds: 1.9, run(pose, p) {
      const side = p < 0.5 ? -ease(span(p, 0, 0.16)) : -1 + 2 * ease(span(p, 0.45, 0.6));
      const away = side * (1 - ease(span(p, 0.85, 1)));
      pose.lookX += 0.2 * away;
      pose.rot += 4 * away;
      pose.tx += 0.03 * away;
    } },
    blinks: { seconds: 0.7, run(pose, p) {
      pose.open *= clamp(1 - bell(span(p, 0, 0.4)) - bell(span(p, 0.5, 0.9)));
    } },
    stretch: { seconds: 1.6, run(pose, p) {
      squash(pose, -0.08 * bell(span(p, 0, 0.3)) + 0.15 * bell(span(p, 0.2, 0.9)));
      pose.happy = p > 0.35 && p < 0.75;
    } },
    hop: { seconds: 1.0, run(pose, p) { hop(pose, p, 0.42); } },
    jiggle: { seconds: 1.0, run(pose, p) {
      pose.rot += 9 * Math.sin(p * Math.PI * 4) * (1 - p);
      pose.wobble += 0.05 * (1 - p);
    } },
    tilt: { seconds: 2.0, run(pose, p) {
      const held = plateau(p, 0.2, 0.75, 0.18);
      pose.rot += 12 * held;
      pose.lookX += 0.07 * held;
      pose.lookY -= 0.09 * held;
    } },
    drip: { seconds: 2.0, run(pose, p) {
      pose.bulge += 0.22 * bell(span(p, 0.05, 0.55));
      pose.lookY += 0.1 * plateau(p, 0.2, 0.7, 0.15);
      if (p > 0.42) pose.fx.drop = span(p, 0.42, 1);
    } },
    twinkle: { seconds: 1.1, run(pose, p) {
      pose.fx.sparks = { p, count: 1 };
      pose.happy = p > 0.25 && p < 0.7;
    } },
    // Holds his breath (puffs up, eyes squeezed, going red), then bursts into a rainbow and lets it all out.
    breath: { seconds: 4.6, run(pose, p) {
      const puff = 0.16 * ease(span(p, 0, 0.2)) * (1 - ease(span(p, 0.84, 0.94))) - 0.06 * bell(span(p, 0.86, 1));
      pose.sx += puff;
      pose.sy += puff;
      const holding = plateau(p, 0.18, 0.44, 0.06);
      pose.rot += 1.6 * Math.sin(p * 260) * holding;
      pose.open *= 1 - 0.94 * ease(span(p, 0.04, 0.16)) * (1 - ease(span(p, 0.42, 0.46)));
      const flush = ease(span(p, 0.12, 0.42)) * (1 - span(p, 0.44, 0.46));
      pose.hue = -112 * flush;
      pose.saturate = 1 + 0.5 * flush;
      if (p > 0.44 && p < 0.9) {
        const burst = span(p, 0.44, 0.88);
        pose.hue = -112 + 832 * ease(burst);
        pose.saturate = 1 + 0.6 * bell(burst);
        pose.happy = true;
        pose.ty -= 0.12 * Math.abs(Math.sin(burst * Math.PI * 5)) * (1 - burst);
        pose.fx.sparks = { p: burst, count: 4 };
      }
    } },
    // Sleepy catalog
    doze: { seconds: 4.0, run(pose, p) {
      const asleep = plateau(p, 0.15, 0.85, 0.12);
      pose.open *= 1 - asleep;
      squash(pose, 0.03 * Math.sin(p * Math.PI * 4) * asleep);
      pose.rot += 5 * asleep;
      pose.fx.z = asleep > 0.5 ? span(p, 0.2, 0.9) : 0;
    } },
    yawn: { seconds: 1.9, run(pose, p) {
      squash(pose, 0.15 * bell(span(p, 0.1, 0.8)));
      pose.happy = p > 0.15 && p < 0.8;
      pose.rot -= 4 * bell(span(p, 0.1, 0.8));
    } },
    // Moments
    pop: { seconds: 0.45, run(pose, p) { squash(pose, 0.14 * Math.sin(p * Math.PI * 2) * (1 - p)); } },
    hello: { seconds: 0.9, run(pose, p) { hop(pose, p, 0.3); pose.open *= 1 + 0.25 * bell(p); } },
    celebrate: { seconds: 1.6, run(pose, p) {
      hop(pose, span(p, 0, 0.7), 0.55);
      pose.rot += 8 * Math.sin(span(p, 0.1, 0.6) * Math.PI * 2);
      pose.happy = p < 0.9;
      pose.fx.sparks = { p: span(p, 0.15, 0.95), count: 4 };
    } },
    sigh: { seconds: 1.4, run(pose, p) {
      squash(pose, -0.12 * bell(span(p, 0.1, 0.9)));
      pose.open *= 1 - 0.6 * bell(span(p, 0.1, 0.9));
      pose.lookY += 0.08 * bell(p);
    } },
    nod: { seconds: 0.35, run(pose, p) { pose.ty += 0.05 * bell(p); pose.lookY += 0.06 * bell(p); } },
    boing: { seconds: 1.0, run(pose, p) {
      squash(pose, 0.2 * Math.sin(p * Math.PI * 5) * (1 - p) ** 1.5);
      pose.happy = p < 0.6;
    } },
  };

  // Which idle acts he picks from, and how often (breath is a rare treat).
  const CATALOG = {
    awake: [['glance', 3], ['blinks', 3], ['stretch', 2], ['hop', 2], ['jiggle', 2], ['tilt', 2], ['drip', 2], ['twinkle', 2], ['breath', 1]],
    sleepy: [['doze', 3], ['yawn', 2], ['blinks', 1], ['drip', 1]],
  };

  function pick(list, roll) {
    const total = list.reduce((sum, [, weight]) => sum + weight, 0);
    let at = roll * total;
    for (const [name, weight] of list) {
      at -= weight;
      if (at < 0) return name;
    }
    return list[0][0];
  }

  // The idle act running at `time`, if any: one every 6 to 11 seconds, at a rhythm of his own.
  function idleAct(mood, time, seed) {
    const list = mood === 'idle' ? CATALOG.sleepy : mood === 'ready' || mood === 'done' ? CATALOG.awake : null;
    if (!list) return null;
    const every = 6 + (seed % 5);
    const shifted = time + seed * 2.3;
    const slot = Math.floor(shifted / every);
    const roll = (Math.sin(slot * 12.9898 + seed * 78.233) * 43758.5453) % 1;
    const name = pick(list, Math.abs(roll));
    const into = shifted - slot * every;
    return into < ACTS[name].seconds ? { name, p: into / ACTS[name].seconds } : null;
  }

  // His whole pose at `time`: the mood's constant motion, plus the act playing (a moment's, else an idle one).
  // `moment` is { name, at } (at in seconds, same clock as time).
  function pose(mood, time, seed, moment, calm = false) {
    const result = { tx: 0, ty: 0, rot: 0, sx: 1, sy: 1, lookX: 0, lookY: 0, open: 1, happy: mood === 'done', bulge: 0,
                     wobble: 0, hue: 0, saturate: 1, fx: { thought: 0, z: 0, drop: null, sparks: null } };
    if (STILL) return result;
    switch (mood) {
      case 'thinking':
        result.rot += 3.5 * Math.sin(time * 0.9 + seed);
        result.fx.thought = 1;
        break;
      case 'tool': result.ty -= 0.04 * Math.abs(Math.sin(time * 8 + seed)); break;
      case 'talking': result.ty -= 0.05 * Math.max(0, Math.sin(time * 10.5 + seed)); break;
      case 'waiting': result.ty -= 0.1 * Math.abs(Math.sin(time * 2.4)); break;
      case 'idle': squash(result, 0.02 * Math.sin(time * 0.9 + seed)); break;
      default: squash(result, 0.015 * Math.sin(time * 1.6 + seed));
    }
    const running = moment && time - moment.at < ACTS[moment.name].seconds
      ? { name: moment.name, p: (time - moment.at) / ACTS[moment.name].seconds } : calm ? null : idleAct(mood, time, seed);
    if (running) ACTS[running.name].run(result, running.p);
    return result;
  }

  // Drawing

  // The living outline: a circle bent by two slow waves, a speech pulse, and a drip bulging from the bottom.
  function shell(r, time, mood, seed, at = null) {
    const motion = MOTION[mood] || MOTION.idle;
    const amp = motion.amp + (at?.wobble || 0);
    const count = 16;
    const points = [];
    const pulse = motion.pulse ? motion.pulse * (0.5 + 0.5 * Math.sin(time * 10.5 + seed)) * (0.55 + 0.45 * Math.sin(time * 3.3 + seed)) : 0;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const wave = Math.sin(3 * angle + time * motion.speed + seed) * 0.6 + Math.sin(5 * angle - time * motion.speed * 1.35 + seed * 2) * 0.4;
      const fromBottom = Math.atan2(Math.sin(angle - Math.PI / 2), Math.cos(angle - Math.PI / 2));
      const drip = (at?.bulge || 0) * Math.exp(-(fromBottom ** 2) / 0.12);
      const k = 1 + amp * wave + pulse + drip;
      points.push([Math.cos(angle) * r * k, Math.sin(angle) * r * k]);
    }
    let d = `M${f(points[0][0])},${f(points[0][1])}`;
    for (let i = 0; i < count; i += 1) {
      const p0 = points[(i - 1 + count) % count];
      const p1 = points[i];
      const p2 = points[(i + 1) % count];
      const p3 = points[(i + 2) % count];
      d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
    }
    return `${d}Z`;
  }

  // Eyes open this much (1 = fully) at `time`: a quick blink every few seconds, at a rhythm of its own.
  function openness(time, seed) {
    const every = 3.6 + (seed % 2.4);
    const phase = (time + seed * 1.3) % every;
    return phase < 0.14 ? Math.abs(phase - 0.07) / 0.07 : 1;
  }

  // Where the eyes look and how they're shaped, by mood: [look x, look y, height, width] in units of r.
  function gaze(mood, time, seed) {
    switch (mood) {
      case 'thinking': return [0.1 + 0.05 * Math.sin(time * 0.9 + seed), -0.13 + 0.03 * Math.sin(time * 1.3), 0.27, 0.13];
      case 'tool': return [0.04 * Math.sin(time * 2.2 + seed), 0.08, 0.17, 0.15];
      case 'talking': return [0, 0, 0.26 - 0.06 * Math.max(0, Math.sin(time * 10.5 + seed)), 0.14];
      case 'waiting': return [0, -0.02 + 0.03 * Math.sin(time * 3), 0.34, 0.15];
      case 'idle': return [0.03 * Math.sin(time * 0.4 + seed), 0.06, 0.13, 0.14];
      default: return [0, 0, 0.28, 0.14];
    }
  }

  // Both eyes as one filled path, and their glints (catch-lights) as another: { eyes, glints }. A subagent's (`sub`)
  // are rounder and closer together. `at` is his pose (where he looks, how open, happy arcs).
  function eyes(r, time, mood, seed, sub = false, at = null) {
    const [baseX, baseY, tall, wide] = gaze(mood, time, seed);
    const lookX = clamp(baseX + (at?.lookX || 0), -0.24, 0.24);
    const lookY = clamp(baseY + (at?.lookY || 0), -0.22, 0.2);
    const height = sub ? tall * 0.8 : tall;
    const width = sub ? Math.max(wide * 1.45, Math.min(tall * 0.8, 0.22)) : wide;
    const apart = sub ? 0.24 : 0.3;
    const y = r * (lookY - 0.04);
    const rx = r * width / 2;
    const left = r * (lookX - apart);
    const right = r * (lookX + apart);
    if (at ? at.happy : mood === 'done') {
      const h = r * 0.13;
      const arc = (cx) => `M${f(cx - rx * 1.4)},${f(y + h * 0.4)} Q${f(cx)},${f(y - h * 1.6)} ${f(cx + rx * 1.4)},${f(y + h * 0.4)}`
        + ` Q${f(cx)},${f(y - h * 0.6)} ${f(cx - rx * 1.4)},${f(y + h * 0.4)}Z`;
      return { eyes: arc(left) + arc(right), glints: '', blush: blush(r, y, left, right) };
    }
    const open = (STILL ? 1 : openness(time, seed)) * (at ? at.open : 1);
    const ry = Math.max(r * 0.014, r * height / 2 * open);
    const oval = (cx) => `M${f(cx - rx)},${f(y)} a${f(rx)},${f(ry)} 0 1,0 ${f(rx * 2)},0 a${f(rx)},${f(ry)} 0 1,0 ${f(-rx * 2)},0Z`;
    const glintR = rx * 0.42;
    const glint = (cx) => (ry > rx * 0.9
      ? `M${f(cx - rx * 0.25 - glintR)},${f(y - ry * 0.45)} a${f(glintR)},${f(glintR)} 0 1,0 ${f(glintR * 2)},0 a${f(glintR)},${f(glintR)} 0 1,0 ${f(-glintR * 2)},0Z` : '');
    return { eyes: oval(left) + oval(right), glints: glint(left) + glint(right), blush: blush(r, y, left, right) };
  }

  // Soft cheeks just below and outside each eye.
  function blush(r, eyeY, left, right) {
    const rx = r * 0.13;
    const ry = r * 0.07;
    const y = eyeY + r * 0.2;
    const cheek = (cx) => `M${f(cx - rx)},${f(y)} a${f(rx)},${f(ry)} 0 1,0 ${f(rx * 2)},0 a${f(rx)},${f(ry)} 0 1,0 ${f(-rx * 2)},0Z`;
    return cheek(left - r * 0.1) + cheek(right + r * 0.1);
  }

  // Moves and squashes his body from its bottom (r below the middle).
  const bodyTransform = (at, r) => `translate(${f(at.tx * r)},${f(at.ty * r + r)}) rotate(${f(at.rot)}) scale(${at.sx.toFixed(3)},${at.sy.toFixed(3)}) translate(0,${f(-r)})`;
  const bodyFilter = (at) => (at.hue || at.saturate !== 1 ? `hue-rotate(${f(at.hue)}deg) saturate(${at.saturate.toFixed(2)})` : '');

  // Gradients every Gloop shares, defined once on the page.
  function addDefs() {
    const defs = document.createElementNS(SVG, 'svg');
    defs.setAttribute('aria-hidden', 'true');
    defs.setAttribute('width', '0');
    defs.setAttribute('height', '0');
    defs.style.position = 'absolute';
    defs.innerHTML = `<defs>
      <linearGradient id="gloop-agent" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#74d08a"/><stop offset="1" stop-color="#2f9150"/></linearGradient>
      <linearGradient id="gloop-agent-idle" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#b2c4ae"/><stop offset="1" stop-color="#6f876c"/></linearGradient>
      <linearGradient id="gloop-sub" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#8dbcf9"/><stop offset="1" stop-color="#3f76d2"/></linearGradient>
      <linearGradient id="gloop-sub-idle" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#bcc5d2"/><stop offset="1" stop-color="#717e93"/></linearGradient>
      <radialGradient id="gloop-light"><stop offset="0" stop-color="#fff" stop-opacity="0.32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    </defs>`;
    document.body.prepend(defs);
  }

  const fill = (kind, mood) => `url(#gloop-${kind === 'sub' ? 'sub' : 'agent'}${mood === 'idle' || mood === 'done' ? '-idle' : ''})`;
  const SPARK = 'M0,-6 L1.4,-1.4 L6,0 L1.4,1.4 L0,6 L-1.4,1.4 L-6,0 L-1.4,-1.4Z';
  let nextSeed = 1;

  // An agent's mood from what it's doing (an agent from Claude's agent list, or a subagent).
  function moodOf(agent) {
    if (agent.state === 'waiting') return 'waiting';
    if (agent.state === 'done') return 'done';
    if (agent.state !== 'working') return 'idle';
    const kind = agent.activity?.kind;
    return kind === 'think' ? 'thinking' : kind === 'write' ? 'talking' : 'tool';
  }

  // `seed` (from seedOf(an id)) keeps a Gloop's rhythm when the same agent is drawn again. Big ones get effects
  // (thought bubbles, z's, drops, sparkles) and watch your pointer.
  function html(mood = 'idle', { size = 24, kind = 'agent', label = '', seed = (nextSeed++ * 7.31) % 31,
    view = [-50, -50, 100, 100], width = size, height = size, limb = null } = {}) {
    const at = pose(mood, 0, seed, null);
    const face = eyes(R, 0, mood, seed, kind === 'sub', at);
    const fx = size >= FX_FROM_SIZE ? `<g class="gloop-fx">
        <circle class="gloop-thought" cx="25" cy="-40" r="2.8"/><circle class="gloop-thought" cx="34" cy="-51" r="3.6"/><circle class="gloop-thought" cx="45" cy="-64" r="4.6"/>
        <text class="gloop-z">z</text><text class="gloop-z">z</text>
        <circle class="gloop-drop" r="4.5"/>
        ${[0, 1, 2, 3].map(() => `<path class="gloop-spark" d="${SPARK}"/>`).join('')}
      </g>` : '';
    return `<svg class="gloop mood-${mood}${kind === 'sub' ? ' gloop-sub' : ''}" viewBox="${view.join(' ')}" width="${width}" height="${height}"
      data-mood="${mood}" data-kind="${kind}" data-seed="${f(seed)}"${size >= FX_FROM_SIZE ? ' data-fx="1"' : ''}${size >= FOLLOW_FROM_SIZE ? ' data-follow="1"' : ''}
      ${label ? `role="img" aria-label="${WB.esc(label)}"` : 'aria-hidden="true"'}>
      <g class="gloop-orbit"><circle class="gloop-dot" cx="43" r="4.5"/></g>
      ${limb && !limb.front ? limb.svg : ''}<g class="gloop-body" transform="${bodyTransform(at, R)}">
        <path class="gloop-shell" fill="${fill(kind, mood)}" d="${shell(R, 0, mood, seed, at)}"/>
        <ellipse class="gloop-light" cx="-8" cy="-14" rx="24" ry="18" fill="url(#gloop-light)"/>
        <path class="gloop-blush" d="${face.blush}"/>
        <path class="gloop-eyes" d="${face.eyes}"/>
        <path class="gloop-glints" d="${face.glints}"/>
      </g>${limb?.front ? limb.svg : ''}${fx}
    </svg>`;
  }

  const clock = () => performance.now() / 1000;

  function play(element, name) {
    if (!element || !ACTS[name] || STILL) return;
    element.gloopMoment = { name, at: clock() };
  }

  // A new mood, with the act that fits the change: a celebration when work is done, a sigh when it stopped, hello
  // when he needs you, else a little pop.
  function setMood(element, mood) {
    if (!element || element.dataset.mood === mood) return;
    const before = element.dataset.mood;
    element.dataset.mood = mood;
    element.classList.remove(...[...element.classList].filter((name) => name.startsWith('mood-')));
    element.classList.add(`mood-${mood}`);
    element.querySelector('.gloop-shell').setAttribute('fill', fill(element.dataset.kind, mood));
    play(element, momentFor(before, mood));
    if (STILL) render(element, 0);
  }

  function momentFor(before, mood) {
    if (ACTIVE.includes(before) && ACTIVE.includes(mood)) return null;
    if (ACTIVE.includes(before) && (mood === 'ready' || mood === 'done')) return 'celebrate';
    if (mood === 'idle' && before !== 'idle') return 'sigh';
    if (mood === 'waiting') return 'hello';
    return 'pop';
  }

  // Effects around him: thought bubbles, rising z's, a falling drop, sparkles.
  function renderFx(element, at, time) {
    const thoughts = element.getElementsByClassName('gloop-thought');
    for (let i = 0; i < thoughts.length; i += 1) {
      const glow = at.fx.thought * (0.25 + 0.75 * Math.max(0, Math.sin(time * 2.4 - i * 0.9)));
      thoughts[i].setAttribute('opacity', glow.toFixed(2));
      thoughts[i].setAttribute('transform', `translate(0,${f(-2 * Math.sin(time * 1.7 + i))})`);
    }
    const zs = element.getElementsByClassName('gloop-z');
    for (let i = 0; i < zs.length; i += 1) {
      const p = clamp(at.fx.z * 1.5 - i * 0.5);
      zs[i].setAttribute('opacity', at.fx.z ? bell(p).toFixed(2) : '0');
      zs[i].setAttribute('transform', `translate(${f(20 + 12 * p + 3 * Math.sin(p * 7))},${f(-30 - 30 * p)}) scale(${(0.8 + 0.6 * p).toFixed(2)})`);
    }
    const drop = element.querySelector('.gloop-drop');
    const fall = at.fx.drop;
    drop.setAttribute('opacity', fall === null ? '0' : (1 - fall).toFixed(2));
    if (fall !== null) drop.setAttribute('transform', `translate(${f(at.tx * R)},${f(R + 4 + 30 * fall * fall)}) scale(${(1 - 0.35 * fall).toFixed(2)},${(1 + 0.3 * fall).toFixed(2)})`);
    const sparks = element.getElementsByClassName('gloop-spark');
    for (let i = 0; i < sparks.length; i += 1) {
      const shown = at.fx.sparks && i < at.fx.sparks.count;
      sparks[i].setAttribute('opacity', shown ? bell(at.fx.sparks.p).toFixed(2) : '0');
      if (!shown) continue;
      const { p, count } = at.fx.sparks;
      const angle = count === 1 ? -1.0 : -Math.PI / 4 + (i * Math.PI) / 2 + p * 0.5;
      const reach = count === 1 ? 34 : 36 + 20 * p;
      sparks[i].setAttribute('transform', `translate(${f(Math.cos(angle) * reach)},${f(Math.sin(angle) * reach)}) rotate(${f(p * 90)}) scale(${(0.4 + 0.8 * bell(p)).toFixed(2)})`);
    }
  }

  // Big ones look towards your pointer when it's near.
  const pointer = { x: -1e4, y: -1e4 };
  function follow(element, at) {
    const box = element.getBoundingClientRect();
    const dx = pointer.x - (box.left + box.width / 2);
    const dy = pointer.y - (box.top + box.height / 2);
    const distance = Math.hypot(dx, dy) || 1;
    const near = clamp(1 - distance / 700);
    at.lookX += 0.12 * (dx / distance) * near;
    at.lookY += 0.09 * (dy / distance) * near;
  }

  function render(element, time) {
    const { mood, kind } = element.dataset;
    const seed = Number(element.dataset.seed);
    const limb = element.gloopLimb;
    const at = pose(mood, time, seed, element.gloopMoment, !!limb);
    if (limb && !STILL) limb.bend(element, at, time, seed);
    if (element.dataset.follow && !STILL) follow(element, at);
    const face = eyes(R, time, mood, seed, kind === 'sub', at);
    const body = element.querySelector('.gloop-body');
    body.setAttribute('transform', bodyTransform(at, R));
    body.style.filter = bodyFilter(at);
    element.querySelector('.gloop-shell').setAttribute('d', shell(R, time, mood, seed, at));
    element.querySelector('.gloop-eyes').setAttribute('d', face.eyes);
    element.querySelector('.gloop-glints').setAttribute('d', face.glints);
    element.querySelector('.gloop-blush').setAttribute('d', face.blush);
    if (element.dataset.fx) renderFx(element, at, time);
    limb?.place(element, at);
  }

  const gloops = document.getElementsByClassName('gloop');
  let last = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (STILL || document.hidden || now - last < FRAME_MS || !gloops.length) return;
    last = now;
    for (const element of gloops) render(element, now / 1000);
  }

  WB.gloop = { html, draw: (element) => render(element, STILL ? 0 : clock()), setMood, play, moodOf, pose, shell, eyes, bodyTransform, bodyFilter, seedOf, clock, MOTION, ACTS };
  WB.on('ready', () => {
    addDefs();
    document.addEventListener('pointermove', (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }, { passive: true });
    document.addEventListener('click', (event) => play(event.target.closest?.('.gloop[data-follow]'), 'boing'));
    requestAnimationFrame(loop);
  });
})();

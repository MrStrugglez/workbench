// Gloop's buttons: every button that hands work to Claude is Gloop with an emoji as his arm, and no words:
//   <Arm job="fix" about="macos-staging failed" line="Claude looks into it and changes the code" task=${…} />
// job: fix 💪 · draft ✍️ · look 🔍 · push 🫸 (the only one with words, its children). `about` is what it's for, for a
// screen reader; `line` is what a press does, shown on hover and focus. `quiet` leaves out the button's border; the rest
// is an action's (task, then, done, disabled). <Hand size /> is a picture: him with his ✋ up, on the new chat's screen.
// He reacts to the pointer and the press, under a second, and stays still with reduced motion. Buttons only: nothing else
// on the page gets an arm. He's drawn by gloop.js, which asks `limb` for the arm and moves it with him.

(() => {
  const { html, useEffect, useRef, useState, useAction, Html } = WB.ui;
  const R = 34;
  const PRESS_S = 0.7;
  const EMOJI_PX = { small: 96, large: 240 };
  const NAMES = { whole: 'Do the whole ticket', fix: 'Fix it', draft: 'Write a draft', look: 'Look and explain', push: 'Commit and push' };
  const { sin, cos } = Math;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  const ease = (p) => p * p * (3 - 2 * p);
  const bell = (p) => sin(Math.PI * clamp(p));

  // joint: where the arm is cut, as a share of its picture. at: where it joins him (a circle of 34 round 0,0). front: in
  // front of him, not growing from behind. view: the part of his world that's shown.
  const ARMS = {
    whole: { emoji: '✋', joint: [0.5, 0.95], at: [34, 22], size: 48, rot: 14, flip: true, front: true, view: [-42, -42, 84, 84] },
    fix: { emoji: '💪', joint: [0.9, 0.7], at: [-22, 9], size: 66, view: [-82, -46, 122, 84] },
    draft: { emoji: '✍️', joint: [0.94, 0.62], at: [-22, 12], size: 62, view: [-82, -42, 122, 84] },
    look: { emoji: '✊', joint: [0.5, 0.8], at: [33, 21], size: 33, rot: -12, front: true, view: [-42, -42, 100, 84],
            hold: { emoji: '🔍', size: 56, x: -47, y: -57, eye: [-25.5, -35.5] } },
    push: { emoji: '🫸', joint: [0.05, 0.82], at: [22, 12], size: 62, view: [-42, -42, 124, 84] },
  };

  const squash = (pose, k) => { pose.sy += k; pose.sx -= k * 0.7; };
  // Pointed at: admires his arm · taps the pen on his head · looks through the glass · leans on the words.
  const HOVER = {
    fix(pose, arm, t) { const b = bell((t % 1.15) / 0.9); arm.grow += 0.24 * b; arm.rot += 9 * b; pose.lookX -= 0.2; pose.lookY -= 0.06; pose.rot += 2.5 * b; },
    draft(pose, arm, t) {
      const u = ease(clamp(t / 0.3));
      const tap = bell(((t % 1.3) - 0.5) / 0.22) + bell(((t % 1.3) - 0.8) / 0.22);
      arm.rot += (34 + 12 * tap) * u; arm.x += 7 * u; pose.lookX -= 0.08 * u; pose.lookY -= 0.17 * u; squash(pose, -0.03 * tap);
    },
    look(pose, arm, t) { const u = ease(clamp(t / 0.25)); arm.grow += 0.16 * u; arm.x -= 2 * u; arm.eye *= t % 1.6 > 1.25 && t % 1.6 < 1.4 ? 0.1 : 1; pose.rot += 3 * sin(t * 2) * u; },
    push(pose, arm, t) { const u = ease(clamp(t / 0.3)); pose.rot += 9 * u; pose.tx += 0.12 * u; arm.rot -= 8 * u; arm.x += 2 * sin(t * 7) * u; },
  };
  // Pressed: one big flex · signs the air · leans right in · bumps into the words.
  const PRESS = {
    fix(pose, arm, p) { const u = bell(p); arm.grow += 0.45 * u; arm.rot += 14 * u; squash(pose, -0.12 * u); pose.lookX -= 0.2 * u; },
    draft(pose, arm, p) { const u = bell(p); arm.x -= 11 * u * cos(p * 9); arm.y -= 9 * u + 8 * u * sin(p * 9); arm.rot += 16 * sin(p * 9) * u; pose.lookX -= 0.15 * u; },
    look(pose, arm, p) { const u = bell(p); pose.rot -= 12 * u; arm.grow += 0.35 * u; arm.eye *= 1 - 0.9 * bell((p - 0.4) / 0.25); },
    push(pose, arm, p) {
      const x = p < 0.35 ? -0.25 * ease(p / 0.35) : p < 0.6 ? -0.25 + 0.45 * ease((p - 0.35) / 0.25) : 0.2 * (1 - ease((p - 0.6) / 0.4));
      pose.tx += x; pose.rot += 40 * x; squash(pose, -0.15 * bell((p - 0.5) / 0.3));
    },
  };

  // An emoji as a picture cut to its edges, drawn once per size.
  const pictures = {};
  function picture(emoji, px) {
    const key = `${emoji} ${px}`;
    if (pictures[key]) return pictures[key];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.ceil(px * 1.5);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.font = `${px}px "Apple Color Emoji"`;
    context.fillText(emoji, px * 0.2, px * 1.1);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let [left, top, right, bottom] = [canvas.width, canvas.height, 0, 0];
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if (data[(y * canvas.width + x) * 4 + 3] <= 24) continue;
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
    const cut = document.createElement('canvas');
    cut.width = Math.max(1, right - left + 1);
    cut.height = Math.max(1, bottom - top + 1);
    cut.getContext('2d').drawImage(canvas, -left, -top);
    pictures[key] = { url: cut.toDataURL(), w: cut.width / px, h: cut.height / px };
    return pictures[key];
  }

  function armSvg(job, px) {
    const arm = ARMS[job];
    const drawn = picture(arm.emoji, px);
    const [w, high] = [drawn.w * arm.size, drawn.h * arm.size];
    const image = (from, x, y, width, height, more = '') => `<image href="${from.url}" x="${x}" y="${y}" width="${width}" height="${height}" ${more}/>`;
    const { hold } = arm;
    const glass = hold && picture(hold.emoji, px);
    const held = hold ? `${image(glass, hold.x, hold.y, glass.w * hold.size, glass.h * hold.size)}
      <ellipse class="gloop-big-eye" cx="${hold.eye[0]}" cy="${hold.eye[1]}" rx="7" ry="13"/>
      <circle class="gloop-big-glint" cx="${hold.eye[0] - 2.5}" cy="${hold.eye[1] - 6}" r="2.8"/>` : '';
    return `<g class="gloop-limb">${held}${image(drawn, -arm.joint[0] * w, -arm.joint[1] * high, w, high, arm.flip ? 'transform="scale(-1,1)"' : '')}</g>`;
  }

  // What gloop.js draws with him and calls each frame: bend() changes his pose first, place() then moves the arm with him.
  function limbOf(job) {
    const arm = ARMS[job];
    let now;
    return {
      bend(element, pose, time, seed) {
        now = { grow: 1, rot: 1.8 * sin(time * 1.6 + seed), x: 0, y: 0, eye: 1 };
        const act = element.gloopAct;
        if (!act) return;
        const t = time - act.at;
        if (act.name === 'press' && t < PRESS_S) PRESS[job]?.(pose, now, t / PRESS_S);
        else if (act.over) HOVER[job]?.(pose, now, act.name === 'press' ? t - PRESS_S : t);
      },
      place(element, pose) {
        const turn = pose.rot * Math.PI / 180;
        const x = arm.at[0] * pose.sx;
        const y = (arm.at[1] - R) * pose.sy;
        const toX = x * cos(turn) - y * sin(turn) + pose.tx * R + (now?.x || 0);
        const toY = x * sin(turn) + y * cos(turn) + pose.ty * R + R + (now?.y || 0);
        element.querySelector('.gloop-limb').setAttribute('transform',
          `translate(${toX.toFixed(2)},${toY.toFixed(2)}) rotate(${((arm.rot || 0) + (now?.rot || 0) + pose.rot).toFixed(2)}) scale(${(now?.grow || 1).toFixed(3)})`);
        if (!arm.hold) return;
        const eye = (now?.eye ?? 1) * pose.open;
        element.querySelector('.gloop-big-eye').setAttribute('ry', Math.max(0.8, 13 * eye).toFixed(1));
        element.querySelector('.gloop-big-glint').setAttribute('opacity', eye > 0.6 ? '0.9' : '0');
      },
    };
  }

  // Him with the arm of a job, `height` px high. `act` is what he's doing: { name: 'hover' | 'press', at, over }.
  function Limbed({ job, height, act }) {
    const host = useRef(null);
    const { view, front } = ARMS[job];
    const [drawn] = useState(() => WB.gloop.html('ready', {
      height, width: Math.round(height * view[2] / view[3]), view, limb: { svg: armSvg(job, height > 60 ? EMOJI_PX.large : EMOJI_PX.small), front },
    }));
    useEffect(() => {
      const element = host.current.querySelector('.gloop');
      element.gloopLimb = limbOf(job);
      WB.gloop.draw(element);
    }, []);
    useEffect(() => { host.current.querySelector('.gloop').gloopAct = act; }, [act]);
    return html`<${Html} tag="span" class="gloop-limbed" innerRef=${host} html=${drawn} />`;
  }

  const Hand = ({ size = 76 }) => html`<${Limbed} job="whole" height=${size} />`;

  let lines = 0;
  function Arm({ job, about, line, task, then, done, disabled, quiet, size = 24, class: className = '', children, ...rest }) {
    const action = useAction(task, { then, done });
    const [act, setAct] = useState(null);
    const [lineId] = useState(() => `arm-line-${lines += 1}`);
    useEffect(() => {
      if (action.error) WB.toast(WB.esc(action.error.message), 'error');
    }, [action.error]);
    const enter = () => { if (!act?.over) setAct({ name: 'hover', at: WB.gloop.clock(), over: true }); };
    const leave = () => setAct(act?.name === 'press' ? { ...act, over: false } : null);
    const press = () => {
      setAct({ name: 'press', at: WB.gloop.clock(), over: act?.over });
      action.run();
    };
    return html`<button type="button" ...${rest} class=${`arm${children ? ' arm-words' : ''}${quiet ? ' arm-quiet' : ''} ${className}`}
      aria-label=${`${NAMES[job]}: ${about}`} aria-describedby=${lineId} data-line=${line} data-line-title=${NAMES[job]}
      aria-busy=${action.busy ? 'true' : null} disabled=${disabled || action.busy} onClick=${press}
      onPointerEnter=${enter} onPointerLeave=${leave} onFocus=${enter} onBlur=${leave}>
      <${Limbed} job=${job} height=${size} act=${act} />${children ? html`<span>${children}</span>` : null}
      <span id=${lineId} hidden>${line}</span></button>`;
  }

  Object.assign(WB.ui, { Arm, Hand });
})();

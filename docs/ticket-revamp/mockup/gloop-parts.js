/* Gloop for the ticket mockups: his drawing, his arms and his button, in one place. Loaded by gloop.html, e-ticket.html and
   the panels that have one of his buttons, as a plain script before the page's own. Only "Gloop" is global.

   Gloop.arm(job, {key, about, line, attrs, cls, h, words})   the button: him with the arm of that job, no words on it
     job    fix 💪 · draft ✍️ · look 🔍 · push 🫸 (the only one with words)
     key    which button it is on this page, so his reaction to a press goes on when the page draws itself again
     about  what it's for, for a screen reader: "Fix it: macos-staging failed"
     line   what a press does, shown on hover and focus, and read out
     attrs  the page's own attributes (data-a …)
   Gloop.hand(size)   a picture: him, this many px wide, holding up his ✋. For handing over a whole ticket
   data-line="…"      on any other button: the same line on hover and focus, without his arm */
(() => {
const R = 34, NS = 'http://www.w3.org/2000/svg', clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n)), sin = Math.sin;
const ease = (p) => p * p * (3 - 2 * p), bell = (p) => sin(Math.PI * clamp(p)), n1 = (n) => n.toFixed(1);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// Eased between the points [at, value]
const keys = (p, ...k) => { if (p <= k[0][0]) return k[0][1]; for (let i = 1; i < k.length; i += 1) if (p <= k[i][0]) { const [a, x] = k[i - 1], [b, y] = k[i]; return x + (y - x) * ease((p - a) / (b - a || 1)); } return k.at(-1)[1]; };
const squash = (o, n) => { o.sy += n; o.sx -= n * 0.7; };
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let STILL = motion.matches;

/* ───── His body: the calm, waiting Gloop of web/gloop.js ───── */
function shell(time, seed) {
  const at = [], count = 16;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2, k = 1 + 0.022 * (sin(3 * angle + time * 0.7 + seed) * 0.6 + sin(5 * angle - time * 0.945 + seed * 2) * 0.4);
    at.push([Math.cos(angle) * R * k, sin(angle) * R * k]);
  }
  let d = `M${n1(at[0][0])},${n1(at[0][1])}`;
  for (let i = 0; i < count; i += 1) {
    const [a, b, c, e] = [-1, 0, 1, 2].map((j) => at[(i + j + count) % count]);
    d += ` C${n1(b[0] + (c[0] - a[0]) / 6)},${n1(b[1] + (c[1] - a[1]) / 6)} ${n1(c[0] - (e[0] - b[0]) / 6)},${n1(c[1] - (e[1] - b[1]) / 6)} ${n1(c[0])},${n1(c[1])}`;
  }
  return `${d}Z`;
}
// Eyes open this much (1 = fully): a quick blink every few seconds, at a rhythm of his own
function blink(time, seed) { if (STILL) return 1; const phase = (time + seed * 1.3) % (3.6 + (seed % 2.4)); return phase < 0.14 ? Math.abs(phase - 0.07) / 0.07 : 1; }
const oval = (x, y, rx, ry) => `M${n1(x - rx)},${n1(y)} a${n1(rx)},${n1(ry)} 0 1,0 ${n1(rx * 2)},0 a${n1(rx)},${n1(ry)} 0 1,0 ${n1(-rx * 2)},0Z`;
function face(o, time, seed) {
  const lookX = clamp(o.lookX, -0.24, 0.24), y = R * (clamp(o.lookY, -0.22, 0.2) - 0.04), rx = R * 0.07, ry = Math.max(R * 0.014, R * 0.14 * blink(time, seed) * o.open), xs = [R * (lookX - 0.3), R * (lookX + 0.3)];
  return { eyes: xs.map((x) => oval(x, y, rx, ry)).join(''), glints: ry > rx * 0.9 ? xs.map((x) => oval(x - rx * 0.25, y - ry * 0.45, rx * 0.42, rx * 0.42)).join('') : '', blush: oval(xs[0] - R * 0.1, y + R * 0.2, R * 0.13, R * 0.07) + oval(xs[1] + R * 0.1, y + R * 0.2, R * 0.13, R * 0.07) };
}

/* ───── His arms. The emoji is drawn once to a picture, joined to his body and moved with him ───── */
const PICS = {};
function pic(e, px) {
  if (PICS[e + px]) return PICS[e + px];
  const c = document.createElement('canvas'); c.width = c.height = Math.ceil(px * 1.5);
  const x = c.getContext('2d', { willReadFrequently: true }); x.font = `${px}px "Apple Color Emoji"`; x.fillText(e, px * 0.2, px * 1.1);
  const d = x.getImageData(0, 0, c.width, c.height).data; let l = 1e4, t = 1e4, r = 0, b = 0;
  for (let j = 0; j < c.height; j += 1) for (let i = 0; i < c.width; i += 1) if (d[(j * c.width + i) * 4 + 3] > 24) { l = Math.min(l, i); r = Math.max(r, i); t = Math.min(t, j); b = Math.max(b, j); }
  const o = document.createElement('canvas'); o.width = Math.max(1, r - l + 1); o.height = Math.max(1, b - t + 1); o.getContext('2d').drawImage(c, -l, -t);
  return PICS[e + px] = { url: o.toDataURL(), w: o.width / px, h: o.height / px };
}
// joint: where the arm is cut, as a share of its picture. at: where it joins him (a circle of 34 round 0,0). front: held up
// in front of him, not growing from behind. view: the part of his world that's shown [x, y, width, height]
const ARM = {
  whole: { e: '✋', joint: [0.5, 0.95], at: [34, 22], size: 48, rot: 14, flip: 1, front: 1, view: [-42, -42, 84, 84] },
  fix: { e: '💪', joint: [0.9, 0.7], at: [-22, 9], size: 66, view: [-82, -46, 122, 84] },
  draft: { e: '✍️', joint: [0.94, 0.62], at: [-22, 12], size: 62, view: [-82, -42, 122, 84] },
  look: { e: '✊', joint: [0.5, 0.8], at: [33, 21], size: 33, rot: -12, front: 1, view: [-42, -42, 100, 84], hold: { e: '🔍', size: 56, x: -47, y: -57, eye: [-25.5, -35.5] } },
  push: { e: '🫸', joint: [0.05, 0.82], at: [22, 12], size: 62, view: [-42, -42, 124, 84] },
};
function drawArm(job, px) {
  const A = ARM[job], p = pic(A.e, px), w = p.w * A.size, h = p.h * A.size, H = A.hold, q = H && pic(H.e, px);
  return `<g class="limb">${H ? `<image href="${q.url}" x="${H.x}" y="${H.y}" width="${q.w * H.size}" height="${q.h * H.size}"/><ellipse class="bigeye" cx="${H.eye[0]}" cy="${H.eye[1]}" rx="7" ry="13" fill="#10261a"/><circle class="bigglint" cx="${H.eye[0] - 2.5}" cy="${H.eye[1] - 6}" r="2.8" fill="#fff"/>` : ''}<image href="${p.url}" x="${-A.joint[0] * w}" y="${-A.joint[1] * h}" width="${w}" height="${h}" ${A.flip ? 'transform="scale(-1,1)"' : ''}/></g>`;
}
function draw(job, w, h) {
  const a = drawArm(job, h > 60 ? 240 : h > 34 ? 150 : 96), A = ARM[job];
  return `<svg xmlns="${NS}" class="gloop" viewBox="${A.view.join(' ')}" width="${w}" height="${h}" aria-hidden="true">${A.front ? '' : a}<g class="gloop-body"><path class="gloop-shell" fill="url(#gloop-parts-body)"/><ellipse cx="-8" cy="-14" rx="24" ry="18" fill="url(#gloop-parts-light)"/><path class="gloop-blush"/><path class="gloop-eyes"/><path class="gloop-glints"/></g>${A.front ? a : ''}</svg>`;
}

/* ───── How he reacts. o: his pose, a: his arm, t: seconds since you pointed, p: how far the press is (0 to 1) ───── */
const HOVER = { // admires his arm · taps the pen on his head · blinks, enormous · leans on the words
  fix(o, a, t) { const b = bell((t % 1.15) / 0.9); a.grow += 0.24 * b; a.rot += 9 * b; o.lookX -= 0.2; o.lookY -= 0.06; o.rot += 2.5 * b; },
  draft(o, a, t) { const u = ease(clamp(t / 0.3)), k = bell(((t % 1.3) - 0.5) / 0.22) + bell(((t % 1.3) - 0.8) / 0.22); a.rot += (34 + 12 * k) * u; a.x += 7 * u; o.lookX -= 0.08 * u; o.lookY -= 0.17 * u; squash(o, -0.03 * k); },
  look(o, a, t) { const u = ease(clamp(t / 0.25)); a.grow += 0.16 * u; a.x -= 2 * u; a.eye *= t % 1.6 > 1.25 && t % 1.6 < 1.4 ? 0.1 : 1; o.rot += 3 * sin(t * 2) * u; },
  push(o, a, t) { const u = ease(clamp(t / 0.3)); o.rot += 9 * u; o.tx += 0.12 * u; a.rot -= 8 * u; a.x += 2 * sin(t * 7) * u; o.shove = 3 * u + sin(t * 7) * u; },
};
const PRESS_S = 0.7;
const PRESS = { // one big flex · signs the air · leans right in · bumps into the words
  fix(o, a, p) { const u = bell(p); a.grow += 0.45 * u; a.rot += 14 * u; squash(o, -0.12 * u); o.lookX -= 0.2 * u; },
  draft(o, a, p) { const u = bell(p); a.x -= 11 * u * Math.cos(p * 9); a.y -= 9 * u + 8 * u * sin(p * 9); a.rot += 16 * sin(p * 9) * u; o.lookX -= 0.15 * u; },
  look(o, a, p) { const u = bell(p); o.rot -= 12 * u; a.grow += 0.35 * u; a.eye *= 1 - 0.9 * bell((p - 0.4) / 0.25); },
  push(o, a, p) { const x = keys(p, [0, 0], [0.35, -0.25], [0.6, 0.2], [1, 0]); o.tx += x; o.rot += 40 * x; squash(o, -0.15 * bell((p - 0.5) / 0.3)); o.shove = 8 * bell((p - 0.5) / 0.5); },
};
const now = () => performance.now() / 1000;
function render(el) {
  const { job, act = 'rest', seed } = el, A = ARM[job], time = STILL ? 0 : now();
  const o = { tx: 0, ty: 0, rot: 0, sx: 1, sy: 1, lookX: 0, lookY: 0, open: 1, shove: 0 }, a = { grow: 1, rot: 0, x: 0, y: 0, eye: 1 };
  if (!STILL) {
    squash(o, 0.015 * sin(time * 1.6 + seed));
    const t = el.hold ?? time - el.began;
    if (act === 'press' && t >= PRESS_S) settle(el);
    else if (act === 'press') PRESS[job](o, a, t / PRESS_S);
    else if (act === 'hover') HOVER[job](o, a, t);
    else { a.rot += 1.8 * sin(time * 1.6 + seed); a.eye *= blink(time, seed); }
  }
  const q = (c) => el.querySelector(c), f = face(o, time, seed), turn = o.rot * Math.PI / 180, c = Math.cos(turn), s = sin(turn);
  q('.gloop-body').setAttribute('transform', `translate(${n1(o.tx * R)},${n1(o.ty * R + R)}) rotate(${n1(o.rot)}) scale(${o.sx.toFixed(3)},${o.sy.toFixed(3)}) translate(0,${-R})`);
  q('.gloop-shell').setAttribute('d', shell(time, seed)); q('.gloop-eyes').setAttribute('d', f.eyes); q('.gloop-glints').setAttribute('d', f.glints); q('.gloop-blush').setAttribute('d', f.blush);
  const x = A.at[0] * o.sx, y = (A.at[1] - R) * o.sy;
  q('.limb').setAttribute('transform', `translate(${(x * c - y * s + o.tx * R + a.x).toFixed(2)},${(x * s + y * c + o.ty * R + R + a.y).toFixed(2)}) rotate(${((A.rot || 0) + a.rot + o.rot).toFixed(2)}) scale(${a.grow.toFixed(3)})`);
  if (A.hold) { q('.bigeye').setAttribute('ry', Math.max(0.8, 13 * a.eye * o.open).toFixed(1)); q('.bigglint').setAttribute('opacity', a.eye > 0.6 ? 0.9 : 0); }
  const words = el.closest('.arm')?.querySelector('.w');
  if (words) words.style.transform = o.shove ? `translateX(${o.shove.toFixed(1)}px)` : '';
}
function play(el, act) { if (!el) return; el.act = act; el.began = now(); render(el); }
function settle(el) { const b = el.closest('.arm'); el.act = b && !b.disabled && b.matches(':hover,:focus-visible') ? 'hover' : 'rest'; el.began = now(); }
const gloops = document.getElementsByClassName('gloop');
(function loop() { requestAnimationFrame(loop); if (!STILL && !document.hidden) for (const el of gloops) if (el.job && !el.off) render(el); })();

/* ───── On the pages ───── */
const CSS = `g-loop{display:inline-flex;flex:none;vertical-align:middle;line-height:0}g-loop .gloop{display:block;width:100%;height:100%;overflow:visible;stroke:none}
.gloop-shell{stroke:rgba(8,40,20,.35);stroke-width:1.4}.gloop-blush{fill:#ff8fa3;opacity:.4}.gloop-eyes{fill:#10261a;opacity:.92}.gloop-glints{fill:#fff;opacity:.85}
.arm{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:28px;padding:0 5px;border:1px solid var(--border);border-radius:8px;background:var(--bg-soft);color:inherit;flex:none;white-space:nowrap;position:relative;cursor:pointer}.arm:hover,.arm:focus-visible{background:var(--bg-strong);border-color:#56805f}.arm:active{transform:translateY(1px)}.arm:disabled{cursor:default;opacity:.55}
.arm.q{border-color:transparent;background:none}.arm.q:hover,.arm.q:focus-visible{background:var(--bg-strong)}
.arm.words{border-color:var(--ch-gitlab);color:var(--ch-gitlab);font-weight:600;font-size:13px}.arm .w{display:inline-flex;gap:6px;align-items:center}
#gloop-tip{position:fixed;z-index:999;width:max-content;max-width:min(300px,calc(100vw - 16px));background:#2d333b;color:#e6edf3;border:1px solid #545d68;border-radius:8px;padding:7px 11px;font:13px/1.42 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:left;white-space:normal;box-shadow:0 8px 28px rgba(1,4,9,.7);pointer-events:none}#gloop-tip b{display:block}`;
document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
const defs = document.createElement('div');
defs.innerHTML = '<svg aria-hidden="true" width="0" height="0" style="position:absolute"><defs><linearGradient id="gloop-parts-body" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#74d08a"/><stop offset="1" stop-color="#2f9150"/></linearGradient><radialGradient id="gloop-parts-light"><stop offset="0" stop-color="#fff" stop-opacity="0.32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs></svg>';
document.body.prepend(defs.firstChild);

const LIVES = {}; // key → the Gloop last drawn for it
const seen = new IntersectionObserver((l) => l.forEach((e) => { e.target.off = !e.isIntersecting; }), { rootMargin: '60px' });
let seeds = 0;
// Draws him as soon as it's on the page, so he's never armless
customElements.define('g-loop', class extends HTMLElement {
  connectedCallback() {
    const { job, key, hold, act } = this.dataset, old = key && LIVES[key];
    if (this.firstChild) return;
    this.innerHTML = draw(job, parseFloat(this.style.width), parseFloat(this.style.height));
    const el = this.firstChild;
    Object.assign(el, { job, seed: old?.seed ?? (seeds += 7.31) % 31, act: act || 'rest', began: now(), hold: hold ? Number(hold) : null });
    if (old?.act === 'press') Object.assign(el, { act: 'press', began: old.began }); // the page drew itself again after the press
    if (key) LIVES[key] = el;
    render(el); seen.observe(el);
  }
  disconnectedCallback() { if (over && !over.isConnected) showTip(null); }
});
const tag = (job, h, key = '', more = '') => `<g-loop aria-hidden="true" data-job="${job}" data-key="${esc(key)}" ${more} style="width:${Math.round(h * ARM[job].view[2] / ARM[job].view[3])}px;height:${h}px"></g-loop>`;
const NAME = { whole: 'Do the whole ticket', fix: 'Fix it', draft: 'Write a draft', look: 'Look and explain', push: 'Commit and push' };
let ids = 0;
function arm(job, { key, about, line, attrs = '', cls = '', h = 24, words = '' }) {
  const id = `g-line-${ids += 1}`;
  return `<button type="button" class="arm ${words ? 'words ' : ''}${cls}" ${attrs} aria-label="${esc(`${NAME[job]}: ${about}`)}" aria-describedby="${id}" data-arm="${job}" data-line="${esc(line)}">${tag(job, h, key)}${words ? `<span class="w">${words}</span>` : ''}<span id="${id}" hidden>${esc(line)}</span></button>`;
}
const hand = (size) => tag('whole', Math.round(size * 84 / 68));

// The plain line, with no wait
let over = null;
const tip = Object.assign(document.createElement('div'), { id: 'gloop-tip', hidden: true });
tip.setAttribute('aria-hidden', 'true');
function showTip(b) {
  over = b;
  if (!b) { tip.hidden = true; return; }
  (b.closest('dialog') || document.body).append(tip);
  tip.innerHTML = `${b.dataset.arm ? `<b>${NAME[b.dataset.arm]}</b>` : ''}${esc(b.dataset.line)}`;
  tip.hidden = false;
  const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${r.bottom + h + 10 > innerHeight ? Math.max(4, r.top - h - 9) : r.bottom + 8}px`;
}
const at = (e) => e.target.closest?.('[data-line]'), him = (b) => b.querySelector('.gloop');
const enter = (b) => { const g = him(b); if (g?.act === 'rest' && !b.disabled) play(g, 'hover'); showTip(b); };
const leave = (b) => { const g = him(b); if (g?.act === 'hover') play(g, 'rest'); if (over === b) showTip(null); };
document.addEventListener('pointerover', (e) => { const b = at(e); if (b && !b.contains(e.relatedTarget)) enter(b); });
document.addEventListener('pointerout', (e) => { const b = at(e); if (b && !b.contains(e.relatedTarget)) leave(b); });
document.addEventListener('focusin', (e) => { const b = at(e); if (b?.matches(':focus-visible')) enter(b); });
document.addEventListener('focusout', (e) => { const b = at(e); if (b) leave(b); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') showTip(null); }, true);
document.addEventListener('scroll', () => showTip(null), true);
document.addEventListener('click', (e) => { const b = at(e); if (!b || b.disabled) return; showTip(null); if (him(b) && !STILL) play(him(b), 'press'); }, true);

const still = (on) => { STILL = on; for (const el of gloops) if (el.job) render(el); };
motion.addEventListener('change', (e) => still(e.matches));
window.Gloop = { arm, hand, pic: tag, NAME, still, get reduced() { return STILL; } };
})();

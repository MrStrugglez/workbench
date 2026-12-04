// Vera, the robot receptionist: a hovering lavender-and-white robot with a headset, a bow on her dome and a visor
// face that turns the way she glides. At the front desk she types, takes calls, stamps passes and waves in each new
// agent; on her errands she makes coffee, waters the plants, tidies the waiting area, feeds the cat and drops the
// post off at the desks. Drawn with her base at the origin.
import { OUTLINE, circle, n, r } from './kit.js';
const SHELL = '#f4f2fa';
const SHADE = '#dcd6ec';
const TRIM = '#7a5ad8';
const VISOR = '#1d1b2a';
const EYE = '#5fe8ff';
const PINK = '#ff6fb5';
const LINE = `stroke="${OUTLINE}" stroke-width="0.45" stroke-linejoin="round"`;
const clock = (now, dur, offset = 0) => n(-(((now / 1000) + offset) % dur));
const loopTransform = (type, values, dur, now, offset = 0) => `<animateTransform attributeName="transform" type="${type}" values="${values}" dur="${dur}s" begin="${clock(now, dur, offset)}s" repeatCount="indefinite"/>`;
// An arm hangs from its shoulder; turning it by `angle` swings it out, forwards or up. `hold` is drawn in the hand.
function arm(side, motionTag, hold = '', angle = 0) {
    const x = side * 3.7;
    return (`<g transform="rotate(${angle} ${x} -10.4)"><g>${motionTag}` +
        r(x - 0.9, -10.8, 1.8, 4.8, SHELL, `rx="0.9" ${LINE}`) + circle(x, -5.8, 1, SHADE, LINE) +
        (hold ? `<g transform="translate(${x} -5.6)">${hold}</g>` : '') + '</g></g>');
}
const swing = (side, from, to, dur, now, offset = 0) => loopTransform('rotate', `${from} ${side * 3.7} -10.4;${to} ${side * 3.7} -10.4;${from} ${side * 3.7} -10.4`, dur, now, offset);
// Her visor eyes: two soft cyan lights that blink every few seconds, or happy arches while she's greeting someone.
function eyes(now, isHappy = false) {
    if (isHappy)
        return `<path d="M-2.4 -15 q0.7 -1 1.4 0 M0.9 -15 q0.7 -1 1.4 0" stroke="${EYE}" stroke-width="0.6" fill="none"/>`;
    const blink = loopTransform('scale', '1 1;1 1;1 0.1;1 1', 4.2, now);
    return `<g transform="translate(0 -15.4)"><g>${blink}${r(-2.3, -0.7, 1.1, 1.4, EYE, 'rx="0.5"')}${r(1.1, -0.7, 1.1, 1.4, EYE, 'rx="0.5"')}</g></g>`;
}
// Her head from the front, the back, or turned a little to one side, with the headset, the bow and the antenna.
function head(now, look, isHappy = false, isBroken = false) {
    const shift = look === 'left' ? -1.1 : look === 'right' ? 1.1 : 0;
    const antenna = `<path d="M1.4 -18.4 L2.2 -20.4" stroke="${OUTLINE}" stroke-width="0.5"/>` +
        `<circle cx="2.2" cy="-20.6" r="0.75" fill="${PINK}"><animate attributeName="opacity" values="1;0.35;1" dur="1.6s" begin="${clock(now, 1.6)}s" repeatCount="indefinite"/></circle>`;
    const bow = `<path d="M-2.6 -18.4 l-1.6 -1 l0 2 Z M-2.6 -18.4 l1.6 -1 l0 2 Z" fill="${TRIM}" ${LINE}/>` + circle(-2.6, -18.4, 0.5, PINK);
    const dome = `<ellipse cx="0" cy="-15" rx="4.6" ry="3.9" fill="${SHELL}" ${LINE}/>` + `<ellipse cx="-1.4" cy="-17" rx="1.6" ry="0.8" fill="#ffffff" opacity="0.7"/>`;
    const band = `<path d="M-4.4 -15.6 A4.6 4.6 0 0 1 4.4 -15.6" stroke="${OUTLINE}" stroke-width="0.7" fill="none"/>` + circle(-4.4, -14.8, 0.9, TRIM, LINE) + circle(4.4, -14.8, 0.9, TRIM, LINE);
    if (look === 'back')
        return antenna + dome + band + bow + r(-2, -14.2, 4, 1.4, SHADE, 'rx="0.6"');
    const visor = isBroken
        ? r(-3.3, -16.6, 6.6, 2.7, '#9a0012', 'rx="1.3"') +
            `<rect x="-3.3" y="-16.6" width="6.6" height="2.7" rx="1.3" fill="#ff2a3a" opacity="0.5"><animate attributeName="opacity" values="0.2;0.8;0.3;0.7;0.2" dur="0.45s" begin="${clock(now, 0.45)}s" repeatCount="indefinite"/></rect>` +
            `<text x="0" y="-14.4" font-size="2.6" font-weight="bold" text-anchor="middle" fill="#ffffff" font-family="Verdana, sans-serif" letter-spacing="0.2">404</text>`
        : r(-3.3, -16.6, 6.6, 2.7, VISOR, 'rx="1.3"') + eyes(now, isHappy);
    const face = `<g transform="translate(${shift} 0)">` + visor +
        circle(-2.9, -13.4, 0.7, PINK, 'opacity="0.55"') + circle(2.9, -13.4, 0.7, PINK, 'opacity="0.55"') +
        `<path d="M-0.8 -12.6 q0.8 0.6 1.6 0" stroke="${OUTLINE}" stroke-width="0.4" fill="none"/></g>`;
    const mic = `<path d="M-4.4 -14.6 Q-3.6 -12.4 -1.6 -12.4" stroke="${OUTLINE}" stroke-width="0.4" fill="none"/>` + circle(-1.5, -12.4, 0.45, '#2a2a34');
    return antenna + dome + face + band + mic + bow;
}
// The body under the head: a rounded torso with a glowing chest light and a purple collar bow, on a flared skirt
// that floats over a soft glow.
function body(now) {
    return (`<path d="M-4.2 -1.2 L4.2 -1.2 L3 -6.2 L-3 -6.2 Z" fill="${SHADE}" ${LINE}/>` + r(-3.2, -6.4, 6.4, 1, TRIM) +
        r(-3.4, -11.6, 6.8, 6, SHELL, `rx="2" ${LINE}`) + r(-3, -11.2, 1.6, 4.6, '#ffffff', 'rx="0.8" opacity="0.6"') +
        `<circle cx="0" cy="-8.4" r="0.75" fill="${EYE}"><animate attributeName="opacity" values="1;0.4;1" dur="2.4s" begin="${clock(now, 2.4)}s" repeatCount="indefinite"/></circle>` +
        `<path d="M0 -11.2 l-1.4 -0.8 l0 1.6 Z M0 -11.2 l1.4 -0.8 l0 1.6 Z" fill="${TRIM}"/>`);
}
const shadow = (now) => `<ellipse cx="0" cy="0.6" rx="4.4" ry="1.4" fill="#000" opacity="0.3"><animate attributeName="rx" values="4.4;3.8;4.4" dur="1.8s" begin="${clock(now, 1.8)}s" repeatCount="indefinite"/></ellipse>` +
    `<ellipse cx="0" cy="0.2" rx="2.6" ry="0.8" fill="${EYE}" opacity="0.35"/>`;
const float = (now, dur = 1.8) => loopTransform('translate', '0 0;0 -1;0 0', dur, now);
// A speech bubble over her head, shown for `show` seconds out of every `every` (or once, from `at`).
function speech(text, now, every, show, at) {
    const width = text.length * 2.7 + 6;
    const content = r(-width / 2, -31, width, 7.4, '#fbf7ec', `rx="2.4" ${LINE}`) + `<path d="M-1.4 -23.7 L0 -21.8 L1.4 -23.7 Z" fill="#fbf7ec"/>` +
        `<text x="0" y="-26" font-size="4.4" text-anchor="middle" fill="#2a2430" font-family="Verdana, sans-serif">${text}</text>`;
    if (at !== undefined) {
        return `<g opacity="0"><set attributeName="opacity" to="1" begin="${n(at)}s"/><set attributeName="opacity" to="0" begin="${n(at + show)}s"/>${content}</g>`;
    }
    const on = n(show / every);
    return `<g opacity="0"><animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.04;${on};${n(Math.min(1, show / every + 0.04))};1" dur="${every}s" begin="${clock(now, every, 1.3)}s" repeatCount="indefinite"/>${content}</g>`;
}
// Things she holds.
const MUG = r(-1, -1.2, 2, 2.2, '#f4f1ea', `rx="0.4" ${LINE}`) + r(0.9, -0.8, 0.8, 1, 'none', `stroke="${OUTLINE}" stroke-width="0.3"`);
const PHONE = r(-0.6, -2.4, 1.2, 3.2, '#2a2a34', `rx="0.5" ${LINE}`);
const STAMP = r(-0.9, -0.2, 1.8, 1.6, '#8e1020', `rx="0.3" ${LINE}`) + r(-0.4, -1.6, 0.8, 1.5, '#5a3418');
const CAN = r(-1.6, -1, 3, 2.2, '#3f9a48', `rx="0.5" ${LINE}`) + `<path d="M1.4 -0.4 L3.4 -1.6" stroke="#3f9a48" stroke-width="0.6"/>`;
const DUSTER = `<path d="M0 0 L0 -3.4" stroke="#7a4a26" stroke-width="0.5"/>` + circle(0, -3.8, 1.3, '#ff9fd8', LINE);
const KIBBLE = r(-1.3, -1.6, 2.6, 3, '#c9a877', `rx="0.4" ${LINE}`) + r(-1.3, -1.6, 2.6, 0.8, '#b3121f');
const LETTER = r(-1.4, -0.9, 2.8, 1.9, '#fbf3dc', `${LINE}`) + `<path d="M-1.4 -0.9 L0 0.2 L1.4 -0.9" stroke="${OUTLINE}" stroke-width="0.25" fill="none"/>`;
const drops = (x, y, colour, now, size = 0.4) => [0, 1, 2].map(k => `<circle cx="${x + k * 0.6}" r="${size}" fill="${colour}"><animate attributeName="cy" values="${y};${y + 5}" dur="0.6s" begin="${clock(now, 0.6, k * 0.2)}s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values="1;0" dur="0.6s" begin="${clock(now, 0.6, k * 0.2)}s" repeatCount="indefinite"/></circle>`).join('');
const steam = (x, y, now) => `<path d="M${x} ${y} q-0.8 -1.4 0.2 -2.8" stroke="#ffffff" stroke-width="0.4" fill="none"><animate attributeName="opacity" values="0;0.8;0" dur="1.8s" begin="${clock(now, 1.8)}s" repeatCount="indefinite"/></path>`;
function idleArm(side, now) {
    return arm(side, swing(side, side * 4, side * 8, 3, now, side));
}
// Her pose once she's where she's going, as her two arms and anything around her.
function posed(pose, now) {
    switch (pose) {
        case 'phone':
            return {
                left: idleArm(-1, now),
                right: arm(1, '', PHONE, 160),
                extra: speech('Claude HQ, how may I help?', now, 7, 3),
            };
        case 'stamp':
            return {
                left: arm(-1, '', '', -30),
                right: arm(1, loopTransform('rotate', '40 3.7 -10.4;40 3.7 -10.4;-5 3.7 -10.4;40 3.7 -10.4', 1.2, now), STAMP),
                extra: `<circle cx="1.4" cy="-4" r="1.6" fill="#ffffff" opacity="0"><animate attributeName="opacity" values="0;0;0.9;0" dur="1.2s" begin="${clock(now, 1.2)}s" repeatCount="indefinite"/></circle>`,
            };
        case 'coffee':
            return {
                left: idleArm(-1, now),
                right: arm(1, loopTransform('rotate', '30 3.7 -10.4;30 3.7 -10.4;150 3.7 -10.4;150 3.7 -10.4;30 3.7 -10.4', 4, now), MUG),
                extra: steam(4.2, -7.4, now),
            };
        case 'water':
            return { left: idleArm(-1, now), right: arm(1, '', CAN, -70), extra: drops(7.6, -9, '#7fd1ff', now) };
        case 'tidy':
            return {
                left: arm(-1, swing(-1, -20, -40, 0.5, now)),
                right: arm(1, swing(1, -50, -100, 0.35, now), DUSTER),
                extra: [[-5, -9], [6, -12], [5, -4]].map(([x, y], k) => `<path d="M${x - 1} ${y} h2 M${x} ${y - 1} v2" stroke="#ffe680" stroke-width="0.4" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="0.9s" begin="${clock(now, 0.9, k * 0.3)}s" repeatCount="indefinite"/></path>`).join(''),
            };
        case 'feed':
            return { left: idleArm(-1, now), right: arm(1, '', KIBBLE, -80), extra: drops(7.4, -8.6, '#8a5a2b', now, 0.45) };
        case 'smoke': {
            // Her "smoke break" is a malfunction: arms jerking about, thick plumes pouring off her and sparks spitting.
            const twitch = (side, dur) => loopTransform('rotate', [10, 70, -15, 110, 30, 150, 5].map(a => `${a * side} ${side * 3.7} -10.4`).join(';'), dur, now, side * 0.13);
            const plumes = Array.from({ length: 9 }, (_, k) => {
                const angle = (k / 9) * Math.PI * 2;
                const from = { x: Math.cos(angle) * 3, y: -9 + Math.sin(angle) * 5 };
                const to = { x: Math.cos(angle) * 13, y: -24 + Math.sin(angle) * 8 };
                const dur = 2.2 + (k % 3) * 0.5;
                const shade = ['#6e737c', '#4a4e56', '#8a8f99'][k % 3];
                return `<circle r="2" fill="${shade}" opacity="0">` +
                    `<animate attributeName="cx" values="${n(from.x)};${n(to.x)}" dur="${dur}s" begin="${clock(now, dur, k * 0.31)}s" repeatCount="indefinite"/>` +
                    `<animate attributeName="cy" values="${n(from.y)};${n(to.y)}" dur="${dur}s" begin="${clock(now, dur, k * 0.31)}s" repeatCount="indefinite"/>` +
                    `<animate attributeName="r" values="1.6;6.5" dur="${dur}s" begin="${clock(now, dur, k * 0.31)}s" repeatCount="indefinite"/>` +
                    `<animate attributeName="opacity" values="0;0.75;0" keyTimes="0;0.2;1" dur="${dur}s" begin="${clock(now, dur, k * 0.31)}s" repeatCount="indefinite"/></circle>`;
            }).join('');
            const sparks = [[-4.6, -17], [4, -9], [-3, -4], [2.4, -20]].map(([x, y], k) => `<path d="M${x - 1.6} ${y} h3.2 M${x} ${y - 1.6} v3.2 M${x - 1.1} ${y - 1.1} l2.2 2.2 M${x - 1.1} ${y + 1.1} l2.2 -2.2" stroke="#ffe680" stroke-width="0.5" opacity="0">` +
                `<animate attributeName="opacity" values="0;0;1;0;0" dur="${0.7 + k * 0.23}s" begin="${clock(now, 0.7 + k * 0.23, k * 0.4)}s" repeatCount="indefinite"/></path>`).join('');
            return { left: arm(-1, twitch(-1, 0.42)), right: arm(1, twitch(1, 0.37)), extra: plumes + sparks };
        }
        case 'deliver':
            return { left: idleArm(-1, now), right: arm(1, loopTransform('rotate', '-20 3.7 -10.4;-75 3.7 -10.4;-75 3.7 -10.4;-20 3.7 -10.4', 2.4, now), LETTER), extra: '' };
        default:
            return {
                left: arm(-1, swing(-1, -38, -30, 0.26, now)),
                right: arm(1, swing(1, 38, 30, 0.26, now, 0.13)),
                extra: '',
            };
    }
}
// Standing still: her pose, plus a wave and a "Welcome!" for each new agent who walks up to the desk.
function atWork(pose, now, greets) {
    const { left, right, extra } = posed(pose, now);
    const greetWindows = greets.map(t => [t, t + 3.6]);
    const hideDuring = greetWindows.map(([from, to]) => `<set attributeName="opacity" to="0" begin="${n(from)}s"/><set attributeName="opacity" to="1" begin="${n(to)}s"/>`).join('');
    const showDuring = greetWindows.map(([from, to]) => `<set attributeName="display" to="inline" begin="${n(from)}s"/><set attributeName="display" to="none" begin="${n(to)}s"/>`).join('');
    const wave = arm(1, loopTransform('rotate', '-140 3.7 -10.4;-175 3.7 -10.4;-140 3.7 -10.4', 0.5, now));
    if (pose === 'smoke')
        return glitching(now, left + right + extra);
    return (`<g>${float(now)}${body(now)}${left}` +
        `<g>${hideDuring}${right}${head(now, 'front')}${extra}</g>` +
        `<g display="none">${showDuring}${wave}${head(now, 'front', true)}</g></g>` +
        greets.map(t => speech('Welcome to Claude HQ! 👋', now, 1, 3.6, t)).join(''));
}
// Smoking like a robot gone wrong: she shakes and wobbles violently the whole time, her visor reads 404 in red,
// slices of her jump sideways, red and cyan ghosts of her flicker out of step, scanlines roll over her and plumes of
// smoke pour off her.
function glitching(now, arms) {
    const shake = loopTransform('translate', '0 0;1.4 -0.6;-1.2 0.8;0.8 0.4;-1.6 -0.4;1 1;0 0', 0.2, now);
    const wobble = loopTransform('rotate', '0 0 -8;-7 0 -8;5 0 -8;-3 0 -8;8 0 -8;0 0 -8', 0.33, now);
    const cycle = 1.1;
    const spike = (values, offset = 0) => `<animate attributeName="opacity" values="${values}" keyTimes="0;0.55;0.62;0.7;0.8;1" dur="${cycle}s" begin="${clock(now, cycle, offset)}s" repeatCount="indefinite"/>`;
    const figure = body(now) + head(now, 'front', false, true);
    const ghost = (dx, filter, offset) => `<g opacity="0" transform="translate(${dx} 0)" style="mix-blend-mode:screen" filter="url(#${filter})">${spike('0;0;0.85;0.3;0.8;0', offset)}${figure}</g>`;
    const slice = (y, h, dx, offset) => `<svg x="-8" y="${y}" width="16" height="${h}" viewBox="-8 ${y} 16 ${h}" overflow="hidden"><g opacity="0" transform="translate(${dx} 0)">${spike('0;0;1;0;1;0', offset)}${figure}</g></svg>`;
    const scanlines = [-17, -12, -7, -3].map((y, i) => `<rect x="-7" y="${y}" width="14" height="0.7" fill="#ffffff" opacity="0">${spike(i % 2 ? '0;0;0.9;0;0.6;0' : '0;0;0.4;0.9;0;0', i * 0.17)}</rect>`).join('');
    return (`<g><g>${shake}<g>${wobble}${figure}${arms}</g>` +
        slice(-18, 4, 2.6, 0.2) + slice(-10, 3, -2.4, 0.5) + slice(-5, 3, 1.8, 0.8) +
        `${ghost(-1.6, 'glitchRed', 0.1)}${ghost(1.6, 'glitchCyan', 0.35)}</g>${scanlines}</g>`);
}
// Gliding: arms swinging, her face turned the way she's going (or her back to you when she's heading away).
function gliding(move, now) {
    const first = move.headings[0]?.[1] ?? 'front';
    const turns = [[0, first], ...move.headings.filter(([t]) => t > 0), [move.arrive, null]];
    const keyTimes = turns.map(([t]) => n(Math.min(t / move.time, 1))).join(';');
    const show = (heading) => `<animate attributeName="opacity" calcMode="discrete" dur="${n(move.time)}s" fill="freeze" keyTimes="${keyTimes}" values="${turns.map(([, h]) => (h === heading ? 1 : 0)).join(';')}"/>`;
    const swingArms = arm(-1, swing(-1, -22, 22, 0.5, now)) + arm(1, swing(1, 22, -22, 0.5, now));
    const lean = (heading) => (heading === 'left' ? 'rotate(-6)' : heading === 'right' ? 'rotate(6)' : '');
    return ['front', 'back', 'left', 'right'].map(heading => `<g opacity="0">${show(heading)}<g transform="${lean(heading)}"><g>${float(now, 0.6)}${body(now)}${swingArms}${head(now, heading)}</g></g></g>`).join('');
}
export function drawReceptionist(move, now, pose, greets) {
    if (!move.svg)
        return shadow(now) + `<g filter="url(#halo)">${atWork(pose, now, greets)}</g>`;
    return (shadow(now) +
        `<g filter="url(#halo)"><g><set attributeName="display" to="none" begin="${n(move.arrive)}s"/>${gliding(move, now)}</g>` +
        `<g display="none"><set attributeName="display" to="inline" begin="${n(move.arrive)}s"/>${atWork(pose, now, greets)}</g></g>`);
}

// Claude's white cat: drawn from four sides so it turns as it walks (towards you, away, left and right), with a
// walk cycle, a swaying tail and a red collar with a gold bell. Standing still, it sits in a loaf with its tail
// curled round its paws, blinking now and then and twitching an ear; or, on one of its chores, it eats, drinks,
// stretches up to scratch, or paws at the front door meowing. Drawn with its feet at the origin.
import { OUTLINE, n } from './kit.js';
const FUR = '#f8f5ef';
const SHADE = '#e2dace';
const PINK = '#f2a2b4';
const EYE = '#7bd88a';
const COLLAR = '#b3121f';
const BELL = '#e0b84a';
const WHISKER = '#b8b0a3';
const LINE = `stroke="${OUTLINE}" stroke-width="0.45" stroke-linejoin="round"`;
const STEP = 0.32;
const onClock = (now, dur, offset = 0) => n(-(((now / 1000) + offset) % dur));
// A paw that steps up and down in time with the others; diagonal pairs move together, like a real cat's walk.
function paw(x, y, phase, steps) {
    const lift = phase ? '0;-1.1;0' : '-1.1;0;-1.1';
    return `<ellipse cx="${x}" cy="${y}" rx="1.05" ry="1.25" fill="${FUR}" ${LINE}><animateTransform attributeName="transform" type="translate" values="0 ${lift.split(';').join(';0 ')}" dur="${STEP}s" repeatCount="${steps}"/></ellipse>`;
}
function tail(d, pivot, now, swing = 14) {
    const sway = `<animateTransform attributeName="transform" type="rotate" values="${-swing} ${pivot};${swing} ${pivot};${-swing} ${pivot}" dur="1.6s" begin="${onClock(now, 1.6)}s" repeatCount="indefinite"/>`;
    return `<g>${sway}<path d="${d}" stroke="${OUTLINE}" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="${d}" stroke="${FUR}" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>`;
}
function ear(tip, base, base2, inner) {
    const shape = `<path d="M${base[0]} ${base[1]} L${tip[0]} ${tip[1]} L${base2[0]} ${base2[1]} Z" fill="${FUR}" ${LINE}/>`;
    if (!inner)
        return shape;
    const mid = (a, b) => a + (b - a) * 0.3;
    return shape + `<path d="M${mid(base[0], tip[0])} ${mid(base[1], tip[1]) + 0.4} L${tip[0]} ${tip[1] + 1.1} L${mid(base2[0], tip[0])} ${mid(base2[1], tip[1]) + 0.4} Z" fill="${PINK}"/>`;
}
// A green eye with a slit pupil; every few seconds both close for a blink.
function eye(x, y, now) {
    const blink = (attribute, open) => `<animate attributeName="${attribute}" values="${open};${open};0.1;${open}" keyTimes="0;0.93;0.96;1" dur="4.6s" begin="${onClock(now, 4.6)}s" repeatCount="indefinite"/>`;
    return (`<ellipse cx="${x}" cy="${y}" rx="0.75" ry="0.95" fill="${EYE}">${blink('ry', 0.95)}</ellipse>` +
        `<ellipse cx="${x}" cy="${y}" rx="0.16" ry="0.75" fill="${OUTLINE}">${blink('ry', 0.75)}</ellipse>`);
}
const collar = (x, y, width) => `<rect x="${x - width / 2}" y="${y}" width="${width}" height="1.1" rx="0.5" fill="${COLLAR}"/><circle cx="${x}" cy="${y + 1.5}" r="0.75" fill="${BELL}" ${LINE}/>`;
const whiskers = (x, y, side) => `<path d="M${x} ${y} L${x + side * 3} ${y - 0.5} M${x} ${y + 0.4} L${x + side * 3} ${y + 0.7}" stroke="${WHISKER}" stroke-width="0.25"/>`;
function front(steps, now) {
    return (tail('M2.4 -3 Q5.6 -4 5.2 -8.6', '2.4 -3', now) +
        paw(-1.7, -0.6, 0, steps) + paw(1.7, -0.6, 1, steps) +
        `<ellipse cx="0" cy="-3.6" rx="3.8" ry="3.2" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-2.6" rx="2.1" ry="1.5" fill="${SHADE}" opacity="0.6"/>` +
        collar(0, -6.2, 4.6) + head(now));
}
function head(now) {
    return (ear([-2.7, -12.8], [-3.3, -9.6], [-0.9, -10.9], true) + ear([2.7, -12.8], [3.3, -9.6], [0.9, -10.9], true) +
        `<circle cx="0" cy="-8.3" r="3.4" fill="${FUR}" ${LINE}/>` +
        `<circle cx="-2.7" cy="-7.3" r="1.1" fill="${FUR}"/><circle cx="2.7" cy="-7.3" r="1.1" fill="${FUR}"/>` +
        eye(-1.25, -8.5, now) + eye(1.25, -8.5, now) +
        `<path d="M-0.45 -7.3 L0.45 -7.3 L0 -6.8 Z" fill="${PINK}"/>` +
        `<path d="M0 -6.8 Q-0.5 -6.2 -0.9 -6.5 M0 -6.8 Q0.5 -6.2 0.9 -6.5" stroke="${OUTLINE}" stroke-width="0.25" fill="none"/>` +
        whiskers(-1.4, -7.1, -1) + whiskers(1.4, -7.1, 1));
}
function back(steps, now) {
    return (paw(-1.7, -0.6, 1, steps) + paw(1.7, -0.6, 0, steps) +
        `<ellipse cx="0" cy="-3.6" rx="3.8" ry="3.2" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-4.4" rx="2.6" ry="1.8" fill="${SHADE}" opacity="0.45"/>` +
        `<rect x="-2.3" y="-6.4" width="4.6" height="1.1" rx="0.5" fill="${COLLAR}"/>` +
        ear([-2.7, -12.8], [-3.3, -9.6], [-0.9, -10.9], false) + ear([2.7, -12.8], [3.3, -9.6], [0.9, -10.9], false) +
        `<circle cx="0" cy="-8.3" r="3.4" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-9.2" rx="2" ry="1.3" fill="${SHADE}" opacity="0.5"/>` +
        tail('M0.6 -1.6 Q3.4 -3.6 4.2 -7.6', '0.6 -1.6', now, 12));
}
// Walking to the right; walking left is the same drawing mirrored.
function side(steps, now) {
    return (tail('M-4.4 -4.2 Q-7.6 -5 -6.9 -9.4', '-4.4 -4.2', now) +
        paw(-3, -0.5, 1, steps) + paw(3, -0.5, 0, steps) + paw(-1.4, -0.4, 0, steps) + paw(1.6, -0.4, 1, steps) +
        `<ellipse cx="0" cy="-3.6" rx="4.9" ry="2.9" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="-0.6" cy="-2.6" rx="3" ry="1.2" fill="${SHADE}" opacity="0.55"/>` +
        collar(2.6, -5.9, 2) +
        ear([3, -12.2], [2.4, -9.6], [4.2, -10.3], true) + ear([5.7, -12], [4.6, -10.2], [6.2, -9.6], true) +
        `<circle cx="4" cy="-7.6" r="3" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="6.3" cy="-6.9" rx="1.2" ry="1" fill="${FUR}"/>` +
        eye(5.1, -8, now) +
        `<path d="M7 -7.2 L7.5 -6.9 L7 -6.6 Z" fill="${PINK}"/>` + whiskers(6.6, -6.6, 1));
}
function sitting(now) {
    const twitch = `<animateTransform attributeName="transform" type="rotate" values="0 2.7 -10;0 2.7 -10;-16 2.7 -10;0 2.7 -10" keyTimes="0;0.9;0.94;1" dur="7s" begin="${onClock(now, 7, 2)}s" repeatCount="indefinite"/>`;
    return (`<path d="M-3.6 -0.2 Q-4.4 -6 0 -6.6 Q4.4 -6 3.6 -0.2 Z" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-2.6" rx="2" ry="1.6" fill="${SHADE}" opacity="0.6"/>` +
        `<ellipse cx="-1.3" cy="-0.3" rx="1.2" ry="0.8" fill="${FUR}" ${LINE}/><ellipse cx="1.3" cy="-0.3" rx="1.2" ry="0.8" fill="${FUR}" ${LINE}/>` +
        `<path d="M3.4 -0.6 Q2 1.4 -2.6 0.8" stroke="${OUTLINE}" stroke-width="2.3" fill="none" stroke-linecap="round"/><path d="M3.4 -0.6 Q2 1.4 -2.6 0.8" stroke="${FUR}" stroke-width="1.5" fill="none" stroke-linecap="round"/>` +
        collar(0, -6.4, 4.4) +
        `<g>${twitch}${head(now)}</g>`);
}
// One layer per side the cat can show, each shown only while it's heading that way, and the sitting cat once it
// arrives. A cat that isn't going anywhere just sits.
// Crouched over a bowl, head down and nodding as it eats; drinking, its little pink tongue flicks.
function atBowl(now, isDrinking) {
    const nod = `<animateTransform attributeName="transform" type="translate" values="0 2.2;0 3;0 2.2" dur="${isDrinking ? 0.5 : 0.7}s" begin="${onClock(now, isDrinking ? 0.5 : 0.7)}s" repeatCount="indefinite"/>`;
    const tongue = isDrinking
        ? `<ellipse cx="0" cy="-5.6" rx="0.5" ry="0.7" fill="${PINK}"><animate attributeName="opacity" values="0;1;0" dur="0.5s" begin="${onClock(now, 0.5)}s" repeatCount="indefinite"/></ellipse>`
        : '';
    return (tail('M2.4 -2.4 Q6 -2.6 6.2 -6.6', '2.4 -2.4', now, 8) +
        `<ellipse cx="-1.7" cy="-0.4" rx="1.05" ry="1.1" fill="${FUR}" ${LINE}/><ellipse cx="1.7" cy="-0.4" rx="1.05" ry="1.1" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-3" rx="4" ry="2.9" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-2.2" rx="2.2" ry="1.3" fill="${SHADE}" opacity="0.6"/>` +
        `<g>${nod}${collar(0, -6.2, 4.6)}${head(now)}${tongue}</g>`);
}
// Up on its hind legs with its back to you, front paws raking down the post or the end of a desk in turn, little
// claw marks flashing where they land.
function scratching(now) {
    const rake = (x, offset) => `<ellipse cx="${x}" cy="-15" rx="1.1" ry="1.3" fill="${FUR}" ${LINE}><animateTransform attributeName="transform" type="translate" values="0 0;0 2.6;0 0" dur="0.36s" begin="${onClock(now, 0.36, offset)}s" repeatCount="indefinite"/></ellipse>`;
    const marks = [-2, -0.6, 0.8, 2.2].map((x, i) => `<path d="M${x} -16.8 L${x + 0.4} -14.4" stroke="#6b4a2b" stroke-width="0.4" opacity="0"><animate attributeName="opacity" values="0;0.9;0" dur="0.36s" begin="${onClock(now, 0.36, i * 0.09)}s" repeatCount="indefinite"/></path>`).join('');
    return (tail('M0.6 -1.4 Q4 -2 4.8 -6.4', '0.6 -1.4', now, 18) +
        `<ellipse cx="-1.7" cy="-0.6" rx="1.05" ry="1.25" fill="${FUR}" ${LINE}/><ellipse cx="1.7" cy="-0.6" rx="1.05" ry="1.25" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-5" rx="3.3" ry="4.4" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-6" rx="2.2" ry="2.6" fill="${SHADE}" opacity="0.45"/>` +
        ear([-2.5, -15.4], [-3.1, -12.2], [-0.8, -13.4], false) + ear([2.5, -15.4], [3.1, -12.2], [0.8, -13.4], false) +
        `<circle cx="0" cy="-10.9" r="3.2" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="0" cy="-11.8" rx="1.9" ry="1.2" fill="${SHADE}" opacity="0.5"/>` +
        marks + rake(-1.8, 0) + rake(1.8, 0.18));
}
// Sat at the front door facing it, pawing at it, with a "Meow!" popping up every few seconds.
function meowing(now) {
    const paw = `<ellipse cx="6.4" cy="-7" rx="1.1" ry="1.2" fill="${FUR}" ${LINE}><animateTransform attributeName="transform" type="translate" values="0 0;1.2 -1.4;0 0" dur="0.6s" begin="${onClock(now, 0.6)}s" repeatCount="indefinite"/></ellipse>`;
    const facingDoor = `<g transform="scale(-1 1)">` +
        `<path d="M-3.4 -0.2 Q-4 -5.6 0.4 -6.2 Q4 -5.4 3.4 -0.2 Z" fill="${FUR}" ${LINE}/>` +
        tail('M-3.2 -0.6 Q-6.6 -0.4 -6.6 -4.4', '-3.2 -0.6', now, 10) +
        `<ellipse cx="-0.4" cy="-2.6" rx="2" ry="1.4" fill="${SHADE}" opacity="0.6"/>` +
        collar(2, -6.3, 2) +
        ear([2.6, -13.6], [2, -11], [3.8, -11.7], true) + ear([5.3, -13.4], [4.2, -11.6], [5.8, -11], true) +
        `<circle cx="3.6" cy="-9" r="3" fill="${FUR}" ${LINE}/>` +
        `<ellipse cx="5.9" cy="-8.3" rx="1.2" ry="1" fill="${FUR}"/>` + eye(4.7, -9.4, now) +
        `<path d="M6.6 -8.6 L7.1 -8.3 L6.6 -8 Z" fill="${PINK}"/>` + whiskers(6.2, -8, 1) + paw +
        `</g>`;
    const shout = `<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.55;0.6;0.9;1" dur="3.2s" begin="${onClock(now, 3.2)}s" repeatCount="indefinite"/>` +
        `<rect x="-11" y="-24" width="17" height="8" rx="3.5" fill="#fbf7ec" stroke="${OUTLINE}" stroke-width="0.45"/>` +
        `<path d="M-4.5 -16.2 L-3.4 -14.2 L-2.6 -16.2 Z" fill="#fbf7ec" stroke="${OUTLINE}" stroke-width="0.45"/><rect x="-5" y="-16.8" width="3" height="1" fill="#fbf7ec"/>` +
        `<text x="-2.5" y="-18.4" font-size="4.6" font-weight="bold" text-anchor="middle" fill="${OUTLINE}">Meow!</text></g>`;
    return facingDoor + shout;
}
// Curled up asleep: a round ball of fur with its tail wrapped round and its head tucked in, only the ears and
// closed eyes showing, breathing slowly while z's drift up above it.
function sleeping(now) {
    const breath = `<animateTransform attributeName="transform" type="scale" values="1;1.05;1" dur="3.2s" begin="${onClock(now, 3.2)}s" repeatCount="indefinite"/>`;
    const ball = `<circle cx="0" cy="0" r="4.6" fill="${FUR}" ${LINE}/>` +
        `<path d="M-4 1 A4.6 4.6 0 0 0 4 1" stroke="${SHADE}" stroke-width="1.4" fill="none" opacity="0.7"/>` +
        `<path d="M3.8 -1.6 Q5.6 3.6 0 4.4 Q-3.6 4.6 -4.6 2.4" stroke="${OUTLINE}" stroke-width="2.3" fill="none" stroke-linecap="round"/>` +
        `<path d="M3.8 -1.6 Q5.6 3.6 0 4.4 Q-3.6 4.6 -4.6 2.4" stroke="${FUR}" stroke-width="1.5" fill="none" stroke-linecap="round"/>` +
        ear([-3.6, -4.6], [-3.4, -1.9], [-1.6, -3.2], true) + ear([-1.3, -5.6], [-2.2, -3.4], [-0.1, -3.4], true) +
        `<circle cx="-1.8" cy="-1.4" r="2.6" fill="${FUR}" ${LINE}/>` +
        `<path d="M-3.2 -1.4 Q-2.7 -0.9 -2.2 -1.4 M-1.3 -1.4 Q-0.8 -0.9 -0.3 -1.4" stroke="${OUTLINE}" stroke-width="0.35" fill="none" stroke-linecap="round"/>` +
        `<circle cx="-1.7" cy="-0.4" r="0.32" fill="${PINK}"/>`;
    const z = (delay, size, drift) => `<text x="2" y="-6" font-size="${size}" font-weight="bold" fill="#e9e6ff" stroke="${OUTLINE}" stroke-width="0.3" paint-order="stroke" opacity="0">z` +
        `<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.2;0.7;1" dur="3s" begin="${onClock(now, 3, delay)}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${drift} -9" dur="3s" begin="${onClock(now, 3, delay)}s" repeatCount="indefinite"/></text>`;
    return `<g transform="translate(0 -1.5)"><g>${breath}${ball}</g></g>` + z(0, 3.2, 2) + z(1, 4.2, 3.5) + z(2, 5.2, 5);
}
function resting(pose, now) {
    if (pose === 'sleep')
        return sleeping(now);
    if (pose === 'eat' || pose === 'drink')
        return atBowl(now, pose === 'drink');
    if (pose === 'scratch')
        return scratching(now);
    if (pose === 'meow')
        return meowing(now);
    return sitting(now);
}
export function drawCat(move, now, pose) {
    const shadow = `<ellipse cx="0" cy="0.5" rx="4.6" ry="1.5" fill="#000" opacity="0.3"/>`;
    if (!move.svg)
        return shadow + `<g filter="url(#halo)">${resting(pose, now)}</g>`;
    const steps = n(move.moving / STEP);
    const firstHeading = move.headings[0]?.[1] ?? 'front';
    const turns = [[0, firstHeading], ...move.headings.filter(([t]) => t > 0), [move.arrive, null]];
    const show = (heading) => {
        const keyTimes = turns.map(([t]) => n(Math.min(t / move.time, 1)));
        const values = turns.map(([, h]) => (h === heading ? 1 : 0));
        return `<animate attributeName="opacity" calcMode="discrete" dur="${n(move.time)}s" fill="freeze" keyTimes="${keyTimes.join(';')}" values="${values.join(';')}"/>`;
    };
    const bob = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.7;0 0" dur="${STEP}s" repeatCount="${steps}"/>`;
    // Whichever drawing isn't showing is taken out altogether rather than just hidden, so its tail and blinks stop
    // costing anything: the walking cat once it arrives, the resting one until then.
    return (shadow +
        `<g filter="url(#halo)"><g><set attributeName="display" to="none" begin="${n(move.arrive)}s"/>${bob}` +
        `<g opacity="0">${show('front')}${front(steps, now)}</g>` +
        `<g opacity="0">${show('back')}${back(steps, now)}</g>` +
        `<g opacity="0">${show('right')}${side(steps, now)}</g>` +
        `<g opacity="0" transform="scale(-1 1)">${show('left')}${side(steps, now)}</g>` +
        `</g><g display="none"><set attributeName="display" to="inline" begin="${n(move.arrive)}s"/>${resting(pose, now)}</g></g>`);
}

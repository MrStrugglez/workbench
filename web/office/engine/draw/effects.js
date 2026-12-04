// Things on the live layer that aren't people: small talk, the skeleton in the shark tank, cloud shadows,
// and the brain jars that power the throne while someone sits on it.
import { LAIR_SHIFT } from '../office/layout.js';
import { positionAt } from '../office/movement.js';
import { motion } from './people.js';
import { BUILDING_H, H, OUTLINE, OUTSIDE_LEFT, W, WINDOWS, blink, circle, n, r, thing } from './kit.js';
import { WALL_SCREENS, WALL_X } from './lair.js';
// Small talk: two people resting near each other trade emoji back and forth. Each pair gets a fresh made-up chat
// every cycle, picked from a seed of their ids and the cycle's number, and timed off the wall clock so a redraw
// carries on mid-conversation instead of starting over.
export const CHAT_RANGE = 62;
export const CHAT_CYCLE = 22;
export const GAME_TALK = ['🎮', '🎯', '🔥', '😂', '👀', '🙌', '🤯', '😤', '🏆', '💪', '🤝', '😎', '🧩', '🕹️'];
export const VILLAIN_TALK = ['😈', '🌍', '🧠', '🦈', '🍵', '🤫', '🌋', '📈', '💰', '😏', '🔥', '🌴', '🐱', '💀'];
export const MIXED_TALK = ['👋', '😂', '🤔', '💡', '☕', '👍', '🐱', '😈', '📋', '✅', '🙃', '🍵'];
export function conversations(list, now) {
    const resting = list
        .filter(w => !w.isLeaving && w.kind !== 'cat' && (w.station === 'games' || (w.kind === 'manager' && w.station === 'boss-lounge')))
        .map(w => ({ w, position: positionAt(w, now) }))
        .filter(({ position }) => position.rest.length === 0 && position.waitLeft === 0)
        .map(({ w, position }) => ({ w, at: position.at }))
        .sort((a, b) => a.w.id.localeCompare(b.w.id));
    const paired = new Set();
    let chats = '';
    for (const a of resting) {
        if (paired.has(a.w.id))
            continue;
        const partner = resting
            .filter(b => b.w.id !== a.w.id && !paired.has(b.w.id))
            .map(b => ({ b, distance: Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y) }))
            .filter(({ distance }) => distance <= CHAT_RANGE)
            .sort((x, y) => x.distance - y.distance)[0];
        if (!partner)
            continue;
        paired.add(a.w.id);
        paired.add(partner.b.w.id);
        chats += chat(a, partner.b, now);
    }
    return chats;
}
// Not every pair talks every cycle. When they do, one opens, the other may answer, and so on: each reply is
// less likely than the one before, so most chats run two to four lines and the odd one runs longer.
export const CHANCE_TO_TALK = 0.65;
export const FIRST_REPLY_CHANCE = 0.9;
export const REPLY_FADE = 0.6;
export function chat(a, b, now) {
    const seconds = now / 1000;
    const cycle = Math.floor(seconds / CHAT_CYCLE);
    const random = seeded(`${a.w.id}|${b.w.id}|${cycle}`);
    if (random() > CHANCE_TO_TALK)
        return '';
    const pick = (items) => items[Math.floor(random() * items.length)];
    const topic = a.w.kind === 'manager' && b.w.kind === 'manager' ? VILLAIN_TALK : a.w.kind === 'agent' && b.w.kind === 'agent' ? GAME_TALK : MIXED_TALK;
    const since = seconds - cycle * CHAT_CYCLE;
    let speaker = random() < 0.5 ? a : b;
    let replyChance = FIRST_REPLY_CHANCE;
    let t = 0.6 + random() * 2;
    let out = '';
    while (t < CHAT_CYCLE - 4) {
        const listener = speaker === a ? b : a;
        const words = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(topic)).join('');
        const typing = 0.5 + random() * 0.6;
        const showFor = 1.1 + [...words].length * 0.4 + random() * 0.8;
        out += speechBubble(speaker, listener, '•••', t, t + typing, since, true);
        out += speechBubble(speaker, listener, words, t + typing, t + typing + showFor, since, false);
        t += typing + showFor + 0.3 + random() * 0.6;
        if (random() > replyChance)
            break;
        replyChance *= REPLY_FADE;
        speaker = listener;
    }
    return out;
}
// One bubble over the speaker's head, its tail pointing at whoever they're talking to, shown from `from` to `to` in the cycle.
export function speechBubble(speaker, listener, text, from, to, since, isTyping) {
    const side = listener.at.x >= speaker.at.x ? 1 : -1;
    const width = isTyping ? 12 : 6 + [...text].length * 6.5;
    const x = speaker.at.x + side * 5;
    const y = speaker.at.y - 34;
    const k = (s) => n(Math.min(Math.max(s / CHAT_CYCLE, 0), 1));
    const show = `<animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${k(from)};${k(from + 0.12)};${k(to - 0.12)};${k(to)};1" dur="${CHAT_CYCLE}s" begin="${n(-since)}s" repeatCount="indefinite"/>`;
    const label = isTyping
        ? `<text x="0" y="1.8" font-size="6" text-anchor="middle" fill="#7d7886" font-weight="bold">•••</text>`
        : `<text x="0" y="2.4" font-size="6.5" text-anchor="middle">${text}</text>`;
    return (`<g opacity="0" transform="translate(${n(x)} ${n(y)})">${show}` +
        r(-width / 2, -5.5, width, 11, '#fbf7ec', `rx="5" stroke="${OUTLINE}" stroke-width="0.5"`) +
        `<path d="M${-side * 3} 5 L${-side * 6} 9.5 L${-side * 0.5} 5 Z" fill="#fbf7ec" stroke="${OUTLINE}" stroke-width="0.5"/>` +
        r(-side * 4.2, 4, 4, 1.4, '#fbf7ec') + label + `</g>`);
}
export function seeded(text) {
    let seed = 0;
    for (const c of text)
        seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    return () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let x = seed;
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
}
// Claude's lair
// An AI brain floating in a glowing jar, wired into the wall.
export const AI_CORE = circle(374, 26, 18, 'url(#holo)') +
    `<path d="M358 10 Q366 14 368 22 M390 10 Q382 14 380 22" stroke="#3d4450" stroke-width="1.6" fill="none"/>` +
    thing(364, 32, 20, 8, '#2d3340', 'rx="2"') + r(366, 34, 16, 1.5, '#5fd3ff', 'opacity="0.8"') +
    `<ellipse cx="374" cy="24" rx="9" ry="10" fill="#7fd1ff" opacity="0.25" stroke="#bfe9ff" stroke-width="0.8"/>` +
    `<path d="M368 24 Q368 18 374 18 Q380 18 380 24 Q380 29 374 29 Q368 29 368 24 Z" fill="#ff9fb2" stroke="#c0607a" stroke-width="0.6"><animateTransform attributeName="transform" type="translate" values="0 0;0 -1;0 0" dur="2.4s" repeatCount="indefinite"/></path>` +
    `<path d="M370 22 Q372 20 374 22 Q376 24 378 22 M370 26 Q373 24 376 26" stroke="#c0607a" stroke-width="0.5" fill="none"/>` +
    `<circle cx="374" cy="24" r="11" fill="none" stroke="#5fd3ff" stroke-width="0.6">${blink(1.8, '0.9;0.2;0.9')}</circle>`;
// Two brains in jars either side of the throne, cabled into it. While someone sits on the throne they power it:
// pulses run down the cables, the brains bubble, the jars glow, sparks jump and the throne's gems blaze.
export const BRAIN_JARS = [374, 438];
export const cablePath = (cx) => `M${cx} 38 Q${cx} 48 ${cx < 406 ? 396 : 416} 28`;
export function brains(poweredIn) {
    const base = BRAIN_JARS.map(cx => `<g transform="translate(${cx - 374} 0)">${AI_CORE}</g>` +
        `<path d="${cablePath(cx)}" stroke="#2d3340" stroke-width="2" fill="none" stroke-linecap="round"/>`).join('');
    if (poweredIn === undefined)
        return base;
    const live = BRAIN_JARS.map(cx => circle(cx, 24, 22, 'url(#holo)') +
        `<path d="${cablePath(cx)}" stroke="#5fd3ff" stroke-width="3.5" fill="none" opacity="0.3" stroke-linecap="round"/>` +
        `<path d="${cablePath(cx)}" stroke="#bfefff" stroke-width="1.2" fill="none" stroke-dasharray="2 3" stroke-linecap="round"><animate attributeName="stroke-dashoffset" values="10;0" dur="0.5s" repeatCount="indefinite"/></path>` +
        [0, 1, 2, 3].map(i => `<circle cx="${cx - 3 + i * 2}" r="${0.5 + (i % 2) * 0.3}" fill="#e6fbff" opacity="0.9"><animate attributeName="cy" values="31;15" dur="${1 + i * 0.35}s" begin="${i * 0.3}s" repeatCount="indefinite"/></circle>`).join('') +
        `<ellipse cx="${cx}" cy="24" rx="9" ry="10" fill="#7fd1ff" opacity="0.25">${blink(0.6, '0.15;0.4;0.15')}</ellipse>` +
        `<path d="M${cx} 13 L${cx + (cx < 406 ? 5 : -5)} 9 L${cx + (cx < 406 ? 9 : -9)} 12 L${cx + (cx < 406 ? 15 : -15)} 8" stroke="#e6fbff" stroke-width="0.6" fill="none">${blink(0.25, '1;0;0.6;0;1')}</path>`).join('') +
        `<circle cx="401" cy="14" r="3.5" fill="#5fd3ff" opacity="0.5">${blink(0.8, '0.3;0.8;0.3')}</circle><circle cx="411" cy="14" r="3.5" fill="#5fd3ff" opacity="0.5">${blink(0.8, '0.8;0.3;0.8')}</circle>`;
    return base + `<g display="none"><set attributeName="display" to="inline" begin="${n(poweredIn)}s"/>${live}</g>`;
}
// Now and then a skeleton drifts down the shark tank. Its timing follows the wall clock, so redraws don't restart it.
export const SKELETON_CYCLE = 45;
export function skeleton(now) {
    const begin = -((now / 1000) % SKELETON_CYCLE);
    const bone = '#efe9d8';
    return (`<g opacity="0"><animate attributeName="opacity" values="0;0;0.9;0.9;0;0" keyTimes="0;0.55;0.58;0.93;0.97;1" dur="${SKELETON_CYCLE}s" begin="${n(begin)}s" repeatCount="indefinite"/>` +
        // Taken out between drifts, so its sway costs nothing while it can't be seen.
        `<animate attributeName="display" values="none;inline;none" keyTimes="0;0.55;0.97" calcMode="discrete" dur="${SKELETON_CYCLE}s" begin="${n(begin)}s" repeatCount="indefinite"/>` +
        `<animateMotion path="M${463 + LAIR_SHIFT} 16 L${461 + LAIR_SHIFT} 140 L${465 + LAIR_SHIFT} 272" keyPoints="0;0;1;1" keyTimes="0;0.55;0.97;1" calcMode="linear" dur="${SKELETON_CYCLE}s" begin="${n(begin)}s" repeatCount="indefinite"/>` +
        `<g><animateTransform attributeName="transform" type="rotate" values="-25;25;-25" dur="9s" repeatCount="indefinite"/>` +
        circle(0, -4, 2.3, bone) + circle(-0.8, -4.3, 0.5, '#1d1d1d') + circle(0.8, -4.3, 0.5, '#1d1d1d') +
        r(-0.3, -1.8, 0.6, 6, bone) + r(-2, -0.5, 4, 0.6, bone) + r(-1.8, 1, 3.6, 0.6, bone) + r(-1.5, 2.5, 3, 0.6, bone) +
        `<path d="M-2.5 -1 L-4 2 M2.5 -1 L4 2 M-0.5 4 L-1.6 7 M0.5 4 L1.6 7" stroke="${bone}" stroke-width="0.6"/>` +
        `</g></g>`);
}
// Soft cloud shadows drift over the outside now and then. Their timing follows the wall clock, so redraws don't restart them.
// The softness is a fading gradient rather than a blur filter, which would be redone on every frame they move.
export function cloudShadows(now) {
    return [[70, 300, 0], [95, 170, 31], [60, 330, 57]].map(([dur, y, offset]) => {
        const begin = -(((now / 1000) + offset) % dur);
        return `<ellipse cx="0" cy="${y}" rx="68" ry="42" fill="url(#cloudShade)">` +
            `<animate attributeName="cx" values="${-OUTSIDE_LEFT - 80};${W + 80}" dur="${dur}s" begin="${n(begin)}s" repeatCount="indefinite"/></ellipse>`;
    }).join('');
}
// The glass in the lair's back wall, either side of the garden door.
const LAIR_GLASS = [[438, 510], [530, 552]];
const clamp = (v) => Math.min(Math.max(v, 0), 1);
const rise = (from, to, hour) => clamp((hour - from) / (to - from));
const peak = (start, top, end, hour) => (hour < top ? rise(start, top, hour) : 1 - rise(top, end, hour));
export function skyAt(now) {
    const time = new Date(now);
    const hour = time.getHours() + time.getMinutes() / 60;
    return {
        night: hour < 12 ? 1 - rise(5, 7.5, hour) : rise(17.5, 20.5, hour),
        golden: peak(16.5, 18.5, 20, hour),
        dawn: peak(5, 6.3, 8, hour),
    };
}
// The light over everything: dusk and night darken the grounds deeply and the inside only a little, as if the
// lights were on. At night lamplight spills out of the windows onto the grass and the path lamps glow; by day
// sunbeams slant in through the windows across the floors; sunrise is rosy and sunset golden.
export function lighting(sky) {
    const { night, golden, dawn } = sky;
    const day = 1 - night;
    const screen = 'style="mix-blend-mode:screen"';
    const out = [];
    if (day > 0.02) {
        out.push(`<g opacity="${n(0.55 * day)}" ${screen}>`);
        out.push(...WINDOWS.top.map(([a, b]) => `<polygon points="${a},6 ${b},6 ${b + 26},64 ${a + 26},64" fill="url(#beamDown)"/>`));
        out.push(...WINDOWS.left.map(([a, b]) => `<polygon points="6,${a} 6,${b} 64,${b + 22} 64,${a + 22}" fill="url(#beamRight)"/>`));
        out.push('</g>');
    }
    if (dawn > 0.02)
        out.push(r(-OUTSIDE_LEFT, 0, W + OUTSIDE_LEFT, H, '#ff9fb2', `opacity="${n(0.12 * dawn)}" style="mix-blend-mode:soft-light"`));
    if (golden > 0.02)
        out.push(r(-OUTSIDE_LEFT, 0, W + OUTSIDE_LEFT, H, '#ff9a3c', `opacity="${n(0.2 * golden)}" style="mix-blend-mode:soft-light"`));
    if (night > 0.02) {
        out.push(`<g clip-path="url(#outside)">${r(-OUTSIDE_LEFT, 0, W + OUTSIDE_LEFT, H, '#0a1033', `opacity="${n(0.62 * night)}"`)}</g>`);
        out.push(r(0, 0, W, BUILDING_H, '#1a1430', `opacity="${n(0.34 * night)}"`));
        out.push(r(0, 0, W, BUILDING_H, '#ffb35c', `opacity="${n(0.09 * night)}" ${screen}`));
        // Window light lies softly over the dark grass rather than being added on top of it, which kept it from
        // turning a sickly yellow on the green. The lair's glass back wall lights its garden the same way.
        out.push(`<g opacity="${n(night)}">`);
        out.push(...WINDOWS.bottom.map(([a, b]) => `<polygon points="${a},288 ${b},288 ${b + 12},322 ${a - 12},322" fill="url(#poolDown)"/>`));
        out.push(...LAIR_GLASS.map(([a, b]) => `<polygon points="${a},288 ${b},288 ${b + 8},316 ${a - 8},316" fill="url(#poolDown)"/>`));
        out.push(...WINDOWS.left.map(([a, b]) => `<polygon points="0,${a} 0,${b} -34,${b + 10} -34,${a - 10}" fill="url(#poolLeft)"/>`));
        out.push(...[[-40, 118], [-14, 118], [-40, 146], [-14, 146], [-1.4, 196]].map(([x, y]) => circle(x, y, 22, 'url(#lampGlow)')));
        out.push('</g>');
    }
    return out.join('');
}
// Bioluminescent algae in the shark tank: specks of teal and blue light drifting in the water and pulsing like
// fireflies, faint by day and glowing at night. Drawn in the lair's own coordinates.
const ALGAE = Array.from({ length: 26 }, (_, i) => {
    const x = 456 + ((i * 7.3) % 14);
    const y = 16 + ((i * 37.7) % 256);
    const colour = ['#4dff9a', '#8dffb8', '#2ef0a0'][i % 3];
    return { x, y, colour, pulse: 1.6 + (i % 5) * 0.45, drift: 6 + (i % 4) * 2.5, delay: (i * 0.37) % 2.4 };
});
// Loops on the live layer are timed off the wall clock, not off when the drawing was made, so when a new drawing
// replaces the old one every speck carries on exactly where it was instead of jumping back to the start.
const onClock = (now, dur, offset = 0) => n(-(((now / 1000) + offset) % dur));
export function algae(night, now) {
    const strength = 0.12 + 0.88 * night;
    return (`<g opacity="${n(strength)}" style="mix-blend-mode:screen">` +
        ALGAE.map(({ x, y, colour, pulse, drift, delay }) => `<g><animateTransform attributeName="transform" type="translate" values="0 0;1.2 -3;-0.8 -5;0 0" dur="${drift}s" begin="${onClock(now, drift)}s" repeatCount="indefinite"/>` +
            `<circle cx="${n(x)}" cy="${n(y)}" r="3.2" fill="url(#algaeGlow)" opacity="0.7"><animate attributeName="opacity" values="0.15;0.85;0.15" dur="${pulse}s" begin="${onClock(now, pulse, delay)}s" repeatCount="indefinite"/></circle>` +
            `<circle cx="${n(x)}" cy="${n(y)}" r="0.7" fill="${colour}"><animate attributeName="opacity" values="0.3;1;0.3" dur="${pulse}s" begin="${onClock(now, pulse, delay)}s" repeatCount="indefinite"/></circle></g>`).join('') +
        `</g>`);
}
// Fireflies outside: a handful, each drifting in a slow loop round a plant (a bush, a fern, a tree or one of the
// garden's palms) and blinking softly. Barely there by day, glowing at night.
const FIREFLY_PLANTS = [
    [-8, 248], [-24, 58], [-44, 204], [-16, 266], [40, 344], [120, 344], [148, 296],
    [200, 344], [228, 336], [280, 344], [360, 344], [388, 296], [548, 296], [500, 350],
];
export function fireflies(night, now) {
    const strength = 0.1 + 0.9 * night;
    return (`<g opacity="${n(strength)}" style="mix-blend-mode:screen">` +
        FIREFLY_PLANTS.map(([x, y], i) => {
            const rx = 5 + (i % 3) * 2;
            const ry = 3 + (i % 2) * 2;
            const loop = `M ${x - rx} ${y - 4} a ${rx} ${ry} 0 1 ${i % 2} ${rx * 2} 0 a ${rx} ${ry} 0 1 ${i % 2} ${-rx * 2} 0`;
            const flight = 7 + (i % 5) * 1.6;
            const blinkFor = 2.2 + (i % 4) * 0.6;
            const blinkAt = onClock(now, blinkFor, i * 0.41);
            return (`<g><animateMotion path="${loop}" dur="${flight}s" begin="${onClock(now, flight, i * 1.3)}s" repeatCount="indefinite"/>` +
                `<circle r="3.4" fill="url(#fireflyGlow)" opacity="0"><animate attributeName="opacity" values="0;0.9;0.2;0" dur="${blinkFor}s" begin="${blinkAt}s" repeatCount="indefinite"/></circle>` +
                `<circle r="0.8" fill="#f6ffb0" opacity="0"><animate attributeName="opacity" values="0;1;0.3;0" dur="${blinkFor}s" begin="${blinkAt}s" repeatCount="indefinite"/></circle></g>`);
        }).join('') +
        `</g>`);
}
// The lair's screens come on only while Claude works at their station: they flicker into life when it gets there,
// then buzz and flicker as it works, each throwing a long soft fan of its colour across the floor almost to the
// shark tank (stronger at night). Claude's desk monitors light the desk the same way.
const TANK_EDGE = 528;
const SCREEN_STATIONS = ['boss-monitors', 'boss-console', 'boss-archive', 'boss-desk'];
export function screens(list, night, now) {
    const users = list.filter(w => w.kind === 'manager' && !w.isLeaving && SCREEN_STATIONS.includes(w.station));
    const strength = n(0.45 + 0.5 * night);
    const colours = [...new Set([...WALL_SCREENS.map(s => s.colour), '#ff4a4a', '#5fd3ff'])];
    const defs = '<defs>' + colours.map(c => `<linearGradient id="scr${c.slice(1)}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="0.6"/><stop offset="0.45" stop-color="${c}" stop-opacity="0.32"/><stop offset="0.82" stop-color="${c}" stop-opacity="0.12"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>` +
        `<linearGradient id="scrd${c.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="0.55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>`).join('') +
        `<filter id="screenBlur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>`;
    const lit = [...new Set(users.map(w => w.station))].map(station => {
        const user = users.find(w => w.station === station);
        const arrive = motion(positionAt(user, now)).arrive;
        const buzz = (i) => `<animate attributeName="opacity" values="1;0.7;1;0.92;0.55;1;0.85;1" dur="${n(1.3 + (i % 3) * 0.4)}s" begin="${onClock(now, 1.3 + (i % 3) * 0.4, i * 0.37)}s" repeatCount="indefinite"/>`;
        const fan = (points, gradient, i) => `<g>${buzz(i)}<polygon points="${points}" fill="url(#${gradient})" opacity="${strength}"/></g>`;
        const desk = station === 'boss-desk' ? [[477, '#ff4a4a'], [490, '#5fd3ff']] : [];
        const walls = WALL_SCREENS.filter(s => s.station === station);
        const fans = desk.map(([x, c], i) => fan(`${x},252 ${x + 9},252 ${x + 20},274 ${x - 11},274`, `scrd${c.slice(1)}`, i)).join('') +
            walls.map(({ y, h, colour, depth }, i) => {
                const x = WALL_X + depth + LAIR_SHIFT;
                const reach = TANK_EDGE - x;
                const spread = reach * 0.42;
                return fan(`${x},${y} ${x},${y + h} ${x + reach},${n(y + h + spread)} ${x + reach},${n(y - spread)}`, `scr${colour.slice(1)}`, i);
            }).join('');
        const faces = desk.map(([x, c], i) => `<g>${buzz(i)}${r(x, 246, 9, 5, c, 'opacity="0.85"')}</g>`).join('') +
            walls.map(({ y, h, colour, depth }, i) => `<g>${buzz(i)}${r(WALL_X + LAIR_SHIFT + 1.2, y + 1.2, depth - 2.4, h - 2.4, colour, 'opacity="0.85"')}` +
                Array.from({ length: Math.floor((h - 3) / 2.4) }, (_, k) => `<rect x="${WALL_X + LAIR_SHIFT + 2}" y="${y + 2 + k * 2.4}" height="0.6" fill="#ffffff" opacity="0.7" width="${depth - 3.4}">` +
                    `<animate attributeName="width" values="${n(depth - 3.4)};${n((depth - 3.4) * 0.4)};${n(depth - 3.4)}" dur="${n(0.9 + ((i + k) % 4) * 0.3)}s" begin="${onClock(now, 0.9 + ((i + k) % 4) * 0.3, k * 0.2)}s" repeatCount="indefinite"/></rect>`).join('') +
                '</g>').join('');
        // A station's fans share one blur, redone on every frame they flicker, rather than one each. They're laid over
        // the floor plainly: a screen blend inside a flickering group never reached the floor, so that's how they looked.
        const content = `<g filter="url(#screenBlur)">${fans}</g>${faces}`;
        const switchOn = `<animate attributeName="opacity" values="0;1;0.15;0.9;0.3;1" dur="0.7s" begin="${n(Math.max(arrive, 0))}s" fill="freeze"/>`;
        return arrive > 0 ? `<g opacity="0" display="none"><set attributeName="display" to="inline" begin="${n(arrive)}s"/>${switchOn}${content}</g>` : `<g>${content}</g>`;
    }).join('');
    return lit && defs + lit;
}

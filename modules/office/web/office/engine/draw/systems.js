// What moves in the building because of the people in it: doors that swing open as someone walks through and
// close behind them, and the machines and furniture coming alive while someone works at them (racks buzzing and
// smoking, screens flashing, pages flying, the war table spinning up).
import { COUCH_SEATS, COUNCIL_CENTRE, PUZZLE_CENTRE } from '../office/layout.js';
import { SPEED, positionAt } from '../office/movement.js';
import { OUTLINE, circle, n, r } from './kit.js';
import { motion } from './people.js';
// Loops are pinned to the wall clock, so a redraw carries on where the last drawing was rather than restarting.
const clock = (now, dur, offset = 0) => n(-(((now / 1000) + offset) % dur));
const loop = (attr, values, dur, now, offset = 0) => `<animate attributeName="${attr}" values="${values}" dur="${dur}s" begin="${clock(now, dur, offset)}s" repeatCount="indefinite"/>`;
export const DOORS = [
    { x: 3, y: 132, span: 16, isVertical: true, swing: 1, style: 'front' },
    { x: 48, y: 143, span: 16, isVertical: false, swing: 1, style: 'wood' },
    { x: 280, y: 121, span: 16, isVertical: false, swing: -1, style: 'steel' },
    { x: 383, y: 121, span: 16, isVertical: false, swing: -1, style: 'hazard' },
    { x: 331, y: 143, span: 16, isVertical: false, swing: 1, style: 'council' },
    { x: 433.5, y: 132, span: 16, isVertical: true, swing: 1, style: 'lair' },
    { x: 433, y: 214, span: 36, isVertical: true, swing: -1, style: 'grand' },
    { x: 520, y: 285, span: 16, isVertical: false, swing: 1, style: 'glass' },
];
const SNAPPY = { lead: 0.35, open: 0.18, hold: 0.55, close: 0.35, angle: 84 };
const GRAND = { lead: 1.1, open: 0.7, hold: 1.2, close: 0.9, angle: 80 };
// The moments, in seconds from now, that anyone's walk passes through a doorway.
function crossings(list, door, now) {
    const times = [];
    for (const w of list) {
        let t = (w.departedAt - now) / 1000 + (w.path[0]?.wait ?? 0);
        for (let i = 1; i < w.path.length; i++) {
            const a = w.path[i - 1];
            const b = w.path[i];
            const walk = Math.hypot(b.x - a.x, b.y - a.y) / SPEED;
            const along = door.isVertical ? [a.x, b.x, a.y, b.y] : [a.y, b.y, a.x, b.x];
            const [from, to, side1, side2] = along;
            const wall = door.isVertical ? door.x : door.y;
            const centre = door.isVertical ? door.y : door.x;
            if (from !== to && (from - wall) * (to - wall) <= 0) {
                const f = (wall - from) / (to - from);
                if (Math.abs(side1 + (side2 - side1) * f - centre) <= door.span / 2 + 2)
                    times.push(t + f * walk);
            }
            t += walk + (b.wait ?? 0);
        }
    }
    return times.sort((a, b) => a - b);
}
// Crossings close together keep the door open between them, as one opening.
function openings(times, timing) {
    const out = [];
    for (const t of times) {
        const last = out[out.length - 1];
        if (last && t - last[1] < timing.lead + timing.hold + timing.close)
            last[1] = t;
        else
            out.push([t, t]);
    }
    return out.filter(([, last]) => last + timing.hold + timing.close + 0.2 > 0);
}
// One leaf's swing for each opening: flung open with a little overshoot, held while people pass, then shut with
// a small bounce.
function swings(times, timing, sign, isSliding, slide) {
    return times.map(([first, last]) => {
        const start = first - timing.lead;
        const points = [
            [start, 0], [start + timing.open * 0.8, 1.06], [start + timing.open, 1], [last + timing.hold, 1],
            [last + timing.hold + timing.close, 0], [last + timing.hold + timing.close + 0.08, -0.04], [last + timing.hold + timing.close + 0.16, 0],
        ];
        const dur = points[points.length - 1][0] - start;
        const keyTimes = points.map(([t]) => n((t - start) / dur)).join(';');
        const values = points.map(([, f]) => (isSliding ? `${n(f * slide * sign)} 0` : n(f * timing.angle * sign))).join(';');
        return `<animateTransform attributeName="transform" type="${isSliding ? 'translate' : 'rotate'}" values="${values}" keyTimes="${keyTimes}" dur="${n(dur)}s" begin="${n(start)}s" fill="remove"/>`;
    }).join('');
}
// One leaf, drawn lying along +x from its hinge.
function leaf(style, length) {
    const edge = `stroke="${OUTLINE}" stroke-width="0.5"`;
    switch (style) {
        case 'wood':
            return r(0, -1.8, length, 3.6, '#6b4423', edge) + r(1, -1, length - 2, 2, '#8a5a32') + r(1.6, -0.3, length - 3.2, 0.6, '#5a3418') + circle(length - 1.4, 0, 0.7, '#d4a017');
        case 'steel':
            return r(0, -1.8, length, 3.6, '#5d6d80', edge) + r(0.8, -1.1, length - 1.6, 2.2, '#7a8ca0') + r(length / 2 - 1.2, -0.8, 2.4, 1.6, '#bfe3f0', 'opacity="0.85"') + r(length - 1.6, -0.6, 0.8, 1.2, '#c8ced6');
        case 'hazard':
            return r(0, -1.8, length, 3.6, '#4a505c', edge) +
                [0, 1, 2, 3].map(i => r(0.6 + i * 1.9, -1.1, 1, 2.2, '#ffcf3a')).join('') + r(length - 1.6, -0.6, 0.8, 1.2, '#c8ced6');
        case 'council':
            return r(0, -1.8, length, 3.6, '#5a0d16', edge) + r(0.8, -1.1, length - 1.6, 2.2, 'none', 'stroke="#d4a017" stroke-width="0.4"') + circle(length - 1.4, 0, 0.7, '#e0b84a');
        case 'front':
            return r(0, -1.8, length, 3.6, '#1d1a22', edge) + r(0.8, -1, length - 1.6, 2, '#8e1020') + r(0.8, -1.2, length - 1.6, 0.4, '#d4a017') + circle(length - 1.4, 0, 0.8, '#e0b84a');
        case 'lair':
            return r(0, -1.8, length, 3.6, '#141218', edge) + r(0, -0.3, length, 0.6, '#d4a017') + circle(length - 2, 0, 0.9, '#ff2a2a', `stroke="#d4a017" stroke-width="0.3"`);
        case 'grand':
            return (r(0, -2.6, length, 5.2, '#3a0810', `stroke="${OUTLINE}" stroke-width="0.7"`) + r(0.8, -1.9, length - 1.6, 3.8, '#6e1020') +
                r(0.8, -1.9, length - 1.6, 3.8, 'none', 'stroke="#d4a017" stroke-width="0.5"') +
                [3, 6, 9, 12, 15].filter(x => x < length - 2).map(x => circle(x, -1.2, 0.45, '#e0b84a') + circle(x, 1.2, 0.45, '#e0b84a')).join('') +
                `<path d="M${length} -2 A2.4 2.4 0 0 0 ${length} 2 Z" fill="#e0b84a" stroke="${OUTLINE}" stroke-width="0.3"/>` +
                circle(length - 3.4, 0, 1.1, 'none', 'stroke="#c9a227" stroke-width="0.6"'));
        case 'glass':
            return r(0, -1.4, length, 2.8, '#bfe3f0', `opacity="0.75" ${edge}`) + r(0.6, -0.9, length - 1.2, 0.5, '#ffffff', 'opacity="0.8"') + r(length - 0.8, -1.4, 0.8, 2.8, '#5d5c66');
    }
}
// The flare and the dust that come with the grand door opening and slamming shut.
function grandDrama(door, times, timing) {
    return times.map(([first, last]) => {
        const start = first - timing.lead;
        const shut = last + timing.hold + timing.close;
        return (`<ellipse cx="${door.x - 14}" cy="${door.y}" rx="22" ry="20" fill="#ff3a2a" opacity="0">` +
            `<animate attributeName="opacity" values="0;0.45;0.25;0" keyTimes="0;0.2;0.6;1" dur="${n(timing.open + 1.2)}s" begin="${n(start)}s"/></ellipse>` +
            [-12, -4, 4, 12].map((dy, i) => `<circle cx="${door.x - 4}" cy="${door.y + dy}" r="1.4" fill="#cfc6b8" opacity="0">` +
                `<animate attributeName="opacity" values="0;0.65;0" dur="1.1s" begin="${n(shut + i * 0.04)}s"/>` +
                `<animate attributeName="r" values="1.2;4.6" dur="1.1s" begin="${n(shut + i * 0.04)}s"/>` +
                `<animate attributeName="cx" values="${door.x - 4};${door.x - 13 - i}" dur="1.1s" begin="${n(shut + i * 0.04)}s"/></circle>`).join(''));
    }).join('');
}
function drawDoor(door, list, now) {
    const timing = door.style === 'grand' ? GRAND : SNAPPY;
    const times = openings(crossings(list, door, now), timing);
    const half = door.span / 2;
    const isSliding = door.style === 'glass';
    const length = isSliding ? half + 1 : half;
    // Leaf one hangs from the low end of the opening, leaf two from the high end; each points across the gap.
    const base = door.isVertical ? 90 : 0;
    const hinges = door.isVertical
        ? [[{ x: door.x, y: door.y - half }, base], [{ x: door.x, y: door.y + half }, base + 180]]
        : [[{ x: door.x - half, y: door.y }, base], [{ x: door.x + half, y: door.y }, base + 180]];
    const leaves = hinges.map(([hinge, angle]) => {
        // A leaf pointing across the gap turns clockwise (positive) to point the way the door swings when the swing
        // lies clockwise of it.
        const pointing = (angle * Math.PI) / 180;
        const cross = Math.cos(pointing) * (door.isVertical ? 0 : door.swing) - Math.sin(pointing) * (door.isVertical ? door.swing : 0);
        const sign = isSliding ? -1 : Math.sign(cross) || 1;
        return `<g transform="translate(${n(hinge.x)} ${n(hinge.y)}) rotate(${angle})"><g>${swings(times, timing, sign, isSliding, half - 1)}${leaf(door.style, length)}</g></g>`;
    }).join('');
    return (door.style === 'grand' ? grandDrama(door, times, timing) : '') + leaves;
}
export function doors(list, now) {
    return DOORS.map(door => drawDoor(door, list, now)).join('');
}
// Machines
const puff = (x, y, now, offset, colour = '#b9bdc6', rise = 12, dur = 2.6) => `<circle cx="${n(x)}" cy="${n(y)}" r="1" fill="${colour}" opacity="0">` +
    loop('cy', `${n(y)};${n(y - rise)}`, dur, now, offset) + loop('cx', `${n(x)};${n(x + 2)};${n(x - 1.5)}`, dur, now, offset) +
    loop('r', '0.8;3.6', dur, now, offset) + loop('opacity', '0;0.6;0', dur, now, offset) + '</circle>';
const spark = (x, y, now, offset, dur = 1.7) => `<g opacity="0" transform="translate(${n(x)} ${n(y)})">${loop('opacity', '0;0;0;1;0.3;0', dur, now, offset)}` +
    `<path d="M-2.2 0 H2.2 M0 -2.2 V2.2 M-1.5 -1.5 L1.5 1.5 M-1.5 1.5 L1.5 -1.5" stroke="#ffe680" stroke-width="0.5"/>${circle(0, 0, 0.7, '#ffffff')}</g>`;
const flash = (x, y, w, h, colour, now, offset, dur = 0.7, values = '0.1;0.75;0.25;0.9;0.1') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${colour}" opacity="0.3">${loop('opacity', values, dur, now, offset)}</rect>`;
const ping = (x, y, colour, now, offset, size = 9) => `<circle cx="${n(x)}" cy="${n(y)}" r="1" fill="none" stroke="${colour}" stroke-width="0.6" opacity="0">` +
    loop('r', `1;${size}`, 1.6, now, offset) + loop('opacity', '0.8;0', 1.6, now, offset) + '</circle>';
const buzz = (content, now) => `<g>${content}<animateTransform attributeName="transform" type="translate" values="0 0;0.35 0;-0.35 0.15;0.2 -0.15;0 0" dur="0.14s" begin="${clock(now, 0.14)}s" repeatCount="indefinite"/></g>`;
// A page or a mote drifting up and fading as it goes.
const drift = (x, y, shape, now, offset, rise = 14, dur = 3) => `<g opacity="0"><animateTransform attributeName="transform" type="translate" values="${n(x)} ${n(y)};${n(x + 3)} ${n(y - rise / 2)};${n(x - 2)} ${n(y - rise)}" dur="${dur}s" begin="${clock(now, dur, offset)}s" repeatCount="indefinite"/>` +
    loop('opacity', '0;0.95;0', dur, now, offset) + shape + '</g>';
const PAGE = `<rect x="-1.2" y="-0.8" width="2.4" height="1.6" fill="#fbf3dc" stroke="${OUTLINE}" stroke-width="0.2"><animateTransform attributeName="transform" type="rotate" values="-20;25;-20" dur="1.2s" repeatCount="indefinite"/></rect>`;
const MOTE = (colour) => circle(0, 0, 0.6, colour);
const nearest = (value, options) => options.reduce((best, o) => (Math.abs(o - value) < Math.abs(best - value) ? o : best));
function serverRack(spot, now) {
    const x = nearest(spot.x, [347, 365, 383, 401, 419]);
    const leds = [0, 1, 2, 3, 4, 5].map(k => [0, 1].map(c => flash(x - 4 + c * 5, 11.6 + k * 3.8, 1.2, 1, ['#3dff7a', '#ffb13d', '#5fd3ff'][(k + c) % 3], now, k * 0.07 + c * 0.13, 0.18 + ((k + c) % 3) * 0.05, '0;1;0.2;1;0')).join('')).join('');
    return (buzz(flash(x - 7, 7, 14, 27, '#5fd3ff', now, 0, 1.1, '0.04;0.18;0.06;0.22;0.04') + leds, now) +
        `<path d="M${x - 1} 3 L${x + 1.4} 5.4 L${x - 0.4} 5.6 L${x + 1.6} 8" stroke="#bfe9ff" stroke-width="0.6" fill="none" opacity="0">${loop('opacity', '0;0;0;1;0;1;0', 2.3, now, x)}</path>` +
        puff(x - 3, 8, now, 0) + puff(x + 3, 8, now, 1.3) + puff(x, 8, now, 0.6, '#9aa0aa') +
        spark(x + 5, 12, now, 0.4) + spark(x - 5, 27, now, 1.1, 2.1));
}
function deskScreen(spot, now) {
    const x = nearest(spot.x, [139, 173, 207]);
    const d = nearest(spot.y + 10, [176, 222, 262]);
    return (flash(x - 6.7, d + 1.6, 13.4, 3.2, '#bfe9ff', now, x * 0.01, 0.9, '0.1;0.45;0.2;0.55;0.1') +
        [0, 1, 2].map(k => `<rect x="${x - 6}" y="${d + 2 + k * 0.9}" width="1" height="0.4" fill="#ffffff">` +
            loop('width', `1;${7 + k * 2};${3 + k};${10 - k}`, 1.1 + k * 0.3, now, k * 0.4) + '</rect>').join('') +
        [0, 1, 2, 3].map(k => flash(x - 4 + k * 2.4, d - 1.2, 1, 0.8, '#ffffff', now, k * 0.11 + x * 0.003, 0.32, '0;1;0;0;0')).join('') +
        puff(x + 4, d + 1.4, now, 0.8, '#d8dce4', 7, 3.2));
}
function netOps(spot, now) {
    const x = nearest(spot.x, [250, 280, 310]);
    return (flash(x - 11.6, 16.3, 9.2, 4.6, '#d6fff0', now, 0, 0.6) + flash(x + 2.4, 16.3, 9.2, 4.6, '#d6f4ff', now, 0.3, 0.7) +
        flash(x - 13, 7.4, 26, 5.4, '#ffffff', now, 0.2, 1.4, '0;0.25;0;0.35;0') +
        [0, 1, 2].map(k => `<circle cx="${x - 4 + k * 4}" r="0.6" fill="${['#3dff7a', '#5fd3ff', '#ffcf3a'][k]}">` +
            loop('cy', '16;7', 0.8, now, k * 0.27) + loop('opacity', '1;0', 0.8, now, k * 0.27) + '</circle>').join('') +
        ping(x, 22, '#5fd3ff', now, 0) + ping(x, 22, '#3dff7a', now, 0.8));
}
// The library's shelves run along the top (either side of the door) and the bottom wall.
function library(spot, now) {
    const shelf = spot.y < 190 ? 151 : spot.y > 240 ? 259 : undefined;
    const from = { x: spot.x, y: spot.y - 8 };
    return ((shelf !== undefined ? flash(spot.x - 1.4, shelf, 2.4, 6.4, '#ffe9a8', now, 0, 1.6, '0.2;0.9;0.2') + circle(spot.x, shelf + 3, 5, 'url(#lampGlow)') : '') +
        drift(from.x, from.y, PAGE, now, 0) + drift(from.x - 3, from.y, PAGE, now, 1.5, 12, 3.4) +
        [0, 1, 2, 3].map(k => drift(from.x - 5 + k * 3.4, from.y + 4, MOTE('#ffe9a8'), now, k * 0.7, 10, 2.6)).join(''));
}
function council(spot, now) {
    const { x: cx, y: cy } = COUNCIL_CENTRE;
    const x = spot.x + (cx - spot.x) * 0.42;
    const y = spot.y + (cy - spot.y) * 0.42;
    return (circle(x, y, 6, 'url(#lampGlow)') +
        `<g transform="translate(${n(x)} ${n(y)})">` + r(-3, -2, 6, 4, '#fbf3dc', `stroke="${OUTLINE}" stroke-width="0.3"`) +
        [0, 1, 2].map(k => `<rect x="-2.2" y="${-1.1 + k * 1.1}" width="0.4" height="0.35" fill="#5a3a1e">${loop('width', `0.4;${3.6 - k * 0.6};${3.6 - k * 0.6}`, 2.4, now, k * 0.8)}</rect>`).join('') +
        `<path d="M1.6 1.2 L3.8 -2.6" stroke="#f4f1ea" stroke-width="0.6"><animateTransform attributeName="transform" type="translate" values="0 0;-0.8 0.3;0.4 -0.2;0 0" dur="0.5s" begin="${clock(now, 0.5)}s" repeatCount="indefinite"/></path></g>` +
        drift(x, y - 2, MOTE('#e0b84a'), now, 0, 8, 2.2) + drift(x + 2, y - 2, MOTE('#e0b84a'), now, 1.1, 8, 2.2));
}
function reception(now) {
    return flash(41.7, 49.4, 4.6, 1.8, '#b8ffcc', now, 0, 0.4, '0.2;1;0.2') + ping(44, 50.3, '#3dff7a', now, 0, 6);
}
// The lair's machines, in building coordinates.
function doomConsole(now) {
    return (buzz([168, 172, 176].map((y, i) => flash(445, y, 7.6, 2.4, ['#3dff7a', '#ffcf3a', '#ff4040'][i], now, i * 0.1, 0.22, '0;1;0.3;1;0')).join('') +
        [142, 159, 178].map((y, i) => flash(437, y + 1.2, 4.6, 12, ['#ffcf3a', '#3dff7a', '#ff4a4a'][i], now, i * 0.17, 0.5, '0.1;0.8;0.2;0.9;0.1')).join(''), now) +
        spark(452, 150, now, 0.2) + spark(447, 186, now, 0.9, 1.4) + spark(453, 168, now, 0.5, 2) +
        puff(447, 146, now, 0, '#8a8f99', 16, 3) + puff(451, 146, now, 1.1, '#a3a8b2', 18, 3.4) + puff(449, 148, now, 2, '#6e737c', 14, 2.8));
}
// The command desk: the big screen and its neighbours flash and scan, and every button on the desk lights up.
function monitorWall(now) {
    return (flash(437.2, 64.2, 7.6, 37.6, '#bff3ff', now, 0, 0.9, '0.1;0.5;0.2;0.6;0.1') + flash(437.2, 51.2, 4.6, 8.6, '#d6fff0', now, 0.3, 0.6) + flash(437.2, 106.2, 4.6, 9.6, '#d6fff0', now, 0.5, 0.7) +
        [0, 1].map(k => `<rect x="437" width="8" height="0.6" fill="#ffffff" opacity="0.8">${loop('y', '64;102', 0.9 + k * 0.5, now, k * 0.3)}</rect>`).join('') +
        [[452, 62], [458, 72], [461, 84], [458, 96], [452, 106]].map(([x, y], i) => flash(x - 1.5, y - 1, 3, 2, ['#ff4a4a', '#3dff7a', '#5fd3ff', '#ffcf3a', '#ff4fd8'][i], now, i * 0.13, 0.3, '0;1;0')).join('') +
        ping(462, 84, '#5fd3ff', now, 0, 9));
}
function warTable(now) {
    return (circle(486, 206, 16, 'url(#holo)') +
        `<g transform="translate(486 206)">` +
        [0, 1, 2].map(k => `<ellipse cx="0" cy="0" rx="${7 + k * 2}" ry="${2.4 + k * 0.6}" fill="none" stroke="#d29bff" stroke-width="0.5" opacity="0.8">` +
            `<animateTransform attributeName="transform" type="rotate" from="${k * 60}" to="${k * 60 + (k % 2 ? -360 : 360)}" dur="${3 + k}s" begin="${clock(now, 3 + k)}s" repeatCount="indefinite"/></ellipse>`).join('') +
        `<rect x="-0.6" y="-16" width="1.2" height="16" fill="#d29bff" opacity="0.4">${loop('opacity', '0.15;0.6;0.15', 0.9, now)}</rect>` +
        [[-4, -2], [3, 1], [1, -3], [-2, 3]].map(([dx, dy], i) => `<circle cx="${dx}" cy="${dy}" r="0.6" fill="#ff4fd8">${loop('opacity', '0;1;0', 0.8, now, i * 0.2)}</circle>`).join('') +
        '</g>');
}
function archive(now) {
    return ([239, 249, 259, 269].map((y, i) => flash(445, y, 7.6, 8, '#d29bff', now, i * 0.3, 1.8, '0;0.5;0')).join('') +
        [0, 1, 2, 3].map(k => drift(454, 240 + k * 10, MOTE('#7dff9a'), now, k * 0.6, 12, 2.4)).join('') + drift(455, 258, PAGE, now, 0.4));
}
function bossDesk(now) {
    return (flash(477, 246, 9, 5, '#ff8080', now, 0, 0.6) + flash(490, 246, 9, 5, '#bfe9ff', now, 0.3, 0.8) +
        ping(504, 249.6, '#ff2a2a', now, 0, 6) + puff(481, 245, now, 0.5, '#d8dce4', 7, 3.2));
}
function podium(now) {
    const { x: cx, y: cy } = COUNCIL_CENTRE;
    return (`<circle cx="${cx}" cy="${cy}" r="14" fill="url(#lampGlow)" opacity="0.4">${loop('opacity', '0.2;0.8;0.2', 1.6, now)}</circle>` +
        `<g transform="translate(377 214)"><circle r="8.5" fill="none" stroke="#e0b84a" stroke-width="0.6" stroke-dasharray="1.4 1.2">` +
        `<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="6s" begin="${clock(now, 6)}s" repeatCount="indefinite"/></circle>` +
        `<circle r="10.5" fill="none" stroke="#ff3a2a" stroke-width="0.4" stroke-dasharray="0.8 2">` +
        `<animateTransform attributeName="transform" type="rotate" from="360" to="0" dur="9s" begin="${clock(now, 9)}s" repeatCount="indefinite"/></circle></g>` +
        `<path d="M377 214 L${cx + 12} ${cy}" stroke="#e0b84a" stroke-width="0.6" opacity="0.3">${loop('opacity', '0.1;0.5;0.1', 1.6, now)}</path>`);
}
// The game room: each activity plays only while someone is at it.
// The big TV lights up with a platform game (a hero hopping along, coins, the level scrolling past) and throws
// flickering colour on the floor; each player on the couch holds a controller with a blinking light.
function videoGame(spot, now) {
    const seat = nearest(spot.x, COUCH_SEATS);
    return (`<ellipse cx="156" cy="48" rx="22" ry="8" fill="#5fd3ff" opacity="0.12">${loop('fill', '#5fd3ff;#ff4fd8;#ffcf3a;#5fd3ff', 2.4, now)}</ellipse>` +
        `<svg x="140" y="34.3" width="32" height="2.8" viewBox="0 0 32 2.8">` + r(0, 0, 32, 2.8, '#4aa8e8') +
        `<g><animateTransform attributeName="transform" type="translate" values="0 0;-16 0" dur="2s" begin="${clock(now, 2)}s" repeatCount="indefinite"/>` +
        [0, 16].map(dx => r(dx, 2.1, 16, 0.7, '#3fbf5a') + r(dx + 5, 1.2, 3, 0.9, '#a8743e') + circle(dx + 11, 1, 0.35, '#ffcf3a')).join('') + '</g>' +
        `<rect x="7" width="1.2" height="1.2" fill="#d63a3a">${loop('y', '0.9;0;0.9;0.9', 0.8, now)}</rect>` +
        r(26, 0.3, 4, 0.5, '#ffffff', 'opacity="0.8"') + '</svg>' +
        `<g transform="translate(${seat} 62.5)">` + r(-2.4, -1.2, 4.8, 2.4, '#1d1d24', 'rx="1.1"') +
        `<circle cx="0" cy="-0.2" r="0.45" fill="#3dff7a">${loop('opacity', '1;0.3;1', 0.6, now, seat * 0.01)}</circle>` +
        `<animateTransform attributeName="transform" type="translate" values="${seat} 62.5;${seat + 0.3} 62.3;${seat - 0.3} 62.6;${seat} 62.5" dur="0.3s" begin="${clock(now, 0.3, seat * 0.01)}s" repeatCount="indefinite"/></g>`);
}
// A dart flies from the throw line into the board every couple of seconds, with a little flash where it lands.
function darts(now) {
    return [0, 1].map(k => {
        const offset = k * 1.15;
        const land = 13 + (k ? 1.4 : -1.2);
        return `<g opacity="0">${loop('opacity', '0;1;1;1;0', 2.3, now, offset)}` +
            `<g><animateTransform attributeName="transform" type="translate" values="${113 + k} 30;${113 + k * 1.5} ${land};${113 + k * 1.5} ${land}" keyTimes="0;0.2;1" dur="2.3s" begin="${clock(now, 2.3, offset)}s" repeatCount="indefinite"/>` +
            `<path d="M0 0 L0 2.6" stroke="#2a2a2a" stroke-width="0.5"/>` + r(-0.7, 2.2, 1.4, 1, k ? '#ffcf3a' : '#ff4fd8') + '</g></g>' +
            `<circle cx="${113 + k * 1.5}" cy="${land}" r="1.6" fill="#ffffff" opacity="0">${loop('opacity', '0;0;0.9;0;0', 2.3, now, offset - 0.4)}</circle>`;
    }).join('');
}
// The arcade machine comes alive: a bright game on the screen, its marquee flashing, and music notes floating up.
function arcadePlay(spot, now) {
    const x = nearest(spot.x, [199, 215]) - 6;
    const glow = x < 200 ? '#ff4fd8' : '#4fffd0';
    return (flash(x + 2.2, 10.6, 7.6, 3.8, glow, now, 0, 0.5, '0.6;1;0.7;1;0.6') + flash(x, 7, 12, 2.2, '#ffffff', now, 0.2, 0.9, '0;0.5;0') +
        `<rect x="${x + 3}" y="12" width="1.2" height="1.2" fill="#ffffff">${loop('x', `${x + 3};${x + 8};${x + 3}`, 1.4, now)}</rect>` +
        drift(x + 6, 7, `<text font-size="3" fill="${glow}" text-anchor="middle">♪</text>`, now, 0, 9, 1.8) +
        drift(x + 4, 7, `<text font-size="2.6" fill="#ffffff" text-anchor="middle">♫</text>`, now, 0.9, 9, 1.8));
}
// Puzzle pieces get picked up and pressed into place, with a twinkle each time one fits.
function puzzle(spot, now) {
    const { x: cx, y: cy } = PUZZLE_CENTRE;
    const offset = (spot.x + spot.y) * 0.03;
    const holes = [[163.9, 86.7], [161.2, 89.4], [163.9, 89.4]];
    return holes.map(([x, y], k) => `<rect x="${x}" y="${y}" width="2.5" height="2.5" rx="0.4" fill="${['#8ac4ee', '#3f8a48', '#ffcf3a'][k]}" opacity="0">${loop('opacity', '0;0;1;1;0', 3.6, now, offset + k * 1.2)}</rect>` +
        `<circle cx="${n(x + 1.2)}" cy="${n(y + 1.2)}" r="2.4" fill="#ffffff" opacity="0">${loop('opacity', '0;0;0.7;0;0', 3.6, now, offset + k * 1.2 - 0.15)}</circle>`).join('') +
        circle(cx, cy, 10, 'url(#lampGlow)', 'opacity="0.6"');
}
function playing(spot, now) {
    if (spot.y === 66)
        return videoGame(spot, now);
    if (spot.y === 30)
        return spot.x < 160 ? darts(now) : arcadePlay(spot, now);
    return puzzle(spot, now);
}
function machineAt(w, spot, now) {
    switch (w.station) {
        case 'games': return playing(spot, now);
        case 'servers': return serverRack(spot, now);
        case 'desk': return deskScreen(spot, now);
        case 'web': return netOps(spot, now);
        case 'library': return library(spot, now);
        case 'council': return council(spot, now);
        case 'reception': return reception(now);
        case 'boss-console': return doomConsole(now);
        case 'boss-monitors': return monitorWall(now);
        case 'boss-wartable': return warTable(now);
        case 'boss-archive': return archive(now);
        case 'boss-desk': return bossDesk(now);
        case 'boss-council': return podium(now);
        default: return '';
    }
}
// Each machine comes alive the moment its user gets there, and stays on while they work.
export function machines(list, now) {
    return list
        .filter(w => w.kind !== 'cat' && !w.isLeaving && (w.busy > 0 || w.inTurn || w.station === 'reception' || w.station === 'games'))
        .map(w => {
        const spot = w.path[w.path.length - 1];
        if (!spot)
            return '';
        const effect = machineAt(w, spot, now);
        if (!effect)
            return '';
        const arrive = motion(positionAt(w, now)).arrive;
        return arrive > 0 ? `<g display="none"><set attributeName="display" to="inline" begin="${n(arrive)}s"/>${effect}</g>` : `<g>${effect}</g>`;
    })
        .join('');
}

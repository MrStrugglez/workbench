// The floors of each room (the page names the rooms itself; see guide.ts). Each room gets its own floor: a
// damask carpet in the library (bottom left), arcade carpet in the game room, raised access floor in net ops and the server
// room, cream marble in the lobby (top left), herringbone oak at the desks, polished concrete with a red runner in the hall.
import { BUILDING_H, W, n, r } from './kit.js';
export const box = (x, y, w, h) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
export const dot = (cx, cy, radius) => `M${n(cx - radius)} ${n(cy)}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0z`;
export const fill = (colour, extra = '') => `fill="${colour}" ${extra}`;
export const stroke = (colour, width, extra = '') => `stroke="${colour}" stroke-width="${width}" fill="none" ${extra}`;
// Fills a rectangle with a solid base and the tilings over it, the tiles lined up on the picture's origin as a
// pattern's would be, and trimmed to the rectangle by a nested <svg>. Each tiling draws its first row of tiles and
// repeats it down the rectangle with <use>, which keeps the file small.
export function tiled(x, y, w, h, base, ...tilings) {
    const rows = tilings.map(({ w: tileW, h: tileH, layers }, i) => {
        const id = `tiles${x}_${y}_${i}`;
        const left = Math.floor(x / tileW) * tileW;
        const top = Math.floor(y / tileH) * tileH;
        const across = [];
        for (let tx = left; tx < x + w; tx += tileW)
            across.push(tx);
        let out = `<g id="${id}">` + layers.map(([paint, shape]) => `<path d="${across.map(tx => shape(tx, top)).join('')}" ${paint}/>`).join('') + '</g>';
        for (let dy = tileH; top + dy < y + h; dy += tileH)
            out += `<use href="#${id}" y="${dy}"/>`;
        return out;
    }).join('');
    return r(x, y, w, h, base) + `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${rows}</svg>`;
}
// Library: deep burgundy carpet with a small damask motif
const DAMASK = {
    w: 10, h: 10, layers: [
        [fill('#6e2833'), (x, y) => `M${x + 5} ${y + 2}l2 3l-2 3l-2 -3z`],
        [fill('#8a3a44'), (x, y) => box(x + 4.6, y + 4.6, 0.8, 0.8)],
        [fill('#4e1a23'), (x, y) => box(x, y, 1, 1)],
    ],
};
// Game room: dark arcade carpet with neon confetti
const ARCADE = {
    w: 16, h: 16, layers: [
        [stroke('#ff4fd8', 0.6, 'stroke-opacity="0.45"'), (x, y) => `M${x + 2} ${y + 3}l2 -1`],
        [fill('#4fffd0', 'fill-opacity="0.45"'), (x, y) => dot(x + 11, y + 4, 0.6)],
        [stroke('#ffd24f', 0.5, 'stroke-opacity="0.45"'), (x, y) => `M${n(x + 9.4)} ${n(y + 11.4)}l1 1l1 -1`],
        [fill('#7fa8ff', 'fill-opacity="0.45"'), (x, y) => box(x + 3, y + 12, 1, 1)],
        [stroke('#ff4fd8', 0.5, 'stroke-opacity="0.45"'), (x, y) => `M${x + 13} ${n(y + 13.4)}l0.8 -1.6`],
    ],
};
// Net ops and servers: raised access floor tiles with a bevel, with vent perforations in the server room
const RAISED = {
    w: 16, h: 16, layers: [
        [fill('#646d7a'), (x, y) => box(x + 0.6, y + 0.6, 14.8, 14.8)],
        [fill('#7a8492'), (x, y) => box(x + 0.6, y + 0.6, 14.8, 0.8)],
        [fill('#727c89'), (x, y) => box(x + 0.6, y + 0.6, 0.8, 14.8)],
        [fill('#454c56'), (x, y) => box(x, y + 15.2, 16, 0.8) + box(x + 15.2, y, 0.8, 16)],
    ],
};
const VENTS = {
    w: 32, h: 32, layers: [
        [fill('#3a4049'), (x, y) => [5, 8, 11].map(vy => [4, 7, 10].map(vx => box(x + vx, y + vy, 1.2, 1.2)).join('')).join('') +
                [21, 24, 27].map(vy => [20, 23, 26].map(vx => box(x + vx, y + vy, 1.2, 1.2)).join('')).join('')],
    ],
};
// Lobby: cream marble tiles with soft grey veining
const MARBLE = {
    w: 18, h: 18, layers: [
        [stroke('#c9bfab', 0.5), (x, y) => `M${x} ${y + 5}Q${x + 6} ${y + 3} ${x + 9} ${y + 8}T${x + 18} ${y + 11}`],
        [stroke('#d3c9b5', 0.4), (x, y) => `M${x + 4} ${y + 18}Q${x + 7} ${y + 13} ${x + 13} ${y + 14}`],
        [fill('#cfc5b1'), (x, y) => box(x, y + 17.4, 18, 0.6) + box(x + 17.4, y, 0.6, 18)],
        [fill('#f2ebdd'), (x, y) => box(x + 1, y + 1, 7, 0.6)],
    ],
};
// Desks: herringbone oak
const HERRINGBONE = {
    w: 16, h: 16, layers: [
        [fill('#9c6a42'), (x, y) => `M${x} ${y + 8}l8 -8l2 2l-8 8zM${x + 8} ${y + 16}l8 -8v4l-4 4z`],
        [fill('#a8774c'), (x, y) => `M${x + 8} ${y}l8 8l-2 2l-8 -8zM${x} ${y + 12}l4 4h-4z`],
        [stroke('#6e4628', 0.4), (x, y) => `M${x} ${y + 8}l8 -8M${x + 8} ${y + 16}l8 -8M${x + 8} ${y}l8 8M${x} ${y + 12}l4 4`],
    ],
};
// Council: dark slate flagstones
const SLATE = {
    w: 20, h: 20, layers: [
        [fill('#34303b'), (x, y) => box(x + 1, y + 1, 8.5, 8.5)],
        [fill('#312d38'), (x, y) => box(x + 10.5, y + 1, 8.5, 8.5)],
        [fill('#302c36'), (x, y) => box(x + 1, y + 10.5, 8.5, 8.5)],
        [fill('#36323d'), (x, y) => box(x + 10.5, y + 10.5, 8.5, 8.5)],
        [fill('#403b48'), (x, y) => box(x + 1, y + 1, 8.5, 0.6)],
        [fill('#433e4b'), (x, y) => box(x + 10.5, y + 10.5, 8.5, 0.6)],
    ],
};
// Hall: polished concrete slabs with a soft sheen
const CONCRETE = {
    w: 40, h: 20, layers: [
        [fill('#6f6d68'), (x, y) => box(x, y + 19.4, 40, 0.6) + box(x + 39.4, y, 0.6, 20)],
        [fill('#97958e'), (x, y) => [[6, 5], [22, 12], [31, 4], [13, 15]].map(([dx, dy]) => box(x + dx, y + dy, 1, 1)).join('')],
    ],
};
// Claude HQ: black marble
const BLACK_MARBLE = {
    w: 16, h: 16, layers: [
        [fill('#2d2836'), (x, y) => box(x, y + 15, 16, 1) + box(x + 15, y, 1, 16)],
        [stroke('#2a2531', 0.6), (x, y) => `M${x + 2} ${y + 3}l5 3l2 5`],
    ],
};
export const FLOOR_DEFS = `<linearGradient id="fl-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.08"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.08"/></linearGradient>`;
// A room's floor with a darker trim just inside its walls, like a skirting edge, and a faint sheen over it.
const floor = (x, y, w, h, base, tilings, trim) => tiled(x, y, w, h, base, ...tilings) + r(x + 1, y + 1, w - 2, h - 2, 'none', `stroke="${trim}" stroke-width="2" opacity="0.55"`) + r(x, y, w, h, 'url(#fl-sheen)');
// The hall's runner: a long red carpet with gold edges from the front door to the lair's doors.
const RUNNER = r(10, 128.5, 420, 7, '#7a1220') + r(10, 128.5, 420, 0.8, '#c9a227') + r(10, 134.7, 420, 0.8, '#c9a227') +
    r(10, 131.6, 420, 0.4, '#a8243a');
// The bare rock under the building only shows where the walls already cover it, so it's left plain.
export const FLOORS = r(0, 0, W, BUILDING_H, '#232127') +
    floor(6, 124, 430, 16, '#8a8882', [CONCRETE], '#5c5a55') + RUNNER +
    floor(6, 6, 85, 118, '#e4dccb', [MARBLE], '#b5aa93') +
    floor(96, 6, 131, 118, '#1a1d38', [ARCADE], '#0f1226') +
    floor(232, 6, 97, 113, '#5a626e', [RAISED], '#3a4049') +
    floor(334, 6, 97, 113, '#5a626e', [RAISED, VENTS], '#30353d') +
    floor(6, 140, 85, 143, '#5c1f2a', [DAMASK], '#3a1219') +
    floor(96, 140, 131, 143, '#8a5c38', [HERRINGBONE], '#5a3a22') +
    floor(232, 140, 199, 143, '#2c2932', [SLATE], '#1c1a21') +
    tiled(436, 6, 118, 276, '#1d1a23', BLACK_MARBLE);

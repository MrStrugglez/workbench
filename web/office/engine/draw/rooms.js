// The furniture of the public rooms, drawn in the building's own coordinates. Every room keeps its walking lanes
// and the spots people stand at clear: the furniture sits round them, facing where people work.
import { OUTLINE, blink, circle, inStep, n, r, thing } from './kit.js';
const round = (v) => Math.round(v * 100) / 100;
const line = (width = 0.5) => `stroke="${OUTLINE}" stroke-width="${width}"`;
// Shared pieces
export function pottedPlant(x, y, size = 5) {
    return (circle(x + 1.2, y + 1.4, size * 0.75, '#000', 'opacity="0.3"') +
        circle(x, y, size * 0.7, '#b0643a', line()) + circle(x, y, size * 0.55, '#3a2416') +
        [0, 72, 144, 216, 288].map((a, i) => `<ellipse cx="0" cy="${n(-size * 0.55)}" rx="${n(size * 0.28)}" ry="${n(size * 0.6)}" fill="${i % 2 ? '#2f7a36' : '#3f9a48'}" ${line(0.35)} transform="translate(${x} ${y}) rotate(${a + 15})"/>`).join('') +
        circle(x, y, size * 0.22, '#5fbf5a'));
}
function rug(x, y, w, h, base, border, inner) {
    return (r(x, y, w, h, base, `rx="1.5" ${line(0.4)}`) +
        r(x + 2, y + 2, w - 4, h - 4, 'none', `stroke="${border}" stroke-width="1"`) +
        r(x + 4, y + 4, w - 8, h - 8, inner, 'opacity="0.55"') +
        `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${n(w / 5)}" ry="${n(h / 5)}" fill="none" stroke="${border}" stroke-width="0.8"/>` +
        circle(x + w / 2, y + h / 2, Math.min(w, h) / 12, border));
}
// An office chair seen from above: five-star base, round seat, backrest on the side away from the desk.
function officeChair(x, y, seat) {
    return ([0, 72, 144, 216, 288].map(a => `<path d="M0 0 L0 5.5" stroke="#2a2c33" stroke-width="1.2" transform="translate(${x} ${y}) rotate(${a})"/>`).join('') +
        circle(x + 0.8, y + 0.9, 4.4, '#000', 'opacity="0.25"') + circle(x, y, 4.2, seat, line()) + circle(x - 1, y - 1, 1.6, '#ffffff', 'opacity="0.12"') +
        r(x - 4.5, y - 6.5, 9, 2.6, seat, `rx="1.2" ${line()}`));
}
function mug(x, y, colour) {
    return circle(x, y, 1.5, colour, line(0.4)) + circle(x, y, 0.9, '#3a2214') + r(x + 1.3, y - 0.5, 1, 1, colour, line(0.3));
}
// Library: tall bookcases with a rolling ladder, two reading desks with banker's lamps either side of a Persian
// rug, leather wingback armchairs in the corners with side tables, a globe and a fern.
function shelfOfBooks(x0, x1, base, seed) {
    const colours = ['#8e2a2a', '#2f4f7a', '#3e6b35', '#b8902e', '#5e3f7a', '#a85a22', '#e0d6bd', '#1f3a3a'];
    let out = '';
    let x = x0;
    let i = seed;
    while (x < x1 - 2) {
        const w = 1.7 + ((i * 7) % 3) * 0.45;
        const h = 5.2 + ((i * 5) % 4) * 0.7;
        out += r(round(x), round(base - h), round(w), round(h), colours[(i * 5) % colours.length], line(0.25)) + r(round(x), round(base - h + 1.1), round(w), 0.45, '#e8c76a', 'opacity="0.75"');
        x += w + 0.25;
        i++;
        if (i % 11 === 0)
            x += 2.4;
    }
    return out;
}
function bookcase(x, w, seed) {
    return (thing(x, 7, w, 26, '#4a2c16') + r(x, 7, w, 1.6, '#7a5230') +
        r(x + 1.2, 9, w - 2.4, 8.6, '#22140a') + r(x + 1.2, 19.5, w - 2.4, 8.6, '#22140a') +
        shelfOfBooks(x + 1.6, x + w - 1.2, 17.6, seed) + shelfOfBooks(x + 1.6, x + w - 1.2, 28.1, seed + 3) +
        r(x, 17.6, w, 1.9, '#6b4423') + r(x, 28.1, w, 1.9, '#6b4423') + r(x, 30, w, 3, '#5a3a1e'));
}
const LADDER = r(44, 8, 1.2, 28, '#c08a52', line(0.3)) + r(50.8, 8, 1.2, 28, '#c08a52', line(0.3)) +
    [11, 15, 19, 23, 27, 31].map(y => r(45.2, y, 5.6, 0.9, '#a8743e')).join('') + r(9, 8.2, 78, 0.6, '#c9a227');
function readingDesk(x, lampOnTop) {
    const lampY = lampOnTop ? 71 : 85;
    return (thing(x, 67, 11, 22, '#5a3418', 'rx="1"') + r(x + 1.2, 68.2, 8.6, 19.6, '#2f4a35', 'rx="0.6"') + r(x, 67, 11, 1, '#7a4a26') +
        r(x + 2, 76, 7, 5, '#f1e9d6', line(0.3)) + r(x + 5.3, 76, 0.4, 5, '#b9ab8c') +
        [77.4, 78.6, 79.8].map(y => r(x + 2.6, y, 2.2, 0.3, '#9c8e74') + r(x + 6.2, y, 2.2, 0.3, '#9c8e74')).join('') +
        circle(x + 5.5, lampY, 6, 'url(#lamp)') + circle(x + 5.5, lampY + 1.6, 1.4, '#c9a227', line(0.3)) +
        r(x + 2.8, lampY - 1.6, 5.4, 2.4, '#1f7a4a', `rx="1.2" ${line(0.35)}`) + r(x + 3.4, lampY - 1.2, 2, 0.6, '#9fe0b8', 'opacity="0.8"'));
}
function wingback(x, y, facing) {
    return (`<g transform="translate(${x} ${y}) scale(${facing} 1)">` +
        r(-5.5, -6, 14, 14, '#000', 'rx="3" opacity="0.28"') +
        r(-7, -7.5, 14, 14, '#6e2a18', `rx="3" ${line(0.6)}`) +
        r(-7, -7.5, 4.2, 14, '#5a2012', `rx="2" ${line(0.4)}`) +
        r(-3.5, -7.5, 10.5, 3.6, '#7e3420', `rx="1.6" ${line(0.4)}`) + r(-3.5, 2.9, 10.5, 3.6, '#7e3420', `rx="1.6" ${line(0.4)}`) +
        r(-2.8, -3.6, 8.6, 6.6, '#934028', `rx="1.6" ${line(0.35)}`) +
        [[-1, -2], [2.2, -2], [-1, 1.6], [2.2, 1.6]].map(([dx, dy]) => circle(dx, dy, 0.35, '#5a2012')).join('') +
        r(-6.2, -6.6, 1.2, 12.2, '#c9a227', 'opacity="0.55"') + '</g>');
}
function sideTable(x, y) {
    return (circle(x, y, 7, 'url(#lamp)') + circle(x + 0.8, y + 0.9, 3.2, '#000', 'opacity="0.28"') +
        circle(x, y, 3.2, '#5a3418', line()) + circle(x, y, 2.3, '#7a4a26') + circle(x, y, 1.3, '#f3dc9a', line(0.3)));
}
const GLOBE = circle(85, 63, 5.4, '#000', 'opacity="0.25"') + circle(84, 62, 5.2, 'none', `stroke="#c9a227" stroke-width="1"`) +
    circle(84, 62, 4.2, '#2f6aa8', line(0.4)) +
    `<path d="M81.6 60 q1.4 -1.6 2.6 -0.4 q0.6 1.4 -0.8 2.2 z M84.6 63 q1.6 -0.4 2 1.2 q-1 1.4 -2.2 0.4 z" fill="#5a9a48"/>` +
    `<ellipse cx="84" cy="62" rx="1.6" ry="4.2" fill="none" stroke="#9cc8ee" stroke-width="0.3"/>` + circle(82.8, 60.6, 1, '#ffffff', 'opacity="0.35"');
// The library fills the bottom-left room behind its glass front: bookcases either side of the door, a reading
// corner in the middle, and a full wall of books with the ladder along the bottom.
export const LIBRARY = `<g transform="translate(0 140)">${bookcase(9, 26, 0) + bookcase(61, 26, 9)}</g>` +
    `<g transform="translate(0 130)">` + rug(30, 62, 36, 32, '#7a1f2c', '#c9a227', '#1f3a5a') +
    readingDesk(17, true) + readingDesk(68, false) +
    wingback(16, 101, 1) + wingback(80, 101, -1) + sideTable(31, 95) + sideTable(65, 95) +
    GLOBE + pottedPlant(11, 56, 5) + '</g>' +
    `<g transform="translate(0 248)">${bookcase(9, 26, 4) + bookcase(35, 26, 2) + bookcase(61, 26, 7) + LADDER}</g>`;
// Game room: a ping-pong table, a foosball table, two arcade cabinets, a dartboard with a chalk scoreboard,
// a coffee bar with a drinks fridge, and beanbags on a rug, under a neon sign.
const NEON = `<text x="160" y="14.5" font-family="'Trebuchet MS', Verdana, sans-serif" font-weight="bold" font-size="7" letter-spacing="2.4" text-anchor="middle" fill="#ffd6f5" stroke="#ff4fd8" stroke-width="0.6" paint-order="stroke">` +
    `PLAY${blink(3.2, '1;1;0.55;1;1')}</text>` +
    `<ellipse cx="160" cy="12" rx="18" ry="5" fill="#ff4fd8" opacity="0.16"/>`;
const DARTS = circle(114, 14, 6.4, '#000', 'opacity="0.3"') + circle(113, 13, 6.2, '#1d1d1d', line(0.6)) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => `<path d="M0 0 L5.2 0 A5.2 5.2 0 0 1 ${n(5.2 * Math.cos(Math.PI / 5))} ${n(5.2 * Math.sin(Math.PI / 5))} Z" fill="${i % 2 ? '#f1e6c8' : '#1d1d1d'}" transform="translate(113 13) rotate(${i * 36})"/>`).join('') +
    circle(113, 13, 5.2, 'none', `stroke="#c0392b" stroke-width="0.9" stroke-dasharray="1.6 1.6"`) + circle(113, 13, 3, 'none', `stroke="#2e8b57" stroke-width="0.7" stroke-dasharray="1.2 1.2"`) +
    circle(113, 13, 1.1, '#c0392b') + r(114.4, 10.6, 2.2, 0.5, '#ffd24f') + r(110.6, 14.8, 2.2, 0.5, '#4fffd0') +
    thing(121, 8, 12, 10, '#24302a', 'rx="0.6"') + r(121, 8, 12, 1, '#7a5230') +
    `<path d="M123 11 h1 m0.8 0 h1 m0.8 0 h1 M123 14 h1 m0.8 0 h1 M129.5 11 l1.5 1 M129.5 14 h2" stroke="#e8e8e8" stroke-width="0.4"/>` +
    r(106, 34.5, 15, 0.8, '#ffd24f', 'opacity="0.85"');
// A big TV on a low stand, a games console and controllers, and a three-seat couch facing it. The screen stays
// dark until someone sits down to play (see systems.ts).
const TV_COUCH = thing(136, 31, 40, 7, '#2a2228', 'rx="1"') + r(136, 31, 40, 1.2, '#4a3a42') +
    r(139, 33.6, 34, 4.2, '#08080c', line(0.5)) + r(140, 34.3, 32, 2.8, '#10121c') + r(140.6, 34.6, 10, 0.5, '#ffffff', 'opacity="0.12"') +
    `<circle cx="171.4" cy="37" r="0.4" fill="#ff4040"/>` +
    thing(150, 39.4, 8, 3, '#1d1d24', 'rx="0.6"') + r(151, 40.2, 2, 0.5, '#5fd3ff') + thing(163, 39.6, 5, 2.6, '#e8ecf0', 'rx="0.6"') +
    thing(132, 59, 48, 15, '#3a3150', 'rx="2.6"') + r(132, 69, 48, 5, '#2e2742', `rx="2" ${line(0.4)}`) +
    r(132, 59, 4.4, 15, '#2e2742', `rx="2" ${line(0.4)}`) + r(175.6, 59, 4.4, 15, '#2e2742', `rx="2" ${line(0.4)}`) +
    [136.4, 149.8, 163.2].map(x => r(x, 60.4, 12.4, 8.6, '#4a4068', `rx="1.6" ${line(0.35)}`) + r(x + 1, 61.2, 10.4, 1, '#ffffff', 'opacity="0.1"')).join('') +
    r(138, 70, 5, 3, '#ffcf3a', 'rx="1" opacity="0.85"') + r(169, 70, 5, 3, '#4fffd0', 'rx="1" opacity="0.85"') +
    `<g transform="translate(143 65)">` + r(-2.6, -1.4, 5.2, 2.8, '#1d1d24', 'rx="1.2"') + circle(-1.3, 0, 0.5, '#5fd3ff') + circle(1.3, 0, 0.5, '#ff4fd8') + '</g>' +
    `<g transform="translate(169 65) rotate(20)">` + r(-2.6, -1.4, 5.2, 2.8, '#e8ecf0', 'rx="1.2"') + circle(-1.3, 0, 0.5, '#1d1d24') + circle(1.3, 0, 0.5, '#d63a3a') + '</g>';
// A round table with a half-done jigsaw on it and the box lid beside it.
const PUZZLE_TABLE = circle(162.2, 89.4, 8.4, '#000', 'opacity="0.28"') + circle(161, 88, 8.2, '#7a4a26', line(0.6)) + circle(161, 88, 7.2, '#8a5a32') +
    r(155.4, 83.6, 11.2, 8.8, '#2a3a5a', line(0.3)) +
    [[0, 0, '#5fa8e0'], [1, 0, '#5fa8e0'], [2, 0, '#8ac4ee'], [3, 0, '#5fa8e0'], [0, 1, '#3f8a48'], [1, 1, '#ffcf3a'], [0, 2, '#3f8a48'], [1, 2, '#3f8a48'], [3, 2, '#d6702a']]
        .map(([cx, cy, c]) => r(155.8 + cx * 2.7, 84 + cy * 2.7, 2.5, 2.5, c, 'rx="0.4"')).join('') +
    [[152.6, 90.4, '#d6702a', 20], [168.6, 85.4, '#5fa8e0', -15], [167.4, 92.2, '#ffcf3a', 40]]
        .map(([x, y, c, a]) => r(x, y, 2.3, 2.3, c, `rx="0.4" transform="rotate(${a} ${x} ${y})"`)).join('');
function arcade(x, body, glow) {
    return (thing(x, 7, 12, 15, body, 'rx="0.8"') + r(x, 7, 12, 2.2, glow, `opacity="0.9"`) +
        r(x + 1.4, 9.8, 9.2, 5.4, '#0a0a12', line(0.3)) +
        r(x + 2.2, 10.6, 7.6, 3.8, glow, 'opacity="0.25"') + r(x + 4, 11.8, 4, 1, '#ffffff', 'opacity="0.35"') +
        r(x + 0.6, 16, 10.8, 5.4, '#2a2a34', `rx="0.6" ${line(0.3)}`) +
        circle(x + 3.4, 18.6, 1.1, '#d63a3a', line(0.3)) + circle(x + 7, 17.8, 0.8, '#ffd24f') + circle(x + 9, 18.6, 0.8, '#4fffd0') + circle(x + 7.6, 20, 0.8, '#ff4fd8'));
}
const COFFEE_BAR = thing(97, 56, 11, 18, '#e8ecf0', 'rx="0.8"') + r(98.2, 57.4, 8.6, 15, '#9fd4ea', 'opacity="0.5"') +
    [59.5, 64, 68.5].map((y, row) => [99.4, 102, 104.6].map((x, i) => r(x, y, 1.6, 3, ['#d63a3a', '#ffd24f', '#3a9ad6', '#3fbf5a'][(row + i) % 4])).join('')).join('') +
    r(98.2, 57.4, 1.2, 15, '#ffffff', 'opacity="0.6"') +
    thing(97, 78, 11, 26, '#2b2f38', 'rx="0.8"') + r(97, 78, 11, 1.4, '#c9a227') +
    thing(98.5, 81, 8, 8, '#b8c2cc', 'rx="1"') + r(100, 82.6, 5, 2, '#1d1d24') + circle(102.5, 87, 0.9, '#3dff7a') +
    `<path d="M102.5 79 q-1 -2 0.3 -4" stroke="#ffffff" stroke-width="0.5" fill="none" opacity="0.6"><animate attributeName="opacity" values="0.6;0;0.6" dur="2.2s" repeatCount="indefinite"/></path>` +
    mug(100.5, 93, '#f4f1ea') + mug(104.6, 95, '#d63a3a') + mug(100.5, 99, '#3a6ad6');
function beanbag(x, y, colour, light) {
    return (`<ellipse cx="${x + 1}" cy="${y + 1.4}" rx="6.2" ry="5.4" fill="#000" opacity="0.3"/>` +
        `<ellipse cx="${x}" cy="${y}" rx="6.2" ry="5.4" fill="${colour}" ${line()}/>` +
        `<ellipse cx="${x}" cy="${y + 0.8}" rx="3.6" ry="2.8" fill="${light}" opacity="0.7"/>` + `<path d="M${x - 4} ${y - 3} q4 -1.6 8 0" stroke="${OUTLINE}" stroke-width="0.35" fill="none" opacity="0.6"/>`);
}
export const GAME_ROOM = NEON + DARTS + TV_COUCH + PUZZLE_TABLE + arcade(193, '#4a2a7a', '#ff4fd8') + arcade(209, '#1f4a6a', '#4fffd0') + COFFEE_BAR +
    rug(136, 99, 50, 14, '#2a2050', '#4fffd0', '#5a2a7a') + beanbag(147, 106, '#d6402a', '#f07050') + beanbag(175, 106, '#2a8ad6', '#60b4f0') +
    pottedPlant(101, 110, 5);
// Net ops: a video wall over a long operator console with two screens and a keyboard for each operator, a patch
// cabinet on the left wall with its cables, a hologram globe, a water cooler and a plant.
const VIDEO_WALL = r(237, 6.5, 86, 7.2, '#0b0d12', line(0.5)) +
    r(238.5, 7.4, 26, 5.4, '#0f2a22') + inStep([[242, 9], [247, 10.6], [251, 8.6], [256, 10], [260, 9.2]].map(([x, y]) => [1.4 + (x % 5) * 0.2, '1;0.3;1', circle(x, y, 0.6, '#3dff7a')])) +
    `<path d="M242 9 L247 10.6 L251 8.6 L256 10 L260 9.2" stroke="#3dff7a" stroke-width="0.25" fill="none" opacity="0.6"/>` +
    r(267, 7.4, 26, 5.4, '#0f1e30') + `<path d="M268 11.6 L272 10 L275 11 L279 8.4 L283 9.6 L287 8 L292 9" stroke="#5fd3ff" stroke-width="0.5" fill="none"/>` +
    r(295.5, 7.4, 26, 5.4, '#2a2410') + [0, 1, 2, 3, 4].map(i => r(297 + i * 5, 12.4 - (2 + ((i * 3) % 4)), 3, 2 + ((i * 3) % 4), i === 3 ? '#ff4040' : '#ffcf3a', 'opacity="0.85"')).join('');
function opsStation(x, colour) {
    return (thing(x - 12.5, 15.5, 11, 6.5, '#15171c', 'rx="0.6"') + r(x - 11.6, 16.3, 9.2, 4.6, colour, 'opacity="0.55"') +
        [17.3, 18.6, 19.9].map((y, i) => r(x - 10.8, y, 3 + ((i * 2) % 5), 0.4, '#ffffff', 'opacity="0.55"')).join('') +
        thing(x + 1.5, 15.5, 11, 6.5, '#15171c', 'rx="0.6"') + r(x + 2.4, 16.3, 9.2, 4.6, colour, 'opacity="0.4"') +
        `<path d="M${x + 3} 20 L${x + 5.5} 18 L${x + 8} 19.2 L${x + 11} 17" stroke="#ffffff" stroke-width="0.4" fill="none" opacity="0.7"/>` +
        r(x - 5, 23.6, 10, 2.2, '#1d1f25', `rx="0.4" ${line(0.3)}`) + r(x - 4.4, 24.2, 8.8, 0.4, '#4a505c') + r(x - 4.4, 25, 8.8, 0.4, '#4a505c') +
        `<ellipse cx="${x + 8}" cy="24.6" rx="0.9" ry="1.3" fill="#2a2c33" ${line(0.25)}/>`);
}
const OPS_CONSOLE = thing(236, 14.5, 88, 12.5, '#2b2f38', 'rx="2"') + r(236, 14.5, 88, 1.2, '#4a505c', 'rx="1"') + r(236, 25.6, 88, 1.4, '#c9a227', 'opacity="0.6"') +
    opsStation(250, '#3dff7a') + opsStation(280, '#5fd3ff') + opsStation(310, '#ffcf3a') + mug(268, 23.8, '#f4f1ea') + mug(297, 24.4, '#d63a3a');
const PATCH_CABINET = thing(233, 60, 11, 40, '#1d2027', 'rx="0.8"') + r(233, 60, 11, 1.4, '#4a505c') +
    [64, 70, 76, 82, 88, 94].map(y => r(234.5, y, 8, 3.6, '#0e1014')).join('') +
    inStep([64, 70, 76, 82, 88, 94].flatMap((y, row) => [0, 1, 2, 3].map((i) => [0.6 + ((row + i) % 5) * 0.3, '1;0.15;1', r(round(235.2 + i * 1.9), round(y + 0.8), 1, 1, ['#3dff7a', '#ffcf3a', '#5fd3ff', '#3dff7a'][(row + i) % 4])]))) +
    [['#3a6ad6', 66, 80], ['#ffcf3a', 72, 92], ['#d63a3a', 84, 96], ['#3fbf5a', 78, 88]].map(([c, y1, y2], i) => `<path d="M${243 - i * 0.6} ${y1} Q${248 + i * 1.5} ${(y1 + y2) / 2} ${243 - i * 0.6} ${y2}" stroke="${c}" stroke-width="0.6" fill="none"/>`).join('');
const HOLO_GLOBE = circle(312, 84, 13, 'url(#holo)') + circle(313, 85.4, 6.4, '#000', 'opacity="0.3"') + circle(312, 84, 6.2, '#2d3340', line(0.6)) + circle(312, 84, 4.4, '#1d2230') +
    circle(312, 84, 3.8, '#1f6aa8', 'opacity="0.85"') +
    `<path d="M310 82.4 q1.4 -1 2.4 0.2 q0 1.2 -1.2 1.6 z M312.6 85 q1.4 -0.2 1.6 1 q-0.8 1 -1.8 0.2 z" fill="#5ac85a" opacity="0.9"/>` +
    `<ellipse cx="312" cy="84" rx="6" ry="2" fill="none" stroke="#d29bff" stroke-width="0.5" opacity="0.8"/>` +
    `<circle r="0.8" fill="#ffffff"><animateMotion path="M318 84 A6 2 0 1 1 306 84 A6 2 0 1 1 318 84" dur="3s" repeatCount="indefinite"/></circle>`;
const WATER_COOLER = thing(316, 102, 8, 8, '#e8ecf0', 'rx="1"') + circle(320, 104.6, 3, '#7fc8ee', `opacity="0.85" ${line(0.4)}`) + circle(319, 103.6, 1, '#ffffff', 'opacity="0.6"') +
    r(317.4, 108, 1.4, 1, '#3a6ad6') + r(321.2, 108, 1.4, 1, '#d63a3a');
const HUDDLE_TABLE = [[251, 72], [265, 72], [251, 94], [265, 94]].map(([x, y]) => circle(x + 0.6, y + 0.8, 2.6, '#000', 'opacity="0.25"') + circle(x, y, 2.6, '#3a3f48', line(0.4)) + circle(x, y, 1.6, '#5d6470')).join('') +
    circle(259, 84, 8.6, '#000', 'opacity="0.28"') + circle(258, 83, 8.4, '#e9e4da', line(0.6)) + circle(258, 83, 7.4, 'none', 'stroke="#c9a227" stroke-width="0.4"') +
    r(254, 80, 8, 5, '#2a2c33', `rx="0.5" ${line(0.3)}`) + r(254.6, 80.5, 6.8, 3, '#5fd3ff', 'opacity="0.6"') + r(254, 85, 8, 1.6, '#4a505c') +
    r(259.6, 87, 3.4, 2.4, '#f4f1ea', line(0.25)) + mug(253.4, 87.6, '#3fbf5a');
const WHITEBOARD = r(322, 50, 5, 30, '#c8ced6', line(0.4)) + r(322.6, 51, 3.8, 28, '#f7f7f4') +
    `<path d="M323.2 54 v6 M325 56 v8 M323.4 66 v6 M325.2 70 v5" stroke="#3a6ad6" stroke-width="0.4"/>` + `<path d="M323.4 61 v4" stroke="#d63a3a" stroke-width="0.5"/>` +
    r(322, 79.6, 5, 1.2, '#9aa7b0') + r(323, 79.8, 1, 0.8, '#d63a3a') + r(324.6, 79.8, 1, 0.8, '#3a6ad6');
const PLOTTER = thing(292, 100, 16, 9, '#d9d9de', 'rx="1"') + r(293.4, 101, 13.2, 2.6, '#2a2c33') + r(294, 104.6, 12, 3.6, '#f4f1ea', line(0.25)) +
    `<path d="M295 106.2 l3 -1 l2 1.2 l3 -0.8" stroke="#3a6ad6" stroke-width="0.35" fill="none"/>` + `<circle cx="306" cy="102.3" r="0.5" fill="#3dff7a">${blink(2, '1;0.3;1')}</circle>`;
export const NET_OPS = VIDEO_WALL + OPS_CONSOLE + PATCH_CABINET + HUDDLE_TABLE + WHITEBOARD + HOLO_GLOBE + PLOTTER + WATER_COOLER + pottedPlant(240, 110, 5);
// Servers: five glass-door racks behind a yellow safety line, a cooling unit with turning fans on the left wall,
// battery cabinets and a fire extinguisher on the right, and a crash cart with a laptop.
const RACK_X = [340, 358, 376, 394, 412];
const RACK_SLOTS = [0, 1, 2, 3, 4, 5].map(k => round(10.6 + k * 3.8));
function rackBody(x) {
    return thing(x, 7, 14, 27, '#16191f', 'rx="0.6"') + r(x + 0.8, 7.6, 12.4, 1.8, '#3a4049') + r(x + 5, 8, 4, 0.9, '#c8ced6', 'opacity="0.7"') +
        RACK_SLOTS.map(y => r(x + 1.6, y, 10.8, 3, '#0b0d11', line(0.2)) + r(x + 2.2, round(y + 1.2), 5, 0.5, '#2c323c')).join('');
}
// Each server's status light and activity light, which the racks' lights all blink through together.
const rackLights = (x, i) => RACK_SLOTS.flatMap((y, k) => [
    [0.5 + ((i * 3 + k) % 5) * 0.27, '1;0.15;1', r(x + 9, round(y + 1), 1, 1, (i + k) % 3 ? '#3dff7a' : '#ffb13d')],
    [0.8 + ((i + k * 2) % 4) * 0.33, '0.2;1;0.2', r(round(x + 10.8), round(y + 1), 1, 1, '#5fd3ff')],
]);
const rackGlass = (x) => r(x + 0.8, 9.8, 12.4, 23.4, '#7fb8d1', 'opacity="0.1"') + r(x + 1.4, 10.4, 0.8, 22, '#ffffff', 'opacity="0.25"') + r(x + 12.6, 18, 0.6, 6, '#9aa7b0');
const RACKS = RACK_X.map(rackBody).join('') + inStep(RACK_X.flatMap(rackLights)) + RACK_X.map(rackGlass).join('');
function fan(x, y, dur) {
    return (circle(x, y, 5.6, '#3d4450', line(0.4)) + circle(x, y, 5, '#2a2f37') +
        `<g transform="translate(${x} ${y})"><path d="M0 0 L0 -4.4 L2 -1.8 Z M0 0 L4.4 0 L1.8 2 Z M0 0 L0 4.4 L-2 1.8 Z M0 0 L-4.4 0 L-1.8 -2 Z" fill="#b8c2cc">` +
        `<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="${dur}s" repeatCount="indefinite"/></path></g>` + circle(x, y, 1, '#5d6470'));
}
const COOLING = thing(336, 64, 16, 34, '#c8ced6', 'rx="1"') + r(336, 64, 16, 1.4, '#e8ecf0') + fan(344, 74, 0.8) + fan(344, 88, 0.9) +
    r(338, 94.4, 12, 2.4, '#0e1418', line(0.3)) + `<text x="344" y="96.4" font-family="Verdana, sans-serif" font-size="2.2" text-anchor="middle" fill="#3dff7a">18°C</text>` +
    [0, 1].map(i => `<path d="M353 ${72 + i * 14} q3 1.5 6 0" stroke="#bfe9ff" stroke-width="0.6" fill="none"><animate attributeName="opacity" values="0;0.8;0" dur="${2 + i * 0.6}s" repeatCount="indefinite"/></path>`).join('');
const BATTERIES = [62, 78].map((y, i) => thing(416, y, 12, 14, '#2a2f37', 'rx="0.8"') + r(416, y, 12, 1.4, '#4a505c') +
    [0, 1, 2, 3].map(k => r(418 + k * 2.2, y + 4, 1.6, 7, k < 3 - i ? '#3dff7a' : '#2c323c', 'opacity="0.85"')).join('') +
    `<circle cx="426" cy="${y + 2.6}" r="0.6" fill="#3dff7a">${blink(1.6 + i * 0.5, '1;0.3;1')}</circle>`).join('');
const EXTINGUISHER = `<ellipse cx="427.4" cy="110" rx="2.6" ry="1.2" fill="#000" opacity="0.3"/>` + r(424.6, 101, 4.4, 9, '#c0392b', `rx="1.8" ${line(0.4)}`) +
    r(425.4, 99.6, 2.8, 1.8, '#1d1d24', 'rx="0.4"') + `<path d="M428 100.4 q2 0.6 1.6 3" stroke="#1d1d24" stroke-width="0.6" fill="none"/>` + r(425.4, 104, 2.8, 2.2, '#f4f1ea', 'opacity="0.85"');
const CRASH_CART = thing(356, 80, 15, 12, '#4a505c', 'rx="0.8"') + r(357, 81, 13, 10, '#5d6470') +
    r(358.4, 82, 10, 4, '#1d1f25', line(0.3)) + r(359, 82.5, 8.8, 3, '#5fd3ff', 'opacity="0.55"') + r(358.4, 86.6, 10, 3.6, '#2a2c33', line(0.3)) +
    [356.6, 370.4].map(x => [79.6, 92.4].map(y => circle(x, y, 0.9, '#1d1d24')).join('')).join('');
export const SERVERS = r(336, 37, 94, 1.6, '#ffcf3a', 'opacity="0.85"') + `<path d="M336 37.8 H430" stroke="#1d1d24" stroke-width="1.6" stroke-dasharray="1.6 1.6" opacity="0.65"/>` +
    RACKS + COOLING + BATTERIES + EXTINGUISHER + CRASH_CART;
// Lobby: a reception desk with a marble top, a brass bell, a sign-in tablet and flowers, the receptionist's chair
// (she's drawn live; see receptionist.ts), and a waiting area with a sofa, armchairs and a coffee table on a rug.
const RECEPTION = thing(12, 175, 58, 13, '#2a2228', 'rx="1.6"') + r(12, 175, 58, 4.4, '#efe9df', `rx="1.6" ${line(0.4)}`) +
    `<path d="M16 176.6 Q24 175.6 30 177.4 T46 176.8 T64 177.2" stroke="#cfc5b1" stroke-width="0.4" fill="none"/>` +
    r(12, 179.4, 58, 0.9, '#c9a227') + r(14, 181.4, 54, 5, '#3a2e34', 'rx="0.6"') +
    [24, 41, 58].map(x => r(x, 181.4, 0.6, 5, '#c9a227', 'opacity="0.6"')).join('') +
    circle(19, 177.2, 1.5, '#d4a017', line(0.3)) + circle(18.6, 176.7, 0.5, '#fff2b0') +
    r(33, 175.8, 6, 3, '#1d1d24', `rx="0.5" ${line(0.3)}`) + `<rect x="33.7" y="176.4" width="4.6" height="1.8" fill="#3dff7a" opacity="0.8">${blink(1.2, '1;0.4;1')}</rect>` +
    r(48, 176, 9, 2.6, '#1d1d24', line(0.3)) +
    circle(64.5, 177, 1.8, '#e8ecf0', line(0.3)) + [[63.4, 176], [65.6, 176.2], [64.4, 175.2], [65, 177.4]].map(([x, y], i) => circle(x, y, 0.8, ['#ff9fb2', '#ffe066', '#c98bff', '#ff9fb2'][i])).join('');
const RECEPTIONIST_CHAIR = officeChair(48, 39, '#3a3a44');
// A welcome mat in front of the desk, where new agents stand to clock in.
const WELCOME_MAT = r(34, 63, 28, 11, '#8e1020', `rx="1.5" ${line(0.4)}`) + r(35.5, 64.5, 25, 8, 'none', 'stroke="#d4a017" stroke-width="0.5"') +
    `<text x="48" y="70.4" font-size="3.6" font-weight="bold" letter-spacing="0.6" text-anchor="middle" fill="#e0b84a" font-family="Verdana, sans-serif">WELCOME</text>`;
const SOFA = thing(8, 210, 11, 42, '#2e4a6e', 'rx="2.4"') + r(8, 210, 4, 42, '#24405e', `rx="2" ${line(0.4)}`) +
    r(8, 210, 11, 3.4, '#24405e', `rx="1.6" ${line(0.4)}`) + r(8, 248.6, 11, 3.4, '#24405e', `rx="1.6" ${line(0.4)}`) +
    [214, 225.6, 237.2].map(y => r(12.6, y, 6, 11, '#3d5e88', `rx="1.4" ${line(0.35)}`)).join('') +
    r(13, 218, 3.6, 4, '#c9a227', 'rx="1" opacity="0.8"');
function loungeChair(x, y) {
    return (r(x - 4.5, y - 5.5, 11, 12, '#000', 'rx="2.4" opacity="0.28"') + r(x - 6, y - 7, 11, 12, '#b8874a', `rx="2.4" ${line(0.5)}`) +
        r(x + 1.4, y - 7, 3.6, 12, '#9a6e3a', `rx="1.6" ${line(0.35)}`) + r(x - 5, y - 4.4, 6.8, 6.8, '#efe6d2', `rx="1.4" ${line(0.3)}`));
}
const COFFEE_TABLE = thing(26, 221, 18, 20, '#3a2414', 'rx="1.4"') + r(27.4, 222.4, 15.2, 17.2, '#a8d4e4', 'rx="0.8" opacity="0.55"') + r(28, 223, 2, 15, '#ffffff', 'opacity="0.35"') +
    r(30, 225, 6, 8, '#d63a3a', `${line(0.3)} transform="rotate(-8 33 229)"`) + r(31.2, 226.4, 3.6, 0.6, '#f4f1ea', 'transform="rotate(-8 33 229)"') +
    r(36, 229, 5.6, 7.4, '#f4f1ea', line(0.3)) + r(37, 230.4, 3.6, 0.5, '#3a6ad6') + circle(38, 225, 2, '#c9a227', line(0.3)) + circle(38, 225, 1.2, '#7a4a26');
// The lobby fills the top-left room, open to the hall: the front desk faces the way in from the front door, with
// Vera behind it under the CLAUDE HQ sign, and the waiting area between the desk and the hall.
const LOGO_SIGN = r(24, 7, 48, 7.5, '#1d1a23', `rx="1" stroke="#c9a227" stroke-width="0.6"`) +
    `<text x="48" y="12.4" font-size="4.4" font-weight="bold" letter-spacing="1.4" text-anchor="middle" fill="#e0b84a" font-family="'Trebuchet MS', Verdana, sans-serif">CLAUDE HQ</text>`;
export const LOBBY = LOGO_SIGN + `<g transform="translate(8 -127)">${RECEPTION}</g>` + RECEPTIONIST_CHAIR + WELCOME_MAT +
    rug(22, 78, 50, 38, '#e8dcc0', '#c9a227', '#b8a47e') + `<g transform="translate(0 -134)">${SOFA}</g>` +
    `<g transform="translate(-2 -134)">${COFFEE_TABLE}</g>` + loungeChair(62, 88) + loungeChair(62, 108) +
    pottedPlant(12, 12, 5) + pottedPlant(84, 12, 5);
// Desks: three rows of bench desks with felt privacy screens, a monitor, keyboard and mouse at each seat, office
// chairs, a few personal touches, filing cabinets and a printer by the left-hand aisle.
function personalTouch(x, y, which) {
    switch (which % 5) {
        case 0: return mug(x, y, '#f4f1ea');
        case 1: return circle(x, y, 1.8, '#c86a3a', line(0.3)) + circle(x, y, 1.1, '#3f9a48') + circle(x - 0.4, y - 0.4, 0.4, '#5fbf5a');
        case 2: return r(x - 2, y - 1.4, 4, 2.8, '#f4f1ea', `${line(0.25)} transform="rotate(10 ${x} ${y})"`) + r(x - 1.4, y - 0.8, 2.8, 0.3, '#9c8e74');
        case 3: return `<path d="M${x - 2} ${y + 1} A2 2 0 0 1 ${x + 2} ${y + 1}" stroke="#1d1d24" stroke-width="0.8" fill="none"/>` + circle(x - 2, y + 1, 0.9, '#d63a3a') + circle(x + 2, y + 1, 0.9, '#d63a3a');
        default: return mug(x, y, '#3a6ad6');
    }
}
function workstation(x, y, index) {
    const glow = ['#5fd3ff', '#3dff7a', '#c98bff', '#ffcf3a'][index % 4];
    return (officeChair(x, y - 10, ['#2b2e36', '#3a2a4a', '#2a3a4a'][index % 3]) +
        r(x - 1.2, y + 5.2, 2.4, 1.8, '#2a2c33') +
        thing(x - 7.5, y + 1, 15, 4.8, '#15171c', 'rx="0.6"') + r(x - 6.7, y + 1.6, 13.4, 3.2, '#0d1b2a') +
        [0, 1, 2].map(k => r(x - 6 + (k % 2) * 1.6, y + 2 + k * 0.9, 4 + ((index + k) % 3) * 2.4, 0.4, glow, 'opacity="0.85"')).join('') +
        r(x - 5, y - 1.6, 10, 2.2, '#2a2c33', `rx="0.4" ${line(0.3)}`) + r(x - 4.4, y - 1.1, 8.8, 0.35, '#5d6470') + r(x - 4.4, y - 0.3, 8.8, 0.35, '#5d6470') +
        `<ellipse cx="${x + 7.6}" cy="${y - 0.4}" rx="0.9" ry="1.3" fill="#2a2c33" ${line(0.25)}/>` +
        personalTouch(x - 10.5, y + 1.8, index));
}
function benchRow(y, row) {
    return (thing(121, y - 3, 102, 12, '#c9a77a', 'rx="1"') + r(121, y - 3, 102, 1, '#e0c49a') + r(121, y + 7, 102, 2, '#3f5e52', line(0.3)) +
        [156, 190].map(x => r(x - 0.5, y + 0.5, 1, 8.5, '#3f5e52')).join('') +
        [139, 173, 207].map((x, i) => workstation(x, y, row * 3 + i)).join(''));
}
const FILING = thing(111, 206, 8, 32, '#5d6470', 'rx="0.6"') + r(111, 206, 8, 1.2, '#7a8492') +
    [210, 218, 226, 234].map(y => r(112, y - 2.6, 6, 6.6, '#6c7581', line(0.25)) + r(113.6, y - 0.4, 2.8, 0.8, '#c8ced6')).join('');
const PRINTER = thing(108, 253, 11, 14, '#d9d9de', 'rx="1"') + r(109.4, 254.4, 8.2, 3.6, '#2a2c33') + r(110.2, 259.6, 6.6, 5, '#f4f1ea', line(0.25)) +
    r(111, 261, 4.4, 0.3, '#9c8e74') + r(111, 262.2, 3.4, 0.3, '#9c8e74') + `<circle cx="117" cy="265.4" r="0.6" fill="#3dff7a">${blink(1.8, '1;0.3;1')}</circle>`;
export const DESKS = benchRow(176, 0) + benchRow(222, 1) + benchRow(262, 2) + FILING + PRINTER + pottedPlant(114, 175, 4.5);

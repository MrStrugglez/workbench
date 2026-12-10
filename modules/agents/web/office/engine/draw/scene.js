// The building and its grounds: everything that never moves. It's drawn once into scene.svg, which the page
// shows as a fixed background under the live layer of people.
import { CAT_BEDS, COUNCIL_CENTRE, LAIR_SHIFT } from '../office/layout.js';
import { FLOOR_DEFS, FLOORS, box, fill, tiled } from './floors.js';
import { BUILDING_H, FIRE_DEFS, H, OUTLINE, OUTSIDE_LEFT, W, WINDOWS, blink, circle, firePillar, inStep, n, r, thing } from './kit.js';
import { LAIR } from './lair.js';
import { DESKS, GAME_ROOM, LIBRARY, LOBBY, NET_OPS, SERVERS, pottedPlant } from './rooms.js';
// Shared patterns and gradients
export const PATTERNS = '<defs>' +
    `<linearGradient id="wallShadowDown" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.28"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="wallShadowRight" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.22"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="glassPane" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d8f0f8"/><stop offset="1" stop-color="#7fb8d1"/></linearGradient>` +
    // The patio is too small for a pattern's repaint cost to matter, and its rounded corners need one.
    `<pattern id="flagstone" width="14" height="14" patternUnits="userSpaceOnUse">${r(0, 0, 14, 14, '#5e5a55')}${r(1, 1, 6, 5, '#77726b', 'rx="1"')}${r(8, 1, 5, 6, '#6e6963', 'rx="1"')}${r(1, 7, 5, 6, '#6e6963', 'rx="1"')}${r(7, 8, 6, 5, '#77726b', 'rx="1"')}</pattern>` +
    `<clipPath id="saflag"><rect x="0" y="0" width="18" height="12"/></clipPath>` +
    `<radialGradient id="candle"><stop offset="0" stop-color="#ffd27a" stop-opacity="0.35"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="fire"><stop offset="0" stop-color="#ffb347" stop-opacity="0.6"/><stop offset="1" stop-color="#ff6a00" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="water" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a7fb0"/><stop offset="1" stop-color="#103a5c"/></linearGradient>` +
    `<radialGradient id="lamp"><stop offset="0" stop-color="#ffe9a8" stop-opacity="0.55"/><stop offset="1" stop-color="#ffe9a8" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="holo"><stop offset="0" stop-color="#b84dff" stop-opacity="0.55"/><stop offset="1" stop-color="#b84dff" stop-opacity="0"/></radialGradient>` +
    `<circle id="lampGlow" r="9" fill="url(#lamp)"><animate attributeName="fill-opacity" values="0.8;1;0.8" dur="3s" repeatCount="indefinite"/></circle>` +
    FIRE_DEFS + FLOOR_DEFS +
    '</defs>';
// Walls
export const WALL = '#3b3a42';
// Each wall casts a soft shadow onto the floor below and to the right of it, which gives the rooms depth.
const wallShadowH = (x1, x2, y) => r(x1, y + 6, x2 - x1, 4, 'url(#wallShadowDown)');
const wallShadowV = (x, y1, y2) => r(x + 6, y1, 4, y2 - y1, 'url(#wallShadowRight)');
export const wallH = (x1, x2, y) => wallShadowH(x1, x2, y) + r(x1, y, x2 - x1, 6, WALL, `stroke="${OUTLINE}" stroke-width="0.6"`) + r(x1, y, x2 - x1, 1.5, '#5d5c66');
export const wallV = (x, y1, y2) => wallShadowV(x, y1, y2) + r(x, y1, 6, y2 - y1, WALL, `stroke="${OUTLINE}" stroke-width="0.6"`) + r(x, y1, 1.5, y2 - y1, '#5d5c66');
// A window set in an outer wall: a pale glass pane with a dark frame, a centre bar and a shine across it.
const paneH = (x1, x2, y) => r(x1, y + 0.8, x2 - x1, 4.4, 'url(#glassPane)', `stroke="${OUTLINE}" stroke-width="0.5"`) +
    r((x1 + x2) / 2 - 0.5, y + 0.8, 1, 4.4, '#3b3a42') + r(x1 + 2, y + 1.6, (x2 - x1) / 3, 0.7, '#ffffff', 'opacity="0.8"');
const paneV = (x, y1, y2) => r(x + 0.8, y1, 4.4, y2 - y1, 'url(#glassPane)', `stroke="${OUTLINE}" stroke-width="0.5"`) +
    r(x + 0.8, (y1 + y2) / 2 - 0.5, 4.4, 1, '#3b3a42') + r(x + 1.6, y1 + 2, 0.7, (y2 - y1) / 3, '#ffffff', 'opacity="0.8"');
export const WINDOW_PANES = WINDOWS.top.map(([a, b]) => paneH(a, b, 0)).join('') +
    WINDOWS.bottom.map(([a, b]) => paneH(a, b, 282)).join('') +
    WINDOWS.left.map(([a, b]) => paneV(0, a, b)).join('');
// The floor of a doorway, under the doors the live layer swings open and shut.
export const threshold = (x, y, w, h) => r(x, y, w, h, '#2a2630') + r(x + (w > h ? 0 : w / 2 - 0.3), y + (w > h ? h / 2 - 0.3 : 0), w > h ? w : 0.6, w > h ? 0.6 : h, '#c9a227', 'opacity="0.7"');
// Claude's grand door from the lair into the council: stone posts with gold caps either side of a deep red
// threshold, wall torches, a red carpet across the chamber floor to Claude's head chair, and a mat on the lair side.
function sconce(x, y) {
    return `<use href="#fireGlow" transform="translate(${x} ${y}) scale(${n(9 / 14)})"/>` + r(x - 1.5, y - 1, 3, 3, '#3d3944', `stroke="${OUTLINE}" stroke-width="0.4"`) +
        `<use href="#flame" transform="translate(${x} ${y - 0.62}) scale(0.53 0.62)"/>` + `<path d="M${x - 0.7} ${y} Q${x} ${y - 2.4} ${x + 0.7} ${y} Z" fill="#ffe680"/>`;
}
const post = (y) => r(426.5, y + 1.5, 13, 7, '#000', 'opacity="0.3"') + r(425, y, 13, 7, '#3d3944', `rx="1" stroke="${OUTLINE}" stroke-width="0.6"`) +
    r(426, y + 1, 11, 5, 'none', 'stroke="#d4a017" stroke-width="0.6"') + circle(431.5, y + 3.5, 1.4, '#e0b84a');
const GRAND_DOOR_FRAME = r(430, 196, 6, 36, '#2a0a10') + r(432.7, 196, 0.6, 36, '#c9a227', 'opacity="0.8"') + post(189) + post(232) + sconce(422, 184) + sconce(422, 244);
export const GRAND_CARPET = r(386, 207, 44, 14, '#7a1220', `stroke="${OUTLINE}" stroke-width="0.4"`) + r(386, 207.8, 44, 0.8, '#d4a017') + r(386, 219.4, 44, 0.8, '#d4a017') +
    r(436, 206, 22, 16, '#5a0d16', `rx="1.5" stroke="${OUTLINE}" stroke-width="0.4"`) + r(438, 208, 18, 12, 'none', 'stroke="#d4a017" stroke-width="0.5"');
// Claude's seat at the head of the council table, where the grand carpet ends: bigger than the others, crimson
// and gold, its high back to the grand door so whoever sits in it faces the table.
const HEAD_CHAIR = `<g transform="translate(377 214)">` +
    r(-4.5, -7.5, 15, 18, '#000', 'rx="1.5" fill-opacity="0.3"') +
    r(-6, -6.5, 12, 13, '#8e1020', `rx="1.5" stroke="${OUTLINE}" stroke-width="0.6"`) + r(-4.6, -4.4, 9.2, 8.8, '#a8243a', 'rx="1.2" stroke="#d4a017" stroke-width="0.4"') +
    r(-6, -9, 11, 3.2, '#6b1220', `rx="1.2" stroke="${OUTLINE}" stroke-width="0.5"`) + r(-6, 5.8, 11, 3.2, '#6b1220', `rx="1.2" stroke="${OUTLINE}" stroke-width="0.5"`) +
    r(-5.4, -8.2, 9.8, 0.7, '#d4a017') + r(-5.4, 7.5, 9.8, 0.7, '#d4a017') +
    r(5, -9, 4.4, 18, '#5a0d16', `rx="1.4" stroke="${OUTLINE}" stroke-width="0.6"`) + r(5.8, -8, 2.8, 16, 'none', 'rx="1" stroke="#d4a017" stroke-width="0.5"') +
    circle(7.2, -9, 1.2, '#e0b84a', `stroke="${OUTLINE}" stroke-width="0.3"`) + circle(7.2, 9, 1.2, '#e0b84a', `stroke="${OUTLINE}" stroke-width="0.3"`) +
    circle(7.2, 0, 1.1, '#5fd3ff', `stroke="#d4a017" stroke-width="0.4"`) + '</g>';
// Glass walls: a pale pane with a shine down it and metal posts along it.
export function glassV(x, y1, y2) {
    let posts = '';
    for (let y = y1; y <= y2 - 4; y += 46)
        posts += r(x - 0.5, y, 7, 4, '#5d5c66', `stroke="${OUTLINE}" stroke-width="0.5"`);
    return (r(x, y1, 6, y2 - y1, '#bfe3f0', `opacity="0.55" stroke="${OUTLINE}" stroke-width="0.6"`) +
        r(x + 1.5, y1, 1, y2 - y1, '#ffffff', 'opacity="0.7"') + r(x + 4, y1 + 10, 0.8, (y2 - y1) / 3, '#ffffff', 'opacity="0.5"') + posts);
}
export function glassH(x1, x2, y) {
    let posts = r(x1, y - 0.5, 4, 7, '#5d5c66', `stroke="${OUTLINE}" stroke-width="0.5"`) + r(x2 - 4, y - 0.5, 4, 7, '#5d5c66', `stroke="${OUTLINE}" stroke-width="0.5"`);
    for (let x = x1 + 40; x < x2 - 20; x += 40)
        posts += r(x, y - 0.5, 4, 7, '#5d5c66', `stroke="${OUTLINE}" stroke-width="0.5"`);
    return (r(x1, y, x2 - x1, 6, '#bfe3f0', `opacity="0.55" stroke="${OUTLINE}" stroke-width="0.6"`) +
        r(x1, y + 1.5, x2 - x1, 1, '#ffffff', 'opacity="0.7"') + r(x1 + 6, y + 4, (x2 - x1) / 3, 0.8, '#ffffff', 'opacity="0.5"') + posts);
}
export const WALLS = wallH(0, W, 0) + wallH(0, 436, 282) + glassH(436, 512, 282) + glassH(528, 554, 282) + wallH(554, W, 282) + wallV(0, 0, 124) + wallV(0, 140, BUILDING_H) + wallV(554, 0, BUILDING_H) +
    wallH(226, 272, 118) + wallH(288, 375, 118) + wallH(391, 436, 118) +
    wallV(90, 6, 124) + wallV(226, 6, 124) + wallV(328, 6, 118) +
    wallV(226, 140, 282) + glassH(232, 323, 140) + glassH(339, 430, 140) + wallH(226, 232, 140) +
    wallV(430, 0, 124) + wallV(430, 140, 196) + wallV(430, 232, BUILDING_H) + glassV(90, 140, 282) + glassH(6, 40, 140) + glassH(56, 90, 140) +
    threshold(40, 140, 16, 6) + threshold(272, 118, 16, 6) + threshold(375, 118, 16, 6) + threshold(323, 140, 16, 6) +
    threshold(0, 124, 6, 16) + threshold(430, 124, 6, 16) + threshold(512, 282, 16, 6) +
    r(7, 126, 9, 12, '#5a2e2e', 'rx="1"') + r(8, 127, 7, 10, 'none', 'stroke="#c9a227" stroke-width="0.4"') +
    GRAND_DOOR_FRAME +
    WINDOW_PANES;
// A round padded cat bed: a raised rim round a soft cushion, with a little shadow.
function catBed(x, y, rim, cushion) {
    return (`<ellipse cx="${x + 1.2}" cy="${y + 1.4}" rx="7.4" ry="5.2" fill="#000" opacity="0.28"/>` +
        `<ellipse cx="${x}" cy="${y}" rx="7.4" ry="5.2" fill="${rim}" stroke="${OUTLINE}" stroke-width="0.5"/>` +
        `<ellipse cx="${x}" cy="${y + 0.4}" rx="5.4" ry="3.6" fill="${cushion}"/>` +
        `<ellipse cx="${x - 1.4}" cy="${y - 0.6}" rx="2.4" ry="1.2" fill="#ffffff" opacity="0.18"/>`);
}
export const CAT_BED_ART = catBed(CAT_BEDS.library.x, CAT_BEDS.library.y, '#2f5e3a', '#4d8a57') +
    catBed(CAT_BEDS.servers.x, CAT_BEDS.servers.y, '#4a4f58', '#7d8794');
// The cat's corner by the glass wall: a sisal scratching post with a cushion on top, a food bowl of kibble and a
// water bowl with a little shimmer.
export const CAT_CORNER = `<g transform="translate(-8 -187)">` +
    thing(74, 209, 12, 6, '#7a5230', 'rx="1.5"') +
    r(77.5, 196, 5, 15, '#c9a877', `stroke="${OUTLINE}" stroke-width="0.5"`) +
    [198, 201, 204, 207, 210].map(y => r(77.5, y, 5, 0.6, '#a8865a')).join('') +
    `<ellipse cx="80" cy="196" rx="4.5" ry="2.4" fill="#8e1020" stroke="${OUTLINE}" stroke-width="0.5"/><ellipse cx="79" cy="195.4" rx="2.2" ry="0.9" fill="#a8243a"/>` + '</g>' +
    `<g transform="translate(-56 -214)">` +
    `<ellipse cx="72.6" cy="250.6" rx="3.4" ry="2" fill="#000" opacity="0.25"/><ellipse cx="72" cy="250" rx="3.2" ry="1.9" fill="#b3121f" stroke="${OUTLINE}" stroke-width="0.5"/>` +
    [[71, 249.6], [72.6, 249.4], [71.8, 250.4], [73, 250.3]].map(([x, y]) => circle(x, y, 0.55, '#8a5a2b')).join('') +
    `<ellipse cx="82.6" cy="250.6" rx="3.4" ry="2" fill="#000" opacity="0.25"/><ellipse cx="82" cy="250" rx="3.2" ry="1.9" fill="#3f6fa8" stroke="${OUTLINE}" stroke-width="0.5"/>` +
    `<ellipse cx="82" cy="249.8" rx="2.3" ry="1.2" fill="#7fd1ff"><animate attributeName="opacity" values="0.7;1;0.7" dur="2.4s" repeatCount="indefinite"/></ellipse>` + '</g>';
// The council chamber: a great round table under candlelight, seven high-backed chairs and Claude's head chair,
// banners on both side walls and a fire bowl on a stone pillar in each corner.
export const { x: CX, y: CY } = COUNCIL_CENTRE;
export function councilChair(angle) {
    const radians = (angle * Math.PI) / 180;
    const x = CX + Math.cos(radians) * 40;
    const y = CY + Math.sin(radians) * 40;
    return (`<g transform="translate(${n(x)} ${n(y)}) rotate(${angle + 90})">` +
        `<rect x="-6" y="1" width="12" height="5" rx="1" fill="#3a0a12" stroke="${OUTLINE}" stroke-width="0.6"/>` + r(-6, 1, 12, 1.2, '#d4a017') +
        `<rect x="-5" y="-5" width="10" height="7" rx="1.5" fill="#6b1220" stroke="${OUTLINE}" stroke-width="0.6"/></g>`);
}
export function banner(x, y) {
    return thing(x, y, 7, 30, '#8e1020') + r(x, y, 7, 2, '#d4a017') + `<path d="M${x} ${y + 30} L${x + 3.5} ${y + 26} L${x + 7} ${y + 30} Z" fill="#34303a"/>` + circle(x + 3.5, y + 12, 2.4, '#d4a017');
}
export const COUNCIL_ROOM = circle(CX, CY, 56, '#5a1f27', `stroke="#d4a017" stroke-width="1.2"`) + circle(CX, CY, 52, 'none', `stroke="#d4a017" stroke-width="0.5" stroke-dasharray="2 2"`) +
    circle(CX, CY, 60, 'url(#candle)') +
    [270, 225, 315, 180, 135, 45, 90].map(councilChair).join('') +
    circle(CX + 1.5, CY + 1.5, 30, '#000', 'opacity="0.3"') + circle(CX, CY, 30, '#3a2414', `stroke="#d4a017" stroke-width="1.2"`) + circle(CX, CY, 26, '#4a2f1a') +
    circle(CX, CY, 9, '#2a1a0e', `stroke="#d4a017" stroke-width="0.9"`) +
    `<path transform="translate(${CX} ${CY}) scale(1.3)" d="M0 -6 L1.6 -1.6 L6 -1.6 L2.4 1 L3.8 5.4 L0 2.8 L-3.8 5.4 L-2.4 1 L-6 -1.6 L-1.6 -1.6 Z" fill="#e0b84a">${blink(2.6, '1;0.6;1')}</path>` +
    [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="-2.5" y="-3" width="5" height="6" fill="#efe9d8" transform="translate(${n(CX + Math.cos((a * Math.PI) / 180) * 19)} ${n(CY + Math.sin((a * Math.PI) / 180) * 19)}) rotate(${a + 90})"/>`).join('') +
    banner(232, 199) + GRAND_CARPET + HEAD_CHAIR +
    firePillar(248, 166) + firePillar(414, 166) + firePillar(248, 262) + firePillar(414, 262);
// Outside: a forest along the back of the building, and Claude's private garden behind the lair.
export function tree(x, y, size, leaves, light) {
    return (`<ellipse cx="${x + 3}" cy="${y + size * 0.7}" rx="${size}" ry="${size * 0.45}" fill="#000" opacity="0.3"/>` +
        circle(x, y, size, leaves, `stroke="${OUTLINE}" stroke-width="0.6"`) +
        circle(x - size * 0.35, y - size * 0.3, size * 0.55, light) + circle(x + size * 0.3, y + size * 0.15, size * 0.45, leaves) +
        circle(x - size * 0.45, y - size * 0.45, size * 0.18, '#ffffff', 'opacity="0.12"'));
}
export function bush(x, y, flower) {
    return circle(x, y, 4.5, '#2f6b2c', `stroke="${OUTLINE}" stroke-width="0.5"`) + circle(x - 1.5, y - 1, 1.2, flower) + circle(x + 1.8, y + 0.5, 1.2, flower) + circle(x, y + 2, 1, flower);
}
export const FOREST_GREENS = [['#1f4d24', '#2e6b30'], ['#244f2a', '#3a7a3a'], ['#1a3f20', '#2a5c2c'], ['#2b5a2a', '#4a8a40']];
export function fern(x, y, size = 5, shade = '#3c8f44') {
    return `<g transform="translate(${x} ${y})">` +
        [0, 50, 100, 150, 200, 250, 300].map(a => `<ellipse cx="0" cy="${-size / 2}" rx="${size * 0.22}" ry="${size / 2}" fill="${shade}" transform="rotate(${a})"/>`).join('') +
        circle(0, 0, size * 0.18, '#2a5c2c') + '</g>';
}
export function palm(x, y, size) {
    return `<ellipse cx="${x + 3}" cy="${y + size * 0.6}" rx="${size}" ry="${size * 0.4}" fill="#000" opacity="0.3"/><g transform="translate(${x} ${y})">` +
        [0, 51, 103, 154, 206, 257, 309].map((a, i) => `<path d="M0 0 Q${size * 0.3} ${-size * 0.5} 0 ${-size} Q${-size * 0.3} ${-size * 0.5} 0 0 Z" fill="${i % 2 ? '#2e7d3a' : '#3c9a46'}" stroke="${OUTLINE}" stroke-width="0.4" transform="rotate(${a})"/>` +
            `<path d="M0 0 L0 ${-size * 0.9}" stroke="#1f5a28" stroke-width="0.4" transform="rotate(${a})"/>`).join('') +
        circle(0, 0, size * 0.16, '#6b4a2b') + '</g>';
}
export function monstera(x, y, size, angle) {
    return `<g transform="translate(${x} ${y}) rotate(${angle})">` +
        `<path d="M0 0 C${size * 0.6} ${-size * 0.2} ${size * 0.6} ${-size} 0 ${-size} C${-size * 0.6} ${-size} ${-size * 0.6} ${-size * 0.2} 0 0 Z" fill="#2a6e34" stroke="${OUTLINE}" stroke-width="0.5"/>` +
        `<path d="M0 0 L0 ${-size * 0.95} M0 ${-size * 0.35} L${size * 0.35} ${-size * 0.5} M0 ${-size * 0.6} L${-size * 0.35} ${-size * 0.75} M0 ${-size * 0.35} L${-size * 0.35} ${-size * 0.5}" stroke="#1d4a24" stroke-width="0.6"/>` +
        `</g>`;
}
export function lamp(x, y) {
    return `<use href="#lampGlow" x="${x}" y="${y}"/>` + circle(x, y, 2, '#2a2a2a', `stroke="${OUTLINE}" stroke-width="0.4"`) + circle(x, y, 1.1, '#ffe9a8');
}
// The South African flag on a pole, rippling in the wind from the pole outwards.
export function flag(x, y) {
    const ripple = `<animateTransform attributeName="transform" type="skewY" values="0;6;0;-5;0" dur="2.2s" repeatCount="indefinite"/>`;
    const sway = `<animateTransform attributeName="transform" type="scale" values="1 1;0.94 1;1 1;0.97 1;1 1" dur="1.7s" repeatCount="indefinite" additive="sum"/>`;
    return (`<ellipse cx="${x + 2}" cy="${y + 28}" rx="4" ry="1.5" fill="#000" opacity="0.3"/>` +
        r(x - 0.8, y - 1, 1.6, 30, '#c8ced6', `stroke="${OUTLINE}" stroke-width="0.4"`) + circle(x, y - 1.5, 1.4, '#d4a017') +
        `<g transform="translate(${x + 0.8} ${y})"><g clip-path="url(#saflag)">${ripple}${sway}` +
        r(0, 0, 18, 4, '#e03c31') + r(0, 8, 18, 4, '#001489') + r(0, 4, 18, 4, '#ffffff') +
        `<path d="M0 0 L7.5 6 L0 12 M7.5 6 L18 6" stroke="#ffffff" stroke-width="4" fill="none"/>` +
        `<path d="M0 0 L7.5 6 L0 12 M7.5 6 L18 6" stroke="#007749" stroke-width="2.4" fill="none"/>` +
        `<path d="M0 0.4 L6.4 6 L0 11.6 Z" fill="#ffb81c"/><path d="M0 1.6 L5 6 L0 10.4 Z" fill="#000000"/>` +
        `</g></g>`);
}
// Vera's smoking area, round the side by the front wall: a little flagstone patio with a bench, a sand-topped ash bin,
// a wall lamp, potted plants, a string of lights and a little smoking sign on a post at its top-left corner.
const SMOKING_AREA = r(-30, 184, 28, 34, 'url(#flagstone)', `rx="2" stroke="${OUTLINE}" stroke-width="0.5"`) + r(-30, 184, 28, 1, '#8a857e') +
    thing(-29, 190, 5, 22, '#7a5230', 'rx="1"') + [193, 197, 201, 205, 209].map(y => r(-29, y, 5, 0.5, '#5a3a1e')).join('') +
    circle(-6.5, 190.5, 3.2, '#000', 'opacity="0.3"') + circle(-7, 190, 3, '#3d4450', `stroke="${OUTLINE}" stroke-width="0.5"`) + circle(-7, 190, 2.1, '#d8c9a0') +
    [[-7.6, 189.6], [-6.4, 190.6]].map(([x, y]) => r(x, y, 0.9, 0.3, '#f4f1ea')).join('') +
    r(-2.2, 194, 2, 4, '#2a2a2a', `stroke="${OUTLINE}" stroke-width="0.3"`) + circle(-1.4, 196, 0.9, '#ffe9a8') +
    `<path d="M-29 186 Q-16 190 -3 186" stroke="#3a3530" stroke-width="0.35" fill="none"/>` +
    inStep([-26, -21, -16, -11, -6].map((x, i) => [1.3 + (i % 3) * 0.4, '1;0.4;1', `<circle cx="${x}" cy="${n(187.4 + Math.sin(i) * 0.8)}" r="0.8" fill="#ffd27a"/>`])) +
    r(-29.6, 181, 0.8, 6, '#5d5c66') + r(-30.8, 177.2, 6, 6, '#000', 'rx="1" opacity="0.28"') + r(-32, 176, 6, 6, '#1d1a23', 'rx="1" stroke="#c9a227" stroke-width="0.4"') +
    r(-31, 179.6, 3.4, 0.9, '#f4f1ea') + r(-27.6, 179.6, 0.7, 0.9, '#ff7a1a') + `<path d="M-30.4 179 q-0.6 -0.8 0.2 -1.6" stroke="#c8ced6" stroke-width="0.35" fill="none"/>` +
    pottedPlant(-27, 220, 4) + pottedPlant(-5, 220, 4);
const GRASS = {
    w: 10, h: 10, layers: [
        [fill('#3c6e36'), (x, y) => box(x + 2, y + 3, 1, 2)],
        [fill('#264a24'), (x, y) => box(x + 7, y + 6, 1, 2)],
        [fill('#447a3d'), (x, y) => box(x + 5, y + 1, 1, 1)],
    ],
};
const MOSS = {
    w: 12, h: 12, layers: [
        [fill('#2a5e30'), (x, y) => box(x + 2, y + 3, 2, 2)],
        [fill('#163a1d'), (x, y) => box(x + 8, y + 7, 2, 1)],
        [fill('#3a7a3c'), (x, y) => box(x + 6, y + 1, 1, 1) + box(x + 1, y + 9, 1, 1)],
    ],
};
const TEAK = {
    w: 40, h: 6, layers: [
        [fill('#6a4224'), (x, y) => box(x, y + 5, 40, 1) + box(x + 14, y, 1, 5)],
        [fill('#9c6a3e'), (x, y) => box(x + 4, y + 2, 7, 1)],
        [fill('#7d4f2c'), (x, y) => box(x + 22, y + 3, 10, 1)],
    ],
};
const FLAGSTONE = {
    w: 14, h: 14, layers: [
        [fill('#77726b'), (x, y) => stone(x + 1, y + 1, 6, 5) + stone(x + 7, y + 8, 6, 5)],
        [fill('#6e6963'), (x, y) => stone(x + 8, y + 1, 5, 6) + stone(x + 1, y + 7, 5, 6)],
    ],
};
// One flagstone: a box with corners rounded by 1.
function stone(x, y, w, h) {
    return `M${x + 1} ${y}h${w - 2}a1 1 0 0 1 1 1v${h - 2}a1 1 0 0 1 -1 1h${2 - w}a1 1 0 0 1 -1 -1v${2 - h}a1 1 0 0 1 1 -1z`;
}
export const FOREST = tiled(-OUTSIDE_LEFT, 0, OUTSIDE_LEFT, H, '#2f5a2c', GRASS) + tiled(0, BUILDING_H, 430, H - BUILDING_H, '#2f5a2c', GRASS) +
    // The lamp-lit path from off the edge of the picture to the front door
    tiled(-OUTSIDE_LEFT, 124, OUTSIDE_LEFT, 16, '#5e5a55', FLAGSTONE) + r(-OUTSIDE_LEFT, 124, OUTSIDE_LEFT, 1, '#4a4642') + r(-OUTSIDE_LEFT, 139, OUTSIDE_LEFT, 1, '#4a4642') +
    lamp(-40, 118) + lamp(-14, 118) + lamp(-40, 146) + lamp(-14, 146) +
    // Woods along the front
    tree(-34, 16, 11, '#1f4d24', '#2e6b30') + tree(-16, 44, 9, '#244f2a', '#3a7a3a') + tree(-40, 70, 9, '#1a3f20', '#2a5c2c') +
    flag(-26, 84) + SMOKING_AREA +
    tree(-36, 172, 10, '#244f2a', '#3a7a3a') + tree(-38, 234, 11, '#2b5a2a', '#4a8a40') + tree(-16, 266, 9, '#1a3f20', '#2a5c2c') +
    fern(-24, 58) + fern(-8, 160) + fern(-44, 204, 6) + fern(-26, 290) + bush(-8, 248, '#ff9fb2') + bush(-44, 120 - 18, '#ffe066') +
    // Woods along the back
    Array.from({ length: 25 }, (_, i) => {
        const [leaves, light] = FOREST_GREENS[i % FOREST_GREENS.length];
        return tree(-40 + i * 19.5, i % 2 ? 330 : 306, 9 + ((i * 7) % 5), leaves, light);
    }).join('') +
    [-20, 60, 140, 220, 300, 380].map((x, i) => fern(x + 8, 296 + (i % 2) * 40, 5 + (i % 2))).join('') +
    [40, 120, 200, 280, 360].map((x, i) => bush(x, 344, ['#ff9fb2', '#ffe066', '#c9a2ff', '#ff9fb2', '#ffe066'][i])).join('') +
    // A fallen log and a ring of mushrooms
    thing(168, 338, 22, 6, '#6b4a2b', 'rx="3"') + circle(168, 341, 2.6, '#8a6a3a') + [250, 255, 252].map((x, i) => circle(x, 342 + i * 2, 1.4, '#c0392b') + circle(x - 0.4, 341.6 + i * 2, 0.4, '#fff')).join('');
// Claude's rainforest lounge: a teak deck among palms and monstera, a waterfall into a koi pond,
// orchids, hanging vines, drifting mist and fairy lights, with a rattan sofa for tea.
export const GARDEN = tiled(436, BUILDING_H, 118, H - BUILDING_H, '#1f4a26', MOSS) +
    // A living wall of jungle between the lounge and the public forest
    r(430, BUILDING_H, 7, H - BUILDING_H, '#163a1d', `stroke="${OUTLINE}" stroke-width="0.6"`) +
    [296, 312, 328, 344].map((y, i) => monstera(434, y, 9, i % 2 ? 60 : 110)).join('') +
    // Teak deck with stepping stones up from the garden door
    tiled(476, 298, 64, 44, '#8a5a32', TEAK) + r(476, 298, 64, 44, 'none', `stroke="${OUTLINE}" stroke-width="0.6"`) + r(476, 298, 64, 1.2, '#b07a46') +
    [288, 293].map(y => r(515, y, 10, 4.5, '#77726b', `rx="1.5" stroke="${OUTLINE}" stroke-width="0.4"`)).join('') +
    // Waterfall over mossy rocks into the koi pond
    `<ellipse cx="456" cy="322" rx="17" ry="12" fill="#4a4a46" stroke="${OUTLINE}" stroke-width="0.6"/><ellipse cx="456" cy="322" rx="14.5" ry="9.5" fill="#1d5d8a"/>` +
    circle(445, 298, 6, '#5e5a55', `stroke="${OUTLINE}" stroke-width="0.5"`) + circle(452, 296, 5, '#6e6963', `stroke="${OUTLINE}" stroke-width="0.5"`) + circle(447, 295, 2, '#2a5e30') +
    r(447, 300, 6, 14, '#bfe9ff', 'opacity="0.55"') +
    [0, 1, 2].map(i => `<rect x="${448 + i * 2}" y="300" width="0.8" height="4" fill="#ffffff" fill-opacity="0.8"><animateTransform attributeName="transform" type="translate" values="0 0;0 12" dur="${0.6 + i * 0.15}s" repeatCount="indefinite"/></rect>`).join('') +
    `<ellipse cx="450" cy="314" rx="5" ry="1.6" fill="#ffffff" opacity="0.4">${blink(0.8, '0.2;0.6;0.2')}</ellipse>` +
    circle(462, 326, 2.4, '#3c8f44') + circle(447, 328, 2, '#3c8f44') + circle(462, 325.6, 0.8, '#ff9fb2') +
    `<ellipse rx="2" ry="0.9" fill="#ff8a1a"><animateMotion path="M446 322 Q456 314 466 322 Q456 330 446 322 Z" dur="7s" repeatCount="indefinite" rotate="auto"/></ellipse>` +
    `<ellipse rx="1.8" ry="0.8" fill="#f4f1ea"><animateMotion path="M464 320 Q456 329 448 322 Q456 315 464 320 Z" dur="9s" repeatCount="indefinite" rotate="auto"/></ellipse>` +
    // Rattan sofa with cream cushions, a little table with the teapot, and a lounger
    thing(492, 322, 24, 9, '#b8874a', 'rx="3"') + r(494, 323.5, 9.5, 5, '#efe6d2', 'rx="1.5"') + r(504.5, 323.5, 9.5, 5, '#efe6d2', 'rx="1.5"') + r(492, 329, 24, 2, '#8a6232', 'rx="1"') +
    circle(487.5, 317.5, 5.5, '#000', 'opacity="0.25"') + circle(486, 316, 5.5, '#2a1a0e', `stroke="#d4a017" stroke-width="0.5"`) +
    circle(485, 315.5, 2.2, '#1d1d24') + r(486.8, 315, 2.2, 0.8, '#1d1d24') + circle(489, 318.5, 1, '#f4f1ea') + circle(483, 318.5, 1, '#f4f1ea') +
    `<path d="M485 313 Q484 310 485.5 307" stroke="#ffffff" stroke-width="0.6" fill="none" opacity="0.6"><animate attributeName="opacity" values="0.6;0;0.6" dur="2s" repeatCount="indefinite"/></path>` +
    thing(522, 302, 11, 20, '#b8874a', 'rx="3"') + r(523.5, 304, 8, 16, '#efe6d2', 'rx="2"') +
    // The cat's cushion
    r(536, 330, 14, 8, '#8e1020', `rx="3" stroke="${OUTLINE}" stroke-width="0.5"`) +
    // Palms, monstera, ferns, orchids and the snapping plant
    palm(548, 296, 12) + palm(442, 346, 11) + palm(500, 350, 9) +
    monstera(474, 344, 10, 200) + monstera(552, 320, 9, 260) + monstera(482, 296, 8, 160) +
    fern(530, 346, 6, '#2e7d3a') + fern(468, 300, 5, '#3c9a46') +
    [[478, 337], [540, 308], [470, 314]].map(([x, y]) => circle(x, y, 1.3, '#ff9fd8') + circle(x + 1.5, y + 1, 1.1, '#ffffff') + circle(x - 1, y + 1.4, 1, '#c98bff')).join('') +
    circle(544, 340, 2.6, '#3c8f44', `stroke="${OUTLINE}" stroke-width="0.5"`) +
    `<g transform="translate(544 338)"><path d="M-3.5 0 Q0 -6 3.5 0 Z" fill="#b84a3e" stroke="${OUTLINE}" stroke-width="0.5"><animateTransform attributeName="transform" type="scale" values="1 1;1 0.4;1 1;1 1" dur="4s" repeatCount="indefinite"/></path></g>` +
    // Vines hanging from the glass wall, fairy lights strung across, and a slow drifting mist
    [442, 460, 488, 534, 548].map((x, i) => `<path d="M${x} 288 Q${x + 3} ${292 + i} ${x - 1} ${297 + (i % 3) * 3}" stroke="#2e7d3a" stroke-width="1" fill="none"/>` + circle(x - 1, 297 + (i % 3) * 3, 1.3, '#3c9a46')).join('') +
    `<path d="M438 292 Q470 300 500 293 Q528 287 552 295" stroke="#3a3530" stroke-width="0.4" fill="none"/>` +
    inStep([446, 458, 470, 482, 494, 506, 518, 530, 542].map((x, i) => [1.4 + (i % 3) * 0.4, '1;0.4;1', `<circle cx="${x}" cy="${n(294 + Math.sin(i) * 2.4)}" r="0.9" fill="#ffe9a8"/>`])) +
    `<ellipse cx="460" cy="330" rx="26" ry="6" fill="#ffffff" fill-opacity="0.07"><animateTransform attributeName="transform" type="translate" values="0 0;40 0;0 0" dur="18s" repeatCount="indefinite"/></ellipse>` +
    `<ellipse cx="530" cy="310" rx="20" ry="5" fill="#ffffff" fill-opacity="0.06"><animateTransform attributeName="transform" type="translate" values="0 0;-40 0;0 0" dur="22s" repeatCount="indefinite"/></ellipse>`;
const SCENE = PATTERNS + FLOORS + LIBRARY + GAME_ROOM + NET_OPS + SERVERS + LOBBY + CAT_CORNER + DESKS + COUNCIL_ROOM + CAT_BED_ART +
    `<g transform="translate(${LAIR_SHIFT} 0)">${LAIR}</g>` + FOREST + GARDEN + WALLS;
// The whole background as its own picture, the same size and shape as the live layer.
export function drawScene() {
    const fullWidth = W + OUTSIDE_LEFT;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-OUTSIDE_LEFT} 0 ${fullWidth} ${H}" width="${fullWidth}" height="${H}" font-family="Verdana, sans-serif">${SCENE}</svg>`;
}

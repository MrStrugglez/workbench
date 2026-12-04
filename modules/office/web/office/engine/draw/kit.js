// Sizes of the picture and the small helpers every drawing file uses.
export const W = 560;
export const BUILDING_H = 288;
export const H = 352;
export const OUTSIDE_LEFT = 52;
export const OUTLINE = '#141218';
export const n = (v) => (Math.round(v * 100) / 100).toString();
export const r = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
// Furniture gets a dark outline and a soft shadow to the lower right, like RimWorld's.
export const thing = (x, y, w, h, fill, extra = '') => r(x + 1.5, y + 1.5, w, h, '#000', 'fill-opacity="0.28"') + r(x, y, w, h, fill, `stroke="${OUTLINE}" stroke-width="0.6" ${extra}`);
export const circle = (cx, cy, radius, fill, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${fill}" ${extra}/>`;
export const escape = (text) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
export const blink = (dur, values = '1;0.15;1') => `<animate attributeName="opacity" values="${values}" dur="${dur}s" repeatCount="indefinite"/>`;
export function inStep(lights) {
    const groups = new Map();
    for (const [dur, values, svg] of lights) {
        const key = `${values}" dur="${n(dur)}s`;
        groups.set(key, (groups.get(key) ?? '') + svg);
    }
    return [...groups].map(([key, svg]) => `<g><animate attributeName="fill-opacity" values="${key}" repeatCount="indefinite"/>${svg}</g>`).join('');
}
// Windows in the building's outer walls, as [from, to] along the wall. The scene draws the glass; the lighting
// pours sunbeams in through them by day and spills lamplight out of them onto the grass at night.
export const WINDOWS = {
    top: [[18, 42], [56, 80], [112, 142], [178, 208], [246, 270], [290, 314], [344, 368], [396, 420]],
    left: [[38, 66], [80, 106], [158, 188], [218, 248]],
    bottom: [[20, 52], [110, 140], [178, 208], [256, 292], [372, 408]],
};
// One flickering flame and one pulsing glow, defined once for the scene's <defs>; every fire bowl and torch shows
// them through <use>, so they all flicker on two animations.
export const FIRE_DEFS = `<circle id="fireGlow" r="14" fill="url(#fire)"><animate attributeName="fill-opacity" values="0.8;1;0.7;0.8" dur="0.9s" repeatCount="indefinite"/></circle>` +
    `<path id="flame" d="M-3 1 Q0 -7 3 1 Z" fill="#ff8a1a"><animate attributeName="d" values="M-3 1 Q0 -7 3 1 Z;M-3 1 Q1 -9 3 1 Z;M-3 1 Q0 -7 3 1 Z" dur="0.5s" repeatCount="indefinite"/></path>`;
// A fire bowl on a stone pillar, its flame flickering and its glow pulsing.
export function firePillar(x, y) {
    return (`<use href="#fireGlow" x="${x}" y="${y}"/>` +
        circle(x + 1.5, y + 1.5, 6, '#000', 'fill-opacity="0.3"') + circle(x, y, 6, '#6e6a72', `stroke="${OUTLINE}" stroke-width="0.6"`) + circle(x, y, 4, '#2a2a2a') +
        `<use href="#flame" x="${x}" y="${y}"/>` + `<path d="M${x - 1.5} ${y + 1} Q${x} ${y - 3} ${x + 1.5} ${y + 1} Z" fill="#ffe680"/>`);
}

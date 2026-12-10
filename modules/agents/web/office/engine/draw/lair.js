// Claude HQ, drawn in the lair's own coordinates (the scene shifts it right by LAIR_SHIFT). The left wall is lined
// with screens; in front of them sit a curved command desk covered in buttons, a doom console with its lever, and
// the forbidden archive. The throne holds the top wall with a red runner up to it, the war table and Claude's
// desk sit below, the stolen diamond glitters in its case, and the shark tank runs down the right-hand wall, where
// sharks and an orca come past now and then.
import { OUTLINE, blink, circle, firePillar, inStep, n, r, thing } from './kit.js';
const line = (width = 0.5) => `stroke="${OUTLINE}" stroke-width="${width}"`;
export const WALL_SCREENS = [
    { y: 50, h: 11, colour: '#5fd3ff', depth: 7, station: 'boss-monitors' },
    { y: 63, h: 40, colour: '#5fd3ff', depth: 10, station: 'boss-monitors' },
    { y: 105, h: 12, colour: '#3dff7a', depth: 7, station: 'boss-monitors' },
    { y: 142, h: 15, colour: '#ffcf3a', depth: 7, station: 'boss-console' },
    { y: 159, h: 17, colour: '#3dff7a', depth: 7, station: 'boss-console' },
    { y: 178, h: 14, colour: '#ff4a4a', depth: 7, station: 'boss-console' },
    { y: 236, h: 13, colour: '#c98bff', depth: 7, station: 'boss-archive' },
    { y: 251, h: 15, colour: '#c98bff', depth: 7, station: 'boss-archive' },
    { y: 268, h: 11, colour: '#5fd3ff', depth: 7, station: 'boss-archive' },
];
export const WALL_X = 356;
// A wall screen switched off: a dark bezel, a near-black face with the faintest tint of its colour, a standby light
// and a sheen.
function wallScreen({ y, h, colour, depth }) {
    return (thing(WALL_X, y, depth, h, '#0b0a10', 'rx="0.8"') + r(WALL_X + 1.2, y + 1.2, depth - 2.4, h - 2.4, colour, 'opacity="0.08"') +
        r(WALL_X + 1.2, y + 1.2, 0.8, h - 2.4, '#ffffff', 'opacity="0.18"') + circle(WALL_X + depth - 1.4, y + h - 1.4, 0.4, '#ff4a4a', 'opacity="0.8"'));
}
// The command desk: a crescent of black glass round a high-backed chair, its top crowded with rows of lit buttons,
// sliders, two small inset screens, a keyboard and one big red button.
const bezier = (t, a, b, c) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
const COMMAND_DESK = `<path d="M368.5 55.5 Q405.5 85.5 368.5 115.5 L368.5 108.5 Q388.5 85.5 368.5 62.5 Z" fill="#000" opacity="0.3"/>` +
    `<path d="M367 54 Q404 84 367 114 L367 107 Q387 84 367 61 Z" fill="#1a1922" ${line(0.6)}/>` +
    `<path d="M367 54 Q404 84 367 114" stroke="#d4a017" stroke-width="0.6" fill="none"/>` +
    inStep([0.12, 0.2, 0.28, 0.36, 0.64, 0.72, 0.8, 0.88].flatMap((t, i) => {
        const x = bezier(t, 369, 397, 369);
        const y = bezier(t, 57, 84, 111);
        return [0, 1, 2].map((k) => [0.6 + ((i * 3 + k) % 5) * 0.35, '1;0.35;1',
            `<rect x="${n(x - 2.6 + k * 1.8)}" y="${n(y - 0.6)}" width="1.1" height="1.1" rx="0.3" fill="${['#ff4a4a', '#3dff7a', '#5fd3ff', '#ffcf3a'][(i + k) % 4]}"/>`]);
    })) +
    [0.44, 0.56].map(t => {
        const x = bezier(t, 369, 395, 369);
        const y = bezier(t, 57, 84, 111);
        return r(Math.round((x - 3.5) * 10) / 10, Math.round((y - 2) * 10) / 10, 5, 4, '#0d1b2a', line(0.3)) + r(Math.round((x - 3) * 10) / 10, Math.round((y - 1.4) * 10) / 10, 4, 2.8, '#5fd3ff', 'opacity="0.55"');
    }).join('') +
    r(381, 80.4, 2.6, 7.2, '#2a2c33', `rx="0.4" ${line(0.3)}`) + [81.4, 82.8, 84.2, 85.6].map(y => r(381.5, y, 1.6, 0.5, '#5d6470')).join('') +
    [[374, 68], [374, 100]].map(([x, y]) => r(x, y, 4, 0.6, '#5d6470') + `<rect x="${n(x + 0.4)}" y="${n(y - 0.6)}" width="1" height="1.8" fill="#c8ced6"><animateTransform attributeName="transform" type="translate" values="0 0;2.4 0;0 0" dur="${5 + y % 3}s" repeatCount="indefinite"/></rect>`).join('') +
    circle(377.5, 84, 1.6, '#3a0a10', line(0.4)) + `<circle cx="377.5" cy="84" r="1.1" fill="#ff2a2a">${blink(1.4, '1;0.6;1')}</circle>`;
// Claude's chair at the command desk, facing the screens: a round seat with the high back on the far side.
const COMMAND_CHAIR = circle(391.5, 85.5, 5.4, '#000', 'opacity="0.3"') + circle(390, 84, 5.2, '#2a1418', line(0.6)) + circle(390, 84, 3.6, '#4a1f26') +
    `<path d="M393.5 78 Q398.5 84 393.5 90" stroke="#2a1418" stroke-width="3" fill="none" stroke-linecap="round"/>` +
    `<path d="M393.5 78 Q398.5 84 393.5 90" stroke="#d4a017" stroke-width="0.5" fill="none"/>`;
// The doom console: a sloped panel of dials and switches in front of its screens, with the big lever.
const DOOM_CONSOLE = thing(364, 146, 9, 42, '#2d3340', 'rx="1"') + r(364, 146, 9, 1.2, '#4a505c') +
    [150, 156, 162].map((y, i) => circle(368.5, y + 1, 1.6, '#1d1f25', line(0.3)) + `<path d="M368.5 ${y + 1} l${[1, -1, 1.2][i]} -1" stroke="#ffcf3a" stroke-width="0.5"/>`).join('') +
    inStep([168, 172, 176].flatMap((y, i) => [0, 1, 2].map((k) => [0.7 + ((i + k) % 4) * 0.4, '1;0.4;1', r(Math.round((365.4 + k * 2.4) * 10) / 10, y, 1.4, 2.2, ['#3dff7a', '#ffcf3a', '#ff4a4a'][(i + k) % 3])]))) +
    r(367.7, 187, 1.6, 5, '#b8c2cc', line(0.3)) + circle(368.5, 193, 1.9, '#c0392b', line(0.4)) + circle(368, 192.5, 0.6, '#ff9a8a');
// The forbidden archive: a black bookcase of glowing tomes, faint runes rising off it.
const ARCHIVE = thing(364, 237, 9, 42, '#24121a', 'rx="0.8"') +
    [239, 249, 259, 269].map((y, row) => [0, 1, 2].map(k => r(365 + k * 2.6, y, 2.2, 8, ['#7a5a9e', '#a8433a', '#2e7d57', '#3c6aa0', '#d6b04a'][(row * 3 + k) % 5], `rx="0.3" ${line(0.25)}`)).join('') + r(364, y + 8.3, 9, 1, '#4a2c16')).join('') +
    [0, 1].map(k => `<text x="${370 + k * 4}" font-size="3" fill="#c98bff" text-anchor="middle">ᚱ<animate attributeName="y" values="${262 - k * 12};${246 - k * 12}" dur="${3 + k}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;0.9;0" dur="${3 + k}s" repeatCount="indefinite"/></text>`).join('');
// The red runner: in from the hall door, then up the middle to the throne, with a gold edge and gold diamonds.
const RUNNER = r(356, 127, 56, 10, '#7a1220') + r(356, 127, 46, 0.8, '#d4a017') + r(356, 136.2, 56, 0.8, '#d4a017') +
    r(400, 44, 12, 93, '#7a1220') + r(400, 44, 0.8, 84, '#d4a017') + r(411.2, 44, 0.8, 93, '#d4a017') +
    [60, 76, 92, 108, 124].map(y => `<path d="M406 ${y - 2} l2 2 l-2 2 l-2 -2 Z" fill="#d4a017" opacity="0.7"/>`).join('') +
    [366, 382].map(x => `<path d="M${x} 130 l2 2 l-2 2 l-2 -2 Z" fill="#d4a017" opacity="0.7"/>`).join('');
// The throne against the top wall: a stepped dais ringed with glowing runes, a horned high back with a crown of
// crystal spikes and a skull crest, gems and velvet, and fire bowls either side.
const THRONE = thing(384, 6, 44, 40, '#2a1418') + r(384, 44.5, 44, 1.5, '#d4a017') +
    `<rect x="385" y="42.6" width="42" height="1" fill="#b84dff">${blink(2.4, '0.4;1;0.4')}</rect>` +
    r(388, 6, 36, 34, '#3a1a20', line()) + r(388, 38.5, 36, 1.2, '#d4a017') +
    r(392, 6, 28, 28, '#4a1f26', line()) + r(392, 32.5, 28, 1, '#d4a017') +
    `<path d="M395 8 L392 1 L398 7 Z M417 8 L420 1 L414 7 Z" fill="#d4a017" ${line()}/>` +
    `<path d="M401 7 L403 1.6 L405 7 Z M407 7 L409 1.6 L411 7 Z" fill="#b84dff" opacity="0.85" ${line(0.4)}/>` +
    thing(395, 7, 22, 15, '#5a0d16', 'rx="3"') + r(397, 9, 18, 11, '#8e1020', 'rx="2"') + r(395, 7, 22, 1.5, '#d4a017') +
    circle(406, 9, 3, '#efe9d8', line(0.4)) + circle(405, 8.6, 0.6, '#1d1d1d') + circle(407, 8.6, 0.6, '#1d1d1d') +
    `<circle cx="401" cy="14" r="1.2" fill="#5fd3ff">${blink(2.2, '1;0.5;1')}</circle><circle cx="411" cy="14" r="1.2" fill="#5fd3ff">${blink(2.2, '0.5;1;0.5')}</circle>` +
    thing(398, 20, 16, 13, '#a8243a', 'rx="2"') + r(396, 20, 3, 13, '#d4a017', 'rx="1"') + r(413, 20, 3, 13, '#d4a017', 'rx="1"') +
    circle(397.5, 21.5, 1.2, '#efe9d8', line(0.3)) + circle(414.5, 21.5, 1.2, '#efe9d8', line(0.3)) +
    firePillar(386, 52) + firePillar(426, 52);
// The stolen diamond on a pedestal under glass, laser beams sweeping across the case.
const DIAMOND_CASE = thing(425, 74, 18, 22, '#1d1a23', 'rx="1"') + r(427, 76, 14, 18, '#bfe3f0', `opacity="0.18" ${line(0.4)}`) +
    circle(434, 85, 4.4, '#3d3944', line(0.4)) + circle(434, 85, 3, '#2a2730') +
    `<path d="M434 81.4 L436.6 84 L434 88.4 L431.4 84 Z" fill="#bff3ff" ${line(0.35)}/>` + `<path d="M431.4 84 L436.6 84 M434 81.4 L433 84 L434 88.4" stroke="#7fd1ff" stroke-width="0.3" fill="none"/>` +
    `<path d="M432.6 82.4 l0.8 -0.8" stroke="#ffffff" stroke-width="0.5">${blink(1.6, '0;1;0')}</path>` +
    [0, 1].map(k => `<rect x="427" y="${77 + k * 8}" width="14" height="0.4" fill="#ff2a2a" fill-opacity="0.8"><animateTransform attributeName="transform" type="translate" values="0 0;0 ${15 - k * 16};0 0" dur="${3 + k}s" repeatCount="indefinite"/></rect>`).join('') +
    r(427.4, 76.4, 1.2, 17, '#ffffff', 'opacity="0.35"');
// The war table on a round rug, its hologram turning slowly.
const WAR_TABLE = circle(406, 206, 21, '#2a1430', `opacity="0.85" stroke="#d4a017" stroke-width="0.5"`) + circle(406, 206, 18, 'none', 'stroke="#d4a017" stroke-width="0.3" stroke-dasharray="1.5 1.5"') +
    thing(392, 196, 28, 20, '#2d2836', 'rx="2"') + circle(406, 206, 14, 'url(#holo)') +
    `<circle cx="406" cy="206" r="5" fill="none" stroke="#d29bff" stroke-width="0.7"><animate attributeName="r" values="4.5;5.5;4.5" dur="2s" repeatCount="indefinite"/></circle>` +
    `<ellipse cx="406" cy="206" rx="5" ry="1.8" fill="none" stroke="#d29bff" stroke-width="0.5"/>`;
// Claude's desk for everyday work, its back to the glass and the garden beyond.
const DESK = r(384, 238, 48, 42, '#3a1a20', 'rx="3" opacity="0.8"') + r(386, 240, 44, 38, 'none', `rx="2" stroke="#d4a017" stroke-width="0.5"`) +
    thing(388, 244, 40, 12, '#2a1f17') + r(388, 244, 40, 1.5, '#d4a017') +
    thing(396, 245, 11, 7, '#1d1d24') + r(397, 246, 9, 5, '#ff4040', 'opacity="0.1"') +
    thing(409, 245, 11, 7, '#1d1d24') + r(410, 246, 9, 5, '#5fd3ff', 'opacity="0.1"') +
    circle(424, 250, 2.6, '#2a2a2a') + `<circle cx="424" cy="249.6" r="1.9" fill="#ff1a1a">${blink(1.4, '1;0.55;1')}</circle>` +
    thing(403, 264, 10, 9, '#5a0d16', 'rx="2"') + r(403, 271.5, 10, 1.5, '#d4a017');
const GARDEN_PATH = [248, 260, 272].map(y => r(434, y, 12, 8, '#6e6a72', `rx="2" ${line(0.4)}`)).join('');
// The tank
const TANK = r(452, 9, 22, 270, '#8fb7c9', line(0.6)) + r(454, 11, 18, 266, 'url(#water)') +
    `<clipPath id="tankWater"><rect x="454" y="11" width="18" height="266"/></clipPath>` +
    `<circle cx="458" cy="270" r="0.9" fill="#bfe9ff"><animateTransform attributeName="transform" type="translate" values="0 0;0 -256" dur="4s" repeatCount="indefinite"/></circle>` +
    `<circle cx="468" cy="270" r="0.7" fill="#bfe9ff"><animateTransform attributeName="transform" type="translate" values="0 0;0 -256" dur="5.5s" repeatCount="indefinite"/></circle>`;
const TANK_SHINE = r(454, 11, 2, 266, '#bfe9ff', 'opacity="0.35"');
// A shark seen from above, nose along +x: tail sweeping, its fin cutting ripples and a wake spreading behind.
const SHARK = `<g opacity="0.55"><path d="M-8 0 L-17 -4 M-8 0 L-17 4" stroke="#dff6ff" stroke-width="0.5" fill="none"><animate attributeName="opacity" values="0.3;1;0.3" dur="0.8s" repeatCount="indefinite"/></path></g>` +
    `<circle cx="-1" cy="0" r="1" fill="none" stroke="#dff6ff" stroke-width="0.4"><animate attributeName="r" values="1;4.5" dur="0.9s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.8;0" dur="0.9s" repeatCount="indefinite"/></circle>` +
    `<g><animateTransform attributeName="transform" type="rotate" values="-16 -7 0;16 -7 0;-16 -7 0" dur="0.8s" repeatCount="indefinite"/><path d="M-7 0 L-11.5 -3.4 L-10 0 L-11.5 3.4 Z" fill="#6f7b88" ${line(0.35)}/></g>` +
    `<path d="M2 -1.8 L-1.4 -5 L-0.2 -1.8 Z M2 1.8 L-1.4 5 L-0.2 1.8 Z" fill="#6f7b88" ${line(0.3)}/>` +
    `<path d="M8 0 Q4 -2.5 -2 -2.1 Q-6 -1.4 -8 0 Q-6 1.4 -2 2.1 Q4 2.5 8 0 Z" fill="#8a96a3" ${line(0.4)}/>` +
    `<path d="M1.6 0 L-3 -0.7 L-3 0.7 Z" fill="#4a5560"/>` + circle(6, -1, 0.35, '#111') + circle(6, 1, 0.35, '#111');
// An orca seen from above: black with white eye patches and a grey saddle behind its tall fin.
const ORCA_BODY = `<g><animateTransform attributeName="transform" type="rotate" values="-12 -8 0;12 -8 0;-12 -8 0" dur="1.1s" repeatCount="indefinite"/><path d="M-8 0 L-12.5 -4.4 Q-11 0 -12.5 4.4 Z" fill="#141218" ${line(0.35)}/></g>` +
    `<path d="M3 -2.4 Q1 -5.6 -1 -5.4 L0 -2.4 Z M3 2.4 Q1 5.6 -1 5.4 L0 2.4 Z" fill="#141218" ${line(0.3)}/>` +
    `<path d="M9 0 Q5 -3.1 -2 -2.7 Q-6.4 -1.8 -8.6 0 Q-6.4 1.8 -2 2.7 Q5 3.1 9 0 Z" fill="#141218" ${line(0.4)}/>` +
    `<ellipse cx="5.4" cy="-1.5" rx="1.4" ry="0.55" fill="#f4f1ea"/><ellipse cx="5.4" cy="1.5" rx="1.4" ry="0.55" fill="#f4f1ea"/>` +
    `<ellipse cx="-3" cy="0" rx="2.2" ry="1.6" fill="#8a8f99" opacity="0.7"/>` + `<path d="M1 0 L-3.4 -0.9 L-3.4 0.9 Z" fill="#000"/>`;
// Swims the length of the tank once each cycle, between `from` and `to` (fractions of the cycle), out of sight
// the rest of the time.
function swimmer(sprite, cycle, from, to, isDown, offset, weave) {
    const path = isDown
        ? `M463 0 C${463 - weave} 90 ${463 + weave} 190 463 290`
        : `M463 290 C${463 + weave} 190 ${463 - weave} 90 463 0`;
    const timing = `dur="${cycle}s" begin="${-offset}s" repeatCount="indefinite"`;
    return (`<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${from};${from + 0.005};${to - 0.005};${to};1" ${timing}/>` +
        `<animateMotion path="${path}" keyPoints="0;0;1;1" keyTimes="0;${from};${to};1" calcMode="linear" rotate="auto" ${timing}/>${sprite}</g>`);
}
// The orca swims down, stops halfway to goof about (a barrel roll and a spin that throws water everywhere), then
// carries on.
function orca(cycle, offset) {
    const [from, stop, go, to] = [0.2, 0.36, 0.46, 0.62];
    const timing = `dur="${cycle}s" begin="${-offset}s" repeatCount="indefinite"`;
    const splash = [0, 60, 120, 180, 240, 300].map(a => `<circle r="0.8" fill="#e6fbff"><animateMotion path="M0 0 L${n(Math.cos((a * Math.PI) / 180) * 8)} ${n(Math.sin((a * Math.PI) / 180) * 8)}" keyPoints="0;0;1;1" keyTimes="0;${stop};${go};1" calcMode="linear" ${timing}/></circle>`).join('');
    return (`<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${from};${from + 0.005};${to - 0.005};${to};1" ${timing}/>` +
        `<animateMotion path="M463 0 L463 145 L463 290" keyPoints="0;0;0.5;0.5;1;1" keyTimes="0;${from};${stop};${go};${to};1" calcMode="linear" ${timing}/>` +
        `<g opacity="0"><animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;${stop};${(stop + go) / 2};${go};1" ${timing}/>${splash}` +
        `<circle r="3" fill="none" stroke="#e6fbff" stroke-width="0.6"><animate attributeName="r" values="3;3;10;3;3" keyTimes="0;${stop};${go};${go};1" ${timing}/></circle></g>` +
        `<g transform="rotate(90)"><g><animateTransform attributeName="transform" type="rotate" values="0;0;720;720" keyTimes="0;${stop};${go};1" ${timing}/>` +
        `<g><animateTransform attributeName="transform" type="scale" values="1 1;1 1;1 -1;1 1;1 1" keyTimes="0;${stop};${(stop + go) / 2};${go};1" ${timing}/>${ORCA_BODY}</g></g></g></g>`);
}
// Both sharks show the one sprite, so its tail, wake and ripples run on one set of animations.
const TANK_LIFE = `<defs><g id="shark">${SHARK}</g></defs><g clip-path="url(#tankWater)">` +
    swimmer('<use href="#shark"/>', 46, 0.1, 0.42, true, 0, 4) + swimmer('<use href="#shark"/>', 58, 0.5, 0.78, false, 11, 5) + orca(90, 25) +
    '</g>';
export const LAIR = TANK + TANK_LIFE + TANK_SHINE +
    RUNNER + THRONE +
    WALL_SCREENS.map(wallScreen).join('') + COMMAND_DESK + COMMAND_CHAIR + DOOM_CONSOLE + ARCHIVE +
    DIAMOND_CASE + WAR_TABLE + DESK + GARDEN_PATH;

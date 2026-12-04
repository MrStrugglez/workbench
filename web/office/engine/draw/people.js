// The people: RimWorld-style pawns for agents, a villain look for each Claude, the cat, and their name tags.
import { STATIONS } from '../office/layout.js';
import { SPEED } from '../office/movement.js';
import { drawCat } from './cat.js';
import { drawReceptionist } from './receptionist.js';
import { OUTLINE, circle, escape, n, r } from './kit.js';
export const SHIRTS = ['#b84a3e', '#3f6fa8', '#6f9a3c', '#7a5a9e', '#d9822b', '#3a9aa8', '#c9a227', '#2e7d57', '#a8436f'];
export const HAIR = ['#2b1d0e', '#5a3a1a', '#a0561c', '#e0bb54', '#151515', '#7d2f2f', '#9a9a9a'];
export const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#a86b3c'];
export const bubble = (emoji, y, begin, end) => `<g opacity="${begin > 0 ? 0 : 1}">${begin > 0 ? `<set attributeName="opacity" to="1" begin="${n(begin)}s"/>` : ''}${end !== undefined ? `<set attributeName="opacity" to="0" begin="${n(end)}s"/>` : ''}` +
    r(-6, y, 12, 11, '#fbf7ec', `rx="3" stroke="${OUTLINE}" stroke-width="0.5"`) + `<path d="M-1.5 ${y + 10.5} L0 ${y + 12.5} L1.5 ${y + 10.5} Z" fill="#fbf7ec"/>` +
    `<text x="0" y="${y + 8.4}" font-size="7" text-anchor="middle">${emoji}</text></g>`;
// Turns the rest of a walk, pauses included, into one animateMotion with key points, plus which way they face on
// each stretch: a head turn for people, and which of its drawings the cat shows.
export function motion(position) {
    const points = [p(position.at, position.waitLeft), ...position.rest];
    let length = 0;
    let time = 0;
    const keys = [[0, 0]];
    const turns = [[0, 0]];
    const headings = [];
    if (points[0].wait)
        keys.push([(time += points[0].wait), 0]);
    let arrive = time;
    for (let i = 1; i < points.length; i++) {
        const dx = points[i].x - points[i - 1].x;
        const dy = points[i].y - points[i - 1].y;
        const step = Math.hypot(dx, dy);
        if (step > 0) {
            turns.push([time, Math.abs(dx) < 2 ? 0 : Math.sign(dx)]);
            headings.push([time, Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'front' : 'back']);
        }
        length += step;
        time += step / SPEED;
        keys.push([time, length]);
        arrive = time;
        if (points[i].wait)
            keys.push([(time += points[i].wait), length]);
    }
    if (length === 0)
        return { svg: '', arrive: 0, moving: 0, facing: '', time: 0, headings: [] };
    const path = points.map((q, i) => `${i ? 'L' : 'M'} ${n(q.x)} ${n(q.y)}`).join(' ');
    const keyTimes = keys.map(([t]) => n(t / time)).join(';');
    const keyPoints = keys.map(([, l]) => n(l / length)).join(';');
    turns.push([arrive, 0]);
    const facing = `<animateTransform attributeName="transform" type="translate" calcMode="discrete" dur="${n(time)}s" fill="freeze"` +
        ` keyTimes="${turns.map(([t]) => n(Math.min(t / time, 1))).join(';')}" values="${turns.map(([, d]) => `${d * 0.9} 0`).join(';')}"/>`;
    return {
        svg: `<animateMotion path="${path}" dur="${n(time)}s" keyTimes="${keyTimes}" keyPoints="${keyPoints}" calcMode="linear" fill="freeze"/>`,
        arrive,
        moving: length / SPEED,
        facing,
        time,
        headings,
    };
}
// How someone runs: a quick bob, a little lean side to side, feet pattering, arms pumping and dust kicking up,
// all of it stopping the moment they arrive.
export const STRIDE = 0.26;
const THINK_AFTER_MS = 6000;
export function gait(move, skin) {
    if (!move.svg)
        return { bob: '', lean: '', feet: '', arms: '', dust: '', facing: '' };
    const strides = n(move.moving / STRIDE);
    const until = (content) => `<g>${content}<set attributeName="opacity" to="0" begin="${n(move.arrive)}s"/></g>`;
    const foot = (x, phase) => `<ellipse cx="${x}" cy="0" rx="1.7" ry="1.1" fill="#2a2630"><animate attributeName="cy" values="${phase ? '-1;0.8;-1' : '0.8;-1;0.8'}" dur="${STRIDE}s" repeatCount="${strides}"/></ellipse>`;
    const arm = (x, phase) => `<circle cx="${x}" cy="-6" r="1.6" fill="${skin}" stroke="${OUTLINE}" stroke-width="0.5"><animate attributeName="cy" values="${phase ? '-7.5;-4.5;-7.5' : '-4.5;-7.5;-4.5'}" dur="${STRIDE}s" repeatCount="${strides}"/></circle>`;
    const puff = (delay) => `<circle cx="0" cy="1" r="0.5" fill="#cfc6b4" opacity="0"><animate attributeName="r" values="0.5;2.6" dur="0.5s" begin="${delay}s" repeatCount="${n(move.moving / 0.5)}"/>` +
        `<animate attributeName="opacity" values="0.45;0" dur="0.5s" begin="${delay}s" repeatCount="${n(move.moving / 0.5)}"/></circle>`;
    return {
        bob: `<animateTransform attributeName="transform" type="translate" values="0 0;0 -1.6;0 0" dur="${STRIDE}s" repeatCount="${strides}"/>`,
        lean: `<animateTransform attributeName="transform" type="rotate" values="-4;4;-4" dur="${STRIDE * 2}s" repeatCount="${n(move.moving / (STRIDE * 2))}"/>`,
        feet: until(foot(-2.2, 0) + foot(2.2, 1)),
        arms: until(arm(-5.6, 0) + arm(5.6, 1)),
        dust: until(puff(0) + puff(0.25)),
        facing: move.facing,
    };
}
export const p = (q, wait) => ({ x: q.x, y: q.y, wait });
// The body and its name tag move together, but the tags are drawn above everyone so no one hides a name.
export function drawWorker(w, position, now, greets = [], poweredFrom) {
    const move = motion(position);
    const isMoving = move.svg !== '';
    // Someone already standing still breathes on the wall clock, so a new drawing doesn't restart their breath.
    const breathFrom = isMoving ? n(move.arrive) : n(-((now / 1000) % 1.6));
    const breathe = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.6;0 0" dur="1.6s" begin="${breathFrom}s" repeatCount="indefinite"/>`;
    const fade = w.isLeaving ? `<animate attributeName="opacity" to="0" begin="${n(move.arrive)}s" dur="0.4s" fill="freeze"/>` : '';
    const hover = hoverData(w);
    const place = (content) => isMoving
        ? `<g${hover}>${fade}${move.svg}${content}</g>`
        : `<g${hover} transform="translate(${n(position.at.x)} ${n(position.at.y)})">${fade}${content}</g>`;
    if (w.kind === 'cat')
        return { body: place(drawCat(move, now, w.pose)), nameTag: '' };
    if (w.kind === 'receptionist')
        return { body: place(drawReceptionist(move, now, w.pose, greets)), nameTag: '' };
    return { body: place(drawPawn(w, move, breathe, now, poweredFrom)), nameTag: place(drawNameTag(w.name)) };
}
// The drawing only marks who a person is; what their hover card says lives in a separate file (see `hoverCards`),
// so a new thought or action doesn't mean redrawing the whole office.
export function hoverData(w) {
    return ` class="who" data-id="${escape(w.id)}"`;
}
export function colourOf(w) {
    return w.kind === 'manager' ? '#e0b84a' : SHIRTS[w.look % SHIRTS.length];
}
export function drawNameTag(name) {
    const width = name.length * 3.6 + 5;
    return (r(-width / 2, 2.5, width, 7, '#120f18', 'rx="3.5" opacity="0.78" stroke="#ffffff" stroke-opacity="0.18" stroke-width="0.4"') +
        `<text x="0" y="7.9" font-size="5.6" font-weight="bold" text-anchor="middle" fill="#fbf7ec" letter-spacing="0.15">${escape(name)}</text>`);
}
// Each Claude's villain look, picked from its chat's id: cape colour, hair, a face accessory and an outfit.
export const CAPES = ['#8e1020', '#4a1a6e', '#14532d', '#1d1d24', '#7a4a00'];
export const VILLAIN_HAIR = ['silver', 'bald', 'black', 'mohawk'];
export const ACCESSORIES = ['none', 'eyepatch', 'monocle', 'scar', 'visor'];
export const OUTFITS = ['suit', 'tactical', 'robe'];
export function villain(look, skin) {
    const cape = CAPES[look % CAPES.length];
    const hair = VILLAIN_HAIR[(look >>> 3) % VILLAIN_HAIR.length];
    const accessory = ACCESSORIES[(look >>> 6) % ACCESSORIES.length];
    const outfit = OUTFITS[(look >>> 9) % OUTFITS.length];
    const line = `stroke="${OUTLINE}" stroke-width="0.6"`;
    const capeShape = `<path d="M-6 -11 L6 -11 L8 1 L-8 1 Z" fill="${cape}" ${line}/>`;
    const torso = outfit === 'tactical'
        ? `<rect x="-5" y="-11" width="10" height="11" rx="4" fill="#3b4a2f" ${line}/>` + r(-4.5, -9, 9, 1.2, '#1d1d1d') + r(-4.5, -5, 9, 1.2, '#1d1d1d') + r(-3.5, -7.6, 2.4, 2.2, '#2a3322') + r(1.1, -7.6, 2.4, 2.2, '#2a3322')
        : outfit === 'robe'
            ? `<rect x="-5" y="-11" width="10" height="11" rx="4" fill="${cape}" ${line}/>` + r(-0.4, -11, 0.8, 11, '#d4a017')
            : `<rect x="-5" y="-11" width="10" height="11" rx="4" fill="#17131c" ${line}/>` + `<path d="M-5 -11 L-7 -15 L-3 -12 Z M5 -11 L7 -15 L3 -12 Z" fill="${cape}"/>` + r(-0.5, -10, 1, 5, cape);
    const hairShape = hair === 'bald'
        ? circle(-1.8, -16.6, 1.1, '#ffffff', 'opacity="0.45"')
        : hair === 'mohawk'
            ? r(-1, -19.6, 2, 5, '#e8e8e8', 'rx="1"')
            : `<path d="M-5 -14 A5 5 0 0 1 5 -14 L4 -15.5 L-4 -15.5 Z" fill="${hair === 'black' ? '#151515' : '#d9d9d9'}"/>`;
    const eyes = accessory === 'visor' ? r(-4, -14, 8, 1.8, '#ff2a2a', 'rx="0.9"') : circle(-1.7, -13.2, 0.7, OUTLINE) + circle(1.7, -13.2, 0.7, OUTLINE);
    const extra = accessory === 'eyepatch'
        ? `<path d="M-5 -15.5 L5 -12.5" stroke="#111" stroke-width="0.6"/>` + circle(1.7, -13.2, 1.4, '#111')
        : accessory === 'monocle'
            ? circle(1.7, -13.2, 1.5, 'none', 'stroke="#d4a017" stroke-width="0.6"') + `<path d="M3.2 -13 Q4 -10 3 -8" stroke="#d4a017" stroke-width="0.4" fill="none"/>`
            : accessory === 'scar'
                ? `<path d="M-3 -16 L-1 -11.5" stroke="#b3121f" stroke-width="0.6"/>`
                : '';
    return { body: capeShape + torso, head: circle(0, -14, 5, skin, line) + hairShape + eyes + extra };
}
export function drawPawn(w, move, breathe, now, poweredFrom) {
    const arrive = move.arrive;
    const isManager = w.kind === 'manager';
    const skin = SKIN[(w.look >>> 8) % SKIN.length];
    const run = gait(move, skin);
    const station = STATIONS[w.station];
    const spot = station?.spots[w.slot % station.spots.length];
    const isResting = w.station === 'games' || w.station === 'boss-lounge';
    const emoji = w.isLeaving || !station || isResting ? '' : (spot?.emoji ?? station.emoji);
    // Mid-turn, a few seconds after their last action, their station's icon gives way to a thinking bubble.
    const isThinking = !!w.inTurn && w.busy === 0 && !w.isLeaving && !isResting;
    const thinkFrom = isThinking ? Math.max(arrive, (w.lastActiveAt + THINK_AFTER_MS - now) / 1000) : undefined;
    const thinking = thinkFrom !== undefined ? bubble('💭', -31, thinkFrom) : '';
    const stationBubble = !emoji ? '' : thinkFrom !== undefined && thinkFrom <= arrive ? '' : bubble(emoji, -31, arrive, thinkFrom);
    const isPetting = w.petUntil !== undefined && w.petAt !== undefined && now < w.petUntil;
    const heart = isPetting ? bubble('❤️', -44, (w.petAt - now) / 1000, (w.petUntil - now) / 1000) : '';
    // Sitting down eases them into the cushions; someone already seated is simply drawn sitting.
    const isSeated = !!spot?.isSeat && !w.isLeaving;
    const seated = !isSeated
        ? '<g>'
        : arrive > 0
            ? `<g><animateTransform attributeName="transform" type="translate" from="0 0" to="0 2.5" begin="${n(arrive)}s" dur="0.4s" fill="freeze"/>`
            : '<g transform="translate(0 2.5)">';
    const look = isManager
        ? villain(w.look, skin)
        : {
            body: `<rect x="-5" y="-11" width="10" height="11" rx="4" fill="${SHIRTS[w.look % SHIRTS.length]}" stroke="${OUTLINE}" stroke-width="0.7"/>`,
            head: circle(0, -14, 5, skin, `stroke="${OUTLINE}" stroke-width="0.7"`) +
                `<path d="M-5 -14 A5 5 0 0 1 5 -14 L4 -15.5 L-4 -15.5 Z" fill="${HAIR[(w.look >>> 4) % HAIR.length]}"/>` +
                circle(-1.7, -13.2, 0.7, OUTLINE) + circle(1.7, -13.2, 0.7, OUTLINE),
        };
    const power = isManager && w.station === 'boss-throne' && !w.isLeaving ? thronePower(arrive, now) : { behind: '', over: '' };
    const surge = poweredFrom !== undefined ? surged(poweredFrom, now, run.facing) : '';
    // A RimWorld pawn: a round body and a big head, with feet and arms that only show while running.
    // Seated, it sinks a little into the cushions; on the throne it surges with power.
    return (`${seated}<ellipse cx="0" cy="0.5" rx="5.5" ry="2" fill="#000" opacity="0.3"/>${run.dust}${power.behind}` +
        `<g>${run.bob}${breathe}${run.feet}<g>${run.lean}` +
        `<g filter="url(#halo)">${run.arms}${look.body}<g>${run.facing}${look.head}</g></g>` +
        power.over + surge + `</g>` + stationBubble + thinking + heart + `</g></g>`);
}
// A Claude on its throne surges with the brains' power: a pulsing violet and cyan aura with rings rippling out,
// eyes blazing electric blue, lightning crackling round its body and sparks of energy drifting up. It all fades in
// as it sits down, and loops on the wall clock so a redraw never restarts it.
function thronePower(arrive, now) {
    const clock = (dur, offset = 0) => n(-(((now / 1000) + offset) % dur));
    const appear = (content) => `<g opacity="${arrive > 0 ? 0 : 1}">${arrive > 0 ? `<animate attributeName="opacity" from="0" to="1" begin="${n(arrive)}s" dur="0.8s" fill="freeze"/>` : ''}${content}</g>`;
    const aura = `<ellipse cx="0" cy="-9" rx="10" ry="13" fill="url(#throneAura)"><animate attributeName="opacity" values="0.55;1;0.55" dur="1.4s" begin="${clock(1.4)}s" repeatCount="indefinite"/></ellipse>` +
        [0, 0.9].map(offset => `<ellipse cx="0" cy="-9" rx="6" ry="8" fill="none" stroke="#b98cff" stroke-width="0.6" opacity="0">` +
            `<animate attributeName="rx" values="6;14" dur="1.8s" begin="${clock(1.8, offset)}s" repeatCount="indefinite"/>` +
            `<animate attributeName="ry" values="8;17" dur="1.8s" begin="${clock(1.8, offset)}s" repeatCount="indefinite"/>` +
            `<animate attributeName="opacity" values="0.8;0" dur="1.8s" begin="${clock(1.8, offset)}s" repeatCount="indefinite"/></ellipse>`).join('');
    const eyes = [-1.7, 1.7].map(x => `<circle cx="${x}" cy="-13.2" r="2.2" fill="url(#eyeGlow)"><animate attributeName="opacity" values="0.7;1;0.7" dur="0.9s" begin="${clock(0.9)}s" repeatCount="indefinite"/></circle>` +
        `<circle cx="${x}" cy="-13.2" r="0.85" fill="#d9fbff"/>`).join('') +
        `<rect x="-4" y="-14" width="8" height="1.6" rx="0.8" fill="#7ff6ff" opacity="0.35"/>`;
    const bolt = (d, dur, offset) => `<path d="${d}" stroke="#bff6ff" stroke-width="0.6" fill="none" stroke-linejoin="round" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0;0.8;0;0" keyTimes="0;0.06;0.12;0.18;0.24;1" dur="${dur}s" begin="${clock(dur, offset)}s" repeatCount="indefinite"/></path>`;
    const lightning = bolt('M-7 -16 L-5 -12 L-7.4 -10 L-5.4 -5', 1.3, 0) +
        bolt('M7 -15 L5.2 -11.6 L7.4 -9.4 L5.6 -4.6', 1.7, 0.5) +
        bolt('M-3 -21 L-1 -18.6 L-2.6 -17.4 L0.4 -15.6', 2.1, 1.1) +
        bolt('M4 -21 L2.4 -18.4 L4 -17 L1.6 -15.4', 1.9, 0.3);
    const sparks = [-5, -2, 1.5, 4.5].map((x, i) => `<circle cx="${x}" cy="-4" r="0.55" fill="#d9c2ff" opacity="0">` +
        `<animate attributeName="cy" values="-4;-24" dur="${1.6 + i * 0.3}s" begin="${clock(1.6 + i * 0.3, i * 0.4)}s" repeatCount="indefinite"/>` +
        `<animate attributeName="opacity" values="0;1;0" dur="${1.6 + i * 0.3}s" begin="${clock(1.6 + i * 0.3, i * 0.4)}s" repeatCount="indefinite"/></circle>`).join('');
    return { behind: appear(aura), over: appear(`<g style="mix-blend-mode:screen">${eyes}${lightning}${sparks}</g>`) };
}
// An agent whose Claude sits on the throne catches some of its power: its eyes glow cyan and a little lightning
// crackles over it, from the moment Claude sits down. Only opacity flickers, on the wall clock, so it stays cheap
// and a redraw never restarts it. The eyes turn with the head (`facing`).
function surged(from, now, facing) {
    const clock = (dur, offset = 0) => n(-(((now / 1000) + offset) % dur));
    const flicker = (dur, offset) => `<animate attributeName="opacity" values="0;1;0;0.8;0;0" keyTimes="0;0.06;0.12;0.18;0.24;1" dur="${dur}s" begin="${clock(dur, offset)}s" repeatCount="indefinite"/>`;
    const bolt = (d) => `<path d="${d}" stroke="#bff6ff" stroke-width="0.6" fill="none" stroke-linejoin="round"/>`;
    const eyes = `<g>${facing}<g><animate attributeName="opacity" values="0.6;1;0.6" dur="1.2s" begin="${clock(1.2)}s" repeatCount="indefinite"/>` +
        [-1.7, 1.7].map(x => circle(x, -13.2, 2.4, 'url(#eyeGlow)') + circle(x, -13.2, 0.8, '#7ff6ff') + circle(x, -13.2, 0.4, '#ffffff')).join('') + '</g></g>';
    const crackle = `<g opacity="0">${flicker(1.1, 0)}${bolt('M-6.5 -14 L-4.6 -11 L-6.6 -9.2 L-4.8 -5.4')}${circle(-4.8, -5.4, 0.5, '#e6fbff')}</g>` +
        `<g opacity="0">${flicker(1.4, 0.6)}${bolt('M6.2 -12 L4.6 -9.4 L6.4 -7.8 L5 -4.6')}</g>`;
    const spark = `<circle cx="2.5" cy="-6" r="0.5" fill="#d9fbff" opacity="0">` +
        `<animate attributeName="cy" values="-6;-21" dur="1.6s" begin="${clock(1.6, 0.4)}s" repeatCount="indefinite"/>` +
        `<animate attributeName="opacity" values="0;1;0" dur="1.6s" begin="${clock(1.6, 0.4)}s" repeatCount="indefinite"/></circle>`;
    const content = eyes + crackle + spark;
    return from > 0
        ? `<g opacity="0"><animate attributeName="opacity" from="0" to="1" begin="${n(from)}s" dur="0.8s" fill="freeze"/>${content}</g>`
        : `<g>${content}</g>`;
}

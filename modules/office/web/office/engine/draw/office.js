// The live layer over the building: the people, their name tags and small talk, and the effects that change.
// Only this is redrawn while the office runs; the building itself is drawn once (see scene.ts).
import { CAT_PLACES, VERA_PLACES, whatTheCatIsDoing, whatVeraIsDoing } from '../office/doings.js';
import { LAIR_SHIFT } from '../office/layout.js';
import { positionAt, travelSeconds } from '../office/movement.js';
import { AWAY_MS } from '../office/routine.js';
import { algae, brains, cloudShadows, conversations, fireflies, lighting, screens, skeleton, skyAt } from './effects.js';
import { BUILDING_H, H, OUTSIDE_LEFT, W } from './kit.js';
import { drawWorker, motion } from './people.js';
import { doors, machines } from './systems.js';
// The few definitions the live layer uses itself: the light rim round people, the brain jars' glow, the soft shade
// and outdoor-only clip for the cloud shadows, and the fading light of sunbeams, window light and lamps.
const fade = (id, x2, y2, colour, from) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${colour}" stop-opacity="${from}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></linearGradient>`;
const DEFS = '<defs>' +
    fade('beamDown', 0, 1, '#fff6dc', 0.5) + fade('beamRight', 1, 0, '#fff6dc', 0.45) +
    // Lamplight is a soft warm cream, the same as the rooms' own glow, so the light outside reads as coming from inside.
    fade('poolDown', 0, 1, '#ffd9a8', 0.42) +
    `<linearGradient id="poolLeft" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#ffd9a8" stop-opacity="0.42"/><stop offset="1" stop-color="#ffd9a8" stop-opacity="0"/></linearGradient>` +
    `<radialGradient id="algaeGlow"><stop offset="0" stop-color="#3dff95" stop-opacity="0.9"/><stop offset="1" stop-color="#3dff95" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="throneAura"><stop offset="0" stop-color="#b84dff" stop-opacity="0.6"/><stop offset="0.55" stop-color="#5fd3ff" stop-opacity="0.25"/><stop offset="1" stop-color="#5fd3ff" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="eyeGlow"><stop offset="0" stop-color="#7ff6ff" stop-opacity="1"/><stop offset="1" stop-color="#3fb8ff" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="fireflyGlow"><stop offset="0" stop-color="#f3ff8a" stop-opacity="0.9"/><stop offset="1" stop-color="#f3ff8a" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="lampGlow"><stop offset="0" stop-color="#ffe2b8" stop-opacity="0.55"/><stop offset="1" stop-color="#ffe2b8" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="holo"><stop offset="0" stop-color="#b84dff" stop-opacity="0.55"/><stop offset="1" stop-color="#b84dff" stop-opacity="0"/></radialGradient>` +
    // The rim is the silhouette blurred, boosted and tinted cream. Growing it with feMorphology looked the same but
    // cost several times as much, and everyone's rim is redrawn on every frame they breathe.
    `<filter id="halo" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur in="SourceAlpha" stdDeviation="1.2"/>` +
    `<feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 0.957  0 0 0 0 0.839  0 0 0 1 0"/><feComponentTransfer><feFuncA type="table" tableValues="0 0.62 0.85 0.85"/></feComponentTransfer>` +
    `<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
    `<filter id="glitchRed"><feColorMatrix type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/></filter>` +
    `<filter id="glitchCyan"><feColorMatrix type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"/></filter>` +
    `<radialGradient id="cloudShade"><stop offset="0" stop-opacity="0.13"/><stop offset="0.3" stop-opacity="0.125"/><stop offset="0.58" stop-opacity="0.065"/><stop offset="1" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="outside"><rect x="${-OUTSIDE_LEFT}" y="0" width="${OUTSIDE_LEFT}" height="${H}"/><rect x="${-OUTSIDE_LEFT}" y="${BUILDING_H}" width="${W + OUTSIDE_LEFT}" height="${H - BUILDING_H}"/></clipPath>` +
    '</defs>';
export function drawOffice(list, now, version) {
    const drawn = list
        .map(w => ({ w, position: positionAt(w, now) }))
        .sort((a, b) => a.position.at.y - b.position.at.y)
        .map(({ w, position }) => drawWorker(w, position, now, w.kind === 'receptionist' ? greetings(w, list, now) : [], poweredFrom(w, list, now)));
    const people = drawn.map(d => d.body).join('');
    const nameTags = drawn.map(d => d.nameTag).join('');
    const boss = list.find(w => w.kind === 'manager' && w.station === 'boss-throne');
    const throne = brains(boss ? motion(positionAt(boss, now)).arrive : undefined);
    const sky = skyAt(now);
    const fullWidth = W + OUTSIDE_LEFT;
    return (`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-OUTSIDE_LEFT} 0 ${fullWidth} ${H}" width="${fullWidth}" height="${H}" data-at="${now}" data-version="${version}" font-family="Verdana, sans-serif">` +
        DEFS +
        `<g transform="translate(${LAIR_SHIFT} 0)" pointer-events="none">${throne}</g>` +
        `<g pointer-events="none">${skeleton(now)}</g>` +
        `<g pointer-events="none">${doors(list, now)}${machines(list, now)}</g>` +
        people +
        `<g pointer-events="none">${lighting(sky)}${screens(list, sky.night, now)}</g>` +
        `<g transform="translate(${LAIR_SHIFT} 0)" pointer-events="none">${algae(sky.night, now)}</g>` +
        `<g pointer-events="none">${fireflies(sky.night, now)}</g>` +
        `<g clip-path="url(#outside)" pointer-events="none" opacity="${(1 - sky.night).toFixed(2)}">${cloudShadows(now)}</g>` +
        nameTags +
        `<g pointer-events="none">${conversations(list, now)}</g>` +
        `</svg>`);
}
// When, in seconds from now, an agent's own Claude sits down on the throne, whose power then reaches the agent too.
function poweredFrom(w, list, now) {
    if (w.kind !== 'agent' || w.isLeaving)
        return undefined;
    const boss = list.find(m => m.kind === 'manager' && m.station === 'boss-throne' && !m.isLeaving && m.owner === w.owner);
    return boss ? motion(positionAt(boss, now)).arrive : undefined;
}
// When, in seconds from now, each new agent reaches the front desk, if the receptionist is at her desk by then to
// greet them.
function greetings(her, list, now) {
    if (her.station !== 'front-desk')
        return [];
    const herArrival = (her.departedAt - now) / 1000 + travelSeconds(her.path);
    return list
        .filter(w => w.kind === 'agent' && w.station === 'reception' && !w.isLeaving)
        .map(w => (w.departedAt - now) / 1000 + travelSeconds(w.path) - (w.path[w.path.length - 1]?.wait ?? 0))
        .filter(t => t > -3 && t >= herArrival);
}
// What each person's hover card says, kept out of the drawing so a new thought doesn't redraw the office.
// A Claude's card is titled with its chat's name and, while it's idle, says when it will leave.
export function hoverCards(list, now) {
    const cards = {};
    for (const w of list) {
        if (w.kind === 'cat') {
            const { rest, waitLeft } = positionAt(w, now);
            const isOnItsWay = rest.length > 0 || waitLeft > 0;
            const doing = whatTheCatIsDoing(w);
            cards[w.id] = {
                kind: w.kind,
                owner: w.owner,
                name: 'The cat',
                recent: [doing, ...w.recent.filter(line => line !== doing)].slice(0, 5),
                heading: isOnItsWay ? `Padding over to ${CAT_PLACES[w.station] ?? 'somewhere'}` : undefined,
                arrivesAt: isOnItsWay ? w.departedAt + travelSeconds(w.path) * 1000 : undefined,
            };
            continue;
        }
        if (w.kind === 'receptionist') {
            const { rest, waitLeft } = positionAt(w, now);
            const isOnItsWay = rest.length > 0 || waitLeft > 0;
            const doing = whatVeraIsDoing(w.pose);
            cards[w.id] = {
                kind: w.kind,
                owner: w.owner,
                name: 'Vera, the receptionist',
                recent: [doing, ...w.recent.filter(line => line !== doing)].slice(0, 5),
                heading: isOnItsWay ? (w.station === 'front-desk' ? 'Gliding back to the front desk' : `Off to ${VERA_PLACES[w.station] ?? 'run an errand'}`) : undefined,
                arrivesAt: isOnItsWay ? w.departedAt + travelSeconds(w.path) * 1000 : undefined,
            };
            continue;
        }
        const isManager = w.kind === 'manager';
        cards[w.id] = {
            kind: w.kind,
            owner: w.owner,
            name: isManager ? (w.chat ?? w.name) : w.name,
            project: w.project,
            chatName: isManager ? undefined : w.chat,
            task: isManager ? undefined : w.task,
            brief: w.brief,
            thought: w.thought,
            recent: w.recent,
            leaves: isManager && w.busy === 0 && !w.isLeaving ? w.lastActiveAt + AWAY_MS : undefined,
            isClaude: isManager || undefined,
            isWorking: isManager ? w.busy > 0 || !w.station.startsWith('boss-lounge') && w.station !== 'games' : undefined,
        };
    }
    return cards;
}
// Only what changes the picture: where people are going, how they look, and the cat's visits.
export function drawingKey(list) {
    return JSON.stringify(list.map(w => [w.id, w.station, w.slot, w.path, w.departedAt, w.isLeaving, w.look, w.petAt, w.petUntil, w.pose, w.inTurn, w.busy > 0, w.inTurn && w.busy === 0 ? w.lastActiveAt : 0]));
}

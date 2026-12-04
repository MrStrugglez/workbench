// The office's daily routine: people arriving and leaving, Claudes resting, overseeing from the throne
// and going home when their chat goes quiet, agents playing when idle, the cat wandering about, and the
// receptionist minding the front desk between errands.
import { CAT_ROAMS, DOOR_OUTSIDE, ERRANDS, FRONT_DESK, STATIONS, p, stationForTool } from './layout.js';
import { remember } from './doings.js';
import { isSettled, moveWorker, planPath, travelSeconds } from './movement.js';
export const MANAGER_ID = 'manager';
export const CAT_ID = 'cat';
export const RECEPTIONIST_ID = 'receptionist';
export const IDLE_MS = 15000;
export const AWAY_MS = 5 * 60 * 1000;
export const THRONE_AFTER_MS = 4000;
export const THINK_ON_THRONE_MS = 3000;
export const hasAgentsOut = (list) => list.some(w => w.kind === 'agent' && !w.isLeaving);
// Where Claude watches its agents from: the head of the council table while any of them are at it (a review's
// reviewers, a briefing), the throne otherwise.
export const overseeingStation = (list) => list.some(w => w.kind === 'agent' && !w.isLeaving && w.station === 'council') ? 'boss-council' : 'boss-throne';
export const PET_COOLDOWN_MS = 120000;
export function ensureWorker(list, id, name, kind, now) {
    if (list.some(w => w.id === id))
        return list;
    // The receptionist is already at her desk when the office opens, as if she'd walked in a minute ago.
    if (kind === 'receptionist') {
        const path = [...FRONT_DESK.via, FRONT_DESK.at];
        return [...list, { id, name, kind, station: 'front-desk', slot: 0, path, departedAt: now - 60000, isLeaving: false, look: 0, busy: 0, lastActiveAt: now, recent: [], pose: 'desk', nextMoveAt: now + 20000 }];
    }
    const station = kind === 'cat' ? 'cat-bed' : 'exit';
    const start = kind === 'cat' ? STATIONS[station].spots[0].at : DOOR_OUTSIDE;
    return [...list, { id, name, kind, station, slot: 0, path: [start], departedAt: now, isLeaving: false, look: hash(id), busy: 0, lastActiveAt: now, recent: [] }];
}
// What the hover card shows: the task an agent was given, what it's doing, and what it last thought.
export function brief(list, id, task, prompt) {
    const firstLines = prompt.replace(/\s+/g, ' ').trim().slice(0, 220);
    return list.map(w => (w.id === id ? { ...w, task, brief: firstLines } : w));
}
export function noteActivity(list, id, activity) {
    return list.map(w => (w.id === id ? { ...w, recent: [activity, ...w.recent].slice(0, 5) } : w));
}
export function noteThought(list, id, thought) {
    const tail = thought.replace(/\s+/g, ' ').trim();
    const short = tail.length > 280 ? `…${tail.slice(-280)}` : tail;
    return list.map(w => (w.id === id ? { ...w, thought: short } : w));
}
export function markBusy(list, id, change, now) {
    return list.map(w => (w.id === id ? { ...w, busy: Math.max(0, w.busy + change), lastActiveAt: now } : w));
}
export function pruneLeft(list, now) {
    return list.filter(w => !w.isLeaving || !isSettled(w, now));
}
// Every couple of seconds: idle agents go play, an idle Claude strolls the lounge and leaves once its chat
// has been quiet for five minutes, and the cat picks somewhere new.
export function wander(list, now) {
    return remember(routine(list, now), list);
}
const isHeld = (w, now) => now < (w.demoUntil ?? 0);
function routine(list, now) {
    let next = list;
    for (const w of list) {
        if (isHeld(w, now))
            continue;
        // Someone in the middle of a turn is thinking, not idle: they stay at their station (the drawing shows a 💭).
        const isIdle = w.busy === 0 && !w.isLeaving && !w.inTurn && now - w.lastActiveAt > IDLE_MS;
        if (w.kind === 'agent' && isIdle && w.station !== 'games' && isSettled(w, now))
            next = moveWorker(next, w.id, 'games', now);
        // A Claude that's thinking between tool calls goes to sit on its throne, or at the council table with its agents;
        // the next tool call takes it off again.
        const seat = overseeingStation(list);
        const isThinking = w.kind === 'manager' && w.inTurn && w.busy === 0 && !w.isLeaving && now - w.lastActiveAt > THINK_ON_THRONE_MS;
        if (isThinking && w.station !== seat && isSettled(w, now))
            next = moveWorker(next, w.id, seat, now);
        if (w.kind !== 'manager' || w.busy > 0 || w.isLeaving || w.inTurn)
            continue;
        // While any of its agents are out working, Claude oversees them instead of resting or leaving.
        if (hasAgentsOut(list)) {
            if (w.station !== seat && now - w.lastActiveAt > THRONE_AFTER_MS && isSettled(w, now))
                next = moveWorker(next, w.id, seat, now);
            continue;
        }
        if (!isIdle)
            continue;
        if (now - w.lastActiveAt > AWAY_MS)
            next = moveWorker(next, w.id, 'exit', now, true);
        else if (isSettled(w, now) && (!isOnBreak(w) || now > (w.nextMoveAt ?? 0)))
            next = rest(next, w.id, now);
    }
    const cat = next.find(w => w.kind === 'cat');
    if (cat && !isHeld(cat, now) && isSettled(cat, now) && now >= (cat.nextMoveAt ?? 0))
        next = roamCat(next, cat, now);
    return tendFrontDesk(next, now);
}
// The receptionist's day: mostly at the front desk (typing, on the phone, stamping passes), now and then off on a
// short errand, and always back at the desk in time to welcome an agent who's on the way in.
const DESK_POSES = ['desk', 'desk', 'phone', 'stamp'];
const ERRAND_LIST = [
    { station: 'errand-coffee', pose: 'coffee', stay: 9000 },
    { station: 'errand-water', pose: 'water', stay: 7000 },
    { station: 'errand-tidy', pose: 'tidy', stay: 8000 },
    { station: 'errand-feed', pose: 'feed', stay: 6000 },
    { station: 'errand-post', pose: 'deliver', stay: 5000 },
    { station: 'errand-files', pose: 'deliver', stay: 6000 },
];
const ERRAND_CHANCE = 0.3;
// Her smoke breaks are on a schedule: for a minute and a quarter every ten minutes by the clock.
const SMOKE_EVERY_MS = 10 * 60 * 1000;
const SMOKE_FOR_MS = 75 * 1000;
const pick = (items) => items[Math.floor(Math.random() * items.length)];
export function tendFrontDesk(list, now) {
    const her = list.find(w => w.kind === 'receptionist');
    if (!her || isHeld(her, now))
        return list;
    const isExpecting = list.some(w => w.kind === 'agent' && w.station === 'reception' && !isSettled(w, now));
    const isAtDesk = her.station === 'front-desk';
    if (isExpecting && !isAtDesk)
        return goTo(list, her, 'front-desk', FRONT_DESK, 'desk', 20000, now);
    const breakLeft = SMOKE_FOR_MS - (now % SMOKE_EVERY_MS);
    if (breakLeft > 10000 && !isExpecting && her.station !== 'smoke-break') {
        return goTo(list, her, 'smoke-break', ERRANDS['smoke-break'][0], 'smoke', breakLeft, now);
    }
    if (!isSettled(her, now) || now < (her.nextMoveAt ?? 0))
        return list;
    if (!isAtDesk)
        return goTo(list, her, 'front-desk', FRONT_DESK, pick(DESK_POSES), 15000 + Math.random() * 20000, now);
    if (isExpecting || Math.random() > ERRAND_CHANCE) {
        return list.map(w => (w.id === her.id ? { ...w, pose: pick(DESK_POSES), nextMoveAt: now + 15000 + Math.random() * 15000 } : w));
    }
    const errand = pick(ERRAND_LIST);
    const sent = goTo(list, her, errand.station, pick(ERRANDS[errand.station]), errand.pose, errand.stay, now);
    return errand.pose === 'feed' ? callTheCat(sent, now) : sent;
}
function goTo(list, her, station, spot, pose, stay, now) {
    const path = planPath(her, spot, now);
    const slot = Math.max(0, STATIONS[station].spots.indexOf(spot));
    return list.map(w => (w.id === her.id ? { ...w, station, slot, pose, path, departedAt: now, nextMoveAt: now + travelSeconds(path) * 1000 + stay } : w));
}
// When she shakes the kibble bag, the cat comes running (unless it's fast asleep).
function callTheCat(list, now) {
    const cat = list.find(w => w.kind === 'cat');
    if (!cat || cat.pose === 'sleep')
        return list;
    const path = planPath(cat, STATIONS['cat-food'].spots[0], now);
    return list.map(w => (w.id === cat.id ? { ...w, station: 'cat-food', slot: 0, pose: 'eat', path, departedAt: now, nextMoveAt: now + travelSeconds(path) * 1000 + 12000 } : w));
}
const isOnBreak = (w) => w.station === 'boss-lounge' || w.station === 'games';
// Now and then a Claude spends its break in the game room with the agents instead of in its garden.
const GAME_ROOM_BREAK_CHANCE = 0.35;
const GAME_ROOM_STAY_MS = 20000;
// Claude works in its lair most of the time, but now and then uses the shared rooms like everyone else, running
// down the hall to get there. While it keeps doing the same kind of thing it stays where it is.
const SHARED_ROOM_CHANCE = 0.4;
export function chooseStation(list, id, tool, kind, command = '') {
    const own = stationForTool(tool, kind, command);
    if (kind !== 'manager')
        return own;
    if (own === 'boss-council')
        return own;
    const agents = stationForTool(tool, 'agent', command);
    const shared = agents === 'council' ? 'boss-council' : agents;
    const current = list.find(w => w.id === id)?.station;
    if (current === own || current === shared)
        return current;
    return Math.random() < SHARED_ROOM_CHANCE ? shared : own;
}
// Sends Claude to a different spot in the lounge than the one it's at, or now and then off to the game room, and
// sets when it'll move on again. Straight after work it heads for a seat (the sofa or the lounger) and sits a good
// while with its tea.
export function rest(list, id, now, isAfterWork = false) {
    if (!isAfterWork && Math.random() < GAME_ROOM_BREAK_CHANCE) {
        return moveWorker(list, id, 'games', now).map(w => (w.id === id ? { ...w, isLeaving: false, nextMoveAt: now + travelSeconds(w.path) * 1000 + GAME_ROOM_STAY_MS } : w));
    }
    const spots = STATIONS['boss-lounge'].spots;
    return list.map(w => {
        if (w.id !== id)
            return w;
        const choices = spots.map((_, i) => i).filter(i => (w.station !== 'boss-lounge' || i !== w.slot) && (!isAfterWork || spots[i].isSeat));
        const slot = choices[Math.floor(Math.random() * choices.length)];
        const chosen = spots[slot];
        const aside = chosen.isSeat ? 0 : (w.offset ?? 0);
        const path = planPath(w, { ...chosen, at: p(chosen.at.x + aside, chosen.at.y, chosen.at.wait) }, now);
        const stay = spots[slot].isSeat ? 30000 + Math.random() * 30000 : 10000 + Math.random() * 15000;
        return { ...w, station: 'boss-lounge', slot, path, departedAt: now, isLeaving: false, nextMoveAt: now + travelSeconds(path) * 1000 + stay };
    });
}
export function roamCat(list, cat, now) {
    const players = list.filter(w => w.kind === 'agent' && w.station === 'games' && !w.isLeaving && isSettled(w, now));
    const friend = players[Math.floor(Math.random() * players.length)];
    const canPet = friend && now - (cat.petAt ?? 0) > PET_COOLDOWN_MS && Math.random() < 0.3;
    if (friend && canPet) {
        const spot = STATIONS.games.spots[friend.slot % STATIONS.games.spots.length];
        const end = friend.path[friend.path.length - 1];
        const path = planPath(cat, { at: p(end.x + 8, end.y + 3, 5), via: spot.via }, now);
        const arrival = now + travelSeconds(path) * 1000 - 5000;
        return list.map(w => {
            if (w.id === cat.id)
                return { ...w, station: 'games', pose: undefined, path, departedAt: now, petAt: arrival, nextMoveAt: now + travelSeconds(path) * 1000 + 3000 };
            if (w.id === friend.id)
                return { ...w, petAt: arrival, petUntil: arrival + 5000 };
            return w;
        });
    }
    const chore = pickChore();
    if (chore) {
        const spots = STATIONS[chore.station].spots;
        const slot = Math.floor(Math.random() * spots.length);
        const path = planPath(cat, spots[slot], now);
        return list.map(w => (w.id === cat.id ? { ...w, station: chore.station, slot, pose: chore.pose, path, departedAt: now, nextMoveAt: now + travelSeconds(path) * 1000 + chore.stay } : w));
    }
    const isHome = Math.random() < 0.2;
    const station = isHome ? 'cat-bed' : CAT_ROAMS[Math.floor(Math.random() * CAT_ROAMS.length)];
    const spots = STATIONS[station].spots;
    const base = spots[Math.floor(Math.random() * spots.length)];
    const spot = isHome ? base : { at: p(base.at.x + 6, base.at.y + 6, 2 + Math.random() * 4), via: base.via };
    const path = planPath(cat, spot, now);
    // Going home to its cushion in the garden means a nap there.
    const stay = isHome ? 25000 + Math.random() * 15000 : 6000 + Math.random() * 10000;
    return list.map(w => (w.id === cat.id ? { ...w, station, pose: isHome ? 'sleep' : undefined, path, departedAt: now, nextMoveAt: now + travelSeconds(path) * 1000 + stay } : w));
}
const CHORES = [
    { station: 'cat-food', pose: 'eat', stay: 9000, chance: 0.12 },
    { station: 'cat-water', pose: 'drink', stay: 6000, chance: 0.08 },
    { station: 'cat-post', pose: 'scratch', stay: 6500, chance: 0.1 },
    { station: 'cat-desk', pose: 'scratch', stay: 5000, chance: 0.08 },
    { station: 'cat-door', pose: 'meow', stay: 8000, chance: 0.07 },
    { station: 'cat-nap', pose: 'sleep', stay: 25000 + Math.random() * 15000, chance: 0.14 },
];
function pickChore() {
    let roll = Math.random();
    for (const chore of CHORES) {
        if (roll < chore.chance)
            return chore;
        roll -= chore.chance;
    }
    return undefined;
}
export function hash(text) {
    let h = 0;
    for (const c of text)
        h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return h;
}
// Marks someone as in the middle of a turn (an agent from its start to its finish, Claude for each of its turns),
// so pauses to think aren't taken for idling.
export function setInTurn(list, id, inTurn) {
    return list.map(w => (w.id === id ? { ...w, inTurn } : w));
}
export function setOffset(list, id, offset) {
    return list.map(w => (w.id === id ? { ...w, offset } : w));
}
// Demos from the page: send Claude, the cat or Vera to do one particular thing, held there long enough to watch
// before their usual routine takes over again.
const DEMO_HOLD_MS = 25000;
export const CLAUDE_DEMOS = {
    throne: { station: 'boss-throne' }, command: { station: 'boss-monitors' }, console: { station: 'boss-console' },
    archive: { station: 'boss-archive' }, wartable: { station: 'boss-wartable' }, desk: { station: 'boss-desk' },
    council: { station: 'boss-council' }, tea: { station: 'boss-lounge', hold: 40000 }, games: { station: 'games' }, home: { station: 'exit' },
};
export const CAT_DEMOS = {
    eat: { station: 'cat-food', pose: 'eat' }, drink: { station: 'cat-water', pose: 'drink' }, post: { station: 'cat-post', pose: 'scratch' },
    desk: { station: 'cat-desk', pose: 'scratch' }, door: { station: 'cat-door', pose: 'meow' }, nap: { station: 'cat-nap', pose: 'sleep', hold: 40000 },
    garden: { station: 'cat-bed', pose: 'sleep', hold: 40000 }, wander: { station: 'library' },
};
export const VERA_DEMOS = {
    desk: { station: 'front-desk', pose: 'desk' }, phone: { station: 'front-desk', pose: 'phone' }, stamp: { station: 'front-desk', pose: 'stamp' },
    coffee: { station: 'errand-coffee', pose: 'coffee' }, water: { station: 'errand-water', pose: 'water' }, tidy: { station: 'errand-tidy', pose: 'tidy' },
    feed: { station: 'errand-feed', pose: 'feed' }, post: { station: 'errand-post', pose: 'deliver' }, files: { station: 'errand-files', pose: 'deliver' },
    smoke: { station: 'smoke-break', pose: 'smoke', hold: 40000 },
};
export function demo(list, id, what, now) {
    const w = list.find(o => o.id === id);
    if (!w)
        return list;
    const demos = w.kind === 'cat' ? CAT_DEMOS : w.kind === 'receptionist' ? VERA_DEMOS : CLAUDE_DEMOS;
    const chosen = demos[what];
    if (!chosen)
        return list;
    const isLeaving = chosen.station === 'exit';
    const moved = w.kind === 'manager'
        ? (chosen.station === 'boss-lounge' ? rest(list, id, now, true) : moveWorker(list, id, chosen.station, now, isLeaving))
        : list.map(o => {
            if (o.id !== id)
                return o;
            const spots = STATIONS[chosen.station].spots;
            const slot = chosen.slot ?? Math.floor(Math.random() * spots.length);
            const path = planPath(o, spots[slot], now);
            return { ...o, station: chosen.station, slot, pose: chosen.pose, path, departedAt: now };
        });
    const fed = what === 'feed' && w.kind === 'receptionist' ? callTheCat(moved, now) : moved;
    return remember(fed.map(o => {
        if (o.id !== id)
            return o;
        const until = now + travelSeconds(o.path) * 1000 + (chosen.hold ?? DEMO_HOLD_MS);
        return { ...o, demoUntil: until, nextMoveAt: until, lastActiveAt: now };
    }), list);
}

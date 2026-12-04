// Walking: planning a path to a spot from wherever someone is mid-walk, and where they are at any moment.
// Positions are worked out from the path and the time it was started, so every drawing agrees.
import { HALL_Y, STATIONS, p } from './layout.js';
export const SPEED = 55;
// Sends a worker to the first free spot at a station, starting from wherever it is mid-walk, so it never jumps.
export function moveWorker(list, id, station, now, isLeaving = false) {
    return list.map(w => {
        if (w.id !== id || (w.station === station && w.isLeaving === isLeaving))
            return w;
        const spots = STATIONS[station].spots;
        const taken = list.filter(o => o.id !== id && o.station === station && !o.isLeaving).map(o => o.slot);
        const free = spots.findIndex((_, i) => !taken.includes(i));
        const slot = free >= 0 ? free : taken.length;
        const base = spots[slot % spots.length];
        const nudge = Math.floor(slot / spots.length) * 5;
        const aside = base.isSeat ? 0 : (w.offset ?? 0);
        const spot = { at: p(base.at.x + nudge + aside, base.at.y, base.at.wait), via: base.via };
        return { ...w, station, slot, path: planPath(w, spot, now), departedAt: now, isLeaving };
    });
}
export const isJunction = (q) => q.y === HALL_Y;
// Goes on to the next hall point ahead, or retraces its steps back to the last one, then follows the new spot's way in.
// Someone still clocking in finishes at reception first.
export function planPath(w, spot, now) {
    const { at, rest, waitLeft } = positionAt(w, now);
    const here = p(at.x, at.y, waitLeft);
    const isClockingIn = w.station === 'reception' && (rest.length > 0 || waitLeft > 0);
    const walked = w.path.slice(0, w.path.length - rest.length);
    const ahead = rest.findIndex(isJunction);
    const behind = walked.map(isJunction).lastIndexOf(true);
    const lead = isClockingIn
        ? [...rest, ...[...STATIONS.reception.spots[0].via].reverse()]
        : ahead >= 0
            ? rest.slice(0, ahead + 1)
            : behind >= 0
                ? walked.slice(behind).reverse().map(q => p(q.x, q.y))
                : [];
    const points = [here, ...lead, ...spot.via, spot.at];
    const path = [];
    for (const q of points) {
        const last = path[path.length - 1];
        if (last && last.x === q.x && last.y === q.y)
            path[path.length - 1] = p(q.x, q.y, (last.wait ?? 0) + (q.wait ?? 0));
        else
            path.push(q);
    }
    return path;
}
export function positionAt(w, now) {
    let t = Math.max(0, (now - w.departedAt) / 1000);
    const first = w.path[0];
    if (t < (first.wait ?? 0))
        return { at: p(first.x, first.y), rest: w.path.slice(1), waitLeft: first.wait - t };
    t -= first.wait ?? 0;
    for (let i = 1; i < w.path.length; i++) {
        const a = w.path[i - 1];
        const b = w.path[i];
        const walk = Math.hypot(b.x - a.x, b.y - a.y) / SPEED;
        if (t < walk) {
            const f = t / walk;
            return { at: p(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f), rest: w.path.slice(i), waitLeft: 0 };
        }
        t -= walk;
        if (t < (b.wait ?? 0))
            return { at: p(b.x, b.y), rest: w.path.slice(i + 1), waitLeft: b.wait - t };
        t -= b.wait ?? 0;
    }
    const last = w.path[w.path.length - 1];
    return { at: p(last.x, last.y), rest: [], waitLeft: 0 };
}
// The same walk as positionAt, step for step, without building the position: the routine asks this of everyone
// on every tick.
export function isSettled(w, now) {
    let t = Math.max(0, (now - w.departedAt) / 1000);
    if (t < (w.path[0].wait ?? 0))
        return false;
    t -= w.path[0].wait ?? 0;
    for (let i = 1; i < w.path.length; i++) {
        const a = w.path[i - 1];
        const b = w.path[i];
        const walk = Math.hypot(b.x - a.x, b.y - a.y) / SPEED;
        if (t < walk)
            return false;
        t -= walk;
        if (t < (b.wait ?? 0))
            return false;
        t -= b.wait ?? 0;
    }
    return true;
}
export function travelSeconds(path) {
    return path.reduce((sum, q, i) => sum + (q.wait ?? 0) + (i > 0 ? Math.hypot(q.x - path[i - 1].x, q.y - path[i - 1].y) / SPEED : 0), 0);
}

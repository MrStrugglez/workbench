// The room guide the page shows while Ctrl (⌘ on a Mac) is held: the office dimmed, each room outlined, its name
// in the middle and a short list of what gets done there. It's drawn once into rooms.svg, the same size as the
// scene, so it lines up with the building however the page is zoomed.
import { BUILDING_H, H, OUTSIDE_LEFT, W, escape } from './kit.js';
// What sends people to each room, in plain words (see TOOL_STATIONS, SHELL_STATIONS and MANAGER_STATIONS in
// layout.ts).
const ROOMS = [
    { name: 'LIBRARY', x: 6, y: 140, w: 85, h: 143, actions: ['📖 Reading files', '🔍 Searching code', '🗂️ Finding files', '📜 Git history', '🐚 Shell reads'] },
    { name: 'GAME ROOM', x: 96, y: 6, w: 131, h: 118, actions: ['🎮 Couch games', '🧩 Jigsaw puzzle', '🎯 Darts', '🕹️ Arcade', '☕ Breaks between jobs'] },
    { name: 'NET OPS', x: 232, y: 6, w: 97, h: 113, actions: ['🌐 Web searches', '🔗 Reading web pages', '🧩 Loading tools', '🔌 Connected apps', '🦊 GitLab & GitHub'] },
    { name: 'SERVERS', x: 334, y: 6, w: 97, h: 113, actions: ['⚙️ Builds & tests', '▶️ Running scripts', '📡 Watching tasks', '🛑 Stopping tasks'] },
    { name: 'LOBBY', x: 6, y: 6, w: 85, h: 118, actions: ['🪪 Agents clock in', '🤖 Vera\'s front desk', '🐱 Cat food & water'] },
    { name: 'DESKS', x: 96, y: 140, w: 131, h: 143, actions: ['✏️ Editing files', '📝 Writing files', '🐚 Shell changes', '💾 Commits'] },
    { name: 'COUNCIL', x: 232, y: 140, w: 199, h: 143, actions: ['✅ Planning & to-dos', '🧰 Using skills', '📜 Handing in reports', '❓ Asking you questions', '📣 Claude briefs agents'] },
    { name: 'CLAUDE HQ', x: 436, y: 6, w: 118, h: 276, actions: ['😈 Throne: asking you', '👑 Throne: watching agents', '📖 Archive: reading', '⌨️ Desk: editing', '⚙️ Doom console: running', '🌐 Command desk: the web', '📝 War table: planning', '🚪 Grand door to the council'] },
    { name: 'GARDEN', x: 436, y: 288, w: 118, h: 64, actions: ['🍵 Claude takes tea', '🐱 Cat naps'] },
];
const NAME_SIZE = 8;
const LINE_SIZE = 5.4;
const LINE_GAP = 7.2;
const PAD = 5;
// A panel tucked into the room's top-left corner: the name, a gold rule, then one action per line, all left-aligned.
function room({ name, x, y, w, h, actions }) {
    const widest = Math.max(name.length * NAME_SIZE * 0.78, ...actions.map(a => a.length * LINE_SIZE * 0.56)) + PAD * 2;
    const panelW = Math.min(w - 8, widest);
    const panelH = NAME_SIZE + 7 + actions.length * LINE_GAP + PAD;
    const left = x + 4;
    const top = y + 4;
    const text = (ty, size, body, fill, weight, spacing = 0) => `<text x="${left + PAD}" y="${ty}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing}" fill="${fill}">${escape(body)}</text>`;
    return (`<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="3" fill="none" stroke="#e0b84a" stroke-width="1" stroke-dasharray="3 2"/>` +
        `<rect x="${left}" y="${top}" width="${panelW}" height="${Math.min(panelH, h - 8)}" rx="3" fill="#0d0c11" opacity="0.92" stroke="#e0b84a" stroke-width="0.6"/>` +
        text(top + PAD + NAME_SIZE - 1.5, NAME_SIZE, name, '#ffe9a8', 800, 1.4) +
        `<rect x="${left + PAD}" y="${top + PAD + NAME_SIZE + 1}" width="${panelW - PAD * 2}" height="0.5" fill="#e0b84a" opacity="0.7"/>` +
        actions.map((action, i) => text(top + PAD + NAME_SIZE + 5.6 + (i + 1) * LINE_GAP - 1.8, LINE_SIZE, action, '#f4f1ea', 500)).join(''));
}
export function drawRoomGuide() {
    const fullWidth = W + OUTSIDE_LEFT;
    return (`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-OUTSIDE_LEFT} 0 ${fullWidth} ${H}" width="${fullWidth}" height="${H}" font-family="'Segoe UI', -apple-system, Verdana, sans-serif">` +
        `<rect x="${-OUTSIDE_LEFT}" y="0" width="${fullWidth}" height="${H}" fill="#08070b" opacity="0.62"/>` +
        `<rect x="0" y="0" width="${W}" height="${BUILDING_H}" fill="none" stroke="#e0b84a" stroke-width="0.6" opacity="0.4"/>` +
        ROOMS.map(room).join('') +
        `</svg>`);
}

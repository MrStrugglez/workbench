// The floor plan: where each station's spots are, how to walk in to them from the hall, and which station
// each kind of tool call sends someone to.
import { shellKind } from './activity.js';
export const HALL_Y = 132;
export const LAIR_SHIFT = 80;
export const LAIR_HUB = { x: 392 + LAIR_SHIFT, y: HALL_Y };
// Off the left edge of the picture, up the garden path from the front door.
export const DOOR_OUTSIDE = { x: -62, y: HALL_Y };
export const p = (x, y, wait) => (wait ? { x, y, wait } : { x, y });
// A room's spots are reached through its door: in from the hall, then along a clear lane to the spot.
export const room = (doorX, laneY, spots) => spots.map(at => ({ at, via: [p(doorX, HALL_Y), p(doorX, laneY)] }));
export const straight = (at, emoji) => ({ at, via: [p(at.x, HALL_Y)], ...(emoji ? { emoji } : {}) });
export const shifted = (q) => p(q.x + LAIR_SHIFT, q.y, q.wait);
export const lair = (emoji, at, ...via) => ({ emoji, spots: [{ at: shifted(at), via: [LAIR_HUB, ...via.map(shifted)] }] });
// A station whose spot is a seat: whoever's there sinks into it rather than standing on it.
export const seated = (station) => ({ ...station, spots: station.spots.map(spot => ({ ...spot, isSeat: true })) });
// A place to rest in the rainforest lounge, reached through the lair and out of the garden door.
export const gardenSpot = (emoji, x, y, isSeat = false) => ({ at: shifted(p(x, y)), via: [LAIR_HUB, shifted(p(440, 170)), shifted(p(440, 300))], emoji, isSeat });
// Council chairs sit in a ring round the table; the far side is reached along lanes beside the rug.
export const COUNCIL_CENTRE = { x: 331, y: 214 };
export const COUNCIL_DOOR = [p(331, HALL_Y), p(331, 160)];
export const COUNCIL = [
    { at: p(331, 174), via: COUNCIL_DOOR },
    { at: p(303, 186), via: [...COUNCIL_DOOR, p(303, 160)] },
    { at: p(359, 186), via: [...COUNCIL_DOOR, p(359, 160)] },
    { at: p(291, 214), via: [...COUNCIL_DOOR, p(263, 160), p(263, 214)] },
    { at: p(303, 242), via: [...COUNCIL_DOOR, p(263, 160), p(263, 242)] },
    { at: p(359, 242), via: [...COUNCIL_DOOR, p(399, 160), p(399, 242)] },
    { at: p(331, 254), via: [...COUNCIL_DOOR, p(263, 160), p(263, 270), p(331, 270)] },
];
// The game room's activities all work for one person or several: a couch in front of a big TV for console games,
// a jigsaw puzzle table, darts and two arcade machines. The couch is reached along the front of it, from the left.
export const COUCH_SEATS = [140, 156, 172];
export const PUZZLE_CENTRE = { x: 161, y: 88 };
const couch = (x) => ({ at: p(x, 66), via: [p(126, HALL_Y), p(126, 50), p(x, 50)], emoji: '🎮', isSeat: true });
// Where the cat's beds are; the scene draws them here and the cat curls up on them.
export const CAT_BEDS = {
    library: { x: 13, y: 248 },
    servers: { x: 412, y: 100 },
};
// The receptionist's seat behind the front desk, which faces the way in from the front door, reached up the aisle by
// the lobby's right-hand wall; and the places her errands take her.
const AISLE = 84;
export const FRONT_DESK = { at: p(48, 44), via: [p(AISLE, HALL_Y), p(AISLE, 40), p(48, 40)] };
export const ERRANDS = {
    'errand-coffee': [{ at: p(112, 86), via: [p(112, HALL_Y)] }],
    'errand-water': [
        { at: p(18, 20), via: [p(AISLE, HALL_Y), p(AISLE, 30), p(18, 30)] },
        { at: p(107, 171), via: [p(103, HALL_Y), p(103, 171)] },
        { at: p(18, 190), via: [p(48, HALL_Y), p(48, 182), p(18, 182)] },
    ],
    'errand-files': [
        { at: p(106, 222), via: [p(103, HALL_Y), p(103, 222)] },
        { at: p(104, 261), via: [p(103, HALL_Y), p(103, 244), p(104, 252)] },
    ],
    // Out of the front door to the lamp-lit path for a smoke.
    'smoke-break': [{ at: p(-10, 204), via: [p(-8, HALL_Y), p(-8, 198)] }],
    'errand-tidy': [{ at: p(33, 112), via: [p(33, HALL_Y)] }],
    'errand-feed': [{ at: p(8, 31), via: [p(AISLE, HALL_Y), p(AISLE, 30), p(8, 30)] }],
    'errand-post': [139, 173, 207].map(x => ({ at: p(x, 196), via: [p(103, HALL_Y), p(103, 200), p(x, 200)] })),
};
export const STATIONS = {
    'front-desk': { emoji: '', spots: [FRONT_DESK] },
    ...Object.fromEntries(Object.entries(ERRANDS).map(([name, spots]) => [name, { emoji: '', spots }])),
    // New agents walk in from the hall to the front desk and clock in facing Vera.
    reception: { emoji: '🪪', spots: [{ at: p(48, 70, 2), via: [p(48, HALL_Y)] }] },
    // Reviewers spend most of their time reading, so the library seats ten: six at the shelves, two at the reading
    // desks and one in each armchair. In through the door from the hall, then along a lane to the spot.
    library: {
        emoji: '📖',
        spots: [
            ...room(48, 182, [p(18, 180), p(78, 180)]),
            ...room(48, 246, [p(30, 248), p(44, 248), p(58, 248), p(72, 248)]),
            ...room(48, 208, [p(34, 208), p(62, 208)]),
            ...room(48, 231, [p(16, 231), p(80, 231)]).map(spot => ({ ...spot, isSeat: true })),
        ],
    },
    web: { emoji: '🌐', spots: room(280, 52, [p(250, 36), p(280, 42), p(310, 36)]) },
    servers: { emoji: '⚙️', spots: room(383, 58, [p(347, 44), p(365, 52), p(383, 44), p(401, 52), p(419, 44)]) },
    council: { emoji: '📜', spots: COUNCIL },
    desk: {
        emoji: '⌨️',
        spots: [
            ...[139, 173, 207].map(x => straight(p(x, 166))),
            ...[139, 173, 207].map(x => ({ at: p(x, 212), via: [p(103, HALL_Y), p(103, 200), p(x, 200)] })),
            ...[139, 173, 207].map(x => ({ at: p(x, 252), via: [p(103, HALL_Y), p(103, 244), p(x, 244)] })),
        ],
    },
    games: {
        emoji: '🎲',
        spots: [
            couch(COUCH_SEATS[0]), straight(p(113, 30), '🎯'), straight(p(199, 30), '🕹️'),
            couch(COUCH_SEATS[1]), { at: p(145, 88), via: [p(126, HALL_Y), p(126, 88)], emoji: '🧩' }, straight(p(215, 30), '🕹️'),
            couch(COUCH_SEATS[2]), { at: p(177, 88), via: [p(190, HALL_Y), p(190, 88)], emoji: '🧩' },
        ],
    },
    exit: { emoji: '', spots: [{ at: DOOR_OUTSIDE, via: [p(10, HALL_Y)] }] },
    'boss-throne': seated(lair('😈', p(406, 30), p(406, HALL_Y))),
    'boss-desk': seated(lair('⌨️', p(408, 270), p(440, 170), p(440, 270))),
    'boss-archive': lair('📖', p(378, 258), p(382, HALL_Y), p(382, 250)),
    'boss-monitors': seated(lair('🌐', p(390, 84))),
    'boss-console': lair('⚙️', p(378, 166), p(378, HALL_Y)),
    // Claude's own way into the council: through the lair's grand door to its chair at the head of the table.
    'boss-council': { emoji: '📣', spots: [{ at: p(377, 214), via: [LAIR_HUB, p(458, HALL_Y), p(458, 214)], isSeat: true }] },
    'boss-wartable': lair('📝', p(406, 188)),
    'boss-lounge': {
        emoji: '🍵',
        spots: [
            gardenSpot('🍵', 424, 318, true), gardenSpot('😌', 447, 311, true), gardenSpot('🐟', 396, 330),
            gardenSpot('☕', 430, 338), gardenSpot('🌴', 456, 306), gardenSpot('💧', 392, 306),
        ],
    },
    'cat-bed': lair('', p(462, 334), p(440, 170), p(440, 300)),
    // The cat's corner of the lobby, behind the front desk: food and water bowls and a scratching post. It also scratches
    // the end of a desk now and then, and meows at the front door.
    'cat-food': { emoji: '', spots: [{ at: p(16, 30), via: [p(AISLE, HALL_Y), p(AISLE, 30), p(16, 30)] }] },
    'cat-water': { emoji: '', spots: [{ at: p(26, 30), via: [p(AISLE, HALL_Y), p(AISLE, 30), p(26, 30)] }] },
    'cat-post': { emoji: '', spots: [{ at: p(72, 34), via: [p(AISLE, HALL_Y), p(AISLE, 34), p(72, 34)] }] },
    'cat-desk': { emoji: '', spots: [139, 173, 207].map(x => ({ at: p(x, 196), via: [p(103, HALL_Y), p(103, 200), p(x, 200)] })) },
    'cat-door': { emoji: '', spots: [{ at: p(14, HALL_Y), via: [] }] },
    // Beds the cat naps in: a cosy corner of the library and the warm spot by the server racks (its cushion in the
    // garden is a bed too).
    'cat-nap': {
        emoji: '',
        spots: [
            { at: p(CAT_BEDS.library.x, CAT_BEDS.library.y), via: [p(48, HALL_Y), p(48, 246), p(CAT_BEDS.library.x, 246)] },
            { at: p(CAT_BEDS.servers.x, CAT_BEDS.servers.y), via: [p(383, HALL_Y), p(383, 100)] },
        ],
    },
};
export const TOOL_STATIONS = {
    Read: 'library', Grep: 'library', Glob: 'library', LSP: 'library',
    Edit: 'desk', Write: 'desk', NotebookEdit: 'desk',
    Monitor: 'servers', TaskStop: 'servers',
    WebSearch: 'web', WebFetch: 'web', ToolSearch: 'web',
    TodoWrite: 'plan', Skill: 'plan', ReportFindings: 'plan', StructuredOutput: 'plan', SubagentHandback: 'plan',
    EnterPlanMode: 'plan', ExitPlanMode: 'plan',
    Agent: 'brief', Workflow: 'brief', SendMessage: 'brief', AskUserQuestion: 'talk',
};
export const MANAGER_STATIONS = {
    library: 'boss-archive', desk: 'boss-desk', servers: 'boss-console', web: 'boss-monitors', plan: 'boss-wartable', talk: 'boss-throne', brief: 'boss-council',
};
export const CAT_ROAMS = ['library', 'servers', 'web', 'desk', 'games', 'council', 'reception'];
// Shell commands go where their work belongs: reading and searching to the library, changing files to the desks,
// the web and code hosts to net ops, and builds, tests and scripts to the server room.
const SHELL_STATIONS = { read: 'library', search: 'library', edit: 'desk', web: 'web', run: 'servers' };
export function stationForTool(tool, kind, command = '') {
    const isShell = tool === 'Bash' || tool === 'PowerShell';
    const station = isShell
        ? SHELL_STATIONS[shellKind(command)]
        : (TOOL_STATIONS[tool] ?? (tool.startsWith('mcp__') ? 'web' : tool.startsWith('Task') ? 'plan' : 'desk'));
    if (kind === 'manager')
        return MANAGER_STATIONS[station];
    return station === 'plan' || station === 'talk' || station === 'brief' ? 'council' : station;
}

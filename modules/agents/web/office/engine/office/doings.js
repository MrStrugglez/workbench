// What the cat and Vera are up to, in plain words: for their hover cards and for the short history of their last few
// activities that the page shows when you click them.
export const CAT_PLACES = {
    library: 'the library', servers: 'the server room', web: 'net ops', desk: 'the desks', games: 'the game room',
    council: 'the council chamber', reception: 'the lobby', 'cat-bed': 'its cushion in the garden', 'cat-food': 'its food bowl',
    'cat-water': 'its water bowl', 'cat-post': 'its scratching post', 'cat-desk': 'the desks', 'cat-door': 'the front door', 'cat-nap': 'a bed',
};
const NAP_SPOTS = ['in its bed in the library', 'in its bed by the warm server racks'];
export function whatTheCatIsDoing(cat) {
    switch (cat.pose) {
        case 'sleep': return cat.station === 'cat-bed' ? 'Curled up asleep on its cushion in the garden' : `Curled up asleep ${NAP_SPOTS[cat.slot] ?? 'in a bed'}`;
        case 'eat': return 'Munching kibble in the lobby';
        case 'drink': return 'Lapping up water in the lobby';
        case 'scratch': return cat.station === 'cat-desk' ? "Scratching the end of a desk (it knows it shouldn't)" : 'Sharpening its claws on the scratching post';
        case 'meow': return 'Meowing at the front door to be let out';
    }
    if (cat.station === 'games')
        return 'Getting a scratch behind the ears';
    return `Sniffing around ${CAT_PLACES[cat.station] ?? 'the office'}`;
}
export const VERA_PLACES = {
    'errand-coffee': 'make a coffee', 'errand-water': 'water the plants', 'errand-tidy': 'tidy the waiting area',
    'errand-feed': 'feed the cat', 'errand-post': 'drop off the post', 'errand-files': 'do some filing', 'smoke-break': 'have a smoke outside',
};
export function whatVeraIsDoing(pose) {
    switch (pose) {
        case 'phone': return 'On the phone: "Claude HQ, how may I help?"';
        case 'stamp': return 'Stamping visitor passes at the front desk';
        case 'coffee': return 'Making herself a coffee';
        case 'water': return 'Watering the plants';
        case 'tidy': return 'Dusting and tidying the waiting area';
        case 'feed': return 'Feeding the cat (it came running)';
        case 'deliver': return 'Dropping the post off and doing some filing';
        case 'smoke': return 'Vera is outside having a smoke 🚬';
        default: return 'Typing away at the front desk, ready to welcome new agents';
    }
}
// Adds a line to someone's history when what they're doing has changed, keeping the last five.
export function remember(list, before) {
    let isChanged = false;
    const remembered = list.map(w => {
        if (w.kind !== 'cat' && w.kind !== 'receptionist')
            return w;
        const was = before.find(o => o.id === w.id);
        if (was && was.station === w.station && was.pose === w.pose)
            return w;
        const line = w.kind === 'cat' ? whatTheCatIsDoing(w) : whatVeraIsDoing(w.pose);
        if (w.recent[0] === line)
            return w;
        isChanged = true;
        return { ...w, recent: [line, ...w.recent].slice(0, 5) };
    });
    // Nothing new to remember keeps the same list, so a quiet tick isn't taken for a change and republished.
    return isChanged ? remembered : list;
}

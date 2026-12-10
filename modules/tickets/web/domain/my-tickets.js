// My tickets as the page shows them: the states' and groups' names, filtering, which row is chosen, and the words of a hover
// (docs/ticket-revamp/specs/my-tickets.md, "Rules"). A row is one ticket of /api/my-tickets; its state, next step, group and the
// order of the rows are the server's and never worked out here.

(() => {
  const STATES = ['assigned', 'progress', 'review', 'merged'];
  const STATE_NAMES = { assigned: 'Assigned', progress: 'In progress', review: 'In review', merged: 'Merged' };
  const GROUPS = [['yours', 'Your turn'], ['claude', 'Claude’s turn'], ['waiting', 'Waiting'], ['assigned', 'Assigned'], ['merged', 'Merged']];
  const TURNS = { you: 'your turn', claude: 'claude', others: 'waiting' };

  const projectOf = (row) => row.project.split('/').pop();
  const lines = (row) => row.next.lines.map((line) => line.text);
  const kindOf = (row) => row.next.lines[0]?.kind || null;
  const more = (row) => Math.max(0, row.next.lines.length - 1);
  const about = (row) => [`#${row.iid} ${row.title}`, ...(row.next.lines.length ? ['', ...lines(row)] : [])].join('\n');

  // Filtering: every word somewhere in the ticket's text, without regard to capitals.
  const words = (typed) => typed.toLowerCase().split(/\s+/).filter(Boolean);
  const textOf = (row) => [`#${row.iid}`, row.title, projectOf(row), STATE_NAMES[row.state], ...lines(row), TURNS[row.next.who] || 'waiting',
    row.running ? `running ${row.running}` : ''].join(' ').toLowerCase();
  const has = (text, typed) => words(typed).every((word) => text.includes(word));
  const matches = (row, typed) => has(textOf(row), typed);
  const matchesFree = (ticket, typed) => has(`#${ticket.iid} ${ticket.title} ${projectOf(ticket)}`.toLowerCase(), typed);

  // The row typing chooses: the ticket whose number was typed, else the first that isn't open already.
  function chosenFor(rows, typed, openKey) {
    const numbers = new Set(words(typed).map((word) => word.replace(/^#/, '')));
    const found = rows.find((row) => numbers.has(String(row.iid))) || rows.find((row) => row.key !== openKey) || rows[0];
    return found?.key || null;
  }

  // A text in pieces, the ones that were typed marked: [{ text, found }].
  function pieces(text, typed) {
    const wanted = words(typed).sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!wanted.length) return [{ text, found: false }];
    return text.split(new RegExp(`(${wanted.join('|')})`, 'i')).map((piece, n) => ({ text: piece, found: n % 2 === 1 })).filter((piece) => piece.text);
  }

  // The one after (or before) a key, round at the ends.
  const beside = (keys, key, by) => keys[(keys.indexOf(key) + by + keys.length) % keys.length];

  // The tickets stuck on you besides the open one: the strip names the first.
  const stuckBesides = (rows, openKey) => rows.filter((row) => row.group && row.next.stuck && row.key !== openKey);

  const toHand = (rows) => rows.filter((row) => row.group === 'merged' && kindOf(row) === 'hand').sort((a, b) => (a.mergedAt || '').localeCompare(b.mergedAt || ''));
  const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

  WB.tickets.my = { STATES, STATE_NAMES, GROUPS, projectOf, lines, kindOf, more, about, matches, matchesFree, chosenFor, pieces, beside, stuckBesides, toHand, listed };
})();

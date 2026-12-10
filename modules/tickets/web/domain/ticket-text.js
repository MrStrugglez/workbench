// A ticket's text as the page holds it while you change it (docs/ticket-revamp/specs/ticket.md). A part is one of the server's sections with
// `was`: its text on GitLab when you started, null for one you added. Cutting, joining and merging are the server's
// (server/domain/wb_description*.py); here is only what you changed and what it's called.

(() => {
  const FIELD_NAMES = { title: 'title', assignee: 'assignee', labels: 'labels', milestone: 'milestone', due: 'due date', column: 'board column' };
  const plain = (text) => text.replace(/\r\n/g, '\n');
  // Two values of a field: people and milestones are the same by their id, labels in any order.
  const bare = (value) => (Array.isArray(value) ? value.map((each) => each.name).sort().join('\n') : value?.id ?? (value || null));
  const isSame = (a, b) => bare(a) === bare(b);

  const partsOf = (sections) => sections.map(({ html, clash, added, ...section }) => ({ ...section, was: added ? null : section.body, ...(clash ? { clash } : {}) }));
  const nameOf = (part) => part.heading || 'Description';
  const isChanged = (part) => (part.was === null ? Boolean(part.body.trim()) : plain(part.body) !== plain(part.was));
  const textOf = (parts) => parts.map((part) => part.open + part.body + part.close).join('');

  // What the box holds becomes the part's text: without blank lines round it, and the very same text when nothing changed.
  function tidied(part, box) {
    const body = plain(box).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
    return part.was !== null && body === plain(part.was) ? part.was : body;
  }

  // text: { base, parts, count (how many there were) }. A section taken out counts as a change of the description.
  const tookOut = (text) => text.parts.filter((part) => part.was !== null).length < text.count;
  const textChanged = (text) => Boolean(text) && (text.parts.some(isChanged) || tookOut(text));
  function changedNames(text, fields) {
    const parts = text ? text.parts.filter((part) => part.kind !== 'fold' && isChanged(part)).map((part) => part.heading || 'description') : [];
    const names = [...(fields.title ? ['title'] : []), ...parts, ...(textChanged(text) && !parts.length ? ['description'] : []),
      ...Object.keys(fields).filter((name) => name !== 'title').map((name) => FIELD_NAMES[name])];
    return [...new Set(names)];
  }

  // Testing goes at the bottom, above the email a description was written from.
  function withTesting(parts) {
    const part = { key: 'new testing', kind: 'testing', heading: 'Testing', level: 2, open: '## Testing\n', body: '', close: '\n', was: null };
    const at = parts.length && parts[parts.length - 1].kind === 'fold' ? parts.length - 1 : parts.length;
    return [...parts.slice(0, at), part, ...parts.slice(at)];
  }
  const TESTING = 'new testing';

  // Choosing between two texts of a part; one of them may be that it's gone.
  function settled(parts, key, side) {
    return parts.flatMap((part) => {
      if (part.key !== key || !part.clash) return [part];
      const { clash, ...rest } = part;
      return clash[side] === null ? [] : [{ ...rest, body: clash[side] }];
    });
  }

  // With one more label. Of a scope (Priority::High) a ticket has only one, as on GitLab.
  const scopeOf = (label) => label.name.split('::').slice(0, -1).join('::');
  const withLabel = (labels, label) => [...labels.filter((each) => !scopeOf(label) || scopeOf(each) !== scopeOf(label)), label];

  const without = (all, ...keys) => Object.fromEntries(Object.entries(all).filter(([key]) => !keys.includes(key)));

  WB.tickets.words = { FIELD_NAMES, TESTING, plain, isSame, partsOf, nameOf, isChanged, textOf, tidied, textChanged, changedNames, withTesting, settled, withLabel, without };
})();

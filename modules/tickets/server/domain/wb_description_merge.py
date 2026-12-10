"""Saving a description someone else may have changed meanwhile (docs/ticket-revamp/specs/ticket.md, rule 3): section by section, between
the one you started from, yours and GitLab's. What only they changed is taken over, what only you changed is kept, and what both changed
stays as GitLab has it and is handed back with your text, for you to choose."""

from wb_description import cut, is_same, name_of, newline_of, plain, put_together


def merged(base_text, yours, theirs_text):
    """{ text: the description to write, conflicts: [{ heading, kind, yours: your section or None (you took it out), theirs: theirs or None }],
    tookOver: the headings only they changed }. `yours`: the sections cut from base_text, as you changed them."""
    base, theirs = cut(base_text), cut(theirs_text)
    if plain(base_text) == plain(theirs_text):
        # Only the line ends may differ, so the sections are the same ones.
        return {'text': put_together(yours, theirs, newline_of(theirs_text)), 'conflicts': [], 'tookOver': []}
    pairs = paired(base, theirs)
    mine = {section['key']: section for section in yours}
    known = {section['key'] for section in base}
    conflicts, took, result = [], [], {}
    for old in base:
        settle(old, mine.get(old['key']), pairs.get(old['key']), result, conflicts, took)
    their_new = [section for section in theirs if section['key'] not in {pair['key'] for pair in pairs.values()}]
    added = [section for section in yours if section['key'] not in known and section['body'].strip()]
    for section in their_new:
        twin = next((each for each in added if name_of(each) == name_of(section)), None)
        result[section['key']] = section
        if not twin:
            took.append(section)
            continue
        added.remove(twin)
        if plain(twin['body']) != plain(section['body']):
            conflicts.append(conflict(section, twin, section))
    order = in_order(base, yours, theirs, pairs, result, added)
    return {'text': put_together(order, theirs, newline_of(theirs_text)), 'conflicts': conflicts, 'tookOver': [title_of(section) for section in took]}


def settle(old, mine, theirs, result, conflicts, took):
    """One section of the description you started from: what's written of it goes into result, by GitLab's key."""
    if mine and is_same(mine, old):
        if theirs:
            result[theirs['key']] = theirs
        if not theirs or not is_alike(theirs, old):
            took.append(theirs or old)
    elif not theirs:
        if mine:
            conflicts.append(conflict(old, mine, None))
    elif plain(theirs['body']) != plain(old['body']):
        result[theirs['key']] = theirs
        if not mine or plain(mine['body']) != plain(theirs['body']):
            conflicts.append(conflict(old, mine, theirs))
    elif mine:
        named = mine if plain(theirs['open']) == plain(old['open']) else theirs
        result[theirs['key']] = {**theirs, 'heading': named['heading'], 'open': named['open'], 'body': mine['body']}


def conflict(section, yours, theirs):
    return {'heading': title_of(section), 'kind': section['kind'], 'yours': yours, 'theirs': theirs}


def title_of(section):
    return section['heading'] or 'Description'


def is_alike(a, b):
    return a['heading'] == b['heading'] and plain(a['body']) == plain(b['body'])


def paired(base, theirs):
    """{ key in base: the same section in theirs }: by heading, where one comes twice those with the same text first; then by text alone,
    which finds a section that only got another heading."""
    pairs, left = {}, list(theirs)

    def pair(is_it):
        for old in base:
            found = None if old['key'] in pairs else next((new for new in left if is_it(old, new)), None)
            if found:
                pairs[old['key']] = found
                left.remove(found)

    pair(lambda old, new: name_of(old) == name_of(new) and plain(old['body']) == plain(new['body']))
    pair(lambda old, new: name_of(old) == name_of(new))
    pair(lambda old, new: old['kind'] == new['kind'] and old['body'].strip() and plain(old['body']) == plain(new['body']))
    return pairs


def in_order(base, yours, theirs, pairs, result, added):
    """GitLab's order, or yours when only you moved sections; what you added goes where you put it."""
    names = {key: pair['key'] for key, pair in pairs.items()}
    in_both = lambda sections, name: [name(each) for each in sections if name(each) in set(names.values())]
    was = [names[old['key']] for old in base if old['key'] in names]
    now, mine = in_both(theirs, lambda each: each['key']), in_both(yours, lambda each: names.get(each['key']))
    order = [each['key'] for each in theirs if each['key'] in result]
    if now == was and mine != [key for key in was if key in mine]:
        order = moved(order, [key for key in mine if key in result])
    found = [result[key] for key in order]
    for section in added:
        place_added(found, section, yours, names)
    return found


def moved(order, mine):
    """The same places, taken by those sections in your order."""
    yours = iter(mine)
    return [next(yours) if key in mine else key for key in order]


def place_added(found, section, yours, names):
    """After the section it follows on your page; at the end when nothing GitLab has comes after it there."""
    at = next(n for n, each in enumerate(yours) if each is section)
    there = [each['key'] for each in found]
    name = lambda each: names.get(each['key'], each['key'])
    if any(each['key'] in names and name(each) in there for each in yours[at + 1:]):
        before = next((there.index(name(each)) for each in reversed(yours[:at]) if name(each) in there), -1)
        found.insert(before + 1, section)
    else:
        found.append(section)


def with_conflicts(text, conflicts):
    """The sections of a description as it was written, those in conflict with `clash`: { yours, theirs }, each a text or None for taken out."""
    sections = cut(text)
    for each in conflicts:
        yours, theirs = each['yours'], each['theirs']
        clash = {'yours': yours and yours['body'], 'theirs': theirs and theirs['body']}
        here = theirs and next((n for n, section in enumerate(sections) if name_of(section) == name_of(theirs) and is_alike(section, theirs)), None)
        if here is None:
            again = yours or theirs
            sections.append({**again, 'key': f"again {again['key']}", 'added': True, 'clash': clash})
        else:
            sections[here] = {**sections[here], 'clash': clash}
    return sections

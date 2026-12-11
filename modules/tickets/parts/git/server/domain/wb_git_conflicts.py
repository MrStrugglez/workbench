"""A merge's conflicts (docs/ticket-revamp/specs/git.md, rules 16 to 18): what a conflicted file holds, and when it counts as resolved.
Whoever resolved it isn't told: git doesn't know."""

from wb_git_files import LINK, SUBMODULE

START, BASE, MIDDLE, END = '<<<<<<<', '|||||||', '=======', '>>>>>>>'
TEXT, DELETED, BINARY, OTHER = 'text', 'deleted', 'binary', 'other'


def is_start(line):
    return line.startswith(START)


def is_end(line):
    return line.startswith(END)


def is_middle(line):
    return line.rstrip() == MIDDLE


def markers_left(text, sides=()):
    """Whether the text still has conflict markers at the start of a line. A line of ======= alone counts only when neither side has
    such a line of its own (a Markdown heading may)."""
    lines = text.split('\n')
    if any(is_start(line) or is_end(line) for line in lines):
        return True
    own = any(is_middle(line) for side in sides for line in side.split('\n'))
    return not own and any(is_middle(line) for line in lines)


def kind_of(ours, theirs, binary):
    """What sort of conflict a file has, by its two sides ((mode, blob) or None) and whether either is binary. Only `text` ones got
    markers from git; the others need a choice of one version."""
    if not ours or not theirs:
        return DELETED
    if {ours[0], theirs[0]} & {LINK, SUBMODULE}:
        return OTHER
    return BINARY if binary else TEXT


def is_resolved(unmerged, kind, left):
    """Rule 16: git no longer lists it as unmerged, or it had markers and its text has none left."""
    return not unmerged or (kind == TEXT and not left)


def regions(text):
    """The file as it is, in pieces: {lines, at} as they are, and {ours, base, theirs, at, oursName, theirsName} for each conflict.
    `at` is the number of the piece's first line in the file, as an editor counts them."""
    found, plain, number = [], [], 1
    lines = text.split('\n')
    if lines and lines[-1] == '':
        lines.pop()
    at = 0
    while at < len(lines):
        line = lines[at]
        block = is_start(line) and conflict_at(lines, at)
        if not block:
            plain.append(line)
            at += 1
            continue
        if plain:
            found.append({'lines': plain, 'at': number})
            number, plain = number + len(plain), []
        piece, used = block
        found.append({**piece, 'at': number})
        number, at = number + used, at + used
    if plain:
        found.append({'lines': plain, 'at': number})
    return found


def conflict_at(lines, at):
    """(the conflict that starts at this line, how many lines it takes), or None when it never ends."""
    parts, now = {'ours': [], 'base': None, 'theirs': []}, 'ours'
    for end in range(at + 1, len(lines)):
        line = lines[end]
        if line.startswith(BASE) and now == 'ours':
            now, parts['base'] = 'base', []
        elif is_middle(line) and now in ('ours', 'base'):
            now = 'theirs'
        elif is_end(line) and now == 'theirs':
            return {**parts, 'oursName': label(lines[at]), 'theirsName': label(line)}, end - at + 1
        else:
            parts[now].append(line)
    return None


def label(line):
    return line[len(START):].strip()


def count(text):
    """How many conflicts the text still has."""
    return sum(1 for piece in regions(text) if 'ours' in piece)

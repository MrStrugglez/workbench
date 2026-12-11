"""Small edits on JSON-with-comments text that change only the characters they must (docs/ticket-revamp/specs/tasks.md, rule 18): a string
replaced in place, a list's entries moved, added or taken out line by line (a comment on an entry's line goes with it), a member added after
another or taken out with its comma, an entry added to or taken out of an array. Each answers the whole new text."""

import json
import re

GAP = re.compile(r'[ \t]*(//[^\n]*|/\*.*?\*/)?[ \t]*', re.S)


def dumps(value):
    return json.dumps(value, ensure_ascii=False)


def newline(text):
    return '\r\n' if '\r\n' in text else '\n'


def line_start(text, at):
    return text.rfind('\n', 0, at) + 1


def line_end(text, at):
    end = text.find('\n', at)
    end = len(text) if end < 0 else end
    return end - 1 if end > 0 and text[end - 1] == '\r' else end


def past_line(text, at):
    """Just after the line break that ends the line `at` is on."""
    end = text.find('\n', at)
    return len(text) if end < 0 else end + 1


def indent(text, at):
    start = line_start(text, at)
    return re.match(r'[ \t]*', text[start:]).group(0)


def alone_before(text, at):
    return not text[line_start(text, at):at].strip()


def only_gap_after(text, at):
    """Nothing but spaces and a comment from `at` to the end of its line."""
    end = line_end(text, at)
    found = GAP.match(text, at)
    return found.end() >= end


def splice(text, edits):
    for start, end, new in sorted(edits, key=lambda edit: (edit[0], edit[1]), reverse=True):
        text = text[:start] + new + text[end:]
    return text


def set_string(text, node, value):
    return splice(text, [(node.start, node.end, dumps(value))])


def inline_list(values):
    return '[' + ', '.join(dumps(value) for value in values) + ']'


def own_lines(text, node):
    """Each entry on a line of its own, apart from the brackets."""
    if not node.items:
        return False
    lines = [text.count('\n', 0, item.start) for item in node.items]
    opened, closed = text.count('\n', 0, node.start), text.count('\n', 0, node.end - 1)
    return len(set(lines)) == len(lines) and lines[0] > opened and closed > text.count('\n', 0, node.items[-1].end)


def set_list(text, node, values):
    """The array's entries become `values` (strings): kept ones keep their text and the comment on their line, moved with them."""
    if [item.value for item in node.items] == list(values):
        return text
    if not own_lines(text, node):
        return splice(text, [(node.start, node.end, inline_list(values))])
    gap = newline(text)
    chunks, begin = [], line_start(text, node.items[0].start)
    for item, comma in zip(node.items, node.commas):
        end = line_end(text, item.end if comma is None else comma)
        if not only_gap_after(text, item.end if comma is None else comma + 1):
            return splice(text, [(node.start, node.end, inline_list(values))])
        piece = text[begin:end]
        if comma is not None:
            piece = piece[:comma - begin] + piece[comma - begin + 1:]
        chunks.append({'value': item.value, 'text': piece, 'cut': item.end - begin, 'used': False})
        begin = past_line(text, end)
    first = indent(text, node.items[0].start)
    trailing = node.commas[-1] is not None
    out = []
    for n, value in enumerate(values):
        chunk = next((each for each in chunks if not each['used'] and each['value'] == value), None)
        if chunk:
            chunk['used'] = True
            piece, cut = chunk['text'], chunk['cut']
        else:
            piece = first + dumps(value)
            cut = len(piece)
        if n < len(values) - 1 or trailing:
            piece = piece[:cut] + ',' + piece[cut:]
        out.append(piece)
    region = (line_start(text, node.items[0].start), line_end(text, node.items[-1].end if node.commas[-1] is None else node.commas[-1]))
    return splice(text, [(region[0], region[1], gap.join(out))])


def remove_member(text, obj, key):
    member = obj.member(key)
    if not member:
        return text
    at = obj.members.index(member)
    start, end = member.key_start, member.node.end if member.comma is None else member.comma + 1
    edits = []
    if alone_before(text, start) and only_gap_after(text, end):
        edits.append((line_start(text, start), past_line(text, end), ''))
    else:
        edits.append((start, obj.members[at + 1].key_start if at + 1 < len(obj.members) else end, ''))
    if member.comma is None and at > 0 and obj.members[at - 1].comma is not None:
        comma = obj.members[at - 1].comma
        edits.append((comma, comma + 1, ''))
    return splice(text, edits)


def add_member(text, obj, after, key, value_text):
    """Adds "key": value just after the member `after` (the last one when None), on a line of its own when the object has its members so."""
    member = obj.member(after) if after else (obj.members[-1] if obj.members else None)
    pair = f'{dumps(key)}: {value_text}'
    if member is None:
        return splice(text, [(obj.start + 1, obj.start + 1, f' {pair} ')])
    if not alone_before(text, member.key_start):
        if member.comma is not None:
            return splice(text, [(member.comma + 1, member.comma + 1, f' {pair},')])
        return splice(text, [(member.node.end, member.node.end, f', {pair}')])
    gap, room = newline(text), indent(text, member.key_start)
    if member.comma is not None:
        return splice(text, [(line_end(text, member.comma), line_end(text, member.comma), f'{gap}{room}{pair},')])
    end = line_end(text, member.node.end)
    return splice(text, [(end, end, f'{gap}{room}{pair}'), (member.node.end, member.node.end, ',')])


def add_item(text, array, after, item_text):
    """Adds an entry (its text, already indented after its first line) after the entry numbered `after` (the last when None)."""
    if not array.items:
        gap = newline(text)
        room = indent(text, array.start)
        return splice(text, [(array.start, array.end, f'[{gap}{room}  {item_text}{gap}{room}]')])
    at = len(array.items) - 1 if after is None else after
    item, comma = array.items[at], array.commas[at]
    gap, room = newline(text), indent(text, item.start) if alone_before(text, item.start) else ''
    if not room and not alone_before(text, item.start):
        if comma is not None:
            return splice(text, [(comma + 1, comma + 1, f' {item_text},')])
        return splice(text, [(item.end, item.end, f', {item_text}')])
    if comma is not None:
        end = line_end(text, comma)
        return splice(text, [(end, end, f'{gap}{room}{item_text},')])
    end = line_end(text, item.end)
    return splice(text, [(end, end, f'{gap}{room}{item_text}'), (item.end, item.end, ',')])


def remove_item(text, array, at):
    """Takes an entry out with its comma, and the comment lines directly above it."""
    item, comma = array.items[at], array.commas[at]
    end = item.end if comma is None else comma + 1
    edits = []
    if alone_before(text, item.start) and only_gap_after(text, end):
        start = line_start(text, item.start)
        while start > 0:
            above = line_start(text, start - 1)
            said = text[above:start].strip()
            if not (said.startswith('//') or (said.startswith('/*') and said.endswith('*/'))):
                break
            start = above
        edits.append((start, past_line(text, end), ''))
    else:
        edits.append((item.start, array.items[at + 1].start if at + 1 < len(array.items) else end, ''))
    if comma is None and at > 0 and array.commas[at - 1] is not None:
        edits.append((array.commas[at - 1], array.commas[at - 1] + 1, ''))
    return splice(text, edits)

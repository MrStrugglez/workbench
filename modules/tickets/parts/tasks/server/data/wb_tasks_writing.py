"""Your changes written into tasks.json's own text (docs/ticket-revamp/specs/tasks.md, rules 18 to 20), and a rename into launch.json's:
each change finds the exact place of its value and replaces that, so comments, order, indent and line ends stay. The same changes are made on
the plain values too; the new text must read back as exactly those, or nothing is written.

A change is a tuple: ('delete', label) · ('rename', old, new) · ('copy', of, label) · ('new', label, command, steps) · ('command', label, text)
· ('args', label, [text]) · ('steps', label, [names])."""

import copy

from wb_jsonc_edits import add_item, add_member, dumps, indent, inline_list, newline, remove_item, remove_member, set_list, set_string, splice
from wb_jsonc_text import parse, tasks_of
from wb_tasks_json import read_jsonc

ORDER = {'delete': 0, 'rename': 1, 'copy': 2, 'new': 3, 'command': 4, 'args': 4, 'steps': 4}
LAUNCH_KEYS = ('preLaunchTask', 'postDebugTask')


def label_of(node):
    found = node.get('label') if node.kind == 'object' else None
    return found.value if found is not None and found.kind == 'string' else None


def find(root, label):
    items = tasks_of(root)
    at = next((n for n, node in enumerate(items) if label_of(node) == label), None)
    if at is None:
        raise ValueError(f"{label} isn't in tasks.json any more")
    return at, items[at]


def object_text(text, label, command, steps, room, unit):
    """A new task's text, indented like the file's tasks: type shell and an empty problemMatcher (rule 18)."""
    gap = newline(text)
    lines = [f'{room}{unit}"label": {dumps(label)},']
    if steps:
        lines.append(f'{room}{unit}"dependsOn": {inline_list(steps)},')
        if len(steps) > 1:
            lines.append(f'{room}{unit}"dependsOrder": "sequence",')
    lines.append(f'{room}{unit}"type": "shell",')
    if command:
        lines.append(f'{room}{unit}"command": {dumps(command)},')
    lines.append(f'{room}{unit}"problemMatcher": []')
    return '{' + gap + gap.join(lines) + gap + room + '}'


def units(text, node):
    """(the indent of the file's tasks, one step of indent inside one)."""
    room = indent(text, node.start)
    inner = indent(text, node.members[0].key_start) if node.members and text.count('\n', node.start, node.members[0].key_start) else room + '  '
    return room, inner[len(room):] if inner.startswith(room) and len(inner) > len(room) else '  '


def write_steps(text, label, steps):
    root = parse(text)
    _, node = find(root, label)
    depends = node.get('dependsOn')
    if not steps:
        text = remove_member(text, node, 'dependsOn')
        _, node = find(parse(text), label)
        return remove_member(text, node, 'dependsOrder')
    if depends is None:
        text = add_member(text, node, 'label', 'dependsOn', inline_list(steps))
    elif depends.kind == 'string' and len(steps) == 1:
        text = set_string(text, depends, steps[0])
    elif depends.kind == 'string':
        text = splice(text, [(depends.start, depends.end, inline_list(steps))])
    else:
        text = set_list(text, depends, steps)
    _, node = find(parse(text), label)
    order = node.get('dependsOrder')
    if len(steps) > 1 and (order is None or order.value != 'sequence'):
        text = set_string(text, order, 'sequence') if order is not None else add_member(text, node, 'dependsOn', 'dependsOrder', '"sequence"')
    return text


def command_node(node, key):
    mac = node.get('osx')
    if mac is not None and mac.kind == 'object' and mac.get(key) is not None:
        return mac.get(key)
    return node.get(key)


def write_one(text, change):
    kind, label = change[0], change[1]
    root = parse(text)
    if kind == 'new':
        items = tasks_of(root)
        room, unit = units(text, items[-1]) if items else ('    ', '  ')
        return add_item(text, root.get('tasks'), None, object_text(text, label, change[2], change[3], room, unit))
    at, node = find(root, label)
    if kind == 'delete':
        return remove_item(text, root.get('tasks'), at)
    if kind == 'copy':
        piece = text[node.start:node.end]
        name = node.get('label')
        piece = piece[:name.start - node.start] + dumps(change[2]) + piece[name.end - node.start:]
        return add_item(text, root.get('tasks'), at, piece)
    if kind == 'command':
        found = command_node(node, 'command')
        if found is None or found.kind != 'string':
            raise ValueError(f"{label}'s command can only be changed in VS Code")
        return set_string(text, found, change[2])
    if kind == 'args':
        found = command_node(node, 'args')
        if found is None or found.kind != 'array' or any(item.kind != 'string' for item in found.items):
            raise ValueError(f"{label}'s arguments can only be changed in VS Code")
        if len(found.items) == len(change[2]):
            for n in reversed(range(len(found.items))):
                if found.items[n].value != change[2][n]:
                    text = set_string(text, found.items[n], change[2][n])
            return text
        return set_list(text, found, change[2])
    if kind == 'steps':
        return write_steps(text, label, change[2])
    raise ValueError(f'Unknown change {kind}')


def renamed(text, moved):
    """Every rename at once ({old: new}): the tasks' names and every dependsOn naming them. At once, so swapping two names or
    a chain of them (A→B, B→C) never meets a name that's half way."""
    hits = []
    for task in tasks_of(parse(text)):
        if task.kind != 'object':
            continue
        label = task.get('label')
        if label is not None and label.kind == 'string' and label.value in moved:
            hits.append((label, moved[label.value]))
        depends = task.get('dependsOn')
        if depends is not None and depends.kind == 'string' and depends.value in moved:
            hits.append((depends, moved[depends.value]))
        elif depends is not None and depends.kind == 'array':
            hits += [(item, moved[item.value]) for item in depends.items if item.kind == 'string' and item.value in moved]
    return splice(text, [(node.start, node.end, dumps(new)) for node, new in hits])


def ordered(changes):
    return sorted(changes, key=lambda change: ORDER[change[0]])


def write(text, changes):
    """The new text with every change in it, checked (rule 20): ValueError when it wouldn't mean exactly what the screen shows."""
    new = text
    moved = {change[1]: change[2] for change in changes if change[0] == 'rename'}
    for change in ordered(changes):
        if change[0] != 'rename':
            new = write_one(new, change)
        elif change[1] == next(iter(moved)):
            new = renamed(new, moved)
    expected = plain(read_jsonc(text), changes)
    if read_jsonc(new) != expected:
        raise ValueError("The new tasks.json wouldn't mean exactly what the screen shows")
    return new


def plain(whole, changes):
    """The same changes made on the plain values: what the new text must read back as."""
    whole = copy.deepcopy(whole)
    tasks = whole.setdefault('tasks', [])
    at = lambda label: next(n for n, task in enumerate(tasks) if isinstance(task, dict) and task.get('label') == label)
    moved = {change[1]: change[2] for change in changes if change[0] == 'rename'}
    for change in ordered(changes):
        kind, label = change[0], change[1]
        if kind == 'delete':
            del tasks[at(label)]
        elif kind == 'rename':
            if label == next(iter(moved)):
                _plain_renames(tasks, moved)
        elif kind == 'copy':
            n = at(label)
            tasks.insert(n + 1, {**copy.deepcopy(tasks[n]), 'label': change[2]})
        elif kind == 'new':
            task = {'label': label}
            if change[3]:
                task['dependsOn'] = list(change[3])
                if len(change[3]) > 1:
                    task['dependsOrder'] = 'sequence'
            task['type'] = 'shell'
            if change[2]:
                task['command'] = change[2]
            task['problemMatcher'] = []
            tasks.append(task)
        else:
            task = tasks[at(label)]
            place = task['osx'] if isinstance(task.get('osx'), dict) and kind in ('command', 'args') and ('command' if kind == 'command' else 'args') in task['osx'] else task
            if kind == 'command':
                place['command'] = change[2]
            elif kind == 'args':
                place['args'] = list(change[2])
            else:
                _plain_steps(task, change[2])
    return whole


def _plain_renames(tasks, moved):
    for task in tasks:
        if not isinstance(task, dict):
            continue
        if isinstance(task.get('label'), str) and task['label'] in moved:
            task['label'] = moved[task['label']]
        depends = task.get('dependsOn')
        if isinstance(depends, str) and depends in moved:
            task['dependsOn'] = moved[depends]
        elif isinstance(depends, list):
            task['dependsOn'] = [moved.get(name, name) if isinstance(name, str) else name for name in depends]


def _plain_steps(task, steps):
    if not steps:
        task.pop('dependsOn', None)
        task.pop('dependsOrder', None)
        return
    task['dependsOn'] = steps[0] if isinstance(task.get('dependsOn'), str) and len(steps) == 1 else list(steps)
    if len(steps) > 1:
        task['dependsOrder'] = 'sequence'


def rename_in_launch(text, moved):
    """preLaunchTask and postDebugTask of configurations and compounds that name a renamed task ({old: new}, all at once; rule 19)."""
    root = parse(text)
    hits = []
    for key in ('configurations', 'compounds'):
        found = root.get(key) if root.kind == 'object' else None
        for item in (found.items if found is not None and found.kind == 'array' else []):
            for name in LAUNCH_KEYS:
                value = item.get(name) if item.kind == 'object' else None
                if value is not None and value.kind == 'string' and value.value in moved:
                    hits.append((value.start, value.end, dumps(moved[value.value])))
    return splice(text, hits)


def launch_uses(text):
    """task name → how many launch configurations and compounds name it."""
    found = {}
    root = parse(text)
    for key in ('configurations', 'compounds'):
        listed = root.get(key) if root.kind == 'object' else None
        for item in (listed.items if listed is not None and listed.kind == 'array' else []):
            for name in LAUNCH_KEYS:
                value = item.get(name) if item.kind == 'object' else None
                if value is not None and value.kind == 'string':
                    found[value.value] = found.get(value.value, 0) + 1
    return found

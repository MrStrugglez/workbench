"""The tasks as the Tasks screen lists them (docs/ticket-revamp/specs/tasks.md, rules 6 to 10): rows by group, the button's words, which are in
front and which are folded, which need a PC and which are locked, each with the steps it runs and its usual time.

A task here is what the server gathered: { label, hidden, flow, steps: [{ label, said }], locked (why, or None) }, in the file's order."""

import re

SPLIT = re.compile(r'[\s_\-/.:|]+')
CAPITAL = re.compile(r'(?<=[a-z0-9])(?=[A-Z])')
PC_WORDS = {'windows', 'msix'}


def words(text):
    """Words of a name or command: split at spaces, _ - / . : | and before capitals, in lower case (rule 23)."""
    return {word.lower() for word in SPLIT.split(CAPITAL.sub(' ', str(text))) if word}


def parts(label):
    """(row, button) for a task's name (rule 7)."""
    group, colon, rest = label.partition(':')
    if not colon:
        return 'Other', label
    thing, bar, variant = rest.strip().partition('|')
    if bar:
        return f'{group.strip()} {thing.strip()}'.strip(), variant.strip()
    return group.strip(), rest.strip()


def needs_pc(task):
    """Rule 9: a step's command has the word windows or msix, or Windows is in its name."""
    return 'windows' in words(task['label']) or any(words(step['said']) & PC_WORDS or 'windows' in words(step['label']) for step in task['steps'])


def median(values):
    ordered = sorted(values)
    if not ordered:
        return None
    middle = len(ordered) // 2
    return ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2


def usual(times, said):
    """Rule 36: the middle of the last five passed runs of that command, in seconds; None when none passed yet."""
    return median((times.get(said) or [])[-5:])


def flow_time(times, steps):
    """A flow adds its steps' times, and has none if one is unknown."""
    found = [usual(times, step['said']) for step in steps]
    return None if not found or None in found else round(sum(found), 1)


def rows(tasks, times):
    """{ rows: [{ name, tasks: [button] }], folded: how many are folded }: rows without variants first, else in the file's order; a button is
    { label, button, flow, steps, locked, pc, time, front }."""
    shown = [task for task in tasks if not task['hidden']]
    has_flows = any(task['flow'] for task in shown)
    buttons = []
    for task in shown:
        row, button = parts(task['label'])
        buttons.append({'label': task['label'], 'row': row, 'button': button, 'flow': task['flow'], 'locked': task['locked'],
                        'pc': needs_pc(task), 'time': flow_time(times, task['steps']), 'steps': [step['label'] for step in task['steps']],
                        'variant': '|' in task['label']})
    front_rows = {each['row'] for each in buttons if each['flow'] and not each['pc']} if has_flows else {each['row'] for each in buttons}
    order = []
    for each in buttons:
        if each['row'] not in order:
            order.append(each['row'])
    plain = [name for name in order if not any(each['variant'] for each in buttons if each['row'] == name)]
    order = plain + [name for name in order if name not in plain]
    found = []
    for name in order:
        mine = [dict(each, front=name in front_rows and not each['pc']) for each in buttons if each['row'] == name]
        found.append({'name': name, 'tasks': [{key: value for key, value in each.items() if key not in ('row', 'variant')} for each in mine]})
    return {'rows': found, 'folded': sum(not each['front'] for row in found for each in row['tasks'])}

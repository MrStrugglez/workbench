"""Changing tasks (docs/ticket-revamp/specs/tasks.md, rules 13 to 17): the tasks as they'd be with your changes in them, every task each change
affects, what can be added as a step, and the changes in words for the save screen.

A task on disk: { label, steps: [names], command, args (plain strings, or None when they can only change in VS Code), hidden, sequence, osx }.
The draft the page keeps: { fingerprint, base: { label: the task as it was when you first changed it }, tasks: [touched] }, a touched task being
{ id, was (its label on disk, None for a new one), copyOf, label, steps: [name, or { command } for a new command], command, args, gone }.
Steps name tasks by their names with your changes in them; a task renamed keeps its place in every flow."""

STEP_PREFIX = 'Step: '


def step_name(command, taken):
    """Rule 16: "Step: " and the command's first three words, with a number if that's taken."""
    name = STEP_PREFIX + ' '.join(str(command).split()[:3]) if str(command).strip() else STEP_PREFIX.strip()
    found, n = name, 2
    while found in taken:
        found, n = f'{name} {n}', n + 1
    return found


def renames(draft):
    return {each['was']: each['label'] for each in draft.get('tasks') or [] if each.get('was') and not each.get('gone') and each['label'] != each['was']}


def wanted(disk, draft):
    """(tasks, made): the tasks with the draft's changes in them, in the file's order, new ones last and a copy after its original; made:
    { new task's label: its command } for each command added as a step of its own."""
    moved = renames(draft)
    touched = {each['was']: each for each in draft.get('tasks') or [] if each.get('was')}
    out = []
    for task in disk:
        mine = touched.get(task['label'])
        if mine and mine.get('gone'):
            continue
        if mine:
            out.append(dict(task, label=mine['label'], steps=list(mine['steps']), command=mine.get('command'), args=mine.get('args'), touched=True))
        else:
            out.append(dict(task, steps=[moved.get(name, name) for name in task['steps']], touched=False))
        for copy in (each for each in draft.get('tasks') or [] if each.get('copyOf') == task['label'] and not each.get('was') and not each.get('gone')):
            out.append(dict(task, label=copy['label'], steps=list(copy['steps']), command=copy.get('command'), args=copy.get('args'),
                            touched=True, new=True, copyOf=task['label'], hidden=task.get('hidden', False)))
    for new in (each for each in draft.get('tasks') or [] if not each.get('was') and not each.get('copyOf') and not each.get('gone')):
        out.append({'label': new['label'], 'steps': list(new['steps']), 'command': new.get('command'), 'args': None, 'hidden': False,
                    'sequence': True, 'osx': False, 'touched': True, 'new': True})
    taken = {task['label'] for task in out}
    made = {}
    for task in out:
        named = []
        for step in task['steps']:
            if isinstance(step, dict):
                name = step_name(step.get('command') or '', taken | set(made))
                made[name] = step.get('command') or ''
                named.append(name)
            else:
                named.append(step)
        task['steps'] = named
    for name, command in made.items():
        out.append({'label': name, 'steps': [], 'command': command, 'args': None, 'hidden': False, 'sequence': True, 'osx': False,
                    'touched': True, 'new': True, 'madeAsStep': True})
    return out, made


def runners(tasks):
    """name → every task that runs it, directly or through another flow, hidden ones too."""
    direct = {}
    for task in tasks:
        for name in task['steps']:
            direct.setdefault(name, set()).add(task['label'])
    found = {}
    for task in tasks:
        seen, todo = set(), list(direct.get(task['label'], ()))
        while todo:
            name = todo.pop()
            if name not in seen:
                seen.add(name)
                todo.extend(direct.get(name, ()))
        seen.discard(task['label'])
        found[task['label']] = sorted(seen, key=[each['label'] for each in tasks].index)
    return found


def addable(tasks, label, locked):
    """Rule 15: what can be added to the task: not itself, not twice, never making a circle. Locked ones are there, off."""
    by_name = {task['label']: task for task in tasks}
    mine = by_name.get(label)
    if not mine:
        return []
    above = set(runners(tasks).get(label, ())) | {label}
    found = []
    for task in tasks:
        if task['label'] in above or task['label'] in mine['steps']:
            continue
        found.append({'label': task['label'], 'flow': bool(task['steps']), 'steps': len(task['steps']), 'command': task.get('command'), 'off': locked.get(task['label'])})
    return found


def problems(tasks):
    """Rule 17: why the changes can't be looked at yet, or None."""
    seen = set()
    for task in tasks:
        if not task['label'].strip():
            return 'A task has no name'
        if task['label'] in seen:
            return f"Two tasks are called {task['label']}"
        seen.add(task['label'])
        if task.get('touched'):
            if task.get('command') is not None and not str(task['command']).strip():
                return f"{task['label']} has an empty command"
            if not task['steps'] and not task.get('command'):
                return f"{task['label']} has no steps"
            missing = next((name for name in task['steps'] if name not in {each['label'] for each in tasks}), None)
            if missing:
                return f"{missing} isn't a task"
    return None


def in_words(disk, draft, tasks):
    """The save screen's list: per changed task its changes, the flow after, and every other task it changes (rule 14)."""
    by_disk = {task['label']: task for task in disk}
    moved = renames(draft)
    users = runners(tasks)
    found = []
    for mine in draft.get('tasks') or []:
        was = by_disk.get(mine.get('was'))
        now = next((task for task in tasks if task['label'] == mine['label']), None)
        lines, runs_differ = _lines(mine, was, now, moved)
        if not lines:
            continue
        found.append({'task': mine['label'] if not mine.get('gone') else mine['was'], 'lines': lines, 'steps': now['steps'] if now else [],
                      'affects': users.get(mine['label'], []) if runs_differ and now else []})
    return found


def _lines(mine, was, now, moved):
    if mine.get('gone'):
        return [{'what': 'deleted'}], False
    if not was:
        return [{'what': 'copied', 'from': mine['copyOf']} if mine.get('copyOf') else {'what': 'new'}], False
    lines = []
    if mine['label'] != was['label']:
        lines.append({'what': 'renamed', 'from': was['label']})
    if (mine.get('command') or None) != (was.get('command') or None):
        lines.append({'what': 'command', 'mac': bool(was.get('osx'))})
    if was.get('args') is not None and (mine.get('args') or []) != (was.get('args') or []):
        lines.append({'what': 'args'})
    before = [moved.get(name, name) for name in was['steps']]
    after = now['steps'] if now else []
    for name in before:
        if name not in after:
            lines.append({'what': 'out', 'step': name})
    for name in after:
        if name not in before:
            lines.append({'what': 'in', 'step': name, 'new': name.startswith(STEP_PREFIX) and name not in before})
    kept = [name for name in after if name in before]
    if kept != [name for name in before if name in after]:
        lines.append({'what': 'order'})
    if before != after and after and len(after) > 1 and not was.get('sequence'):
        lines.append({'what': 'sequence'})
    return lines, bool(lines)

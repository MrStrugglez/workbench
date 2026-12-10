"""A folder's .vscode/tasks.json read the way VS Code reads it: comments and trailing commas allowed, the macOS
overrides ("osx") laid over each task, ${workspaceFolder}, ${env:NAME} and the other plain variables filled in, and
a task turned into the commands to run, its dependsOn first (in order: VS Code runs "parallel" ones side by side,
here they run one after the other, which gives the same result for build steps). A worktree lacks a gitignored
tasks.json, so then the clone's is read."""

import os
import shlex

import wb_launch

PLATFORM = 'osx'


def tasks_file(folder, clone=None):
    """The tasks.json to read: the folder's, else the clone's; None without either."""
    for place in (folder, clone):
        if place:
            path = os.path.join(place, '.vscode', 'tasks.json')
            if os.path.exists(path):
                return path
    return None


def read(folder, clone=None):
    """label → task (with the macOS overrides laid over it), in the file's order."""
    path = tasks_file(folder, clone)
    if not path:
        return {}
    try:
        with open(path, encoding='utf-8') as file:
            found = wb_launch.read_jsonc(file.read()).get('tasks') or []
    except OSError:
        return {}
    except ValueError as error:
        raise ValueError(f"{path} can't be read: {error}") from error
    tasks = {}
    for task in found:
        if isinstance(task, dict) and task.get('label'):
            mac = task.get(PLATFORM) or {}
            tasks[str(task['label'])] = {**task, **mac, 'options': {**(task.get('options') or {}), **(mac.get('options') or {})}}
    return tasks


def listing(folder, clone=None):
    """The tasks to offer: [{ label, detail, steps }], without hidden ones."""
    tasks = read(folder, clone)
    out = []
    for label, task in tasks.items():
        if task.get('hide'):
            continue
        try:
            steps = len(plan(tasks, label, folder))
        except ValueError:
            steps = 0
        out.append({'label': label, 'detail': task.get('detail') or summary(task), 'steps': steps})
    return out


def summary(task):
    """What a task does in a few words: its command, or the tasks it runs."""
    if task.get('command'):
        return ' '.join([str(task['command']), *(arg_text(a) for a in task.get('args') or [])])[:120]
    depends = depends_on(task)
    return f"{len(depends)} tasks: {', '.join(depends)}"[:120] if depends else ''


def depends_on(task):
    found = task.get('dependsOn') or []
    return [found] if isinstance(found, str) else [str(d) for d in found if isinstance(d, str)]


def arg_text(arg):
    return str(arg.get('value', '')) if isinstance(arg, dict) else str(arg)


def plan(tasks, label, folder, _seen=None, _path=()):
    """The commands a task runs, in order: [{ label, command (for the shell), cwd, env }]. Each task runs once even
    when several depend on it; a loop or a missing task is a ValueError."""
    seen = set() if _seen is None else _seen
    if label in _path:
        raise ValueError(f'The tasks depend on each other in a loop: {" → ".join([*_path, label])}.')
    task = tasks.get(label)
    if task is None:
        raise ValueError(f'No task called "{label}" in tasks.json.')
    if label in seen:
        return []
    seen.add(label)
    steps = []
    for name in depends_on(task):
        steps += plan(tasks, name, folder, seen, (*_path, label))
    if task.get('command'):
        steps.append(step(label, task, folder))
    return steps


def step(label, task, folder):
    options = task.get('options') or {}
    fill = lambda value: expand(str(value), folder)
    command = fill(task['command'])
    args = [fill(arg_text(a)) for a in task.get('args') or []]
    if task.get('type') == 'process':
        line = ' '.join(shlex.quote(part) for part in [command, *args])
    else:
        line = ' '.join([command, *(shlex.quote(a) if needs_quotes(a) else a for a in args)])
    cwd = fill(options['cwd']) if options.get('cwd') else folder
    env = {str(k): fill(v) for k, v in (options.get('env') or {}).items()}
    return {'label': label, 'command': line, 'cwd': os.path.join(folder, cwd), 'env': env}


def needs_quotes(arg):
    return not arg or any(c.isspace() for c in arg)


def expand(text, folder):
    """VS Code's plain variables; ${input:…} and ${command:…} need VS Code itself, so they're refused."""
    values = {'workspaceFolder': folder, 'workspaceRoot': folder, 'workspaceFolderBasename': os.path.basename(folder),
              'cwd': folder, 'userHome': os.path.expanduser('~'), 'pathSeparator': os.sep, '/': os.sep}
    out, at = [], 0
    while True:
        start = text.find('${', at)
        if start < 0:
            return ''.join(out) + text[at:]
        end = text.find('}', start)
        if end < 0:
            return ''.join(out) + text[at:]
        name = text[start + 2:end]
        if name.startswith('env:'):
            value = os.environ.get(name[4:], '')
        elif name in values:
            value = values[name]
        else:
            raise ValueError(f'tasks.json uses ${{{name}}}, which only VS Code can fill in.')
        out += [text[at:start], value]
        at = end + 1

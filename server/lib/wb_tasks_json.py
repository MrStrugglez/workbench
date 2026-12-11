"""A folder's .vscode/tasks.json (and launch.json's way of writing JSON) read the way VS Code reads them: comments and trailing commas
allowed, the macOS overrides ("osx") laid over each task, the file's own `options` under each task's, ${workspaceFolder}, ${env:NAME} and the
other plain variables filled in, and a task turned into the commands to run, its dependsOn first, one after the other. A worktree lacks a
gitignored tasks.json, so then the clone's is read. Used by Run (a configuration's preLaunchTask) and by Tasks (docs/ticket-revamp/specs/tasks.md,
rules 1 to 10)."""

import json
import os
import re
import shlex

PLATFORM = 'osx'
# What VS Code allows that JSON doesn't: comments, and a comma before a closing bracket. Strings are matched first so
# that a "//" inside one is left alone.
JSONC = re.compile(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/|,(\s*[\]}])', re.S)
COMMENTS = re.compile(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/', re.S)
VARIABLE = re.compile(r'\$\{([^}]*)\}')
RUNNABLE = ('shell', 'process')
# Words that make a task public or production (tasks.md, rule 23): split at spaces, _ - / . : and before capitals.
PUBLIC_WORDS = {'upload', 'publish', 'deploy', 'distribute', 'submit', 'push', 'glab', 'gh', 'fastlane', 'firebase', 'postman'}
PRODUCTION_WORDS = {'prod', 'production'}


def read_jsonc(text):
    # Comments go first, so a comma with a comment after it, before the bracket, is still taken for a trailing one.
    bare = COMMENTS.sub(lambda m: m.group(1) or ' ', text.lstrip('\ufeff'))
    return json.loads(JSONC.sub(lambda m: m.group(1) or m.group(2) or '', bare))


def tasks_file(folder, clone=None):
    """The tasks.json to read: the folder's, else the clone's; None without either."""
    for place in (folder, clone):
        if place:
            path = os.path.join(place, '.vscode', 'tasks.json')
            if os.path.exists(path):
                return path
    return None


def read(folder, clone=None, path=None):
    """label → task (the macOS overrides and the file's options laid under it), in the file's order. Two tasks of one name: the
    first, marked `twice`. path: that file, in place of the folder's or the clone's."""
    path = path or tasks_file(folder, clone)
    if not path:
        return {}
    try:
        with open(path, encoding='utf-8') as file:
            whole = read_jsonc(file.read())
    except OSError:
        return {}
    except ValueError as error:
        raise ValueError(f"{path} can't be read: {error}") from error
    return laid(whole)


def laid(whole):
    """The file's tasks, each with the macOS overrides and the file's options laid under it (see read)."""
    if not isinstance(whole, dict):
        raise ValueError("tasks.json can't be read: it isn't an object")
    top = {**(whole.get('options') or {}), **((whole.get(PLATFORM) or {}).get('options') or {})}
    tasks = {}
    for task in whole.get('tasks') or []:
        if not isinstance(task, dict) or not task.get('label'):
            continue
        label = str(task['label'])
        if label in tasks:
            tasks[label]['twice'] = True
            continue
        mac = task.get(PLATFORM) or {}
        options = {**top, **(task.get('options') or {}), **(mac.get('options') or {})}
        options['env'] = {**(top.get('env') or {}), **((task.get('options') or {}).get('env') or {}), **((mac.get('options') or {}).get('env') or {})}
        tasks[label] = {**task, **mac, 'options': options}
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
        raise ValueError(f'The tasks run each other: {", ".join([*_path, label])}.')
    task = tasks.get(label)
    if task is None:
        raise ValueError(f"{label} isn't in tasks.json.")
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
    said = ' '.join([str(task['command']), *(arg_text(a) for a in task.get('args') or [])])
    return {'label': label, 'command': line, 'cwd': os.path.join(folder, cwd), 'env': env, 'said': said}


def needs_quotes(arg):
    return not arg or any(c.isspace() for c in arg)


def variables(folder):
    """The variables Workbench fills in (tasks.md, rule 5); ${env:NAME} besides."""
    return {'workspaceFolder': folder, 'workspaceRoot': folder, 'workspaceFolderBasename': os.path.basename(folder),
            'cwd': folder, 'userHome': os.path.expanduser('~'), 'pathSeparator': os.sep, '/': os.sep}


def unknown(text, folder='/'):
    """The first ${…} only VS Code can fill in, as written; None when there is none."""
    values = variables(folder)
    for name in VARIABLE.findall(str(text)):
        if not name.startswith('env:') and name not in values:
            return '${' + name + '}'
    return None


def expand(text, folder):
    """VS Code's plain variables; ${input:…} and ${command:…} need VS Code itself, so they're refused."""
    values = variables(folder)
    missing = unknown(text, folder)
    if missing:
        raise ValueError(f'VS Code fills in {missing} when it starts.')
    return VARIABLE.sub(lambda m: os.environ.get(m.group(1)[4:], '') if m.group(1).startswith('env:') else values[m.group(1)], str(text))


def locked(tasks, label, folder):
    """Why Workbench can't run the task as VS Code would (tasks.md, rule 10), or None."""
    try:
        return _locked(tasks, label, folder, ())
    except ValueError as error:
        return str(error)


def _locked(tasks, label, folder, path):
    if label in path:
        raise ValueError(f'They run each other: {", ".join([*path, label])}')
    task = tasks.get(label)
    if task is None:
        raise ValueError(f"{label} isn't in tasks.json")
    if task.get('twice'):
        return 'Two tasks are called this'
    found = task.get('dependsOn') or []
    if (isinstance(found, list) and any(not isinstance(each, str) for each in found)) or not isinstance(found, (str, list)):
        return 'It runs a task of another folder'
    if task.get('command'):
        if (task.get('type') or 'process') not in RUNNABLE:
            return f"A VS Code extension provides it (type {task.get('type')})"
        options = task.get('options') or {}
        for text in [task['command'], *map(arg_text, task.get('args') or []), options.get('cwd') or '', *(options.get('env') or {}).values()]:
            missing = unknown(text, folder)
            if missing:
                return f'VS Code fills in {missing} when it starts'
    names = depends_on(task)
    for at, name in enumerate(names):
        why = _locked(tasks, name, folder, (*path, label))
        if why:
            return why
        if (tasks[name].get('isBackground') and (at < len(names) - 1 or task.get('command'))):
            return 'Only VS Code knows when it\'s ready'
    return None


def words(text):
    spaced = re.sub(r'(?<=[a-z0-9])(?=[A-Z])', ' ', str(text))
    return {word.lower() for word in re.split(r'[\s_\-/.:|=,;"\'()\[\]{}]+', spaced) if word}


def reasons(steps):
    """[(kind, step label)]: each step that makes a run public or production (tasks.md, rule 23), public ones first, the first step of each
    kind. The words are the steps' names and commands as written, so a folder's name never counts."""
    found = []
    for kind, known in (('public', PUBLIC_WORDS), ('production', PRODUCTION_WORDS)):
        step = next((each for each in steps if (words(each['label']) | words(each.get('said', each['command']))) & known), None)
        if step:
            found.append((kind, step['label']))
    return found


def asks_about(steps):
    """'public' or 'production' when Tasks would ask before running these steps, else None."""
    found = reasons(steps)
    return found[0][0] if found else None

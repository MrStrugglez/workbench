"""A folder's tasks as Tasks needs them (docs/ticket-revamp/specs/tasks.md, rules 1 to 13, 35): which file, its text and fingerprint, each task's
steps and why it's locked, and each task as it can be changed. Reading only; the rules are in domain/."""

import os

import wb_tasks_json
from wb_jsonc_text import parse
from wb_task_files import LAUNCH, read_text, tasks_path
from wb_tasks_writing import launch_uses


class Model:
    """Everything known of the folder's tasks.json at one moment."""

    def __init__(self, folder, clone):
        self.folder, self.clone = folder, clone
        self.path, self.from_clone = tasks_path(folder, clone)
        self.text, self.fingerprint = read_text(self.path) if self.path else ('', None)
        self.error, self.tasks, self.raw = None, {}, []
        if not self.path:
            return
        try:
            whole = wb_tasks_json.read_jsonc(self.text)
            self.tasks = wb_tasks_json.laid(whole)
            parse(self.text)
        except ValueError as error:
            self.error = f"{os.path.relpath(self.path, folder) if not self.from_clone else self.path} can't be read: {error}"
            self.tasks = {}
            return
        self.raw = [task for task in whole.get('tasks') or [] if isinstance(task, dict) and task.get('label')]

    def steps(self, label):
        """The steps a run of the task has: [{ label, command, cwd, env, said }]; ValueError when it can't run."""
        why = wb_tasks_json.locked(self.tasks, label, self.folder)
        if why:
            raise ValueError(why)
        return wb_tasks_json.plan(self.tasks, label, self.folder)

    def locked(self, label):
        return wb_tasks_json.locked(self.tasks, label, self.folder)

    def gathered(self):
        """For the list (wb_task_list): [{ label, hidden, flow, steps: [{ label, said }], locked }], in the file's order."""
        found = []
        for label, task in self.tasks.items():
            why = self.locked(label)
            try:
                steps = [] if why else [{'label': each['label'], 'said': each['said']} for each in wb_tasks_json.plan(self.tasks, label, self.folder)]
            except ValueError as error:
                why, steps = str(error), []
            found.append({'label': label, 'hidden': bool(task.get('hide')), 'flow': bool(wb_tasks_json.depends_on(task)), 'steps': steps, 'locked': why})
        return found

    def changeable(self):
        """Each task as it can be changed (rule 13): { label, steps, command, args, hidden, sequence, osx, commandOff, said }."""
        found = []
        for task in self.raw:
            label = str(task['label'])
            mac = task.get('osx') if isinstance(task.get('osx'), dict) else {}
            command = mac.get('command', task.get('command'))
            args = mac.get('args', task.get('args'))
            plain_args = isinstance(args, list) and all(isinstance(arg, str) and '\n' not in arg for arg in args)
            depends = task.get('dependsOn')
            steps = [depends] if isinstance(depends, str) else [name for name in depends or [] if isinstance(name, str)] if isinstance(depends, list) else []
            found.append({'label': label, 'steps': steps, 'command': command if isinstance(command, str) else None,
                          'args': list(args) if plain_args else ([] if args is None else None), 'hidden': bool(task.get('hide')),
                          'sequence': task.get('dependsOrder') == 'sequence', 'osx': 'command' in mac, 'commandOff': command_off(task, command, args),
                          'said': wb_tasks_json.summary({**task, **mac}) if command else ''})
        return found

    def launch(self):
        """(launch.json's text or None, name → how many configurations name it); ValueError when it can't be read."""
        path = os.path.join(os.path.dirname(os.path.dirname(self.path)), LAUNCH) if self.path else None
        if not path or not os.path.exists(path):
            return None, {}
        text, _ = read_text(path)
        return text, launch_uses(text)


def command_off(task, command, args):
    """Why the task's own command can only change in VS Code, or None (rules 11, 13)."""
    if command is None:
        return None
    if not isinstance(command, str):
        return 'Its command is written in a way only VS Code changes'
    if (task.get('type') or 'process') not in wb_tasks_json.RUNNABLE:
        return f"A VS Code extension provides it (type {task.get('type')})"
    if args is not None and not (isinstance(args, list) and all(isinstance(arg, str) and '\n' not in arg for arg in args)):
        return 'Its arguments are written in a way only VS Code changes'
    missing = next(filter(None, (wb_tasks_json.unknown(text) for text in [command, *(args if isinstance(args, list) else [])])), None)
    return f'VS Code fills in {missing} when it starts' if missing else None


"""Looking at and saving changes to tasks.json (docs/ticket-revamp/specs/tasks.md, rules 14 to 22): the tasks as they'd be, every task each
change affects, what can be added, the changes in words and the diff of each file; then saving them, if the file on disk is still the one
the changes started from, or putting them on the newer file when the tasks you changed weren't touched there."""

import difflib
import os
import re

from wb_shared import Conflict, ticket_ids
from wb_task_changes import addable, in_words, problems, renames, runners, wanted
from wb_task_files import TASKS, read_text, write_all
from wb_tasks_model import Model
from wb_tasks_place import place_of
from wb_tasks_writing import rename_in_launch, write

CONTEXT = 2
LABEL = re.compile(r'"label"\s*:\s*"((?:\\.|[^"\\])*)"')
COMPARED = ('label', 'steps', 'command', 'args')
NEW_FILE = '{\n  "version": "2.0.0",\n  "tasks": []\n}\n'


def changes_of(disk, draft, tasks, made):
    """The edits to make, as wb_tasks_writing's tuples."""
    moved = renames(draft)
    by_label = {task['label']: task for task in tasks}
    on_disk = {task['label']: task for task in disk}
    touched = draft.get('tasks') or []
    out = [('delete', each['was']) for each in touched if each.get('was') and each.get('gone')]
    out += [('rename', old, new) for old, new in moved.items()]
    out += [('copy', moved.get(each['copyOf'], each['copyOf']), each['label']) for each in touched if each.get('copyOf') and not each.get('was') and not each.get('gone')]
    for each in touched:
        if not each.get('was') and not each.get('copyOf') and not each.get('gone'):
            out.append(('new', each['label'], each.get('command') or None, by_label[each['label']]['steps']))
    out += [('new', name, command, []) for name, command in made.items()]
    for each in touched:
        if each.get('gone') or not (each.get('was') or each.get('copyOf')):
            continue
        base = on_disk[each.get('was') or each['copyOf']]
        now = by_label[each['label']]
        if base.get('command') is not None and now.get('command') != base['command']:
            out.append(('command', each['label'], now.get('command') or ''))
        if base.get('args') is not None and now.get('args') is not None and now['args'] != base['args']:
            out.append(('args', each['label'], now['args']))
        if now['steps'] != [moved.get(name, name) for name in base['steps']]:
            out.append(('steps', each['label'], now['steps']))
    return out


def diff(old, new, name):
    """The changed lines with two round them, in parts headed by the task they're in."""
    before, after = old.splitlines(), new.splitlines()
    parts = []
    for group in difflib.SequenceMatcher(None, before, after, autojunk=False).get_grouped_opcodes(CONTEXT):
        rows = []
        for tag, a1, a2, b1, b2 in group:
            if tag == 'equal':
                rows += [{'kind': 'same', 'old': a + 1, 'new': b1 + n + 1, 'text': before[a]} for n, a in enumerate(range(a1, a2))]
                continue
            rows += [{'kind': 'out', 'old': a + 1, 'new': None, 'text': before[a]} for a in range(a1, a2)]
            rows += [{'kind': 'in', 'old': None, 'new': b + 1, 'text': after[b]} for b in range(b1, b2)]
        parts.append({'file': name, 'title': title_at(after, group[0][3]) or title_at(before, group[0][1]), 'rows': rows})
    return parts


def title_at(lines, at):
    for line in reversed(lines[:at + 3]):
        found = LABEL.search(line)
        if found:
            return found.group(1)
    return None


class Saving:
    def __init__(self, runner):
        self.runner = runner

    def gather(self, body):
        project_id, iid = ticket_ids(body)
        where = place_of(self.runner.tickets(), project_id, iid)
        if not where['folder']:
            raise Conflict(where['why'])
        model = Model(where['folder'], where['clone'])
        if model.error:
            raise Conflict(model.error)
        if not model.path:
            # The branch has no tasks yet (rule 35): the first task makes the file.
            model.path, model.text, model.fingerprint = os.path.join(where['folder'], TASKS), NEW_FILE, None
        return where, model

    def preview(self, body, check=False):
        where, model = self.gather(body)
        draft = body.get('draft') or {}
        disk = model.changeable()
        # Changed on disk since: also a file that wasn't there when you began (no fingerprint then). Conflicts are always checked
        # against each task as you found it, so settling one leaves the others standing.
        answer = {'fingerprint': model.fingerprint, 'meanwhile': 'fingerprint' in draft and draft['fingerprint'] != model.fingerprint,
                  'where': self.where_words(where, model), 'conflicts': conflicts(disk, draft)}
        tasks, made = wanted(disk, draft)
        locks = {each['label']: each['locked'] for each in model.gathered()}
        users = runners(tasks)
        _, launch_uses = model.launch() if model.path else (None, {})
        answer.update(tasks=[{**task, 'locked': locks.get(task['label']), 'users': users.get(task['label'], []),
                              'needed': sum(task['label'] in other['steps'] for other in tasks) + launch_uses.get(task['label'], 0)} for task in tasks],
                      addable=addable(tasks, body.get('editing') or '', locks) if body.get('editing') else [])
        why = problems(tasks) or still_needed(draft, tasks)
        if why or answer['conflicts']:
            return {**answer, 'why': why, 'changes': [], 'diff': [], 'files': []}
        files, why = self.new_files(model, changes_of(disk, draft, tasks, made), renames(draft))
        answer.update(why=why, changes=in_words(disk, draft, tasks), files=[path for path, _ in files] if not why else [])
        answer['diff'] = [] if why else [part for path, text in files for part in diff(read_text(path)[0], text, os.path.basename(path))]
        if check:
            answer['written'] = files
        return answer

    def new_files(self, model, changes, moved):
        """([(path, new text)], why not)."""
        if not changes:
            return [], 'Nothing to save'
        try:
            files = [(model.path, write(model.text, changes))]
        except ValueError as error:
            return [], str(error)
        if moved:
            try:
                launch, _ = model.launch()
            except ValueError:
                return [], "launch.json can't be read, so its task names can't follow"
            if launch is not None:
                new = rename_in_launch(launch, moved)
                if new != launch:
                    files.append((os.path.join(os.path.dirname(model.path), 'launch.json'), new))
        return files, None

    def save(self, body):
        """Rule 22: the same file → saved; changed elsewhere only → the save screen again, with the changes put on the new file; a task you
        changed was changed there too → not saved, both versions shown."""
        answer = self.preview(body, check=True)
        files = answer.pop('written', [])
        if answer['conflicts'] or answer['meanwhile'] or answer['why']:
            return {**answer, 'saved': False}
        try:
            write_all(files)
        except OSError as error:
            return {**answer, 'saved': False, 'why': f"Couldn't write it: {error.strerror or error}"}
        return {'saved': True, 'files': [path for path, _ in files]}

    @staticmethod
    def where_words(where, model):
        if model.from_clone:
            return "Changes your clone's tasks.json, for every ticket."
        into = f"It goes into !{where['mr']} when you commit it." if where['mr'] else 'It goes into the branch when you commit it.'
        if where['place'] == 'clone':
            return f"Saved in your clone, on #{where['iid']}'s branch. {into}"
        return f"Saved in #{where['iid']}'s worktree. {into}"


def conflicts(disk, draft):
    """The tasks you changed that were changed, renamed or deleted on disk since (rule 22): { task, mine, theirs }."""
    on_disk = {task['label']: task for task in disk}
    found = []
    for label, base in (draft.get('base') or {}).items():
        now = on_disk.get(label)
        if now is None or any(now.get(key) != base.get(key) for key in COMPARED):
            mine = next((each for each in draft.get('tasks') or [] if each.get('was') == label), None)
            found.append({'task': label, 'mine': mine, 'theirs': {key: now.get(key) for key in COMPARED} if now else None})
    return found


def still_needed(draft, tasks):
    gone = {each['was'] for each in draft.get('tasks') or [] if each.get('gone') and each.get('was')}
    for task in tasks:
        hit = next((name for name in task['steps'] if name in gone), None)
        if hit:
            return f"{task['label']} still runs {hit}"
    return None

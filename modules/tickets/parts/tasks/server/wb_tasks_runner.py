"""Running a ticket's tasks (docs/ticket-revamp/specs/tasks.md, rules 23 to 35): where, whether to ask first (the server decides and refuses),
one task at a time per folder, stopping, running again from a step, and what's kept of each run. Runs live in data/modules/tickets-tasks."""

import os
import shutil
import threading

import wb_runs
import wb_tasks_json
import wb_task_asks as asks
from wb_shared import Conflict, ticket_ids
from wb_task_again import again_from, fresh_steps
from wb_task_runs import TaskRuns, Times
from wb_tasks_job import Job
from wb_tasks_model import Model
from wb_tasks_place import commit_of, place_of

FOLDER = os.path.join('modules', 'tickets-tasks')
REFUSES = ['pull', 'merge', 'lend', 'handBack', 'remove', 'switch']
KEY_FILE = os.path.join('android', 'key.properties')


class Runner:
    def __init__(self, app):
        self.app = app
        self.folder = os.path.join(app.data, FOLDER)
        self.runs = TaskRuns(self.folder)
        self.runs.recover('Workbench closed')
        self.settle()
        self.times = Times(self.folder)
        self.lock = threading.Lock()

    def tickets(self):
        return self.app.service('tickets')

    def settle(self):
        """Runs cut off by a restart: the step that ran says Stopped, later ones Didn't run."""
        for run in self.runs.all():
            steps = run.get('steps') or []
            if not wb_runs.is_live(run) and any(step['state'] in ('run', 'wait') for step in steps):
                self.runs.set(run['id'], steps=[dict(step, state='stopped' if step['state'] == 'run' else 'skip' if step['state'] == 'wait' else step['state'])
                                                for step in steps])

    def where(self, body):
        project_id, iid = ticket_ids(body)
        where = place_of(self.tickets(), project_id, iid)
        if not where['folder']:
            raise Conflict(where['why'])
        return where

    def busy(self, folder):
        """folder.busy for this part: the live task run in the folder."""
        place = os.path.realpath(folder)
        return [{'what': f"The task {run['label']}", 'kind': 'task', 'refuses': REFUSES, 'run': run['id']}
                for run in self.runs.all() if wb_runs.is_live(run) and os.path.realpath(run['folder']) == place]

    # Starting

    def start(self, body, by='you'):
        """{ run } once started, or { asks }: the question to draw, when the yes sent doesn't cover every reason (rule 27)."""
        where = self.where(body)
        folder = where['folder']
        model = Model(folder, where['clone'])
        if model.error:
            raise Conflict(model.error)
        label = str(body.get('label') or '')
        if label not in model.tasks:
            raise Conflict(f"{label} isn't in tasks.json any more.")
        try:
            steps = model.steps(label)
        except ValueError as error:
            raise Conflict(str(error)) from error
        if not steps:
            raise Conflict(f'{label} has no command to run.')
        kept = self.kept(body, steps, folder)
        self.ready(where, steps)
        with self.lock:
            reasons = asks.found(steps, wb_tasks_json.reasons(steps), where['iid'], self.app.busy_in(folder))
            if by == 'claude' and reasons:
                raise Conflict(asks.for_claude(reasons))
            if asks.missing(reasons, body.get('yes')):
                return {'asks': asks.question(reasons)}
            other = asks.foreign(reasons)
            if other:
                raise Conflict(f"{other['line'].split(' runs here now')[0]} runs here now, started outside Tasks. Stop it where it was started first.")
            for reason in reasons:
                if reason['kind'] == 'other':
                    self.stop(reason['run'])
            facts = {'kind': 'task', 'state': 'running', 'ticket': where['key'], 'iid': where['iid'], 'project': where['project'], 'folder': folder,
                     'place': where['place'], 'branch': where['branch'], 'commit': commit_of(folder), 'label': label, 'title': f'Task {label} in {folder}',
                     'by': 'claude' if by == 'claude' else 'you', 'step': steps[0]['label'], 'now': 0,
                     'steps': fresh_steps(steps, *kept) if kept else fresh_steps(steps), 'fromStep': kept[0] if kept else None}
            run_id = self.runs.new(facts)
        if kept:
            self.copy_kept(kept[1], run_id, kept[0])
        self.runs.work(run_id, Job(self, run_id, steps, where['clone'], where['project']))
        return {'run': self.runs.get(run_id)}

    def kept(self, body, steps, folder):
        """(from, old run) for Run again from step N (rules 29, 30), else None."""
        if body.get('from') is None:
            return None
        old = self.runs.find(str(body.get('again') or ''))
        if not old:
            raise Conflict('That run is no longer kept.')
        said = again_from(old, [{'label': s['label'], 'said': s['said']} for s in steps], folder, self.cleaned(folder, old['id']))
        if said['from'] != body.get('from'):
            raise Conflict(f"{said['why'] or 'It'} so it can only run again from the start.")
        return said['from'], old

    def copy_kept(self, old, run_id, upto):
        for n in range(upto):
            try:
                shutil.copyfile(self.runs.step_path(old['id'], n), self.runs.step_path(run_id, n))
            except OSError:
                continue

    def cleaned(self, folder, but):
        """When a flutter clean last ended in the folder, in a run other than `but` (ms), or None."""
        ends = [run.get('ended') or run.get('at') or 0 for run in self.runs.all()
                if run['id'] != but and run.get('folder') == folder and any(asks.cleans(step) and step['state'] in ('done', 'bad', 'stopped') for step in run.get('steps') or [])]
        return max(ends) if ends else None

    def ready(self, where, steps):
        """Files git ignores (rule 35): an old worktree gets what Settings copies into new ones; an Android release without the signing key is refused."""
        folder, clone = where['folder'], where['clone']
        if where['place'] == 'worktree' and clone:
            worktrees = self.app.service('worktrees')
            copy = getattr(worktrees, 'copy_missing', None) if worktrees else None
            if copy:
                copy(clone, where['project'], folder)
        releases = any(' '.join(step['command'].split()).startswith(('flutter build appbundle', 'flutter build apk')) and '--debug' not in step['command'] for step in steps)
        if releases and clone and os.path.exists(os.path.join(clone, KEY_FILE)) and not os.path.exists(os.path.join(folder, KEY_FILE)):
            raise Conflict("The signing key isn't in this worktree, so Gradle would sign with the debug key. Add android/key.properties and the "
                           "keystore it names to the files Settings → Repos copies into new worktrees.")

    # The run

    def stop(self, run_id):
        """Stops at once, and answers once it has really ended (rule 31)."""
        run = self.runs.get(str(run_id))
        if not wb_runs.is_live(run):
            return run
        try:
            self.runs.stop(run['id'])
        except RuntimeError as error:
            raise Conflict(f"{run['label']} couldn't be stopped.") from error
        return self.runs.get(run['id'])

    def again(self, run, model, folder):
        """{ from, why } for a failed run, with today's file and folder."""
        try:
            steps = model.steps(run['label'])
        except ValueError as error:
            return {'from': None, 'why': str(error)}
        return again_from(run, [{'label': s['label'], 'said': s['said']} for s in steps], folder, self.cleaned(folder, run['id']))

    def stop_all(self):
        self.runs.stop_all('Workbench closed')
        self.settle()

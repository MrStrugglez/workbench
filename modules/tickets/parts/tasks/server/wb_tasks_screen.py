"""What the Tasks screen and the task log show (docs/ticket-revamp/specs/tasks.md, "Shows"): where tasks run, the file, the rows of tasks with
their times, the tasks as they can be changed; the ticket's runs, a step's output, and whether a failed run can start again from its step."""

import os

import wb_setup
import wb_task_list
from wb_shared import Conflict, ticket_ids
from wb_tasks_model import Model
from wb_tasks_place import place_of

RECENT = 3
TABS = 8


class Screen:
    def __init__(self, runner):
        self.runner = runner

    def place(self, query):
        project_id, iid = ticket_ids(query)
        return place_of(self.runner.tickets(), project_id, iid)

    def answer(self, query):
        where = self.place(query)
        shown = {'kind': where['kind'], 'why': where['why'], 'place': where['place'], 'folder': where['folder'], 'branch': where['branch'],
                 'project': os.path.basename(where['clone'] or '') or where['project'], 'mr': where['mr'], 'iid': where['iid']}
        if not where['folder']:
            return {'where': shown, 'file': None, 'rows': [], 'folded': 0, 'tasks': [], 'launch': {}}
        model = Model(where['folder'], where['clone'])
        times = self.runner.times.of(where['project'])
        file = {'path': model.path, 'fromClone': model.from_clone, 'error': model.error, 'fingerprint': model.fingerprint, 'has': bool(model.path)}
        if model.error or not model.path:
            return {'where': shown, 'file': file, 'rows': [], 'folded': 0, 'tasks': [], 'launch': {}}
        gathered = model.gathered()
        listed = wb_task_list.rows(gathered, times)
        try:
            _, launch = model.launch()
        except ValueError:
            launch = {}
        steps_of = {each['label']: each for each in gathered}
        tasks = [dict(each, locked=steps_of.get(each['label'], {}).get('locked'), time=wb_task_list.flow_time(times, steps_of.get(each['label'], {}).get('steps') or []),
                      flat=len(steps_of.get(each['label'], {}).get('steps') or []))
                 for each in model.changeable()]
        usual = {said: wb_task_list.usual(times, said) for said in times}
        return {'where': shown, 'file': file, 'rows': listed['rows'], 'folded': listed['folded'], 'tasks': tasks, 'launch': launch, 'usual': usual}

    def runs(self, query):
        """The ticket's runs from any folder, newest first, up to eight; recent: the last run of up to three tasks (rules 43, 44)."""
        project_id, iid = ticket_ids(query)
        key = f'{project_id}-{iid}'
        mine = [run for run in self.runner.runs.all() if run.get('ticket') == key][:TABS]
        recent, seen = [], set()
        for run in mine:
            if run['label'] not in seen and len(recent) < RECENT:
                seen.add(run['label'])
                recent.append(run['id'])
        return {'runs': [shown(run) for run in mine], 'recent': recent}

    def output(self, query):
        run = self.runner.runs.get(str(query.get('run') or ''))
        step = int(query.get('step') or 0)
        if not 0 <= step < len(run.get('steps') or []):
            raise LookupError('No such step.')
        text = self.runner.runs.output(run['id'], step)
        return {'run': run['id'], 'step': step, 'text': text, 'gone': text is None}

    def again(self, query):
        run = self.runner.runs.get(str(query.get('run') or ''))
        where = self.place(query)
        if not where['folder']:
            return {'from': None, 'why': where['why']}
        return self.runner.again(run, Model(where['folder'], where['clone']), where['folder'])

    def open(self, body):
        """Opens the folder and its tasks.json in VS Code, or shows a saved file in Finder."""
        where = self.place(body)
        if not where['folder']:
            raise Conflict(where['why'])
        if body.get('finder'):
            run = self.runner.runs.get(str(body.get('run') or ''))
            saved = (run['steps'][int(body.get('step') or 0)] or {}).get('saved')
            if not saved or not os.path.exists(saved):
                raise Conflict("That file isn't there any more.")
            wb_setup.reveal_file(saved)
            return {'ok': True}
        model = Model(where['folder'], where['clone'])
        wb_setup.open_in_vscode(where['folder'], *([model.path] if model.path else []))
        return {'ok': True}


def shown(run):
    keep = ('id', 'label', 'state', 'folder', 'place', 'branch', 'by', 'started', 'ended', 'now', 'steps', 'why', 'handed', 'fromStep', 'iid', 'error')
    return {key: run.get(key) for key in keep}

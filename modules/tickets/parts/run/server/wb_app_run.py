"""The old ticket page's Run tab (and the new page's Tasks tab until phase 8), over the same runs as the new Run screen: its routes answer as
they always did. Starting stops what's in the way (the old page never asked); without a run named, reload, stop and the log mean the latest
start of the app. Nothing new is added here."""

import wb_run_routes
from wb_run_choice import is_live
from wb_run_hand import Hands
from wb_run_tasks import listing, place
from wb_shared import Conflict


class Old:
    def __init__(self, app, runner):
        self.app, self.runner = app, runner

    def latest_app(self):
        return next((run for run in self.runner.runs.all() if run.get('kind') == 'app'), None)

    def current(self, query=None):
        """{ app: the latest start of the app (state idle before any), runs: every run kept, newest first }."""
        return {'app': self.latest_app() or {'state': 'idle'}, 'runs': self.runner.runs.all()}

    def options(self, query):
        folder, clone, _ = place(self.app, query.get('folder'))
        found = self.runner.options(folder)
        tasks, tasks_error = listing(folder, clone)
        configs = [{'name': each['name'], 'mode': each['mode'], 'preLaunchTask': each['config'].get('preLaunchTask') or '', 'fromClone': []}
                   for each in found['configs'] if each['kind'] == 'flutter']
        return {'folder': folder, 'configs': configs, 'platforms': found['platforms'], 'tasks': tasks, 'tasksError': tasks_error}

    def devices(self, query):
        folder, _, _ = place(self.app, query.get('folder'))
        listed = self.runner.devices().list(self.runner.options(folder)['platforms'])['devices']
        return {'devices': [{'id': each['id'], 'name': each['name'], 'kind': each['kind'], 'platform': each['platform'], 'form': each['form'],
                             'detail': each.get('version') or '', 'running': each['state'] == 'on'} for each in listed]}

    def manage_device(self, body):
        device = body.get('device') or ''
        chore = {'stop': 'stop', 'start': 'start', 'restart': 'restart' if device.startswith('sim:') else 'cold', 'wipe': 'wipe'}.get(body.get('chore'))
        return self.runner.devices().chores.do(device, chore or '')

    def start(self, body):
        if not (body.get('projectId') and body.get('iid')):
            raise Conflict('Run the app from its ticket.')
        key = f"{int(body['projectId'])}-{int(body['iid'])}"
        device = body.get('device') or ''
        way = [run['id'] for run in self.runner.runs.all() if run.get('kind') == 'app' and is_live(run) and (run.get('place') == device or run.get('ticket') == key)]
        self.runner.start({'projectId': body['projectId'], 'iid': body['iid'], 'config': body.get('config'), 'device': device, 'replaces': way})
        return self.current()

    def send(self, body):
        # The run the page shows: another ticket's app may have started since.
        run = self.runner.runs.find(str(body['run'])) if body.get('run') else self.latest_app()
        if not run:
            raise Conflict("The app isn't running.")
        self.runner.send(run['id'], body.get('what'))
        return self.current()

    def stop(self, body=None):
        run_id = (body or {}).get('run') or (self.latest_app() or {}).get('id')
        if run_id:
            self.runner.stop(run_id)
        return self.current()

    def log(self, query):
        run_id = query.get('run') or (self.latest_app() or {}).get('id')
        if not run_id:
            return {'run': None, 'text': '', 'clearedAt': None}
        answer = self.runner.runs.tail(run_id, whole=query.get('all') == '1')
        return {**answer, 'text': answer['text'] or ''}

    def clear(self, body):
        run_id = body.get('run') or (self.latest_app() or {}).get('id')
        answer = self.runner.runs.clear(run_id, bool(body.get('undo')))
        return {**answer, 'text': answer['text'] or ''}

    def run_task(self, body):
        """The old page's task button: Tasks runs it, by its rules. What Tasks would ask about is refused here, as this page can't ask."""
        tasks = self.app.service('tickets-tasks')
        if tasks is None:
            raise Conflict('Tasks is turned off in Settings.')
        place(self.app, body.get('folder'))
        answer = tasks.start({'projectId': body.get('projectId'), 'iid': body.get('iid'), 'label': body.get('label') or ''}, 'you')
        if answer.get('asks'):
            asks = answer['asks']
            raise Conflict(f"{asks['title']} {' '.join(asks['lines'])} Run it from the ticket's Tasks screen, which asks first.")
        return {**self.current(), 'started': None}

    def ask(self, body):
        run_id = body.get('run') or (self.latest_app() or {}).get('id') or ''
        return Hands(self.runner).hand({'run': run_id, 'job': 'look', 'text': body.get('text'), 'chatId': body.get('chatId')})


def routes(app):
    old = Old(app, wb_run_routes.the_runner(app))
    return {
        'GET /api/app-run/options': old.options,
        'GET /api/app-run/devices': old.devices,
        'POST /api/app-run/device': old.manage_device,
        'GET /api/app-run/state': old.current,
        'GET /api/app-run/log': old.log,
        'POST /api/app-run/start': old.start,
        'POST /api/app-run/send': old.send,
        'POST /api/app-run/ask': old.ask,
        'POST /api/app-run/clear': old.clear,
        'POST /api/app-run/task': old.run_task,
        'POST /api/app-run/stop': old.stop,
    }

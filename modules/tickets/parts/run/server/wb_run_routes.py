"""Run's routes and fills (docs/ticket-revamp/specs/run.md): the screen, the runs, starting, reloading, stopping, the log, handing a run to the
chat, the screenshots; and for devices who has an app on which device, stopping it, and keeping a screenshot with its ticket."""

import os

import wb_run_shots
from wb_run_choice import is_live
from wb_run_hand import Hands
from wb_run_runner import Runner
from wb_run_screen import Screen
from wb_shared import Conflict, Raw, ticket_ids

_made = []


def the_runner(app):
    if not _made:
        _made.append(Runner(app))
    return _made[0]


def key_of(values):
    project_id, iid = ticket_ids(values)
    return f'{project_id}-{iid}'


class Shots:
    """The ticket's screenshots: one as a PNG, and copying, saving, deleting (with Undo) the picked ones."""

    def __init__(self, runner):
        self.runner, self.store = runner, runner.shots

    def picked(self, body):
        key = key_of(body)
        names = [str(name) for name in body.get('names') or []]
        listed = {each['name']: each for each in self.store.listed(key)}
        missing = [name for name in names if name not in listed]
        if not names or missing:
            raise Conflict('That screenshot is gone.' if missing else 'Pick a screenshot first.')
        # In the order they were taken (rule 38).
        return key, sorted((listed[name] for name in names), key=lambda each: each['at'])

    def file(self, query):
        with open(self.store.path(key_of(query), query.get('name') or ''), 'rb') as file:
            return Raw(file.read(), 'image/png')

    def copy(self, body):
        key, chosen = self.picked(body)
        try:
            self.runner.devices().copy([self.store.path(key, each['name']) for each in chosen])
        except RuntimeError as error:
            raise Conflict(f"Couldn't copy: {error}") from error
        return {'copied': len(chosen)}

    def save(self, body):
        key, chosen = self.picked(body)
        downloads = os.path.expanduser('~/Downloads')
        names = wb_run_shots.save([(self.store.path(key, each['name']), each) for each in chosen], key.split('-')[1], downloads)
        return {'saved': names}

    def delete(self, body):
        key, chosen = self.picked(body)
        return {'deleted': len(self.store.delete(key, [each['name'] for each in chosen]))}

    def undelete(self, body):
        return {'back': len(self.store.undelete(key_of(body)))}

    def keep(self, device_id, png):
        """devices.shot: kept for the ticket whose app is on that device; nobody's: not kept."""
        run = next((run for run in self.runner.runs.all() if run.get('kind') == 'app' and is_live(run) and run.get('place') == device_id), None)
        if not run:
            return None
        return self.store.keep(run['ticket'], png, device_id, run.get('deviceName'))


def users(runner):
    """devices.users: what's on which device: the ticket, its configuration, since when."""
    found = {}
    for run in runner.runs.all():
        if run.get('kind') == 'app' and is_live(run) and run.get('device') and run['device'] not in found:
            project_id, iid = run['ticket'].split('-')
            found[run['device']] = {'label': run.get('label'), 'about': run.get('config'), 'since': run.get('ready'), 'starting': run['state'] == 'starting',
                                    'ticket': {'projectId': int(project_id), 'iid': int(iid)}, 'href': f'#t/{project_id}/{iid}/run'}
    return found


def routes(app):
    runner = the_runner(app)
    screen, hands, shots = Screen(runner), Hands(runner), Shots(runner)
    run_of = lambda body: body.get('run') or ''
    return {
        'GET /api/run/screen': screen.answer,
        'GET /api/run/runs': screen.runs,
        'GET /api/run/log': lambda query: runner.runs.tail(query.get('run') or '', whole=query.get('all') == '1'),
        'POST /api/run/start': lambda body: {'run': runner.start(body)},
        'POST /api/run/send': lambda body: {'run': runner.send(run_of(body), body.get('what'))},
        'POST /api/run/stop': lambda body: {'run': runner.stop(run_of(body))},
        'POST /api/run/clear': lambda body: runner.runs.clear(run_of(body), bool(body.get('undo'))),
        'POST /api/run/hand': hands.hand,
        'GET /api/run/shot': shots.file,
        'POST /api/run/shots/copy': shots.copy,
        'POST /api/run/shots/save': shots.save,
        'POST /api/run/shots/delete': shots.delete,
        'POST /api/run/shots/undelete': shots.undelete,
    }


def fills(app):
    runner = the_runner(app)
    shots = Shots(runner)
    return {
        'devices.users': lambda: users(runner),
        'devices.release': runner.release,
        'devices.shot': shots.keep,
    }


def stop(app):
    the_runner(app).stop_all()

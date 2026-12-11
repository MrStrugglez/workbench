"""Running a ticket's app (docs/ticket-revamp/specs/run.md): one live run per device or port and one per ticket, the server deciding who gets the
place (rule 15), reload, restart and stop, and what's kept of each run (wb_runs). The starts themselves are in wb_run_jobs; tasks.json tasks on
their own (the old Run tab, until Tasks has its own) in wb_run_tasks.

Runs live in data/modules/app-run (the part's old name, so saved runs are kept)."""

import os
import signal
import threading

import wb_build_errors
import wb_run_button as buttons
import wb_run_configs as configs
import wb_run_jobs
import wb_runs
import wb_tasks_json
from wb_launch_file import platforms, read, settings
from wb_run_api_rules import port as port_before, environment, profile
from wb_run_choices import Choices
from wb_run_choice import is_live
from wb_run_shots import Shots
from wb_shared import Conflict, same_folder

FOLDER = os.path.join('modules', 'app-run')
BUSY_NOTE_MS = 30_000


class Runner:
    def __init__(self, app):
        self.app = app
        self.folder = os.path.join(app.data, FOLDER)
        self.runs = wb_runs.Runs(self.folder, keep=10, group=lambda run: run.get('ticket') or run.get('folder'))
        self.runs.recover('Workbench closed')
        self.place_lock = threading.Lock()
        self.choices = Choices(self.folder)
        self.shots = Shots(self.folder)

    def devices(self):
        return self.app.service('devices')

    def tickets(self):
        return self.app.service('tickets')

    # Where, and what can run there

    def where(self, project_id, iid):
        """(ticket, its key, folder, clone) for a ticket whose branch is checked out (rule 1, asked again at each start)."""
        tickets = self.tickets()
        ticket = tickets.ticket(int(project_id), int(iid))
        found = tickets.locate(int(project_id), int(iid))
        if not found['repo']:
            raise Conflict('There is no clone of this project on this Mac yet.')
        if not found['folder']:
            raise Conflict(f"{found['branch']} isn't checked out. Open its worktree.")
        setup = (found.get('worktree') or {}).get('setup') or {}
        if setup.get('state') == 'running' and same_folder(found['worktree']['path'], found['folder']):
            raise Conflict('Its worktree is being set up.')
        return ticket, found['key'], os.path.realpath(found['folder']), os.path.realpath(found['repo'])

    def options(self, folder):
        """{ has, configs, platforms, nothing, error }: what the folder's launch.json offers (rules 2 to 6)."""
        try:
            has, found = read(folder)
        except ValueError as error:
            return {'has': True, 'configs': [], 'platforms': platforms(folder), 'nothing': None, 'error': str(error)}
        shown = configs.shown(found, platforms(folder))
        return {'has': has, 'configs': shown, 'platforms': platforms(folder), 'nothing': configs.nothing(os.path.basename(folder), has, shown), 'error': None}

    def pre_task(self, config, folder, clone):
        """The preLaunchTask's steps, or a refusal before anything stops (rule 21)."""
        name = config.get('preLaunchTask')
        if not name:
            return None, []
        if not isinstance(name, str):
            raise Conflict("Its preLaunchTask isn't a name, so Workbench can't run it.")
        try:
            tasks = wb_tasks_json.read(folder, clone)
        except ValueError as error:
            raise Conflict(str(error)) from error
        why = wb_tasks_json.locked(tasks, name, folder)
        if why:
            raise Conflict(f'Its preLaunchTask {name} can\'t run here: {why}.')
        steps = wb_tasks_json.plan(tasks, name, folder)
        if wb_tasks_json.asks_about(steps):
            raise Conflict(f'Its preLaunchTask {name} is {wb_tasks_json.asks_about(steps)}. Run it from Tasks.')
        return name, steps

    def api_place(self, config, folder):
        cwd = wb_tasks_json.expand(config.get('cwd') or folder, folder)
        chosen = profile(settings(cwd, config.get('launchSettingsFilePath')), config.get('launchSettingsProfile'), 'launchSettingsProfile' in config)
        env = environment({}, chosen, config.get('env'))
        return cwd, env, port_before(config.get('args'), env)

    # Starting

    def start(self, body, by='you'):
        """Rule 15: check everything, find what's in the way, take the place and make the run under the lock, then stop the old and start."""
        ticket, key, folder, clone = self.where(body.get('projectId'), body.get('iid'))
        found = self.options(folder)
        if found['error'] or found['nothing']:
            raise Conflict(found['error'] or found['nothing'])
        config = next((each for each in found['configs'] if each['name'] == body.get('config')), None)
        if not config:
            raise Conflict(f"launch.json has no configuration called {body.get('config')} any more.")
        if config['off']:
            raise Conflict(config['off'])
        task, steps = self.pre_task(config['config'], folder, clone)
        facts = {'kind': 'app', 'ticket': key, 'iid': ticket['iid'], 'project': ticket['project'], 'folder': folder, 'config': config['name'],
                 'mode': config['mode'], 'appKind': config['kind'], 'by': 'claude' if by == 'claude' else 'you', 'label': f"#{ticket['iid']}",
                 'title': f"{config['name']} in {folder}", 'task': task, 'ready': None, 'note': None}
        if config['kind'] == 'dotnet':
            cwd, env, port = self.api_place(config['config'], folder)
            facts.update(place=f'port:{port}', port=port, deviceName='This Mac', steps=wb_run_jobs.api_steps(task, steps))
            device = None
        else:
            device = self.device_for(body.get('device'), found['platforms'], config, key, ticket)
            facts.update(place=device['id'], device=device['id'], deviceName=device['name'], deviceKind=device['kind'],
                         steps=wb_run_jobs.flutter_steps(device, task))
        with self.place_lock:
            runs = self.runs.all()
            refused = buttons.refusal(runs, key, facts['place'], body.get('replaces') or [])
            if refused:
                raise Conflict(refused[0])
            way = buttons.in_the_way(runs, key, facts['place'])
            run_id = self.runs.new({**facts, 'state': 'starting', 'step': facts['steps'][0]})
        if by != 'claude':
            self.choices.ran(key, ticket['project'], config['name'], facts.get('device'))
            if device:
                self.devices().use(device['id'])
        job = wb_run_jobs.Job(self, run_id, config['config'], folder, clone, steps, way)
        self.runs.work(run_id, job.api if config['kind'] == 'dotnet' else job.flutter)
        return self.runs.get(run_id)

    def device_for(self, device_id, builds_for, config, key, ticket):
        """The chosen device as it is now, or why Run is off there (the button's table, checked again here)."""
        listed = self.devices().list(builds_for, fresh=device_id)['devices']
        device = next((each for each in listed if each['id'] == device_id), None)
        said = buttons.button(device, config, key, ticket['project'], [])
        if said['off']:
            raise Conflict(said['line'])
        return device

    # The running app

    def send(self, run_id, what):
        """Hot reload (SIGUSR1) or hot restart (SIGUSR2) to the pid flutter wrote in this run's own pid file (rule 24)."""
        sig = {'reload': signal.SIGUSR1, 'restart': signal.SIGUSR2}.get(what)
        if not sig:
            raise ValueError('Reload or restart only.')
        run = self.runs.get(run_id)
        if run.get('state') != 'running' or run.get('mode') != 'debug' or run.get('appKind') != 'flutter':
            raise Conflict("The app isn't running in debug, so it can't reload.")
        if run.get('noteTone') == 'busy' and wb_runs.now_ms() - (run.get('noteAt') or 0) < BUSY_NOTE_MS:
            return run
        try:
            with open(self.runs.pid_path(run_id), encoding='utf-8') as file:
                os.kill(int(file.read().strip()), sig)
        except (OSError, ValueError) as error:
            raise Conflict(f"Couldn't reach flutter: {error}") from error
        self.runs.set(run_id, note='Reloading' if what == 'reload' else 'Restarting', noteTone='busy', noteAt=wb_runs.now_ms())
        return self.runs.get(run_id)

    def stop(self, run_id, why=None):
        """Stops at once, and answers once it has really ended (rule 28)."""
        run = self.runs.get(run_id)
        if not is_live(run):
            return run
        try:
            self.runs.stop(run_id)
        except RuntimeError as error:
            raise Conflict(f"{run.get('label')}'s app couldn't be stopped.") from error
        if why:
            self.runs.set(run_id, why=why)
        return self.runs.get(run_id)

    def release(self, place):
        """devices.release: the live run on the device stops; Conflict when it can't."""
        for run in self.runs.all():
            if is_live(run) and run.get('place') == place:
                self.stop(run['id'])

    def stop_all(self):
        self.runs.stop_all('Workbench closed')

    # Logs

    def failure(self, run_id, code=None):
        """At most three lines of the tool's own words for a start that failed (rule 22)."""
        text = self.runs.tail(run_id).get('text') or ''
        return wb_build_errors.found(text, code)


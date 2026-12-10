"""Running a ticket's Flutter app on any device it can be built for (wb_devices: a phone, an emulator or simulator,
this Mac), from the folder its branch is checked out in, with
one of that folder's launch.json configurations: boots the emulator when it isn't up, then keeps `flutter run` going
so the page can hot reload, hot restart and stop it. Commands run in your login shell, so they find the flutter your
terminal finds. Tasks from the folder's .vscode/tasks.json (wb_tasks) run before a start (the one picked, or the
configuration's preLaunchTask), or on their own beside the app.

Each start of the app and each task is a run with its own log (data/modules/app-run/runs/<id>.log); the last few are
kept, newest first. One app run at a time (starting another stops it); tasks run side by side, but not the same one
twice in a folder. A run says who started it: you on the page, or Claude (wb_run_agent)."""

import os
import shlex
import signal
import subprocess
import threading
import time

import wb_devices
import wb_launch
import wb_tasks
from wb_shared import Conflict

LOG_TAIL = 200_000
ASK_LIMIT = 6000
KEEP_RUNS = 12
# Lines of `flutter run` that say how far it has got: (start of the line, the step it means, or None once running).
STEPS = [('Running Gradle task', 'Building the app'), ('Running Xcode build', 'Building the app'),
         ('Building macOS application', 'Building the app'), ('Installing ', 'Installing'),
         ('Syncing files to device', 'Starting the app'), ('Flutter run key commands', None)]
# The step that reaches each kind of device (by its id's prefix, wb_devices).
FIRST_STEPS = {'avd': 'Starting the emulator', 'sim': 'Starting the simulator', 'serial': 'Finding the phone'}
NOTES = ('Reloaded ', 'Restarted application', 'Hot reload rejected', 'Hot restart')
LIVE = ('starting', 'running')


def now_ms():
    return int(time.time() * 1000)


def is_live(run):
    return bool(run) and run.get('state') in LIVE


class Runner:
    def __init__(self, app):
        self.app = app
        self.lock = threading.Lock()
        self.runs = {}      # id → the run's facts, oldest first
        self.procs = {}     # id → its process while one runs
        self.cancels = {}   # id → set to stop it
        self.cleared = {}   # id → (offset into its log where Clear was pressed, when)
        self.app_run = None  # the id of the latest start of the app
        self.next_id = now_ms()
        self.folder = os.path.join(app.data, 'modules', 'app-run')
        self.logs = os.path.join(self.folder, 'runs')
        self.pid_path = os.path.join(self.folder, 'flutter.pid')

    # Where a run may happen

    def place(self, folder):
        """(the folder, its project's clone) for a clone or worktree Workbench knows; anything else is refused."""
        repos = self.app.service('repos')
        folder = os.path.realpath(folder or '')
        project = next((p for path, p in repos.folders_by_project().items() if os.path.realpath(path) == folder), None)
        if not project:
            raise LookupError(f'{folder} is not a clone or worktree Workbench knows.')
        clone = repos.by_project().get(project)
        return folder, clone and os.path.realpath(clone)

    def options(self, query):
        folder, clone = self.place(query.get('folder'))
        configs = []
        for config in wb_launch.configs(folder):
            _, _, borrowed = wb_launch.run_args(config, folder, clone)
            configs.append({'name': config['name'], 'mode': wb_launch.mode(config), 'preLaunchTask': config.get('preLaunchTask') or '',
                            'fromClone': [os.path.relpath(path, clone) for path in borrowed]})
        try:
            tasks, tasks_error = wb_tasks.listing(folder, clone), None
        except ValueError as error:
            tasks, tasks_error = [], str(error)
        return {'folder': folder, 'configs': configs, 'platforms': wb_devices.platforms(folder), 'tasks': tasks,
                'tasksError': tasks_error}

    def devices(self, query):
        """Slow (`flutter devices` takes seconds), so it's asked for apart from options."""
        folder, _ = self.place(query.get('folder'))
        return {'devices': wb_devices.devices(folder)}

    def manage_device(self, body):
        """Starts, shuts down, restarts or wipes an emulator or simulator; a run on it is stopped first."""
        device, chore = body.get('device') or '', body.get('chore') or ''
        now = self.app_facts()
        if chore != 'start' and now.get('device') == device and is_live(now):
            self.stop()
        try:
            wb_devices.manage(device, chore)
        except (RuntimeError, LookupError, OSError, subprocess.TimeoutExpired) as error:
            raise Conflict(str(error)) from error
        return {'ok': True}

    # The runs

    def current(self):
        """{ app: the latest start of the app (state idle before any), runs: every run kept, newest first }."""
        with self.lock:
            runs = [dict(run) for run in reversed(self.runs.values())]
            app = dict(self.runs[self.app_run]) if self.app_run in self.runs else {'state': 'idle'}
        return {'app': app, 'runs': runs}

    def app_facts(self):
        return self.current()['app']

    def run_facts(self, run_id):
        with self.lock:
            if run_id not in self.runs:
                raise LookupError('That run is no longer kept.')
            return dict(self.runs[run_id])

    def _new_run(self, facts):
        """Keeps a new run (and forgets the oldest ended ones past KEEP_RUNS, with their logs); its id."""
        os.makedirs(self.logs, exist_ok=True)
        with self.lock:
            self.next_id += 1
            run_id = str(self.next_id)
            self.runs[run_id] = {'id': run_id, 'started': now_ms(), 'stepAt': now_ms(), 'at': now_ms(), 'ended': None,
                                 'error': None, 'failedStep': None, 'by': 'you', **facts}
            self.cancels[run_id] = threading.Event()
            ended = [key for key, run in self.runs.items() if not is_live(run) and key != self.app_run]
            for key in ended[:max(0, len(self.runs) - KEEP_RUNS)]:
                self._forget(key)
        with open(self.log_path(run_id), 'w', encoding='utf-8') as log:
            log.write(f"{facts['title']}\n")
        return run_id

    def _forget(self, run_id):
        for kept in (self.runs, self.cancels, self.cleared):
            kept.pop(run_id, None)
        try:
            os.remove(self.log_path(run_id))
        except OSError:
            pass

    def log_path(self, run_id):
        return os.path.join(self.logs, f'{run_id}.log')

    def _set(self, run_id, **changes):
        with self.lock:
            run = self.runs.get(run_id)
            if not run:
                return
            if changes.get('step') and changes['step'] != run.get('step'):
                changes['stepAt'] = now_ms()
            if changes.get('state') and changes['state'] not in LIVE and is_live(run):
                changes['ended'] = now_ms()
            run.update(changes, at=now_ms())

    def _fail(self, run_id, error):
        """Failed, keeping the step it failed in as failedStep, so the page can say where."""
        with self.lock:
            step = (self.runs.get(run_id) or {}).get('step')
        self._set(run_id, state='failed', step=None, failedStep=step, error=error)

    # The app

    def start(self, body):
        folder, clone = self.place(body.get('folder'))
        config = wb_launch.find(folder, body.get('config') or '')
        device = body.get('device') or ''
        if not device:
            raise Conflict('Pick a device to run on.')
        before = body['before'] if 'before' in body else config.get('preLaunchTask')
        steps = wb_tasks.plan(wb_tasks.read(folder, clone), before, folder) if before else []
        self.stop()
        run_id = self._new_run({
            'kind': 'app', 'state': 'starting', 'step': 'Getting ready', 'folder': folder, 'label': body.get('label') or '',
            'title': f"{config['name']} in {folder}", 'config': config['name'], 'device': device,
            'deviceName': body.get('deviceName') or device.partition(':')[2], 'ticket': ticket_key(body),
            'by': 'claude' if body.get('by') == 'claude' else 'you', 'ready': None, 'note': None, 'noteAt': None})
        with self.lock:
            self.app_run = run_id
        threading.Thread(target=self._run, args=(run_id, folder, clone, config, device, steps), daemon=True).start()
        return self.current()

    def _run(self, run_id, folder, clone, config, device, steps):
        cancel = self.cancels[run_id]
        try:
            cwd, args, borrowed = wb_launch.run_args(config, folder, clone)
            for path in borrowed:
                self._log(run_id, f'{os.path.relpath(path, clone)} is read from your clone ({clone}).\n')
            for task in steps:
                self._set(run_id, step=f"Running {task['label']}")
                self._log(run_id, f"▶ Task: {task['label']}\n")
                code = self._command(run_id, task['command'], task['cwd'], env=task['env'], whole=True)
                if cancel.is_set():
                    raise InterruptedError()
                if code:
                    raise RuntimeError(f"The task \"{task['label']}\" failed (exit {code}). The log says why.")
            self._set(run_id, step=FIRST_STEPS.get(device.partition(':')[0], 'Finding the device'))
            target = wb_devices.target_for(device, lambda text: self._log(run_id, text), cancel.is_set)
            self._set(run_id, step='Building the app')
            try:
                os.remove(self.pid_path)
            except OSError:
                pass
            command = ' '.join(shlex.quote(a) for a in ['flutter', '--no-color', 'run', '-d', target, '--pid-file', self.pid_path, *args])
            code = self._command(run_id, command, cwd, keep_stdin=True, follow=True)
            if cancel.is_set() or code == 0:
                self._set(run_id, state='stopped', step=None)
            elif code == 127:
                self._fail(run_id, "flutter wasn't found by your login shell. Add it to your PATH.")
            else:
                self._fail(run_id, f'flutter run stopped (exit {code}). The log says why.')
        except InterruptedError:
            self._set(run_id, state='stopped', step=None)
        except (OSError, RuntimeError, LookupError, ValueError) as error:
            self._log(run_id, f'{error}\n')
            self._fail(run_id, str(error))

    def _command(self, run_id, command, cwd, keep_stdin=False, env=None, whole=False, follow=False):
        """Runs a command in your login shell, its output into the run's log (following flutter's steps if asked);
        its exit code. keep_stdin leaves its input open (never written), so flutter run doesn't take an ended input as
        quitting. env adds to the environment. whole runs it as a shell line (a task's `a && b`), not exec'd as one
        command."""
        self._log(run_id, f'$ {command}\n')
        if self.cancels[run_id].is_set():
            raise InterruptedError()
        stdin = subprocess.PIPE if keep_stdin else subprocess.DEVNULL
        proc = subprocess.Popen([os.environ.get('SHELL') or '/bin/zsh', '-l', '-i', '-c', command if whole else f'exec {command}'], cwd=cwd,
                                stdin=stdin, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True,
                                text=True, errors='replace', bufsize=1, env={**os.environ, **env} if env else None)
        with self.lock:
            self.procs[run_id] = proc
        for line in proc.stdout:
            self._log(run_id, line)
            if follow:
                self._follow(run_id, line.strip())
        code = proc.wait()
        proc.stdout.close()
        with self.lock:
            if self.procs.get(run_id) is proc:
                del self.procs[run_id]
        return code

    def _follow(self, run_id, line):
        for start, step in STEPS:
            if line.startswith(start):
                self._set(run_id, **({'step': step} if step else {'state': 'running', 'step': None, 'ready': now_ms()}))
        if line.startswith(NOTES):
            self._set(run_id, note=line, noteAt=now_ms())

    def _log(self, run_id, text):
        with open(self.log_path(run_id), 'a', encoding='utf-8') as log:
            log.write(text)

    # Logs

    def log(self, query):
        """A run's log (the app's latest by default): its end, since Clear was pressed unless all is asked for, and when
        it was cleared."""
        run_id = query.get('run') or self.app_run
        cleared, cleared_at = self.cleared.get(run_id, (0, None))
        since = 0 if query.get('all') else cleared
        answer = {'run': run_id, 'text': '', 'clearedAt': cleared_at if since else None}
        if not run_id:
            return answer
        path = self.log_path(run_id)
        try:
            with open(path, 'rb') as file:
                tail = os.path.getsize(path) - LOG_TAIL
                file.seek(max(since, tail, 0))
                text = file.read().decode('utf-8', errors='replace')
        except OSError:
            return answer
        # Cut mid-line, the first line is only its end: it starts at the next one.
        answer['text'] = text.partition('\n')[2] if tail > since else text
        return answer

    def clear(self, body):
        """Clear: the run's log shows only what comes after now; undo shows all of it again."""
        run_id = body.get('run') or self.app_run
        try:
            size = os.path.getsize(self.log_path(run_id))
        except (OSError, TypeError):
            size = 0
        if body.get('undo'):
            self.cleared.pop(run_id, None)
        else:
            self.cleared[run_id] = (size, now_ms())
        return self.log({'run': run_id})

    # Tasks on their own

    def run_task(self, body):
        """Runs a task (its dependsOn first) beside the app, in a run of its own; not one already running here."""
        folder, clone = self.place(body.get('folder'))
        label = body.get('label') or ''
        steps = wb_tasks.plan(wb_tasks.read(folder, clone), label, folder)
        if not steps:
            raise ValueError(f'"{label}" has no command to run.')
        with self.lock:
            if any(r['kind'] == 'task' and r['label'] == label and r['folder'] == folder and is_live(r) for r in self.runs.values()):
                raise Conflict(f'"{label}" is already running. Stop it first.')
        run_id = self._new_run({'kind': 'task', 'state': 'running', 'step': steps[0]['label'], 'folder': folder, 'label': label,
                                'title': f'Task {label} in {folder}', 'steps': [s['label'] for s in steps],
                                'ticket': ticket_key(body), 'by': 'claude' if body.get('by') == 'claude' else 'you'})
        threading.Thread(target=self._task, args=(run_id, steps), daemon=True).start()
        return {**self.current(), 'started': run_id}

    def _task(self, run_id, steps):
        cancel = self.cancels[run_id]
        try:
            for task in steps:
                self._set(run_id, step=task['label'])
                self._log(run_id, f"▶ Task: {task['label']}\n")
                code = self._command(run_id, task['command'], task['cwd'], env=task['env'], whole=True)
                if cancel.is_set():
                    raise InterruptedError()
                if code:
                    self._log(run_id, f"The task \"{task['label']}\" failed (exit {code}).\n")
                    self._fail(run_id, f"{task['label']} failed (exit {code}).")
                    return
            self._log(run_id, '✓ Tasks done.\n' if len(steps) > 1 else '✓ Task done.\n')
            self._set(run_id, state='done', step=None)
        except InterruptedError:
            self._set(run_id, state='stopped', step=None)
        except OSError as error:
            self._log(run_id, f'{error}\n')
            self._fail(run_id, str(error))

    # Asking Claude

    def ask(self, body):
        """Sends an entry of a run's log to its ticket's chat (the one open on the page if it's that ticket's), asking
        why it happens: a short question, the entry, and what was running where."""
        entry = (body.get('text') or '').strip()
        if not entry:
            raise ValueError('Nothing to ask about.')
        run = self.run_facts(body['run']) if body.get('run') else self.app_facts()
        tickets = self.app.service('tickets')
        key = run.get('ticket') or (tickets and ticket_by_folder(tickets, run))
        if not key:
            raise Conflict("This run isn't from one of your tickets, so there is no ticket chat to ask in.")
        project_id, iid = (int(part) for part in key.split('-'))
        workspace = tickets.require_repo(project_id, iid)
        tickets.require_checked_out(workspace)
        chat = tickets.ticket_chat(tickets.ticket(project_id, iid), workspace, body.get('chatId'))
        chat.send(ask_text(entry, run))
        return {'chatId': chat.id, 'key': chat.meta.get('ticket')}

    # Talking to the running app

    def send(self, body):
        """Hot reload (SIGUSR1) or hot restart (SIGUSR2), the signals `flutter run --pid-file` listens for."""
        sig = {'reload': signal.SIGUSR1, 'restart': signal.SIGUSR2}.get(body.get('what'))
        if not sig:
            raise ValueError('Reload or restart only.')
        if self.app_facts().get('state') != 'running':
            raise Conflict('The app isn\'t running.')
        try:
            with open(self.pid_path, encoding='utf-8') as file:
                os.kill(int(file.read().strip()), sig)
        except (OSError, ValueError) as error:
            raise Conflict(f"Couldn't reach flutter run: {error}") from error
        self._set(self.app_run, note='Reloading…' if body['what'] == 'reload' else 'Restarting…', noteAt=now_ms())
        return self.current()

    def stop(self, body=None):
        """Stops a run (the app's by default; the app stays open on the device, and the emulator stays up)."""
        run_id = (body or {}).get('run') or self.app_run
        if run_id in self.cancels:
            self.cancels[run_id].set()
        with self.lock:
            proc = self.procs.get(run_id)
        stop_process(proc)
        self._set(run_id, **({'state': 'stopped', 'step': None} if is_live(self.runs.get(run_id)) else {}))
        return self.current()

    def stop_all(self):
        for run_id in list(self.runs):
            if is_live(self.runs.get(run_id)):
                self.stop({'run': run_id})


def stop_process(proc):
    """Ends a process and its children: politely, then by force after 8 seconds."""
    if not proc or proc.poll() is not None:
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=8)
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
    except OSError:
        pass


def ticket_key(body):
    """projectId-iid of the ticket the run was started from, or None."""
    try:
        return f"{int(body['projectId'])}-{int(body['iid'])}"
    except (KeyError, TypeError, ValueError):
        return None


def ticket_by_folder(tickets, run):
    """For a run that doesn't say its ticket (Claude's): the ticket checked out in its folder, looking first at the one
    its label names (#iid)."""
    iid = (run.get('label') or '').lstrip('#')
    loaded = sorted(tickets.loaded(), key=lambda t: str(t['iid']) != iid)
    for ticket in loaded:
        folder = tickets.locate(ticket['projectId'], ticket['iid']).get('folder')
        if folder and os.path.realpath(folder) == run.get('folder'):
            return f"{ticket['projectId']}-{ticket['iid']}"
    return None


def ask_text(entry, run):
    if len(entry) > ASK_LIMIT:
        entry = entry[:ASK_LIMIT] + '\n… (cut short)'
    fence = '````' if '```' in entry else '```'
    what = (f"Running the app ({run.get('config')} on {run.get('deviceName')})" if run.get('kind') != 'task'
            else f"Running the task {run.get('label')}")
    return (f"{what}, this showed up in the log:\n\n"
            f"{fence}\n{entry}\n{fence}\n\nWhy is this happening? Find the cause and tell me briefly; don't change any code yet.")


_runner = {}


def the_runner(app):
    if 'runner' not in _runner:
        _runner['runner'] = Runner(app)
    return _runner['runner']


def routes(app):
    runner = the_runner(app)
    return {
        'GET /api/app-run/options': runner.options,
        'GET /api/app-run/devices': runner.devices,
        'POST /api/app-run/device': runner.manage_device,
        'GET /api/app-run/state': lambda query: runner.current(),
        'GET /api/app-run/log': runner.log,
        'POST /api/app-run/start': runner.start,
        'POST /api/app-run/send': runner.send,
        'POST /api/app-run/ask': runner.ask,
        'POST /api/app-run/clear': runner.clear,
        'POST /api/app-run/task': runner.run_task,
        'POST /api/app-run/stop': runner.stop,
    }


def stop(app):
    the_runner(app).stop_all()

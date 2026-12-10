"""Claude's way to run the app: ticket chats are told (chat.told) to run it, its tasks and its emulators only through
Workbench, with curl, so every run Claude starts is one the user can watch in the ticket's Run tab (its steps, its
log), marked as Claude's. The answers are plain text, short enough to read in a chat: what runs where, how a start or
a task went (waiting for it, up to WAIT_S), and a run's log's last lines."""

import time

import wb_app_run
import wb_devices
from wb_shared import Conflict, Raw

WAIT_S = 100
POLL_S = 1
LOG_LINES = 60
FAILED_LINES = 40
DEFAULT_PORT = 47824  # the workbench script's, for an app the server didn't say its port to

TOLD = """Running the app: Workbench runs it, so the user can watch every run in the ticket's Run tab (its steps and \
its log). Never run `flutter run`, start an emulator or simulator, or run a .vscode/tasks.json task yourself: ask \
Workbench, from the ticket's folder, with

  curl -s -H 'X-Workbench: 1' {url} -d "{{\\"folder\\": \\"$PWD\\", \\"do\\": \\"status\\"}}"

where "do" is one of:
- status: what runs, the launch configurations, the tasks and the devices to run on (their ids)
- run: starts the app ("config" and "device" optional: the first configuration, a device already up); waits until \
it runs or fails, up to {wait} seconds, then says how far it got (ask again with status)
- reload, restart: hot reload or hot restart the running app
- stop: stops the app (or the run "run" names)
- task: runs the task "task" (its label) and waits for it, up to {wait} seconds
- log: the last "lines" lines (default {lines}) of the app's log, or of the run "run" names
Running the app stops whatever app runs now, the user's too: say so before you do it if one is running."""


class Agent:
    def __init__(self, runner):
        self.runner = runner

    def answer(self, body):
        do = body.get('do') or 'status'
        act = {'status': self.status, 'run': self.run, 'reload': self.send, 'restart': self.send, 'stop': self.stop,
               'task': self.task, 'log': self.log}.get(do)
        try:
            text = act(body) if act else f'Unknown "do": {do}. Use status, run, reload, restart, stop, task or log.'
        except (Conflict, LookupError, ValueError, OSError) as error:
            text = f"Couldn't: {error}"
        return Raw((text.rstrip() + '\n').encode('utf-8'), 'text/plain; charset=utf-8')

    def status(self, body):
        options = self.runner.options(body)
        lines = [self.app_line(self.runner.app_facts())]
        lines += [f"Task {r['label']}: {r['state']}{step_words(r)} (run {r['id']})" for r in self.runs(options['folder']) if r['kind'] == 'task'][:5]
        lines.append('\nLaunch configurations: ' + (', '.join(f"{c['name']} ({c['mode']})" for c in options['configs']) or 'none'))
        if options['tasks']:
            lines.append('Tasks: ' + ', '.join(t['label'] for t in options['tasks']))
        lines.append('Devices:')
        lines += [f"  {d['id']}  {d['name']} ({d['kind']}{', up' if d['running'] else ''})" for d in wb_devices.devices(options['folder'])]
        return '\n'.join(lines)

    def runs(self, folder):
        return [run for run in self.runner.current()['runs'] if run['folder'] == folder]

    def run(self, body):
        options = self.runner.options(body)
        if not options['configs']:
            return 'This folder has no Flutter launch configuration in .vscode/launch.json.'
        found = wb_devices.devices(options['folder'])
        device = next((d for d in found if d['id'] == body.get('device')), None) if body.get('device') else \
            next((d for d in found if d['running']), found[0] if found else None)
        if not device:
            return f"No device {body['device']}. Ask for status to see them." if body.get('device') else 'No device to run on.'
        self.runner.start({'folder': options['folder'], 'config': body.get('config') or options['configs'][0]['name'],
                           'device': device['id'], 'deviceName': device['name'], 'by': 'claude'})
        run = self.wait(self.runner.app_run, lambda r: r['state'] != 'starting')
        return self.outcome(run, self.app_line(run))

    def send(self, body):
        self.runner.send({'what': body['do']})
        run_id = self.runner.app_run
        run = self.wait(run_id, lambda r: not (r.get('note') or '').endswith('…'), limit=20)
        return run.get('note') or 'Sent.'

    def stop(self, body):
        self.runner.stop({'run': body.get('run')})
        return 'Stopped.'

    def task(self, body):
        folder = self.runner.options(body)['folder']
        run_id = self.runner.run_task({'folder': folder, 'label': body.get('task') or '', 'by': 'claude'})['started']
        run = self.wait(run_id, lambda r: not wb_app_run.is_live(r))
        return self.outcome(run, f"Task {run['label']}: {run['state']}{step_words(run)} (run {run_id})")

    def log(self, body):
        lines = max(1, min(int(body.get('lines') or LOG_LINES), 2000))
        text = self.runner.log({'run': body.get('run'), 'all': True})['text']
        return '\n'.join(text.splitlines()[-lines:]) or 'The log is empty.'

    def wait(self, run_id, done, limit=WAIT_S):
        end = time.time() + limit
        while True:
            run = self.runner.run_facts(run_id)
            if done(run) or time.time() > end:
                return run
            time.sleep(POLL_S)

    def outcome(self, run, line):
        if run['state'] != 'failed':
            return line
        tail = self.runner.log({'run': run['id'], 'all': True})['text'].splitlines()[-FAILED_LINES:]
        return line + '\n\nThe log ends with:\n' + '\n'.join(tail)

    @staticmethod
    def app_line(run):
        if run.get('state', 'idle') == 'idle':
            return 'The app isn\'t running.'
        who = ' (started by you)' if run.get('by') == 'you' else ''
        where = f"{run.get('config')} on {run.get('deviceName')}"
        if run['state'] == 'failed':
            return f"The app failed{' while ' + run['failedStep'].lower() if run.get('failedStep') else ''}: {run.get('error')} ({where})"
        return f"The app is {run['state']}{step_words(run)}: {where}{who} (run {run['id']})"


def step_words(run):
    return f", {run['step'].lower()}" if run.get('step') else ''


def told(app):
    url = f"http://127.0.0.1:{getattr(app, 'port', DEFAULT_PORT)}/api/app-run/agent"
    return {'ticket': TOLD.format(url=url, wait=WAIT_S, lines=LOG_LINES)}


def fills(app):
    return {'chat.told': lambda: told(app)}


def routes(app):
    agent = Agent(wb_app_run.the_runner(app))
    return {'POST /api/app-run/agent': agent.answer}

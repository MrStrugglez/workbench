"""Claude's way to run the app (docs/ticket-revamp/specs/run.md, rules 42 to 46): ticket chats are told to run it only through Workbench, with
curl, so every run shows on the ticket's Run screen, marked "started by Claude". A run belongs to the ticket whose branch is in that folder.
Claude may stop its own ticket's app, never another's, and runs only where nobody else's app is. Answers are plain text."""

import os
import time

import wb_runs
from wb_run_choice import config_choice, device_choice, is_live
from wb_run_claude import blocked, may_stop
from wb_run_routes import the_runner
from wb_shared import Conflict, Raw

WAIT_S = 100
POLL_S = 1
LOG_LINES = 60
FAILED_LINES = 40
DEFAULT_PORT = 47824  # the workbench script's, for an app the server didn't say its port to

TOLD = """Running the app: Workbench runs it, so the user can watch every run on the ticket's Run screen (its steps and its log), marked as \
yours. Never run `flutter run`, `dotnet run`, an emulator or simulator yourself: ask Workbench, from the ticket's folder, with

  curl -s -H 'X-Workbench: 1' {url} -d "{{\\"folder\\": \\"$PWD\\", \\"do\\": \\"status\\"}}"

where "do" is one of:
- status: this ticket's app, the launch configurations, and the devices (their ids, and which are free)
- run: starts the app ("config" and "device" optional); waits until it runs or fails, up to {wait} seconds, then says how far it got
- reload, restart: hot reload or hot restart this ticket's app
- stop: stops this ticket's app
- log: the last "lines" lines (default {lines}) of this ticket's latest run, or of the run "run" names
Running again stops this ticket's own app first, also one the user started: say so before you do it. You can't stop or replace another ticket's \
app; if a device is taken, choose a free one or ask the user to press Run."""


class Agent:
    def __init__(self, app, runner):
        self.app, self.runner = app, runner

    def answer(self, body):
        act = {'status': self.status, 'run': self.run, 'reload': self.send, 'restart': self.send, 'stop': self.stop, 'task': self.task,
               'log': self.log}.get(body.get('do') or 'status')
        try:
            text = act(body) if act else f"Unknown \"do\": {body.get('do')}. Use status, run, reload, restart, stop, task or log."
        except (Conflict, LookupError, ValueError, OSError) as error:
            text = f"Couldn't: {error}"
        return Raw((text.rstrip() + '\n').encode('utf-8'), 'text/plain; charset=utf-8')

    def ticket(self, body):
        """(ticket, key, folder): the ticket whose branch is checked out in the folder the chat works in."""
        folder = os.path.realpath(body.get('folder') or '')
        tickets = self.app.service('tickets')
        for ticket in tickets.loaded():
            found = tickets.locate(ticket['projectId'], ticket['iid'])
            if found.get('folder') and os.path.realpath(found['folder']) == folder:
                return ticket, found['key'], folder
        raise LookupError(f"No ticket of yours has its branch in {folder}.")

    def mine(self, key):
        return [run for run in self.runner.runs.all() if run.get('ticket') == key and run.get('kind') == 'app']

    def status(self, body):
        ticket, key, folder = self.ticket(body)
        found = self.runner.options(folder)
        runs = self.runner.runs.all()
        lines = [line_of(self.mine(key)[0]) if self.mine(key) else "This ticket's app isn't running."]
        lines.append('\nLaunch configurations: ' + (', '.join(f"{c['name']} ({c['kind']}, {c['mode']})" for c in found['configs']) or found['nothing'] or 'none'))
        devices = self.runner.devices().list(found['platforms'])['devices']
        lines.append('Devices:')
        for device in devices:
            holder = next((run for run in runs if is_live(run) and run.get('place') == device['id']), None)
            who = f", #{holder.get('iid')}'s app is on it" if holder and holder.get('ticket') != key else ', this ticket' if holder else ''
            lines.append(f"  {device['id']}  {device['name']} ({device['kind']}, {device['state']}{who})")
        return '\n'.join(lines)

    def run(self, body):
        ticket, key, folder = self.ticket(body)
        found = self.runner.options(folder)
        if not found['configs']:
            return found['nothing'] or found['error'] or 'Nothing to run here.'
        runs = self.runner.runs.all()
        ticket_last, project_last = self.runner.choices.last(key, ticket['project'])
        config = body.get('config') or config_choice(found['configs'], ticket_last.get('config'), project_last.get('config'))
        chosen = next((each for each in found['configs'] if each['name'] == config), None)
        if not chosen:
            return f'There is no configuration called {config}.'
        device = None
        place = None
        if chosen['kind'] == 'flutter':
            devices = self.runner.devices().list(found['platforms'])['devices']
            device = body.get('device') or device_choice(devices, found['platforms'], key, runs, free_only=True)
            if not device:
                return 'No device is free to run on.'
            place = device
            why = blocked(runs, key, place, devices)
            if why:
                return why
        mine = [run['id'] for run in runs if run.get('ticket') == key and run.get('kind') == 'app' and is_live(run)]
        if chosen['kind'] == 'dotnet':
            _, _, port = self.runner.api_place(chosen['config'], folder)
            why = blocked(runs, key, f'port:{port}', [])
            if why:
                return why
        run = self.runner.start({'projectId': ticket['projectId'], 'iid': ticket['iid'], 'config': config, 'device': device, 'replaces': mine}, by='claude')
        run = self.wait(run['id'], lambda now: now['state'] != 'starting')
        return self.outcome(run)

    def own_live(self, body):
        _, key, _ = self.ticket(body)
        run = next((run for run in self.mine(key) if is_live(run)), None)
        if not run:
            raise Conflict("This ticket's app isn't running.")
        return run

    def send(self, body):
        run = self.runner.send(self.own_live(body)['id'], body['do'])
        run = self.wait(run['id'], lambda now: now.get('noteTone') != 'busy', limit=30)
        return run.get('note') or 'Sent, no answer from flutter yet.'

    def stop(self, body):
        _, key, _ = self.ticket(body)
        run = self.runner.runs.find(body['run']) if body.get('run') else next((run for run in self.mine(key) if is_live(run)), None)
        why = may_stop(run, key) if run else "This ticket's app isn't running."
        if why:
            return why
        self.runner.stop(run['id'])
        return 'Stopped.'

    def task(self, body):
        """Kept for chats told before Tasks had its own way in: Tasks runs it, by its rules (tasks.md, rules 28 and 34)."""
        _, _, folder = self.ticket(body)
        tasks = self.app.service('tickets-tasks')
        if tasks is None:
            return 'Tasks is turned off in Settings, so no task runs from a chat.'
        return tasks.claude({'folder': folder, 'task': body.get('task') or ''})

    def log(self, body):
        lines = max(1, min(int(body.get('lines') or LOG_LINES), 2000))
        if body.get('run'):
            run_id = body['run']
        else:
            _, key, _ = self.ticket(body)
            mine = self.mine(key)
            if not mine:
                return 'Nothing has run for this ticket yet.'
            run_id = mine[0]['id']
        text = self.runner.runs.tail(run_id, whole=True)['text'] or ''
        return '\n'.join(text.splitlines()[-lines:]) or 'The log is empty.'

    def wait(self, run_id, done, limit=WAIT_S):
        end = time.time() + limit
        while True:
            run = self.runner.runs.get(run_id)
            if done(run) or time.time() > end:
                return run
            time.sleep(POLL_S)

    def outcome(self, run, line=None):
        line = line or line_of(run)
        if run['state'] != 'failed':
            return line
        tail = (self.runner.runs.tail(run['id'], whole=True)['text'] or '').splitlines()[-FAILED_LINES:]
        return line + '\n\nThe log ends with:\n' + '\n'.join(tail)


def line_of(run):
    who = ' (started by the user)' if run.get('by') == 'you' else ''
    where = f"{run.get('config')} on {run.get('deviceName')}"
    if run['state'] == 'failed':
        return f"The app didn't start: {run.get('error')} ({where}). {' '.join(run.get('errorLines') or [])}".strip()
    if run['state'] == 'starting':
        return f"The app is starting, {(run.get('step') or '').lower()}: {where}{who} (run {run['id']}). Ask again with status."
    if run['state'] == 'running':
        at = f", at {run['address']}" if run.get('address') else ''
        return f"The app is running: {where}{at}{who} (run {run['id']})"
    return f"The app was stopped{': ' + run['why'] if run.get('why') else ''} ({where}, run {run['id']})"


def told(app):
    url = f"http://127.0.0.1:{getattr(app, 'port', DEFAULT_PORT)}/api/app-run/agent"
    return {'ticket': TOLD.format(url=url, wait=WAIT_S, lines=LOG_LINES)}


def fills(app):
    return {'chat.told': lambda: told(app)}


def routes(app):
    agent = Agent(app, the_runner(app))
    return {'POST /api/app-run/agent': agent.answer}

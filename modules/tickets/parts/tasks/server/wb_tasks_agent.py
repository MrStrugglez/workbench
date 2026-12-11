"""Claude's way to run tasks (docs/ticket-revamp/specs/tasks.md, rules 28 and 44): ticket chats are told to run .vscode/tasks.json tasks only
through Workbench, so every run shows on the ticket's Tasks screen, marked "by Claude". A run belongs to the ticket whose branch is in that
folder. Claude can't say yes: a run Tasks would ask about (public, production, hot reload, another task) is refused with the reason. It may stop
only a run it started. Answers are plain text."""

import time

import wb_runs
from wb_shared import Conflict, Raw
from wb_tasks_model import Model
from wb_tasks_place import ticket_by_folder

WAIT_S = 240
POLL_S = 1
LINES = 60
DEFAULT_PORT = 47824

TOLD = """Running tasks: a .vscode/tasks.json task runs through Workbench, so the user can watch it on the ticket's Tasks screen, step by step. \
Never run one yourself (nor its commands one by one to stand in for it): ask Workbench, from the ticket's folder, with

  curl -s -H 'X-Workbench: 1' {url} -d "{{\\"folder\\": \\"$PWD\\", \\"do\\": \\"list\\"}}"

where "do" is one of:
- list: the tasks you can run here
- run: runs the task "task" (its label) and waits for it, up to {wait} seconds, then says how each step went
- status: this ticket's latest task run
- log: the last "lines" lines (default {lines}) of the failed step's output, or of step "step" (counted from 1) of run "run"
- stop: stops a run you started
Workbench refuses a run that publishes, builds production, stops the app's hot reload or another task: you can't say yes to those. Tell the \
user and ask them to press Run on the Tasks screen."""

WORDS = {'done': 'passed', 'bad': 'failed', 'stopped': 'stopped', 'skip': "didn't run", 'kept': 'kept from the run before', 'run': 'running',
         'wait': 'waiting'}


class Agent:
    def __init__(self, app, runner):
        self.app, self.runner = app, runner

    def answer(self, body):
        return Raw((self.said(body).rstrip() + '\n').encode('utf-8'), 'text/plain; charset=utf-8')

    def said(self, body):
        """The answer in words; also the run part's do=task, so Claude runs tasks by one set of rules."""
        act = {'list': self.list, 'run': self.run, 'status': self.status, 'log': self.log, 'stop': self.stop}.get(body.get('do') or 'list')
        try:
            return act(body) if act else f"Unknown \"do\": {body.get('do')}. Use list, run, status, log or stop."
        except (Conflict, LookupError, ValueError, OSError) as error:
            return f"Couldn't: {error}"

    def here(self, body):
        ticket, where = ticket_by_folder(self.runner.tickets(), body.get('folder'))
        if not where['folder']:
            raise Conflict(where['why'])
        return ticket, where

    def list(self, body):
        _, where = self.here(body)
        model = Model(where['folder'], where['clone'])
        if model.error:
            return model.error
        lines = [f"{label}{' (locked: ' + model.locked(label) + ')' if model.locked(label) else ''}" for label, task in model.tasks.items() if not task.get('hide')]
        return 'Tasks here:\n' + '\n'.join(f'  {line}' for line in lines) if lines else 'This folder has no tasks.'

    def run(self, body):
        ticket, _ = self.here(body)
        answer = self.runner.start({'projectId': ticket['projectId'], 'iid': ticket['iid'], 'label': body.get('task') or ''}, by='claude')
        run = self.wait(answer['run']['id'])
        return told(run, self.failed_tail(run))

    def wait(self, run_id):
        end = time.time() + WAIT_S
        while True:
            run = self.runner.runs.get(run_id)
            if not wb_runs.is_live(run) or time.time() > end:
                return run
            time.sleep(POLL_S)

    def mine(self, body):
        ticket, _ = self.here(body)
        key = f"{ticket['projectId']}-{ticket['iid']}"
        return [run for run in self.runner.runs.all() if run.get('ticket') == key]

    def status(self, body):
        mine = self.mine(body)
        return told(mine[0]) if mine else 'No task has run for this ticket yet.'

    def log(self, body):
        lines = max(1, min(int(body.get('lines') or LINES), 2000))
        run = self.runner.runs.get(str(body['run'])) if body.get('run') else next(iter(self.mine(body)), None)
        if not run:
            return 'No task has run for this ticket yet.'
        steps = run.get('steps') or []
        at = int(body['step']) - 1 if body.get('step') else next((n for n, step in enumerate(steps) if step['state'] in ('bad', 'run')), len(steps) - 1)
        text = self.runner.runs.output(run['id'], at) if 0 <= at < len(steps) else None
        return '\n'.join((text or '').splitlines()[-lines:]) or 'That output is empty, or no longer kept.'

    def stop(self, body):
        run = next((run for run in self.mine(body) if wb_runs.is_live(run)), None)
        if not run:
            return 'No task of this ticket is running.'
        if run.get('by') != 'claude':
            return 'The user started this run, so only they can stop it.'
        self.runner.stop(run['id'])
        return 'Stopped.'

    def failed_tail(self, run):
        at = next((n for n, step in enumerate(run.get('steps') or []) if step['state'] == 'bad'), None)
        return None if at is None else '\n'.join((self.runner.runs.output(run['id'], at) or '').splitlines()[-40:])


def told(run, tail=None):
    lines = [f"Task {run['label']}: {run['state']} (run {run['id']}, in {run['folder']})"]
    for n, step in enumerate(run.get('steps') or [], 1):
        lines.append(f"  {n}. {step['label']}: {WORDS.get(step['state'], step['state'])}{' — ' + step['line'] if step.get('line') else ''}")
        error = step.get('error') or {}
        if error.get('lines'):
            lines.extend(f'     {line}' for line in error['lines'])
    if tail:
        lines.append('\nThe failed step\'s output ends with:\n' + tail)
    return '\n'.join(lines)


def told_words(app):
    url = f"http://127.0.0.1:{getattr(app, 'port', DEFAULT_PORT)}/api/tasks/agent"
    return {'ticket': TOLD.format(url=url, wait=WAIT_S, lines=LINES)}

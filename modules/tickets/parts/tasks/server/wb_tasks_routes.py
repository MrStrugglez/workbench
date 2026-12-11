"""Tasks' routes and fills (docs/ticket-revamp/specs/tasks.md): the screen, the runs, a step's output, running, stopping, again from a step,
handing a failure to the chat, opening tasks.json, looking at and saving changes; Claude's own route; what runs in a folder for core's
folder.busy; and what a ticket chat is told."""

from wb_tasks_agent import Agent, told_words
from wb_tasks_hand import Hands
from wb_tasks_runner import Runner
from wb_tasks_saving import Saving
from wb_tasks_screen import Screen

_made = []


def the_runner(app):
    if not _made:
        _made.append(Runner(app))
    return _made[0]


def routes(app):
    runner = the_runner(app)
    screen, saving = Screen(runner), Saving(runner)
    return {
        'GET /api/tasks/screen': screen.answer,
        'GET /api/tasks/runs': screen.runs,
        'GET /api/tasks/output': screen.output,
        'GET /api/tasks/again': screen.again,
        'POST /api/tasks/run': runner.start,
        'POST /api/tasks/stop': lambda body: {'run': runner.stop(str(body.get('run') or ''))},
        'POST /api/tasks/hand': Hands(runner).hand,
        'POST /api/tasks/open': screen.open,
        'POST /api/tasks/preview': saving.preview,
        'POST /api/tasks/save': saving.save,
        'POST /api/tasks/agent': Agent(app, runner).answer,
    }


def fills(app):
    return {
        'folder.busy': lambda folder: the_runner(app).busy(folder),
        'chat.told': lambda: told_words(app),
    }


class Service:
    """What the run part's older ways in use, so every task runs by Tasks' rules, under its one lock: start(body, by) → { run } or
    { asks }; claude(body) → Claude's answer in words."""

    def __init__(self, app):
        self.runner = the_runner(app)
        self.agent = Agent(app, self.runner)

    def start(self, body, by='you'):
        return self.runner.start(body, by)

    def claude(self, body):
        return self.agent.said({**body, 'do': 'run'})


def service(app):
    return Service(app)


def stop(app):
    the_runner(app).stop_all()

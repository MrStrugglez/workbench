"""What runs in a folder, for core's folder.busy slot: while the app or a task runs from it, its branch doesn't move away under it, and while
a task does, its files don't change either (docs/ticket-revamp/specs/run.md, rule 50; tasks.md, rule 34)."""

import os

from wb_run_choice import is_live
from wb_run_routes import the_runner

REFUSES = {'app': ['lend', 'handBack', 'remove'], 'task': ['pull', 'merge', 'lend', 'handBack', 'remove']}


def busy_in(runs, folder):
    place = os.path.realpath(folder)
    return [{'what': what(run), 'kind': run['kind'], 'refuses': REFUSES[run['kind']], **reloads(run)} for run in runs if is_live(run) and os.path.realpath(run['folder']) == place]


def reloads(run):
    """A Flutter debug app hot reloads from the folder's build, so Tasks asks before a flutter clean there (tasks.md, rule 23)."""
    if run['kind'] == 'app' and run.get('appKind') == 'flutter' and run.get('mode') == 'debug':
        return {'reloads': run.get('deviceName') or 'the device'}
    return {}


def what(run):
    if run['kind'] == 'task':
        return f"The task {run['label']}"
    return f"{run['label']}'s app" if run.get('label', '').startswith('#') else 'The app'


def fills(app):
    return {'folder.busy': lambda folder: busy_in(the_runner(app).runs.all(), folder)}

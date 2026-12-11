"""The old page's task list and the folders it may run in. Running a task is Tasks' (modules/tickets/parts/tasks), by its rules."""

import os

import wb_tasks_json


def listing(folder, clone):
    try:
        return wb_tasks_json.listing(folder, clone), None
    except ValueError as error:
        return [], str(error)


def place(app, folder):
    """(the folder, its project's clone) for a clone or worktree Workbench knows; anything else is refused."""
    repos = app.service('repos')
    folder = os.path.realpath(folder or '')
    project = next((p for path, p in repos.folders_by_project().items() if os.path.realpath(path) == folder), None)
    if not project:
        raise LookupError(f'{folder} is not a clone or worktree Workbench knows.')
    clone = repos.by_project().get(project)
    return folder, clone and os.path.realpath(clone), project

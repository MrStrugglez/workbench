"""Where a ticket's branch can be checked out: the worktrees module's service while it's on (tickets list it in "fills",
so it's optional). With it off a ticket's branch can only be checked out in your clone: there's no worktree to find,
open or lend from."""

import wb_git
from wb_shared import Conflict

OFF = 'Worktrees are turned off (Settings → Modules), so work on the ticket in your clone.'


def folders(app):
    """The worktrees service, or what stands in for it while it's off."""
    return app.service('worktrees') or NoWorktrees(app)


class NoWorktrees:
    def __init__(self, app):
        self.app = app

    def root(self):
        return None

    def path(self, repo, iid):
        return None

    def place(self, repo, branch, iid, current):
        return ('clone', repo, None) if current == branch else (None, None, None)

    def setup_state(self, path):
        return None

    def switch_to(self, repo, branch, base):
        if wb_git.current_branch(repo) == branch:
            return
        self.app.require_quiet(repo, f"this clone ({wb_git.current_branch(repo) or 'a detached HEAD'})")
        if not wb_git.fetch_for_branch(repo, branch, base):
            raise Conflict(f'Can\'t find {base} to start the branch from.')
        wb_git.switch_branch(repo, branch, base)

    def open(self, repo, iid, branch, base, fetch=True):
        raise Conflict(OFF)

    def set_up(self, repo, project, path, then=None):
        if then:
            then()

    def lend(self, repo, path, branch):
        raise Conflict(OFF)

    def open_for(self, workspace, iid, project):
        raise Conflict(OFF)

    def lend_for(self, workspace):
        raise Conflict(OFF)

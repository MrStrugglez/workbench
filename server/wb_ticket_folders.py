"""How features not yet moved into modules reach the worktrees module: app.worktrees is its service while it's on.
With it off a ticket's branch can only be checked out in your clone: there's no worktree to find, open or lend from.
Goes when tickets and loose ends have moved (each then names worktrees in its needs and asks app.service)."""

import wb_git
from wb_shared import Conflict

OFF = 'Worktrees are turned off (Settings → Modules), so work on the ticket in your clone.'


class TicketFolders:
    def __init__(self, app):
        self.app = app

    def __getattr__(self, name):
        return getattr(self.app.modules.services.get('worktrees') or NoWorktrees(self.app), name)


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

    def open(self, repo, iid, branch, base):
        raise Conflict(OFF)

    def set_up(self, repo, project, path, then=None):
        if then:
            then()

    def lend(self, repo, path, branch):
        raise Conflict(OFF)

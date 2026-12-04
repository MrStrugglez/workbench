"""How features not yet moved into modules reach the repos module: app.repos is its service while it's on. With it off
they know no clones, no folders with clones, and have nothing to remember, so they answer as on a Mac with no clones.
Goes when the last of them has moved (each then names repos in its needs and asks app.service)."""

import os


class Clones:
    def __init__(self, app):
        self.app = app

    def __getattr__(self, name):
        return getattr(self.app.modules.services.get('repos') or NO_CLONES, name)


class NoClones:
    def roots(self, config=None):
        return []

    def by_project(self):
        return {}

    def spare_folder(self):
        return os.path.expanduser('~')

    def folders_by_project(self):
        return {}

    def forget(self, worktrees_only=False):
        pass

    def remember(self, path):
        pass


NO_CLONES = NoClones()

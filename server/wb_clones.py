"""How features not yet moved into modules reach the repos module: app.repos is its service while it's on. With it off
they know no clones, no folders with clones, and have nothing to remember, so they answer as on a Mac with no clones.
Goes when the last of them has moved (each then names repos in its needs and asks app.service)."""

import os


class Clones:
    def __init__(self, app):
        self.app = app

    def spare_folder(self):
        """Where Claude drafts something that no one repo fits: your first clones folder, else your home folder."""
        found = [os.path.expanduser(root) for root in self.roots()]
        return next((path for path in found if os.path.isdir(path)), os.path.expanduser('~'))

    def __getattr__(self, name):
        return getattr(self.app.modules.services.get('repos') or NO_CLONES, name)


class NoClones:
    def roots(self, config=None):
        return []

    def by_project(self):
        return {}

    def folders_by_project(self):
        return {}

    def forget(self, worktrees_only=False):
        pass

    def remember(self, path):
        pass


NO_CLONES = NoClones()

"""Your clones and the GitLab server they're on: finding the clones (in the folders you chose, plus ones picked by
hand) and their worktrees, which GitLab server they're on and your sign-in to it, Settings' values for both, and
opening a clone or worktree in Finder or VS Code. Modules that need it reach it as its service."""

import os
import threading
import time

import wb_git
import wb_gitlab
import wb_setup
from wb_gitlab import GitLabError
from wb_shared import Conflict, NotFound, find_claude

DEFAULT_ROOTS = ('~/Development/Repositories', '~/Development', '~/Projects', '~/Code')
REPO_CACHE_SECONDS = 300


class Repos:
    def __init__(self, app):
        self.app = app
        self.repo_cache = {'at': 0.0, 'value': {}}
        self.worktree_cache = {'at': 0.0, 'value': {}}
        self.lock = threading.Lock()
        self.detected_host = None
        wb_gitlab.set_host(self.gitlab_host())

    # config.json: roots (the folders with your clones), repos (clones picked by hand), gitlabHost

    def roots(self, config=None):
        """The folders your clones are in; until you choose, the first usual one that exists."""
        config = config or self.app.config()
        if 'roots' in config:
            return list(config['roots'])
        return [root for root in DEFAULT_ROOTS if os.path.isdir(os.path.expanduser(root))][:1]

    def spare_folder(self):
        """Where Claude drafts something that no one repo fits: your first clones folder, else your home folder."""
        found = [os.path.expanduser(root) for root in self.roots()]
        return next((path for path in found if os.path.isdir(path)), os.path.expanduser('~'))

    def gitlab_host(self, config=None):
        """The GitLab server: chosen in Settings, else worked out from glab's sign-ins and your clones' remotes."""
        config = config or self.app.config()
        if config.get('gitlabHost'):
            return config['gitlabHost']
        if not self.detected_host:
            self.detected_host = wb_setup.detect_gitlab_host(self.roots(config))
        return self.detected_host

    def settings_values(self):
        config = self.app.config()
        return {'roots': self.roots(config), 'repos': list(config.get('repos', [])),
                'gitlabHostNow': self.gitlab_host(config),
                'gitlabHostDetected': self.detected_host or wb_setup.detect_gitlab_host(self.roots(config)),
                'gitlabHosts': wb_setup.glab_hosts()}

    def save(self, changes, config):
        """Puts the changes to this module's settings into config (refusing bad ones); what's done once it's written."""
        if 'roots' in changes:
            roots = [r.strip() for r in changes['roots'] if r.strip()]
            missing = [r for r in roots if not os.path.isdir(os.path.expanduser(r))]
            if missing:
                raise Conflict(f"These folders don't exist: {', '.join(missing)}")
            config['roots'] = roots
            self.detected_host = None
        if 'repos' in changes:
            config['repos'] = changes['repos']
        if 'gitlabHost' in changes:
            host = (changes['gitlabHost'] or '').strip().removeprefix('https://').removeprefix('http://').rstrip('/')
            if host and not wb_setup.valid_host(host):
                raise Conflict(f"{host} isn't a server name, like gitlab.example.com.")
            config['gitlabHost'] = host

        def saved():
            self.forget()
            wb_gitlab.set_host(self.gitlab_host())
        return saved

    def remember(self, path):
        """Adds a clone picked by hand, so it's found from now on."""
        config = self.app.config()
        if path not in config.get('repos', []):
            config['repos'] = [*config.get('repos', []), path]
            self.app.write_config(config)
            self.forget()

    def setup_check(self):
        """The checklist of what Workbench needs on this Mac (a few quick calls, so only when Settings asks)."""
        try:
            glab = wb_gitlab.glab_program()
        except GitLabError:
            glab = None
        try:
            claude = find_claude()
        except Conflict:
            claude = None
        return {'checks': wb_setup.checklist(claude, glab, wb_gitlab.host(), self.by_project())}

    # Finding the clones and their worktrees

    def forget(self, worktrees_only=False):
        """Looks for clones (and worktrees) again on the next ask."""
        if not worktrees_only:
            self.repo_cache['at'] = 0.0
        self.worktree_cache['at'] = 0.0

    def by_project(self):
        """GitLab project path -> local clone, from the sub-folders of your folders and clones picked by hand."""
        with self.lock:
            if time.time() - self.repo_cache['at'] < REPO_CACHE_SECONDS:
                return self.repo_cache['value']
            config = self.app.config()
            candidates = list(config.get('repos', []))
            for root in self.roots(config):
                root = os.path.expanduser(root)
                try:
                    candidates += [os.path.join(root, name) for name in sorted(os.listdir(root))]
                except OSError:
                    pass
            found = {}
            for path in candidates:
                if os.path.exists(os.path.join(path, '.git')):
                    project = wb_git.remote_project(path, wb_gitlab.host())
                    if project and project not in found:
                        found[project] = path
            self.repo_cache.update(at=time.time(), value=found)
            return found

    def worktrees_by_project(self):
        """Worktree folder -> the GitLab project of its clone, for every clone's worktrees (yours or Workbench's)."""
        with self.lock:
            if time.time() - self.worktree_cache['at'] < REPO_CACHE_SECONDS:
                return self.worktree_cache['value']
        found = {w['path']: project for project, repo in self.by_project().items() for w in wb_git.worktree_list(repo)}
        with self.lock:
            self.worktree_cache.update(at=time.time(), value=found)
        return found

    def folders_by_project(self):
        """Every folder work on a project happens in (its clone and its worktrees) -> the project."""
        return {**{path: project for project, path in self.by_project().items()}, **self.worktrees_by_project()}

    def folders_shown(self):
        """The folders Settings may show in Finder: yours with clones, the clones and their worktrees."""
        return [*(os.path.expanduser(root) for root in self.roots()), *self.by_project().values(), *self.worktrees_by_project()]

    def open_folder(self, body):
        """Opens a clone or worktree in Finder or VS Code."""
        path = os.path.realpath(body.get('path') or '')
        if path not in {os.path.realpath(folder) for folder in self.folders_by_project()} or not os.path.isdir(path):
            raise NotFound("That isn't a clone or worktree Workbench knows.")
        if body.get('app') == 'vscode':
            wb_setup.open_in_vscode(path)
        else:
            wb_setup.reveal(path)
        return {'ok': True}


_made = []


def the_repos(app):
    """The one Repos of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Repos(app))
    return _made[0]


def service(app):
    return the_repos(app)


def fills(app):
    repos = the_repos(app)
    return {
        'files.roots': lambda: list(repos.folders_by_project()),
        'folders.shown': repos.folders_shown,
        'settings.values': repos.settings_values,
        'settings.save': repos.save,
    }


def routes(app):
    repos = the_repos(app)
    return {
        'GET /api/setup': lambda query: repos.setup_check(),
        'POST /api/folder/open': repos.open_folder,
    }

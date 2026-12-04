"""Your clones and the GitLab server: finding the clones (in the folders you chose, plus ones picked by hand), which
GitLab server they're on, Settings' values, the setup checklist, and opening Workbench's folders in Finder or VS Code."""

import json
import os
import subprocess
import threading
import time

import wb_control
import wb_git
import wb_gitlab
import wb_setup
import wb_worktrees
from wb_gitlab import GitLabError
from wb_shared import Conflict, NotFound, find_claude

REPO_CACHE_SECONDS = 300


class Repos:
    def __init__(self, app):
        self.app = app
        self.repo_cache = {'at': 0.0, 'value': {}}
        self.worktree_cache = {'at': 0.0, 'value': {}}
        self.lock = threading.Lock()
        self.detected_host = None
        wb_gitlab.set_host(self.gitlab_host())

    def gitlab_host(self, config=None):
        """The GitLab server: chosen in Settings, else worked out from glab's sign-ins and your clones' remotes."""
        chosen = (config or self.app.config()).get('gitlabHost')
        if chosen:
            return chosen
        if not self.detected_host:
            self.detected_host = wb_setup.detect_gitlab_host((config or self.app.config())['roots'])
        return self.detected_host

    def settings(self):
        """Everything the Settings window shows, with what each setting falls back to when left on automatic."""
        config = self.app.config()
        return {**config, 'home': os.path.expanduser('~'), 'generalFolderNow': self.app.general.folder(),
                'gitlabHostNow': self.gitlab_host(config),
                'gitlabHostDetected': self.detected_host or wb_setup.detect_gitlab_host(config['roots']),
                'gitlabHosts': wb_setup.glab_hosts()}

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
        return {'checks': wb_setup.checklist(claude, glab, wb_gitlab.host(), self.by_project(), self.app.general.folder())}

    def save_config(self, changes):
        config = self.app.config()
        if 'roots' in changes:
            roots = [r.strip() for r in changes['roots'] if r.strip()]
            missing = [r for r in roots if not os.path.isdir(os.path.expanduser(r))]
            if missing:
                raise Conflict(f"These folders don't exist: {', '.join(missing)}")
            config['roots'] = roots
            self.detected_host = None
        if 'repos' in changes:
            config['repos'] = changes['repos']
        if 'generalFolder' in changes:
            chosen = (changes['generalFolder'] or '').strip()
            if chosen and not os.path.isdir(os.path.expanduser(chosen)):
                raise Conflict(f"{chosen} doesn't exist.")
            config['generalFolder'] = chosen
        if 'gitlabHost' in changes:
            host = (changes['gitlabHost'] or '').strip().removeprefix('https://').removeprefix('http://').rstrip('/')
            if host and not wb_setup.valid_host(host):
                raise Conflict(f"{host} isn't a server name, like gitlab.example.com.")
            config['gitlabHost'] = host
        if 'hiddenAgents' in changes:
            config['hiddenAgents'] = sorted(set(changes['hiddenAgents']))
        if 'worktreeSetup' in changes:
            config['worktreeSetup'] = {project: {'copy': [p.strip() for p in setup.get('copy', []) if p.strip()],
                                                 'setup': (setup.get('setup') or '').strip()}
                                       for project, setup in changes['worktreeSetup'].items()}
        self.app.write_config(config)
        self.forget()
        wb_gitlab.set_host(self.gitlab_host(config))
        return {**config, 'projects': self.by_project()}

    def forget(self, worktrees_only=False):
        """Looks for clones (and worktrees) again on the next ask."""
        if not worktrees_only:
            self.repo_cache['at'] = 0.0
        self.worktree_cache['at'] = 0.0

    def remember(self, path):
        config = self.app.config()
        if path not in config['repos']:
            self.save_config({'repos': config['repos'] + [path]})

    def by_project(self):
        """GitLab project path -> local clone, from the sub-folders of your folders and clones picked by hand."""
        with self.lock:
            if time.time() - self.repo_cache['at'] < REPO_CACHE_SECONDS:
                return self.repo_cache['value']
            config = self.app.config()
            candidates = list(config['repos'])
            for root in config['roots']:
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
        found = {w['path']: project for project, repo in self.by_project().items() for w in wb_worktrees.listing(repo)}
        with self.lock:
            self.worktree_cache.update(at=time.time(), value=found)
        return found

    def folders_by_project(self):
        """Every folder work on a project happens in (its clone and its worktrees) -> the project."""
        return {**{path: project for project, path in self.by_project().items()}, **self.worktrees_by_project()}

    # Opening folders: only Workbench's own, the page can't open anything else

    def reveal(self, body):
        """Opens one of Workbench's own folders in Finder."""
        path = os.path.realpath(os.path.expanduser(body.get('path') or ''))
        config = self.app.config()
        known = {wb_control.ROOT, os.path.realpath(self.app.data), self.app.general.folder(),
                 os.path.expanduser('~/.claude/projects'), *(os.path.expanduser(r) for r in config['roots']),
                 *self.by_project().values(), *self.worktrees_by_project()}
        if path not in {os.path.realpath(p) for p in known} or not os.path.isdir(path):
            raise NotFound("That isn't one of Workbench's folders.")
        wb_setup.reveal(path)
        return {'ok': True}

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


def pick_folder(prompt):
    """Opens the macOS folder picker and returns the chosen folder, or None when it was cancelled."""
    script = ['tell application "System Events"', 'activate',
              f'set chosen to POSIX path of (choose folder with prompt {json.dumps(prompt or "Choose a folder")})',
              'end tell', 'return chosen']
    args = ['osascript']
    for line in script:
        args += ['-e', line]
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        return None
    if result.returncode != 0:
        if '-128' in result.stderr:
            return None
        raise Conflict(f"Couldn't open the folder picker: {result.stderr.strip()}")
    return result.stdout.strip().rstrip('/') or None


def fills(app):
    return {'files.roots': lambda: list(app.repos.folders_by_project())}


def routes(app):
    repos = app.repos
    return {
        'GET /api/config': lambda query: repos.settings(),
        'GET /api/setup': lambda query: repos.setup_check(),
        'POST /api/config': repos.save_config,
        'POST /api/reveal': repos.reveal,
        'POST /api/folder/open': repos.open_folder,
        'POST /api/pick-folder': lambda body: {'path': pick_folder(body.get('prompt'))},
    }

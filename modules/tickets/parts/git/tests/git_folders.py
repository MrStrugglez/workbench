"""For the Git screen's tests: a made-up GitLab (a bare repository), a clone of it on develop, and two tickets with a worktree each, all real
git in a temporary folder. `self.git(...)` runs git as another program would."""

import os
import subprocess
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

import wb_git
import wb_git_acts
import wb_git_cleanup
import wb_git_folders
import wb_git_hands
import wb_git_history_page
import wb_git_look
import wb_git_resolving
import wb_git_undoing
import wb_worktree_actions
from tests.helpers import GIT_ENV, commit, make_repo, run_git, write
from wb_shared import Conflict
from wb_slots import Slots

LINES = ''.join(f'line {number}\n' for number in range(1, 41))
BRANCHES = {355: '355-cover', 356: '356-other'}


def read(folder, path):
    with open(os.path.join(folder, path), 'rb') as file:
        return file.read()


class FakeTickets:
    def __init__(self, case):
        self.case, self.mr, self.merged = case, None, None

    def ticket(self, project_id, iid):
        return {'project': 'group/app', 'projectId': project_id, 'iid': iid, 'title': f'Ticket {iid}'}

    def me(self):
        return 'me'

    def locate(self, project_id, iid):
        repo, branch = self.case.clone, BRANCHES[iid]
        worktrees = self.case.app.worktrees
        place, folder, worktree = worktrees.place(repo, branch, iid, wb_git.current_branch(repo))
        return {'key': f'{project_id}-{iid}', 'repo': repo, 'branch': branch, 'target': 'develop', 'targetFrom': 'started', 'mr': self.mr, 'merged': self.merged,
                'place': place, 'folder': folder, 'worktree': {'path': worktree, 'setup': None} if worktree else None,
                'localBranch': wb_git.ref_exists(repo, f'refs/heads/{branch}'), 'remoteBranch': wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}')}

    def ticket_chat(self, ticket, workspace, chat_id):
        return self.case.chat(workspace['folder'], 'idle')


class FakeApp:
    def __init__(self, case, roots):
        self.slots, self.saved, self.said = Slots(), {}, []
        self.setup = {'copy': ['config/*.env'], 'setup': ''}
        self.chats = SimpleNamespace(chats={})
        self.repos = SimpleNamespace(roots=lambda: [roots], forget=lambda **_: None, by_project=lambda: {'group/app': case.clone})
        self.worktrees = wb_worktree_actions.Worktrees(self)
        self.tickets = FakeTickets(case)

    def config(self):
        return {'worktreeSetup': {'group/app': self.setup}}

    def service(self, name):
        return {'repos': self.repos, 'worktrees': self.worktrees, 'tickets': self.tickets}.get(name)

    def working_in(self, folder, inside=False):
        return next((chat for chat in self.chats.chats.values() if chat.state == 'working' and
                     f"{chat.meta['cwd']}/".startswith(f'{os.path.realpath(folder)}/')), None)

    def busy_in(self, folder):
        return self.slots.flat('folder.busy', folder)

    def deliver(self, chat, body):
        self.said.append(body['text'])
        chat.state = 'working'

    def _load(self, name):
        return dict(self.saved.get(name, {}))

    def _save(self, name, value):
        self.saved[name] = dict(value)


class GitCase(unittest.TestCase):
    def setUp(self):
        place = tempfile.TemporaryDirectory()
        self.addCleanup(place.cleanup)
        environment = mock.patch.dict(os.environ, GIT_ENV)
        environment.start()
        self.addCleanup(environment.stop)
        self.root = os.path.realpath(place.name)
        self.origin, self.clone = os.path.join(self.root, 'origin.git'), os.path.join(self.root, 'app')
        os.makedirs(self.origin)
        run_git(self.origin, 'init', '-q', '--bare')
        make_repo(self.clone)
        self.fill_clone()
        self.app = FakeApp(self, self.root)
        self.folder = self.new_worktree(355)
        self.other = self.new_worktree(356)
        for module in (wb_git_look, wb_git_acts, wb_git_folders):
            module._made.clear()
        self.acts = wb_git_acts.the_acts(self.app)
        self.folders = wb_git_folders.the_folders(self.app)
        self.hands = wb_git_hands.Hands(self.app)
        self.pages = wb_git_history_page.Pages(self.app)
        self.undoing = wb_git_undoing.Undoing(self.app)
        self.resolving = wb_git_resolving.Resolving(self.app)
        self.cleaning = wb_git_cleanup.CleaningUp(self.app)
        self.ids = {'projectId': 101, 'iid': 355}

    def fill_clone(self):
        run_git(self.clone, 'remote', 'add', 'origin', self.origin)
        run_git(self.clone, 'checkout', '-q', '-b', 'develop')
        write(self.clone, 'a.txt', LINES)
        write(self.clone, 'b.txt', LINES)
        write(self.clone, 'lib/c.txt', LINES)
        write(self.clone, '.gitignore', 'config/*.env\nbuild/\n')
        write(self.clone, 'config/dev.env', 'KEY=clone\n')
        commit(self.clone, 'First')
        run_git(self.clone, 'push', '-q', '-u', 'origin', 'develop')

    def new_worktree(self, iid):
        path, _ = self.app.worktrees.open(self.clone, iid, BRANCHES[iid], 'origin/develop', fetch=False)
        self.app.worktrees.set_up(self.clone, 'group/app', path)
        return path

    def git(self, folder, *args):
        return run_git(folder, *args)

    def chat(self, folder, state):
        chat = SimpleNamespace(id=f'chat-{len(self.app.chats.chats)}', state=state, meta={'cwd': os.path.realpath(folder), 'title': 'Chat'}, events=[])
        self.app.chats.chats[chat.id] = chat
        return chat

    def someone_pushes(self, branch, path, text, message='From a colleague'):
        """A commit on GitLab's copy of a branch that this Mac doesn't know of yet."""
        theirs = os.path.join(self.root, 'theirs')
        if not os.path.isdir(theirs):
            subprocess.run(['git', 'clone', '-q', self.origin, theirs], check=True, capture_output=True)
        run_git(theirs, 'fetch', '-q', 'origin')
        run_git(theirs, 'checkout', '-q', '-B', 'work', f'origin/{branch}')
        write(theirs, path, text)
        made = commit(theirs, message)
        run_git(theirs, 'push', '-q', 'origin', f'work:{branch}')
        return made

    def look(self, iid=355):
        return self.acts.looks.look({'projectId': 101, 'iid': iid})

    def shown(self, state=None, **more):
        """What the page sends with a press: what it showed."""
        state = state or self.look()
        return {**self.ids, 'head': state['head'], 'seen': state['seen'], 'branch': state['branch'], 'base': state['base'], **more}

    def paths(self, state=None):
        return [each['path'] for each in (state or self.look())['files']]

    def commit(self, *paths, message='Work', state=None, **more):
        return self.acts.commit(self.shown(state, paths=list(paths), message=message, **more))

    def merge(self):
        """Fetches, looks, and merges what's new on the base."""
        self.acts.fetch(self.ids)
        return self.acts.merge(self.shown())

    def hook(self, name, text):
        path = os.path.join(self.clone, '.git', 'hooks', name)
        with open(path, 'w', encoding='utf-8') as file:
            file.write(f'#!/bin/sh\n{text}\n')
        os.chmod(path, 0o755)

    def everything(self, folder):
        """All that has to be as before when something is refused or undone: the branch, its commit, what's staged and every file's bytes."""
        files = {}
        for place, folders, names in os.walk(folder):
            folders[:] = [name for name in folders if name != '.git']
            for name in names:
                full = os.path.join(place, name)
                if name != '.git':
                    files[os.path.relpath(full, folder)] = os.readlink(full) if os.path.islink(full) else (read(folder, full), os.stat(full).st_mode)
        return (self.git(folder, 'rev-parse', 'HEAD'), self.git(folder, 'branch', '--show-current'), self.git(folder, 'status', '--porcelain'), files)

    def refused(self, act, *args, **how):
        """The words of the refusal."""
        with self.assertRaises(Conflict) as caught:
            act(*args, **how)
        self.details = caught.exception.details
        return str(caught.exception)

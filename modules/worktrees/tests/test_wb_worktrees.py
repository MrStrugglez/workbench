"""Worktrees: a ticket's branch is in its worktree, your clone or nowhere; lending it to the clone and back remembers
what the clone was on; a branch never moves out of a folder with uncommitted work; a new worktree gets the
gitignored files its clone's setup lists."""

import os
import tempfile
import unittest

import wb_worktree_actions
import wb_worktrees
from tests.helpers import commit, make_repo, run_git, write
from wb_shared import Conflict


class FakeRepos:
    def __init__(self, root, clone):
        self.root, self.clone = root, clone

    def roots(self, config=None):
        return [self.root]

    def by_project(self):
        return {'group/app': self.clone}

    def forget(self, worktrees_only=False):
        pass


class FakeChats:
    chats = {}


class FakeApp:
    def __init__(self, data, repos):
        self.data, self.repos, self.chats, self.saved = data, repos, FakeChats(), {}

    def service(self, name):
        return self.repos if name == 'repos' else None

    def config(self):
        return {'worktreeSetup': {'group/app': {'copy': ['config/*.env'], 'setup': ''}}}

    def require_quiet(self, folder, name, untracked=False, act='switch'):
        if run_git(folder, 'status', '--porcelain', f"--untracked-files={'all' if untracked else 'no'}"):
            raise Conflict(f'{name} has uncommitted changes.')

    def _load(self, name):
        return dict(self.saved.get(name, {}))

    def _save(self, name, value):
        self.saved[name] = dict(value)


class WorktreesTest(unittest.TestCase):
    def setUp(self):
        self.root = os.path.realpath(tempfile.mkdtemp())
        self.clone = make_repo(os.path.join(self.root, 'app'))
        write(self.clone, '.gitignore', 'config/*.env\n')
        write(self.clone, 'README.md', 'hello\n')
        commit(self.clone, 'first')
        write(self.clone, 'config/local.env', 'KEY=1\n')
        self.app = FakeApp(tempfile.mkdtemp(), FakeRepos(self.root, self.clone))
        self.worktrees = wb_worktree_actions.Worktrees(self.app)

    def open_ticket_worktree(self):
        path, created = self.worktrees.open(self.clone, 7, '7-fix', 'main')
        self.assertTrue(created)
        return path

    def test_opens_a_worktree_in_its_own_folder_and_finds_the_branch_there(self):
        path = self.open_ticket_worktree()
        self.assertEqual(path, os.path.join(self.root, '.worktrees', 'app-7'))
        self.assertEqual(self.worktrees.place(self.clone, '7-fix', 7, 'main'), ('worktree', path, path))
        self.assertEqual(self.worktrees.open(self.clone, 7, '7-fix', 'main'), (path, False))
        self.assertEqual(self.worktrees.place(self.clone, '8-other', 8, 'main'), (None, None, None))

    def test_lends_the_branch_to_the_clone_and_remembers_what_it_was_on(self):
        path = self.open_ticket_worktree()
        self.worktrees.lend(self.clone, path, '7-fix')
        self.assertEqual(run_git(self.clone, 'branch', '--show-current'), '7-fix')
        self.assertEqual(self.worktrees.lent_from(self.clone, '7-fix'), 'main')
        self.assertEqual(self.worktrees.place(self.clone, '7-fix', 7, '7-fix'), ('clone', self.clone, path))

    def test_lends_a_tickets_branch_only_from_its_worktree(self):
        path = self.open_ticket_worktree()
        workspace = {'repo': self.clone, 'branch': '7-fix', 'target': 'main', 'place': 'worktree', 'folder': path,
                     'localBranch': True, 'remoteBranch': False}
        self.assertEqual(self.worktrees.open_for(workspace, 7, 'group/app'), {'ok': True})
        self.worktrees.lend_for(workspace)
        self.assertEqual(run_git(self.clone, 'branch', '--show-current'), '7-fix')
        with self.assertRaises(Conflict):
            self.worktrees.lend_for({**workspace, 'place': 'clone', 'folder': self.clone})
        with self.assertRaises(Conflict):
            self.worktrees.open_for({**workspace, 'place': None, 'localBranch': False}, 7, 'group/app')

    def test_never_lends_from_a_worktree_with_uncommitted_work(self):
        path = self.open_ticket_worktree()
        write(path, 'README.md', 'changed\n')
        with self.assertRaises(Conflict):
            self.worktrees.lend(self.clone, path, '7-fix')
        self.assertEqual(run_git(self.clone, 'branch', '--show-current'), 'main')

    def test_wont_switch_the_clone_to_a_branch_held_by_a_worktree(self):
        self.open_ticket_worktree()
        with self.assertRaises(Conflict):
            self.worktrees.switch_to(self.clone, '7-fix', 'main')

    def test_switches_the_clone_to_a_new_branch_from_its_base(self):
        self.worktrees.switch_to(self.clone, '9-new', 'main')
        self.assertEqual(run_git(self.clone, 'branch', '--show-current'), '9-new')

    def test_copies_the_gitignored_files_the_setup_lists(self):
        path = self.open_ticket_worktree()
        self.worktrees.set_up(self.clone, 'group/app', path)
        self.assertTrue(os.path.isfile(os.path.join(path, 'config', 'local.env')))
        self.assertIsNone(wb_worktrees.setup_state(path))

    def test_copies_only_what_the_worktrees_branch_ignores_too(self):
        """Review 8, server 2: an older branch without the ignore line gets no env file it could commit."""
        run_git(self.clone, 'branch', '9-old', 'main')
        write(self.clone, '.gitignore', 'config/*.env\n# more\n')
        commit(self.clone, 'later')
        path, _ = self.worktrees.open(self.clone, 9, '9-old', 'main')
        write(path, '.gitignore', '')
        commit(path, 'no ignores on this branch')
        self.assertEqual(wb_worktrees.copy_setup_files(self.clone, path, ['config/*.env']), [])
        self.assertEqual(run_git(path, 'status', '--porcelain').strip(), '')

    def test_removes_only_its_own_worktrees(self):
        path = self.open_ticket_worktree()
        self.worktrees.remove({'path': path})
        self.assertFalse(os.path.exists(path))
        with self.assertRaises(Exception):
            self.worktrees.remove({'path': self.clone})


if __name__ == '__main__':
    unittest.main()

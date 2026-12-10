"""Pushing when GitLab's copy of the branch has moved on: the push is refused with the commits it has, and pulling
rebases the branch's own commits onto them (or, when they conflict, leaves the branch as it was)."""

import os
import tempfile
import unittest

import wb_commits
import wb_git
from wb_shared import Conflict
from tests.helpers import commit, make_repo, run_git, write


class PullAndPushTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        origin = os.path.join(self.folder.name, 'origin.git')
        run_git(self.folder.name, 'init', '-q', '--bare', origin)
        self.repo = make_repo(os.path.join(self.folder.name, 'clone'))
        run_git(self.repo, 'remote', 'add', 'origin', origin)
        write(self.repo, 'shared.txt', 'one\n')
        commit(self.repo, 'start')
        run_git(self.repo, 'push', '-q', '-u', 'origin', 'main')
        self.other = os.path.join(self.folder.name, 'other')
        run_git(self.folder.name, 'clone', '-q', origin, self.other)
        run_git(self.other, 'config', 'user.email', 'other@example.com')
        run_git(self.other, 'config', 'user.name', 'Other')

    def workspace(self):
        return {'repo': self.repo, 'folder': self.repo, 'branch': 'main'}

    def push_from_elsewhere(self, name, text):
        write(self.other, name, text)
        commit(self.other, f'{name} from elsewhere')
        run_git(self.other, 'push', '-q', 'origin', 'main')

    def test_a_push_behind_gitlab_is_refused_plainly_and_names_what_gitlab_has(self):
        self.push_from_elsewhere('theirs.txt', 'theirs\n')
        write(self.repo, 'mine.txt', 'mine\n')
        commit(self.repo, 'mine')
        with self.assertRaises(wb_git.PushRejected):
            wb_git.push(self.repo, 'main')
        self.assertEqual([c['subject'] for c in wb_commits.incoming(self.workspace())], ['theirs.txt from elsewhere'])

    def test_pulling_puts_your_commits_on_top_so_the_push_goes_through(self):
        self.push_from_elsewhere('theirs.txt', 'theirs\n')
        write(self.repo, 'mine.txt', 'mine\n')
        commit(self.repo, 'mine')
        wb_commits.pull(self.workspace())
        wb_git.push(self.repo, 'main')
        subjects = run_git(self.repo, 'log', '--format=%s', 'origin/main').split('\n')
        self.assertEqual(subjects[:2], ['mine', 'theirs.txt from elsewhere'])

    def test_a_conflicting_pull_leaves_the_branch_as_it_was(self):
        self.push_from_elsewhere('shared.txt', 'theirs\n')
        write(self.repo, 'shared.txt', 'ours\n')
        commit(self.repo, 'mine')
        before = run_git(self.repo, 'rev-parse', 'HEAD')
        with self.assertRaises(Conflict):
            wb_commits.pull(self.workspace())
        self.assertEqual(run_git(self.repo, 'rev-parse', 'HEAD'), before)
        self.assertEqual(wb_git.uncommitted_files(self.repo), [])


if __name__ == '__main__':
    unittest.main()

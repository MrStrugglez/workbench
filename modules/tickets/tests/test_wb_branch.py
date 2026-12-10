"""Branch health: how far a ticket's branch is behind and ahead of its target, and the files merging the target in would
conflict in, read from a real clone with a bare origin; and merging the target in, which git does when it's clean and
which is refused (leaving the branch as it was) when it would conflict or there are uncommitted changes."""

import os
import tempfile
import unittest
from types import SimpleNamespace

import wb_branch
from wb_shared import Conflict
from tests.helpers import commit, make_repo, run_git, write


class BranchHealthTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        origin = os.path.join(self.folder.name, 'origin.git')
        run_git(self.folder.name, 'init', '-q', '--bare', origin)
        self.repo = make_repo(os.path.join(self.folder.name, 'clone'))
        run_git(self.repo, 'remote', 'add', 'origin', origin)
        write(self.repo, 'shared.txt', 'one\n')
        commit(self.repo, 'start')
        run_git(self.repo, 'push', '-q', 'origin', 'main')
        run_git(self.repo, 'switch', '-q', '-c', 'feature')
        write(self.repo, 'feature.txt', 'mine\n')
        commit(self.repo, 'feature work')
        wb_branch.compare.cache_clear()

    def workspace(self, **extra):
        return {'repo': self.repo, 'target': 'main', 'branch': 'feature', 'localBranch': True, **extra}

    def move_target(self, text):
        run_git(self.repo, 'switch', '-q', 'main')
        write(self.repo, 'shared.txt', text)
        commit(self.repo, 'target moves on')
        run_git(self.repo, 'push', '-q', 'origin', 'main')
        run_git(self.repo, 'switch', '-q', 'feature')

    def test_up_to_date_branch_is_not_behind(self):
        health = wb_branch.health(self.workspace(), fetch=False)
        self.assertEqual((health['targetRef'], health['head'], health['behind'], health['ahead']), ('origin/main', 'feature', 0, 1))
        self.assertEqual(health['conflicts'], [])

    def test_behind_without_conflicts(self):
        self.move_target('two\n')
        health = wb_branch.health(self.workspace(), fetch=False)
        self.assertEqual((health['behind'], health['ahead'], health['conflicts']), (1, 1, []))

    def test_behind_with_conflicts_names_the_files(self):
        self.move_target('theirs\n')
        write(self.repo, 'shared.txt', 'ours\n')
        commit(self.repo, 'clashing change')
        health = wb_branch.health(self.workspace(), fetch=False)
        self.assertEqual((health['behind'], health['ahead'], health['conflicts']), (1, 2, ['shared.txt']))

    def test_merges_a_clean_target_in_without_pushing(self):
        self.move_target('two\n')
        health = wb_branch.merge_target(self.workspace(folder=self.repo))
        self.assertEqual((health['behind'], health['ahead']), (0, 2))
        self.assertEqual(run_git(self.repo, 'log', '-1', '--format=%s').strip(), "Merge remote-tracking branch 'origin/main' into feature")

    def test_refuses_a_merge_that_would_conflict(self):
        self.move_target('theirs\n')
        write(self.repo, 'shared.txt', 'ours\n')
        commit(self.repo, 'clashing change')
        before = run_git(self.repo, 'rev-parse', 'HEAD')
        with self.assertRaisesRegex(Conflict, 'shared.txt'):
            wb_branch.merge_target(self.workspace(folder=self.repo))
        self.assertEqual(run_git(self.repo, 'rev-parse', 'HEAD'), before)

    def test_refuses_to_merge_over_uncommitted_changes(self):
        self.move_target('two\n')
        write(self.repo, 'feature.txt', 'half done\n')
        with self.assertRaisesRegex(Conflict, 'Commit'):
            wb_branch.merge_target(self.workspace(folder=self.repo))

    def test_missing_branch_gives_only_the_target(self):
        health = wb_branch.health(self.workspace(localBranch=False), fetch=False)
        self.assertEqual(health, {'target': 'main', 'fetchError': None})

    def test_no_clone_gives_nothing(self):
        self.assertIsNone(wb_branch.health({'repo': None, 'target': 'main', 'branch': 'feature'}, fetch=False))

    def test_routes_locate_the_ticket(self):
        tickets = SimpleNamespace(locate=lambda project_id, iid: self.workspace())
        routes = wb_branch.routes(SimpleNamespace(service={'tickets': tickets}.get))
        self.assertEqual(routes['GET /api/branch-health']({'projectId': '101', 'iid': '7'})['health']['ahead'], 1)
        self.assertIsNone(routes['POST /api/branch-health/fetch']({'projectId': '101', 'iid': '7'})['health']['fetchError'])


if __name__ == '__main__':
    unittest.main()

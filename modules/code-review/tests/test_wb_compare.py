"""wb_compare: the Changes tab's diff between two points of a branch, with each line's layer (on GitLab, only
committed here, or not committed), in a throwaway repo with a fake origin."""

import os
import tempfile
import unittest
from unittest import mock

from tests.helpers import GIT_ENV, commit, make_repo, run_git, write

import wb_compare


class PiecesTest(unittest.TestCase):
    def test_ends(self):
        self.assertEqual(wb_compare.ends('unpushed'), ('pushed', 'now'))
        self.assertEqual(wb_compare.ends('nonsense'), ('target', 'now'))
        self.assertEqual(wb_compare.ends('custom', 'round:1'), ('round:1', 'now'))

    def test_head_ref(self):
        self.assertEqual(wb_compare.head_ref({'branch': 'b', 'localBranch': True}), 'b')
        self.assertEqual(wb_compare.head_ref({'branch': 'b', 'remoteBranch': True}), 'origin/b')
        self.assertIsNone(wb_compare.head_ref({'branch': 'b'}))

    def test_approval_of_a_renamed_file(self):
        approved = {'old.py': {'version': 'v'}}
        self.assertEqual(wb_compare.approval_of(approved, {'path': 'new.py', 'oldPath': 'old.py', 'status': 'R'}), {'version': 'v'})
        self.assertIsNone(wb_compare.approval_of(approved, {'path': 'new.py', 'oldPath': 'old.py', 'status': 'M'}))

    def test_review_pins_are_stable_refs(self):
        ref = wb_compare.review_pin('7-12', 'src/a b.py')
        self.assertTrue(ref.startswith('refs/workbench/reviewed/7-12/'))
        self.assertEqual(ref, wb_compare.review_pin('7-12', 'src/a b.py'))
        self.assertNotEqual(ref, wb_compare.review_pin('7-12', 'src/c.py'))


class CompareTest(unittest.TestCase):
    """main has a.txt; the feature branch changes line 2 and pushes, changes line 3 in a local commit, and leaves line
    4 uncommitted."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        environment = mock.patch.dict(os.environ, GIT_ENV)
        environment.start()
        self.addCleanup(environment.stop)
        remote = os.path.join(self.folder.name, 'remote.git')
        os.makedirs(remote)
        run_git(remote, 'init', '-q', '--bare')
        self.repo = make_repo(os.path.join(self.folder.name, 'clone'))
        run_git(self.repo, 'remote', 'add', 'origin', remote)
        write(self.repo, 'a.txt', '1\n2\n3\n4\n')
        commit(self.repo, 'base')
        run_git(self.repo, 'push', '-q', 'origin', 'main')
        run_git(self.repo, 'checkout', '-q', '-b', 'feature')
        write(self.repo, 'a.txt', '1\nTWO\n3\n4\n')
        commit(self.repo, 'pushed change')
        run_git(self.repo, 'push', '-q', 'origin', 'feature')
        write(self.repo, 'a.txt', '1\nTWO\nTHREE\n4\n')
        commit(self.repo, 'local change')
        write(self.repo, 'a.txt', '1\nTWO\nTHREE\nFOUR\n')
        run_git(self.repo, 'fetch', '-q', 'origin')
        self.workspace = {'repo': self.repo, 'folder': self.repo, 'branch': 'feature', 'target': 'main',
                          'localBranch': True, 'remoteBranch': True}
        self.review = {'rounds': [], 'approved': {}}

    def test_all_marks_each_line_with_its_layer(self):
        result = wb_compare.compare(self.workspace, self.review, 'all')
        [file] = result['files']
        self.assertEqual(file['path'], 'a.txt')
        self.assertEqual(file['layers'], {'uncommitted': [4], 'local': [3]})
        self.assertTrue(file['uncommitted'] and file['unpushed'])
        self.assertEqual((result['targetLabel'], result['endLabel'], result['pushed']), ('origin/main', 'on disk', True))
        self.assertEqual([c['subject'] for c in result['commits']], ['local change', 'pushed change'])

    def test_gitlab_view_ends_at_the_pushed_branch(self):
        [file] = wb_compare.compare(self.workspace, self.review, 'gitlab')['files']
        added = [line['text'] for hunk in file['hunks'] for line in hunk['lines'] if line['type'] == 'add']
        self.assertEqual(added, ['TWO'])

    def test_fingerprint_changes_with_the_work_on_disk(self):
        before = wb_compare.compare(self.workspace, self.review, 'all', fingerprint_only=True)['fingerprint']
        self.assertEqual(before, wb_compare.compare(self.workspace, self.review, 'all', fingerprint_only=True)['fingerprint'])
        write(self.repo, 'b.txt', 'new\n')
        self.assertNotEqual(before, wb_compare.compare(self.workspace, self.review, 'all', fingerprint_only=True)['fingerprint'])

    def test_views_with_nothing_to_show_say_why(self):
        result = wb_compare.compare(self.workspace, self.review, 'since')
        self.assertEqual((result['files'], result['note']), ([], 'No review round yet.'))
        nothing_pushed = {**self.workspace, 'remoteBranch': False}
        result = wb_compare.compare(nothing_pushed, self.review, 'gitlab')
        self.assertEqual(result['note'], 'Nothing is on GitLab yet: push the branch first.')

    def test_a_reviewed_file_that_changed_since_gets_the_diff_since(self):
        reviewed = wb_compare.compare(self.workspace, self.review, 'gitlab')['files'][0]['version']
        approved = {'approved': {'a.txt': {'version': reviewed, 'at': 0, 'base': None}}, 'rounds': []}
        with mock.patch.object(wb_compare, 'base_at', return_value=None):
            [file] = wb_compare.compare(self.workspace, approved, 'all')['files']
        self.assertEqual(file['reviewedVersion'], reviewed)
        self.assertEqual((file['sinceReview']['additions'], file['sinceReview']['deletions']), (2, 2))

    def test_deleted_and_renamed_files_get_versions_that_can_be_marked_reviewed(self):
        write(self.repo, 'gone.txt', 'bye\n')
        write(self.repo, 'old.txt', 'same\n')
        commit(self.repo, 'two more files')
        run_git(self.repo, 'branch', '-q', 'start')
        os.remove(os.path.join(self.repo, 'gone.txt'))
        run_git(self.repo, 'mv', 'old.txt', 'new.txt')
        workspace = {**self.workspace, 'target': 'start', 'remoteBranch': False}
        files = {f['path']: f for f in wb_compare.compare(workspace, self.review, 'all')['files']}
        self.assertIsNone(files['gone.txt']['nowVersion'])
        renamed = files['new.txt']['nowVersion']
        self.assertEqual(run_git(self.repo, 'cat-file', '-t', renamed).strip(), 'blob')
        for path, version in (('gone.txt', None), ('new.txt', renamed)):
            wb_compare.pin_review(self.repo, '1-2', path, version)

    def test_a_version_git_doesnt_have_is_not_an_error(self):
        wb_compare.pin_review(self.repo, '1-2', 'x.txt', '921edbf9161dc89b76223f5ba3f0cbcf3816df56')
        self.assertEqual(run_git(self.repo, 'for-each-ref', 'refs/workbench/').strip(), '')


if __name__ == '__main__':
    unittest.main()

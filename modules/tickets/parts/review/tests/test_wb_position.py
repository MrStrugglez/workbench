"""Commenting on GitLab from a line of the diff: where that line is in the merge request's own diff."""

import unittest
from unittest import mock

import wb_position
import wb_review_git
import wb_review_tabs
from wb_shared import Conflict

from tests.helpers import commit, run_git, write
from test_wb_compare import RepoTest


class PositionTest(RepoTest):
    """The MR on GitLab changes line 2; since then, two lines were added on top here and line 8 changed, not pushed."""

    def setUp(self):
        super().setUp()
        base = run_git(self.repo, 'rev-parse', 'main')
        self.put('a.txt', l2='two')
        self.head = commit(self.repo)
        self.push()
        self.put('a.txt', l1='new\nlines\n1', l8='eight')
        commit(self.repo)
        patcher = mock.patch.object(wb_review_git.wb_gitlab, 'merge_request_ends', return_value={'base_sha': base, 'head_sha': self.head})
        patcher.start()
        self.addCleanup(patcher.stop)

    def place(self, side, line, text=None, path='a.txt'):
        return wb_review_tabs.Review.place_on_gitlab(self.workspace, {'iid': 3, 'projectId': 1}, {'path': path, 'side': side, 'line': line, 'text': text})

    def refused(self, *where, **more):
        with self.assertRaises(Conflict) as found:
            self.place(*where, **more)
        return str(found.exception)

    def test_an_added_line(self):
        self.assertEqual(self.place('new', 4, 'two'), {'old': None, 'new': 2, 'path': 'a.txt', 'oldPath': 'a.txt', 'head': self.head})

    def test_an_unchanged_line(self):
        found = self.place('new', 7, '5')
        self.assertEqual((found['old'], found['new']), (5, 5))

    def test_a_removed_line(self):
        found = self.place('old', 2, '2')
        self.assertEqual((found['old'], found['new']), (2, None))

    def test_a_removed_line_after_the_target_was_merged_in(self):
        self.edit_on_main('a.txt', '5\n', 'five\nand a half\n')
        self.merge_main()
        self.assertEqual(self.place('old', 2, '2')['old'], 2)
        self.assertEqual(self.place('new', 4, 'two')['new'], 2)

    def test_what_gitlab_doesnt_have_yet(self):
        self.assertIn('push it first', self.refused('new', 10, 'eight'))
        self.assertIn('push it first', self.refused('old', 8, '8'))
        write(self.repo, 'b.txt', 'b\nmore\n')
        self.assertIn('push it first', self.refused('new', 1, 'b', path='b.txt'))

    def test_the_page_is_behind(self):
        self.assertIn('refresh', self.refused('new', 4, 'something else'))

    def test_a_file_renamed_here_since(self):
        run_git(self.repo, 'mv', 'a.txt', 'renamed.txt')
        found = self.place('new', 4, 'two', path='renamed.txt')
        self.assertEqual((found['path'], found['new']), ('a.txt', 2))

    def test_lines_of_a_file_thats_the_same_on_both_sides(self):
        self.assertEqual(wb_position.carried_back([], 4), 4)


if __name__ == '__main__':
    unittest.main()

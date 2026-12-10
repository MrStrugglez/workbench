"""wb_ticket_writes.ends_of: the changes a draft is written from, also once the ticket is merged."""

import unittest
from unittest import mock

import wb_gitlab
import wb_ticket_writes as writes

MERGED = {'repo': '/clone', 'merged': {'projectId': 101, 'iid': 170}, 'branch': '348-x', 'localBranch': True, 'remoteBranch': True, 'target': 'develop'}


class EndsTest(unittest.TestCase):
    def ends(self, workspace, refs=None, has=True):
        ask = mock.Mock(side_effect=[refs] if refs is not None else wb_gitlab.GitLabError('away', 'network'))
        with mock.patch.object(wb_gitlab, 'merge_request_ends', ask), mock.patch.object(writes.wb_git, 'rev', lambda repo, commit: has and commit), \
                mock.patch.object(writes.wb_git, 'target_ref', lambda repo, target: f'origin/{target}'), mock.patch.object(writes.wb_git, 'merge_base', lambda repo, target, head: f'base of {head}'):
            return tuple(writes.ends_of(workspace))

    def test_merged_uses_the_merge_requests_commits(self):
        self.assertEqual(self.ends(MERGED, {'base_sha': 'a', 'head_sha': 'b'}), ('a', 'b'))

    def test_merged_without_those_commits_uses_the_branch_if_there_is_one(self):
        self.assertEqual(self.ends(MERGED, {'base_sha': 'a', 'head_sha': 'b'}, has=False), ('base of 348-x', '348-x'))
        self.assertEqual(self.ends(MERGED), ('base of 348-x', '348-x'))
        self.assertEqual(self.ends({**MERGED, 'localBranch': None, 'remoteBranch': None}), (None, None))

    def test_open_uses_the_branch(self):
        self.assertEqual(self.ends({**MERGED, 'merged': None, 'localBranch': None}), ('base of origin/348-x', 'origin/348-x'))
        self.assertEqual(self.ends({**MERGED, 'merged': None, 'repo': None}), (None, None))


if __name__ == '__main__':
    unittest.main()

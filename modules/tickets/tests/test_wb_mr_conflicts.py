"""A merge request made before its first commit: GitLab says it conflicts, and goes on saying so for some seconds after that commit. Nothing may
show "Conflicts" because of it: not the old page's badge and the Dashboard (the list), not My tickets' next step."""

import unittest
from unittest import mock

import wb_gitlab
import wb_gitlab_facts
import wb_mr_conflicts
import wb_tickets
from wb_mr_conflicts import CHECK_SECONDS, judged

LISTED = {'project_id': 1, 'iid': 88, 'state': 'opened', 'sha': 'aaa', 'has_conflicts': True, 'detailed_merge_status': 'commits_status', 'source_branch': '7-fix'}
NODE = {'projectId': '1', 'iid': '88', 'state': 'opened', 'conflicts': True, 'detailedMergeStatus': 'COMMITS_STATUS', 'commitCount': 0}


class ConflictsTest(unittest.TestCase):
    def setUp(self):
        self.now = 1000
        for patch in (mock.patch.object(wb_mr_conflicts, '_seen', {}), mock.patch.object(wb_mr_conflicts.time, 'time', lambda: self.now)):
            patch.start()
            self.addCleanup(patch.stop)

    def test_without_commits_there_is_no_conflict(self):
        self.assertEqual(judged('a', True, 'commits_status', 'x'), (False, 'commits_status'))
        self.assertEqual(judged('a', True, 'conflict', 'x', 0), (False, 'commits_status'))

    def test_a_conflict_first_seen_is_one_and_one_right_after_a_push_waits(self):
        self.assertEqual(judged('a', True, 'conflict', 'x', 2), (True, 'conflict'))
        self.assertEqual(judged('a', True, 'conflict', 'y', 3), (False, 'checking'))
        self.now += CHECK_SECONDS
        self.assertEqual(judged('a', True, 'conflict', 'y', 3), (True, 'conflict'))

    def test_what_isnt_a_conflict_stays_as_gitlab_says_it(self):
        self.assertEqual(judged('a', False, 'not_approved', 'x'), (False, 'not_approved'))

    def listed(self, **changes):
        return wb_gitlab.merge_request_summary({**LISTED, **changes}, {})

    def test_the_lists_badge_and_the_dashboard(self):
        seen = [self.listed(), self.listed(sha='bbb', detailed_merge_status='conflict')]
        self.assertEqual([mr['mergeStatus'] for mr in seen], ['commits_status', 'checking'])
        self.assertEqual([wb_tickets.mr_attention([{'projectId': 1, 'iid': 7, 'title': '', 'mergeRequests': [mr]}]) for mr in seen], [[], []])
        self.now += CHECK_SECONDS
        self.assertEqual(self.listed(sha='bbb', detailed_merge_status='conflict')['mergeStatus'], 'conflict')

    def test_my_tickets_from_either_api(self):
        self.assertFalse(wb_gitlab_facts.from_rest(LISTED)['conflicts'])
        for node, conflicts in ((NODE, False), ({**NODE, 'commitCount': 1, 'detailedMergeStatus': 'CONFLICT'}, False)):
            found = wb_gitlab_facts.from_graphql(node)
            self.assertEqual((found['conflicts'], found['mergeStatus'] == 'conflict'), (conflicts, conflicts))
        self.now += CHECK_SECONDS
        self.assertTrue(wb_gitlab_facts.from_graphql({**NODE, 'commitCount': 1, 'detailedMergeStatus': 'CONFLICT'})['conflicts'])


if __name__ == '__main__':
    unittest.main()

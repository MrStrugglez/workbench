"""MR health: GitLab's answer about a ticket's MR, shaped for the band (checks GitLab doesn't run left out, threads
still open counted, reviewers' states), asked about the ticket's open MR in the project its address names; a ticket
without an MR answers that, and a ticket that isn't yours is refused."""

import unittest
from unittest import mock

import wb_gitlab
import wb_mr_health

NODE = {
    'iid': '169', 'title': 'Help', 'state': 'opened', 'draft': False, 'sourceBranch': '346-help', 'targetBranch': 'develop',
    'webUrl': 'https://gitlab.example/group/app/-/merge_requests/169', 'detailedMergeStatus': 'CONFLICT', 'conflicts': True,
    'divergedFromTargetBranch': True, 'autoMergeEnabled': False, 'mergedAt': None, 'mergeUser': None, 'approved': False,
    'approvedBy': {'nodes': []},
    'reviewers': {'nodes': [{'name': 'Robert', 'mergeRequestInteraction': {'reviewState': 'REQUESTED_CHANGES', 'approved': False}}]},
    'resolvableDiscussionsCount': 8, 'resolvedDiscussionsCount': 6, 'headPipeline': {'status': 'FAILED'},
    'mergeabilityChecks': [{'identifier': 'CONFLICT', 'status': 'FAILED'}, {'identifier': 'CI_MUST_PASS', 'status': 'INACTIVE'},
                           {'identifier': 'DRAFT_STATUS', 'status': 'SUCCESS'}],
}
MR = {'iid': 169, 'state': 'opened', 'webUrl': 'https://gitlab.example/group/app/-/merge_requests/169'}


class ShapeTest(unittest.TestCase):
    def test_shapes_gitlabs_answer_for_the_band(self):
        health = wb_mr_health.shape(NODE)
        self.assertEqual(health['status'], 'conflict')
        self.assertEqual(health['checks'], [{'id': 'conflict', 'status': 'failed'}, {'id': 'draft_status', 'status': 'success'}])
        self.assertEqual(health['threads'], {'open': 2, 'all': 8})
        self.assertEqual(health['reviewers'], [{'name': 'Robert', 'state': 'requested_changes', 'approved': False}])
        self.assertEqual((health['mr']['iid'], health['pipeline'], health['behind']), (169, 'failed', True))

    def test_without_commits_it_doesnt_conflict_nor_right_after_the_first(self):
        empty = {**NODE, 'webUrl': 'https://gitlab.example/group/app/-/merge_requests/88', 'commitCount': 0, 'detailedMergeStatus': 'COMMITS_STATUS'}
        for node, status in ((empty, 'commits_status'), ({**empty, 'commitCount': 1, 'detailedMergeStatus': 'CONFLICT'}, 'checking')):
            health = wb_mr_health.shape(node)
            self.assertEqual((health['conflicts'], health['status'], [check['id'] for check in health['checks']]), (False, status, ['draft_status']))


class HealthTest(unittest.TestCase):
    def ask(self, ticket):
        with mock.patch.object(wb_gitlab, 'cached_ticket', return_value=ticket), \
                mock.patch.object(wb_gitlab, 'graphql', return_value={'project': {'mergeRequest': NODE}}) as graphql:
            return wb_mr_health.health(1, 7), graphql

    def test_asks_about_the_open_mr_in_its_own_project(self):
        merged = {**MR, 'iid': 150, 'state': 'merged', 'webUrl': 'https://gitlab.example/other/x/-/merge_requests/150'}
        health, graphql = self.ask({'mergeRequests': [MR, merged]})
        self.assertEqual(health['mr']['iid'], 169)
        self.assertIn('project(fullPath: "group/app")', graphql.call_args[0][0])
        self.assertIn('mergeRequest(iid: "169")', graphql.call_args[0][0])

    def test_a_ticket_without_an_mr_says_so(self):
        health, graphql = self.ask({'mergeRequests': []})
        self.assertEqual(health, {'mr': None})
        graphql.assert_not_called()

    def test_refuses_a_ticket_that_isnt_yours(self):
        with mock.patch.object(wb_gitlab, 'cached_ticket', return_value=None):
            with self.assertRaises(LookupError):
                wb_mr_health.health(1, 7)


if __name__ == '__main__':
    unittest.main()

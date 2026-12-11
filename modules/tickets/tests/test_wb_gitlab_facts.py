"""Your merge requests from a GitLab older than mergeabilityChecks (server/data/wb_gitlab_facts.py): GraphQL answers nothing at all to a field
it lacks, so they're asked for again without it, and what blocks them comes from the merge status."""

import unittest
from unittest import mock

import wb_gitlab
import wb_gitlab_facts

NODE = {'iid': '177', 'projectId': 101, 'title': 'T', 'state': 'opened', 'draft': False, 'description': '', 'sourceBranch': 'b', 'targetBranch': 'develop',
        'webUrl': 'https://gitlab.example.com/g/a/-/merge_requests/177', 'mergedAt': None, 'detailedMergeStatus': 'DISCUSSIONS_NOT_RESOLVED', 'conflicts': False,
        'shouldBeRebased': False, 'autoMergeEnabled': False, 'headPipeline': None, 'commitCount': 2, 'author': {'username': 'me', 'name': 'Me', 'bot': False},
        'assignees': {'nodes': []}, 'reviewers': {'nodes': []}, 'approvedBy': {'nodes': []},
        'discussions': {'pageInfo': {'hasNextPage': False}, 'nodes': [{'resolvable': True, 'resolved': False, 'notes': {'nodes': []}}]}}


class OlderGitLabTest(unittest.TestCase):
    def setUp(self):
        wb_gitlab_facts._without_checks.clear()
        self.addCleanup(wb_gitlab_facts._without_checks.clear)
        self.queries = []

        def graphql(query):
            self.queries.append('mergeabilityChecks' in query)
            return {} if 'mergeabilityChecks' in query else {'currentUser': {'authoredMergeRequests': {'nodes': [NODE]}}}
        for name, value in (('graphql', graphql), ('host', lambda: 'old.example.com')):
            patch = mock.patch.object(wb_gitlab, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_they_are_read_without_the_checks(self):
        found, = wb_gitlab_facts.your_open_mrs()
        self.assertEqual((found['stops']['count'], found['stops']['blocking']), (1, ['discussions_not_resolved']))
        wb_gitlab_facts.your_open_mrs()
        self.assertEqual(self.queries, [True, False, False])

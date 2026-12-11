"""What the merge request's screen makes of GitLab's answers and failures (server/data/wb_mr_gitlab.py, core's wb_gitlab.classify)."""

import unittest
from unittest import mock

import wb_gitlab
import wb_mr_gitlab
from wb_gitlab import GitLabError

TIMED_OUT = 'Put "https://gitlab.example.com/api/v4/projects/401/merge_requests/401/merge": dial tcp 10.0.0.1:443: i/o timeout'


class ClassifyTest(unittest.TestCase):
    def test_a_401_in_an_address_is_not_a_sign_in(self):
        self.assertEqual(wb_gitlab.classify(TIMED_OUT).kind, 'network')
        self.assertEqual(wb_gitlab.classify('glab: SHA does not match HEAD of source branch: 4019e2 (HTTP 409)').kind, 'other')

    def test_gitlabs_401_is_still_a_sign_in(self):
        for said in ('glab: 401 Unauthorized (HTTP 401)', 'HTTP 401: unauthorized', 'glab auth login first'):
            with self.subTest(said=said):
                self.assertEqual(wb_gitlab.classify(said).kind, 'login')


class ApprovalsTest(unittest.TestCase):
    def setUp(self):
        wb_mr_gitlab._no_approvals.clear()
        self.addCleanup(wb_mr_gitlab._no_approvals.clear)

    def ask(self, *answers):
        found = []
        with mock.patch.object(wb_gitlab, 'host', return_value='gitlab.example.com'), mock.patch.object(wb_mr_gitlab, 'one_node', side_effect=answers) as asked:
            for _ in answers:
                found.append(wb_mr_gitlab.approvals('group/app', 177))
        return found, asked.call_count

    def test_a_failure_is_asked_again(self):
        found, asked = self.ask(GitLabError('glab: 502 Bad Gateway (HTTP 502)', 'other'), {'approvalsRequired': 2, 'approvalsLeft': 1})
        self.assertEqual((found, asked), ([None, {'required': 2, 'given': 1}], 2))

    def test_a_gitlab_without_them_is_not_asked_again_for_a_while(self):
        found, asked = self.ask(None, {'approvalsRequired': 2, 'approvalsLeft': 1})
        self.assertEqual((found, asked), ([None, None], 1))

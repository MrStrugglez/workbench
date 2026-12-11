"""What My tickets keeps of GitLab (server/wb_tickets_on_gitlab.py): a merge request one screen read by itself isn't undone by a refresh that
was already out."""

import threading
import unittest
from unittest import mock

import wb_gitlab
from wb_tickets_on_gitlab import OnGitLab


def mr(state):
    return {'projectId': 101, 'iid': 177, 'state': state, 'sourceBranch': '355-x', 'targetBranch': 'develop', 'webUrl': 'https://h/g/a/-/merge_requests/177',
            'title': 't', 'description': 'Related to #355', 'draft': False, 'people': ['tester'], 'details': True, 'mergedAt': None}


class SlowGitLab:
    """Answers that the merge request is open; `held` keeps that answer on its way until `go` is set."""

    def __init__(self):
        self.held, self.asked, self.go = False, threading.Event(), threading.Event()

    me = staticmethod(lambda: {'username': 'tester'})
    assigned_issues = staticmethod(lambda: [{'project_id': 101, 'iid': 355, 'updated_at': 'x', 'references': {'full': 'g/a#355'}, 'title': 'T'}])
    ticket_of = staticmethod(lambda issue, mrs: wb_gitlab.ticket_summary(issue, mrs))
    related = staticmethod(lambda issue: [mr('opened')])
    mrs_again = staticmethod(lambda mrs: [])
    columns = staticmethod(lambda project_id: [])

    def your_open_mrs(self):
        found = [mr('opened')]
        if self.held:
            self.asked.set()
            self.go.wait(5)
        return found


class KeptTest(unittest.TestCase):
    def setUp(self):
        for name, value in (('username', lambda: 'tester'), ('host', lambda: 'gitlab.example.com'), ('put_tickets', lambda tickets: None)):
            patch = mock.patch.object(wb_gitlab, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_a_merge_read_meanwhile_outlives_the_refresh(self):
        gitlab = SlowGitLab()
        there = OnGitLab(gitlab)
        there.refresh()
        gitlab.held = True
        refresh = threading.Thread(target=there.refresh)
        refresh.start()
        gitlab.asked.wait(5)
        there.put_mr(mr('merged'))
        gitlab.go.set()
        refresh.join(5)
        self.assertEqual((there.mrs[(101, 177)]['state'], there.tickets[0]['mergeRequests'][0]['state']), ('merged', 'merged'))
        gitlab.held = False
        there.started = 0
        there.refresh()
        self.assertEqual(there.mrs[(101, 177)]['state'], 'opened')  # a later answer is GitLab's again

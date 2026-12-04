"""The Dashboard's server side: each ticket's stage from GitLab and its clone's branches, what needs you (the chats'
prompts plus the dashboard.attention fills, one broken fill left out), and what a session's tokens are put down to."""

import os
import tempfile
import unittest
import unittest.mock
from types import SimpleNamespace

import wb_dashboard
from tests.helpers import commit, make_repo, run_git, write
from wb_shared import ROOT
from wb_slots import Slots


def ticket(iid, *merge_requests, title='A ticket'):
    return {'projectId': 101, 'iid': iid, 'title': title, 'project': 'group/app', 'updatedAt': '2026-12-01T10:00:00Z',
            'mergeRequests': list(merge_requests)}


def mr(iid, state='opened', draft=False, branch='feature', pipeline=None):
    return {'iid': iid, 'state': state, 'draft': draft, 'sourceBranch': branch, 'pipeline': pipeline, 'webUrl': 'https://x/mr'}


class FakeApp:
    def __init__(self, repo, tickets, chats=None):
        self.repos = SimpleNamespace(by_project=lambda: {'group/app': repo}, folders_by_project=lambda: {repo: 'group/app'})
        self.tickets = SimpleNamespace(loaded=lambda: tickets)
        self.slots = Slots()
        self.waiting_items = []
        self.chats = SimpleNamespace(chats=chats or {}, get=lambda chat_id: (chats or {}).get(chat_id))
        self.tracker = SimpleNamespace(agents=lambda since, now: [])
        self.usage = SimpleNamespace(replies_since=lambda now: [])

    def service(self, name):
        return {'repos': self.repos, 'tickets': self.tickets}.get(name)

    def waiting(self):
        return list(self.waiting_items)

    def scope_label(self, name):
        return {'workbench': 'Workbench', 'general': 'Chat'}.get(name)


class DashboardTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = make_repo(os.path.join(folder.name, 'app'))
        write(self.repo, 'readme.txt', 'hello\n')
        commit(self.repo, 'start')
        run_git(self.repo, 'branch', '8-started-here')

    def test_stages_come_from_merge_requests_and_branches(self):
        tickets = [ticket(7), ticket(8), ticket(9, mr(3, draft=True)), ticket(10, mr(4)), ticket(11, mr(5, state='merged'))]
        stages = {s['iid']: s['stage'] for s in wb_dashboard.ticket_stages(FakeApp(self.repo, tickets), tickets)}
        self.assertEqual(stages, {7: 'todo', 8: 'working', 9: 'working', 10: 'review', 11: 'merged'})

    def test_attention_is_the_chats_prompts_and_the_fills_oldest_first(self):
        app = FakeApp(self.repo, [ticket(7)])
        app.waiting_items = [{'kind': 'permission', 'chat': 'c1', 'at': 300}]
        app.slots.fill('dashboard.attention', lambda tickets: [{'kind': 'pipeline', 'ticket': '101-7', 'what': 'Failed',
                                                                 'at': 100} for _ in tickets], 'tickets')
        app.slots.fill('dashboard.attention', lambda tickets: 1 / 0, 'broken')
        with unittest.mock.patch('sys.stderr'):
            attention = wb_dashboard.dashboard(app)['attention']
        self.assertEqual([item['kind'] for item in attention], ['pipeline', 'permission'])

    def test_tokens_are_put_down_to_a_chat_kind_a_ticket_workbench_or_a_project(self):
        chats = {'c1': SimpleNamespace(meta={'scope': 'general', 'title': 'Hi'}),
                 'c2': SimpleNamespace(meta={'scope': 'ticket', 'ticket': '101-7', 'title': 'Old title'})}
        tickets = [ticket(7, title='Fix it')]
        label = wb_dashboard.work_label(FakeApp(self.repo, tickets, chats), tickets)
        self.assertEqual(label({'id': 'c1'}), 'Chat')
        self.assertEqual(label({'id': 'c2'}), '#7 Fix it')
        self.assertEqual(label({'cwd': os.path.join(ROOT, 'server')}), 'Workbench')
        self.assertEqual(label({'cwd': self.repo, 'branch': '7-fix-it'}), '#7 Fix it')
        self.assertEqual(label({'cwd': self.repo, 'branch': 'other'}), 'app')
        self.assertEqual(label({'cwd': '/somewhere/else/'}), 'else')


if __name__ == '__main__':
    unittest.main()

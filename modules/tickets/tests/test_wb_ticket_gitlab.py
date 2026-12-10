"""data/wb_ticket_gitlab: a ticket from GitLab's answer, what each change sends, and the activity in one order."""

import unittest
from unittest import mock

import wb_ticket_gitlab as on_gitlab
from wb_gitlab import GitLabError

ISSUE = {'iid': 355, 'title': 'Old', 'description': None, 'labels': ['App', 'Doing'], 'assignees': [{'id': 2, 'username': 'lena', 'name': 'Lena'}], 'milestone': {'id': 5, 'title': '2026.5', 'x': 1},
         'due_date': None, 'references': {'full': 'group/app#355'}, 'author': {'name': 'Tom'}, 'created_at': '2026-12-01', 'web_url': 'u', 'state': 'opened'}
COLUMNS = ['Doing', 'Testing']
TOM, ME = {'username': 'tom', 'name': 'Tom Baker'}, {'username': 'me', 'name': 'My Name'}


class TicketTest(unittest.TestCase):
    def write(self, change, lock=None, answer=ISSUE):
        with mock.patch('wb_ticket_gitlab.wb_gitlab.api_json', side_effect=[answer]) as sent:
            return on_gitlab.write(101, 355, COLUMNS, change, lock), sent.call_args.args[1]

    def test_the_column_is_not_one_of_the_labels(self):
        ticket = on_gitlab.ticket_of(ISSUE, COLUMNS)
        self.assertEqual((ticket['labels'], ticket['column'], ticket['description'], ticket['lockVersion']), (['App'], 'Doing', '', None))
        self.assertEqual((ticket['assignee']['id'], ticket['milestone']), (2, {'id': 5, 'title': '2026.5'}))

    def test_what_each_change_sends(self):
        for change, payload in (({'title': 'New'}, {'title': 'New'}), ({'assignee': None}, {'assignee_ids': [0]}), ({'assignee': {'id': 3}}, {'assignee_ids': [3]}),
                                ({'milestone': None}, {'milestone_id': 0}), ({'due': None}, {'due_date': ''}), ({'column': 'Testing'}, {'remove_labels': 'Doing', 'add_labels': 'Testing'}),
                                ({'column': None}, {'remove_labels': 'Doing,Testing'}), ({'labels': {'on': ['A', 'B'], 'off': []}}, {'add_labels': 'A,B'})):
            with self.subTest(change):
                answer, sent = self.write(change, lock=4)
                self.assertEqual(sent, {**payload, **({'lock_version': 4} if 'title' in change else {})})
                self.assertEqual(answer['ticket']['title'], 'Old')

    def test_a_gitlab_without_versions_is_sent_none(self):
        self.assertEqual(self.write({'description': 'x'})[1], {'description': 'x'})

    def test_failures(self):
        stale = GitLabError('PUT https://x: 409 {message: 409 Conflict}')
        self.assertEqual(self.write({'title': 'New'}, 4, stale)[0], {'stale': True})
        self.assertEqual(self.write({'due': 'x'}, 4, stale)[0]['unreached'], False)
        self.assertEqual(self.write({'title': 'New'}, 4, GitLabError('gone', 'network'))[0], {'why': 'gone', 'unreached': True})


class ActivityTest(unittest.TestCase):
    ANSWERS = {
        'notes': [{'id': 1, 'body': 'assigned to @me', 'system': True, 'author': TOM, 'created_at': '2026-12-01T10:00'},
                  {'id': 2, 'body': 'When?', 'system': False, 'author': TOM, 'created_at': '2026-12-03T10:00'},
                  {'id': 3, 'body': 'Today, @tom.', 'system': False, 'author': ME, 'created_at': '2026-12-04T10:00', 'internal': True},
                  {'id': 4, 'body': 'changed title from **Old{- one-}** to **Old{+ two+}**', 'system': True, 'author': ME, 'created_at': '2026-12-05T10:00'}],
        'label': [{'id': n, 'user': TOM, 'created_at': '2026-12-02T10:00', 'action': action, 'label': label} for n, (action, label) in enumerate(
            [('add', {'name': 'App'}), ('add', {'name': 'Bug'}), ('remove', {'name': 'New'}), ('add', None)])],
        'milestone': [{'id': 1, 'user': ME, 'created_at': '2026-12-02T11:00', 'action': 'add', 'milestone': {'title': '2026.5'}}],
        'state': [{'id': 1, 'user': None, 'created_at': '2026-12-06T10:00', 'state': 'closed'}],
    }

    def read(self, fails=()):
        def pages(path):
            kind = next(kind for kind in self.ANSWERS if kind in path.rsplit('/', 1)[1])
            if kind in fails:
                raise GitLabError('no')
            return self.ANSWERS[kind]
        with mock.patch.multiple('wb_ticket_gitlab.wb_gitlab', api_pages=pages, username=lambda: 'me', me=lambda: ME):
            return on_gitlab.activity(101, 355)

    def test_everything_in_the_order_it_happened(self):
        self.assertEqual([(each['who'], each['text']) for each in self.read()], [
            ('Tom Baker', 'assigned to My Name'), ('Tom Baker', 'added **App** and **Bug**, removed **New**'), ('My Name', 'set the milestone **2026.5**'), ('Tom Baker', 'When?'),
            ('My Name', 'Today, @tom.'), ('My Name', 'changed title from **Old one** to **Old two**'), ('Someone', 'closed')])
        self.assertEqual([(each['mine'], each['internal']) for each in self.read() if each['kind'] == 'comment'], [(False, False), (True, True)])

    def test_the_comments_show_without_the_rest(self):
        self.assertEqual(len(self.read(fails=('label', 'milestone', 'state'))), 4)
        with self.assertRaises(GitLabError):
            self.read(fails=('notes',))


if __name__ == '__main__':
    unittest.main()

"""Review lessons: how comments ended, a ticket's and a project's numbers, finding patterns (Claude stubbed) and adding a
line to a clone's CLAUDE.md."""

import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

import wb_lessons
from wb_shared import Conflict

FIXED = {'who': 'claude', 'verdict': 'fixed', 'body': 'Renamed it.'}
PUSHED_BACK = {'who': 'claude', 'verdict': 'question', 'body': 'It is used twice, keep it?'}
REVIEW = {
    'rounds': [{'comments': ['t1', 't2', 'g9']}, {'comments': ['t3']}],
    'threads': [
        {'path': 'a.py', 'body': 'Name this better', 'status': 'resolved', 'replies': [FIXED]},
        {'path': 'b.py', 'body': 'Drop this helper', 'status': 'resolved', 'replies': [PUSHED_BACK]},
        {'path': 'c.py', 'body': 'Still wrong', 'status': 'open', 'replies': []},
        {'path': 'd.py', 'body': 'Not sent yet', 'status': 'draft', 'replies': []},
    ],
    'gitlab': {'g9': [FIXED], 'g10': [FIXED]},
}


class Store:
    def __init__(self, folder):
        self.folder = folder

    def load(self, key):
        try:
            with open(os.path.join(self.folder, f'{key}.json'), encoding='utf-8') as file:
                return json.load(file)
        except OSError:
            return {'threads': [], 'rounds': []}


class FakeApp:
    def __init__(self, data, clone):
        self.data, self.saved = data, {}
        os.makedirs(os.path.join(data, 'reviews'))
        self.review = SimpleNamespace(store=Store(os.path.join(data, 'reviews')))
        self.tickets = SimpleNamespace(ticket=lambda project_id, iid: {'project': 'group/app'})
        self.repos = SimpleNamespace(by_project=lambda: {'group/app': clone} if clone else {}, spare_folder=lambda: data)

    def service(self, name):
        return {'repos': self.repos, 'code-review': self.review, 'tickets': self.tickets}.get(name)

    def _load(self, name):
        return self.saved.get(name, {})

    def _save(self, name, value):
        self.saved[name] = value

    def write_review(self, key, review):
        with open(os.path.join(self.data, 'reviews', f'{key}.json'), 'w', encoding='utf-8') as file:
            json.dump(review, file)


class OutcomeTest(unittest.TestCase):
    def test_how_each_comment_ended(self):
        self.assertEqual(wb_lessons.outcome('resolved', [FIXED]), 'fixed')
        self.assertEqual(wb_lessons.outcome('resolved', [PUSHED_BACK]), 'answered')
        self.assertEqual(wb_lessons.outcome('open', [FIXED]), 'open')
        self.assertEqual(wb_lessons.outcome(None, []), 'open')
        self.assertIsNone(wb_lessons.outcome('draft', []))
        self.assertIsNone(wb_lessons.outcome('suggested', [FIXED]))

    def test_a_tickets_numbers_count_only_sent_comments_and_gitlab_threads_in_a_round(self):
        self.assertEqual(wb_lessons.stats(REVIEW), {'rounds': 2, 'comments': 4, 'fixed': 2, 'answered': 1, 'open': 1})


class ClaudeMdTest(unittest.TestCase):
    def test_a_lesson_goes_at_the_end_of_its_section(self):
        text = '# App\n\n## Review lessons\n\n- Old one.\n\n## Other\n\nKept.\n'
        added = wb_lessons.with_lesson(text, '- New one.')
        self.assertEqual(wb_lessons.section_lines(added), ['- Old one.', '- New one.'])
        self.assertTrue(added.endswith('## Other\n\nKept.\n'))

    def test_the_section_or_file_is_made_when_missing(self):
        self.assertEqual(wb_lessons.with_lesson('', '- One.'), '## Review lessons\n\n- One.\n')
        self.assertEqual(wb_lessons.with_lesson('# App\n', '- One.'), '# App\n\n## Review lessons\n\n- One.\n')

    def test_a_line_is_cleaned_or_refused(self):
        self.assertEqual(wb_lessons.clean_line('*  Keep   names short '), '- Keep names short')
        self.assertEqual(wb_lessons.clean_line('-'), '')
        self.assertEqual(wb_lessons.clean_line('x' * 400), '')


class RoutesTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.clone = os.path.join(folder.name, 'app')
        os.makedirs(self.clone)
        self.app = FakeApp(os.path.join(folder.name, 'data'), self.clone)
        self.app.write_review('101-7', REVIEW)
        self.app.write_review('101-8', {'rounds': [], 'threads': []})
        self.app.write_review('202-7', REVIEW)
        patcher = mock.patch('wb_lessons.wb_gitlab.tickets', return_value=[{'projectId': 101, 'iid': 7, 'title': 'Login'}])
        patcher.start()
        self.addCleanup(patcher.stop)
        self.routes = wb_lessons.routes(self.app)

    def test_overview_has_the_ticket_and_only_its_projects_reviewed_tickets(self):
        overview = self.routes['GET /api/lessons']({'projectId': '101', 'iid': '7'})
        self.assertEqual(overview['ticket']['rounds'], 2)
        self.assertEqual(overview['project']['tickets'], [{'iid': 7, 'title': 'Login', **wb_lessons.stats(REVIEW)}])
        self.assertEqual(overview['project']['totals']['tickets'], 1)
        self.assertEqual(overview['claudeMd'], os.path.join(self.clone, 'CLAUDE.md'))
        self.assertEqual(overview['lessons'], [])

    def test_find_keeps_claudes_lessons_for_the_project(self):
        answer = 'Here: [{"line": "Name things for what they hold", "why": "Renames kept coming up.", "tickets": [7, "x"]}]'
        with mock.patch('wb_lessons.one_shot', return_value=answer) as asked:
            overview = self.routes['POST /api/lessons/find']({'projectId': 101, 'iid': 7})
        self.assertIn('Name this better', asked.call_args[0][0])
        self.assertEqual(asked.call_args[0][1], self.clone)
        self.assertEqual(overview['lessons'], [{'line': '- Name things for what they hold', 'why': 'Renames kept coming up.',
                                                'tickets': [7], 'added': False}])

    def test_find_refuses_an_answer_that_isnt_a_list(self):
        with mock.patch('wb_lessons.one_shot', return_value='Nothing to say.'), self.assertRaises(Conflict):
            self.routes['POST /api/lessons/find']({'projectId': 101, 'iid': 7})

    def test_add_writes_the_line_once(self):
        add = self.routes['POST /api/lessons/add']
        self.assertEqual(add({'projectId': 101, 'iid': 7, 'line': 'Keep it short'})['added'], True)
        self.assertEqual(add({'projectId': 101, 'iid': 7, 'line': 'Keep it short'}), {'added': False})
        with open(os.path.join(self.clone, 'CLAUDE.md'), encoding='utf-8') as file:
            self.assertEqual(file.read(), '## Review lessons\n\n- Keep it short\n')

    def test_add_without_a_clone_is_refused(self):
        self.app.repos.by_project = lambda: {}
        with self.assertRaises(Conflict):
            self.routes['POST /api/lessons/add']({'projectId': 101, 'iid': 7, 'line': 'Keep it short'})


if __name__ == '__main__':
    unittest.main()

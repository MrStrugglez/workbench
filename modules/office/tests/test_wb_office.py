"""The Office's feed reads a session from Claude Code's logs: its title, the moments it acts out, its subagents, and
only what's new on the next ask."""

from unittest import mock

from tests.log_fixtures import SUBAGENT, FINISHED, LogsTestCase

import wb_office

WINDOW_MS = 3600 * 1000


class FeedTest(LogsTestCase):
    def setUp(self):
        super().setUp()
        patch = mock.patch.object(wb_office, 'PROJECTS', self.projects)
        patch.start()
        self.addCleanup(patch.stop)
        self.feed = wb_office.routes(None)['GET /api/office']

    def test_nothing_to_show_without_logs(self):
        self.assertEqual(self.feed({})['agents'], [])

    def test_a_finished_session_with_its_moments_and_subagent(self):
        self.write_session()
        [agent] = self.feed({'window': str(WINDOW_MS)})['agents']
        self.assertEqual((agent['title'], agent['state'], agent['cwd']), ('Fix the login page', 'idle', '/work/repo'))
        kinds = [event[1] for event in agent['events']]
        self.assertEqual(kinds, ['start', 'tool', 'tool', 'tool', 'end'])
        self.assertEqual(agent['events'][1][2:], ['Read', {'file_path': '/work/repo/login.js'}])
        [subagent] = agent['subagents']
        self.assertEqual((subagent['id'], subagent['title'], subagent['type'], subagent['state']),
                         (SUBAGENT, 'Look around', 'Explore', 'done'))

    def test_only_moments_after_since(self):
        self.write_session(FINISHED, with_subagent=False)
        first = self.feed({'window': str(WINDOW_MS)})
        last = first['agents'][0]['events'][-1][0]
        again = self.feed({'window': str(WINDOW_MS), 'since': str(last)})
        self.assertEqual(again['agents'][0]['events'], [])

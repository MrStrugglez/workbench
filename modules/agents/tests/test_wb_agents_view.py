"""The Agents view's list: each agent matched to its project and ticket, the ones you hid left out (in core's list too,
through the agents.hidden slot), and hiding saved as a sorted set."""

import tempfile
import unittest
from unittest import mock

import wb_agents_view
import wb_app

TICKETS = [{'project': 'group/app', 'projectId': 101, 'iid': 7, 'mergeRequests': []}]


def agent(agent_id, cwd, branch='main'):
    return {'id': agent_id, 'cwd': cwd, 'branch': branch, 'state': 'idle'}


class FakeTracker:
    def __init__(self, found):
        self.found = found

    def agents(self, window_ms):
        return [dict(a) for a in self.found]


class FakeRepos:
    def folders_by_project(self):
        return {'/clones/app': 'group/app'}


def booted(config, found):
    app = wb_app.App(tempfile.mkdtemp())
    app.config = lambda: dict(config)
    app.tracker = FakeTracker(found)
    app.service = lambda name: FakeRepos()
    for slot, function in wb_agents_view.fills(app).items():
        app.slots.fill(slot, function, 'agents')
    return app


class AgentsViewTest(unittest.TestCase):
    def test_agents_get_their_project_and_the_ticket_their_branch_is_for(self):
        app = booted({}, [agent('a', '/clones/app', '7-fix-login'), agent('b', '/elsewhere')])
        with mock.patch('wb_gitlab.tickets', return_value=TICKETS):
            found = {a['id']: a for a in wb_agents_view.agents(app, 3600 * 1000)}
        self.assertEqual((found['a']['project'], found['a']['ticket']), ('group/app', '101-7'))
        self.assertEqual((found['b']['project'], found['b']['ticket']), (None, None))

    def test_hidden_agents_and_ones_in_a_temporary_folder_are_left_out_of_every_list(self):
        app = booted({'hiddenAgents': ['a']}, [agent('a', '/clones/app'), agent('b', '/clones/app'), agent('c', '/tmp/x/')])
        self.assertEqual([a['id'] for a in app.agents(3600 * 1000)], ['b'])

    def test_hiding_is_saved_as_a_sorted_set(self):
        config = {}
        wb_agents_view.save_hidden({'hiddenAgents': ['b', 'a', 'b']}, config)
        self.assertEqual(config, {'hiddenAgents': ['a', 'b']})
        wb_agents_view.save_hidden({'other': 1}, config)
        self.assertEqual(config, {'hiddenAgents': ['a', 'b']})


if __name__ == '__main__':
    unittest.main()

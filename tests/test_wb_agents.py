"""wb_agents: every agent's state, steps and subagents, read from fixture logs."""

import json
import unittest

from tests.log_fixtures import FINISHED, SESSION, SUBAGENT, LogsTestCase, assistant, user

import wb_agents


class AgentsTest(LogsTestCase):
    def test_a_finished_session_and_its_subagent(self):
        self.write_session()
        [agent] = wb_agents.Tracker().agents(3600 * 1000)
        self.assertEqual(agent['id'], SESSION)
        self.assertEqual((agent['title'], agent['source'], agent['cwd'], agent['branch']),
                         ('Fix the login page', 'Workbench', '/work/repo', '12-fix'))
        self.assertEqual((agent['state'], agent['cost']), ('idle', 1.25))
        self.assertEqual(agent['activity']['label'], 'Writing a reply')
        kinds = [segment[2] for segment in agent['segments']]
        self.assertEqual(kinds, ['think', 'read', 'think', 'run', 'think', 'delegate', 'think'])
        [sub] = agent['subagents']
        self.assertEqual((sub['id'], sub['title'], sub['type'], sub['state'], sub['parentTool']),
                         (SUBAGENT, 'Look around', 'Explore', 'done', 't3'))

    def test_a_session_waiting_on_a_tool_is_working(self):
        self.write_session(FINISHED[:6], with_subagent=False)
        [agent] = wb_agents.Tracker().agents(3600 * 1000)
        self.assertEqual(agent['state'], 'working')
        self.assertEqual(agent['activity']['label'], 'Running Run the tests')
        self.assertEqual(agent['title'], 'Fix the login page')

    def test_old_sessions_are_left_out(self):
        self.write_session([user('old', 7200)], with_subagent=False)
        self.assertEqual(wb_agents.Tracker().agents(3600 * 1000), [])

    def test_a_log_is_read_as_it_grows(self):
        self.write_session(FINISHED[:3], with_subagent=False)
        tracker = wb_agents.Tracker()
        self.assertEqual(tracker.agents(3600 * 1000)[0]['state'], 'working')
        with open(self.session_log, 'a', encoding='utf-8') as file:
            file.write(json.dumps(assistant([{'type': 'text', 'text': 'Done.'}], 1, stop='end_turn')) + '\n')
            file.write('{"type":"user", "half a line')
        [agent] = tracker.agents(3600 * 1000)
        self.assertEqual(agent['state'], 'idle')

    def test_step_labels(self):
        self.assertEqual(wb_agents.step_label('Edit', {'file_path': '/a/b/c.py'}), 'Editing c.py')
        self.assertEqual(wb_agents.step_label('mcp__slack__send', {}), 'Using slack send')
        self.assertEqual(wb_agents.step_label('Bash', None), 'Running ')


if __name__ == '__main__':
    unittest.main()

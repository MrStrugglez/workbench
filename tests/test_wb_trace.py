"""wb_trace: an agent's turns and tool calls, with subagents nested, read from fixture logs."""

import unittest

from tests.log_fixtures import FINISHED, SESSION, LogsTestCase, user

import wb_trace


class TraceTest(LogsTestCase):
    def test_turns_steps_failures_and_nested_subagent(self):
        self.write_session()
        trace = wb_trace.Traces().session(SESSION)
        self.assertEqual(trace['title'], 'Fix the login page')
        [turn] = trace['turns']
        self.assertEqual((turn['prompt'], turn['status'], turn['failures']), ('Please fix the login page', 'done', 1))
        read, bash, agent, reply = turn['steps']
        self.assertEqual((read['kind'], read['file']), ('read', '/work/repo/login.js'))
        self.assertEqual(bash['error'], 'boom')
        self.assertEqual(reply, {**reply, 'kind': 'write', 'label': 'Fixed it.'})
        self.assertEqual(agent['subagent']['status'], 'done')
        self.assertEqual([s['kind'] for s in agent['subagent']['steps']], ['read', 'write'])

    def test_only_files_in_the_log_are_served(self):
        self.write_session(with_subagent=False)
        traces = wb_trace.Traces()
        self.assertIsNone(traces.file(SESSION, None, '/etc/hosts'))
        self.assertEqual(traces.file(SESSION, None, '/work/repo/login.js'), (b"This file isn't there any more.", 'text/plain; charset=utf-8'))

    def test_bad_ids_and_missing_sessions(self):
        traces = wb_trace.Traces()
        self.assertIsNone(traces.session('../etc'))
        self.assertIsNone(traces.session(SESSION))
        self.assertIsNone(traces.session(SESSION, '../x'))

    def test_an_interrupted_turn(self):
        self.write_session(FINISHED[:6] + [user([{'type': 'text', 'text': '[Request interrupted by user]'}], 80)],
                           with_subagent=False)
        [turn] = wb_trace.Traces().session(SESSION)['turns']
        self.assertEqual(turn['status'], 'interrupted')
        self.assertTrue(turn['steps'][-1]['interrupted'])

    def test_slash_commands_are_prompts(self):
        self.assertEqual(wb_trace._prompt('<command-name>/review</command-name><command-args> 12 </command-args>'), '/review 12')
        self.assertIsNone(wb_trace._prompt('<local-command-stdout>x</local-command-stdout>'))


if __name__ == '__main__':
    unittest.main()

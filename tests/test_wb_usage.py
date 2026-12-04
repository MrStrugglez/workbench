"""wb_usage: token counts and costs read from fixture logs, and the totals built from them."""

import time
import unittest

from tests.log_fixtures import SESSION, LogsTestCase, assistant, user

import wb_usage

USAGE = {'input_tokens': 1000, 'cache_creation_input_tokens': 2000, 'cache_read_input_tokens': 3000, 'output_tokens': 400,
         'cache_creation': {'ephemeral_1h_input_tokens': 500}}


class UsageTest(LogsTestCase):
    def test_replies_are_read_once_per_message(self):
        self.write_session([
            user('hi', 30),
            assistant([{'type': 'text', 'text': 'a'}], 20, usage=USAGE, message_id='msg_a'),
            assistant([{'type': 'tool_use', 'id': 'x', 'name': 'Read', 'input': {}}], 20, usage=USAGE, message_id='msg_a'),
            assistant([{'type': 'text', 'text': 'b'}], 10, usage=USAGE, message_id='msg_b', model='claude-haiku-4'),
        ], with_subagent=False)
        replies = wb_usage.Usage().replies_since(int(time.time() * 1000))
        self.assertEqual(len(replies), 2)
        models = sorted(reply[1] for reply in replies)
        self.assertEqual(models, ['claude-haiku-4', 'claude-opus-5'])
        at, _, session, fresh, write, hour, read, output = replies[0]
        self.assertEqual((fresh, write, hour, read, output), (1000, 2000, 500, 3000, 400))
        self.assertEqual((session['id'], session['cwd'], session['entrypoint']), (SESSION, '/work/repo', 'sdk-cli'))

    def test_cost_uses_cache_write_prices(self):
        # Opus: $4 in, $20 out, $0.2 cache read; 5-minute writes 1.25x, 1-hour writes 2x.
        cost = wb_usage.cost_of('claude-opus-5', 1_000_000, 2_000_000, 1_000_000, 1_000_000, 1_000_000)
        self.assertAlmostEqual(cost, 4 + 5 + 8 + 0.2 + 20)
        self.assertEqual(wb_usage.price_of('something-new'), wb_usage.price_of('claude-opus-1'))

    def test_summarise_windows_and_groups(self):
        now = int(time.time() * 1000)
        midnight = now - 60 * 1000
        session = {'entrypoint': 'cli', 'cwd': '/w'}
        replies = [(now - 1000, 'claude-opus-5', session, 1_000_000, 0, 0, 0, 0),           # $4, today
                   (now - 3 * 24 * 3600 * 1000, 'claude-sonnet-4', session, 1_000_000, 0, 0, 0, 0),  # $2, this week
                   (now - 8 * 24 * 3600 * 1000, 'claude-opus-5', session, 1_000_000, 0, 0, 0, 0)]    # too old
        result = wb_usage.summarise(replies, now, midnight, lambda s: 'ticket 12')
        self.assertEqual((result['today']['cost'], result['week']['cost'], result['fiveHours']['cost']), (4, 6, 4))
        self.assertEqual(result['week']['byModel'], [['opus-5', 4], ['sonnet-4', 2]])
        self.assertEqual(result['week']['bySource'], [['Terminal', 6]])
        self.assertEqual(result['week']['byWork'], [['ticket 12', 6]])
        self.assertEqual(sum(result['days']), 6)
        self.assertEqual(result['days'][6], 4)


if __name__ == '__main__':
    unittest.main()

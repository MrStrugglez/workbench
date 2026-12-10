"""Claude's cost per ticket: a ticket's chats and their subagents read from Claude Code's logs, each reply counted once,
active time without the waits between prompts, and only the ticket's own chats counted."""

import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

import wb_ticket_cost

# $1 a reply at Opus prices: 10k fresh at $4/M, 20k written to the cache at 1.25 × that, 300k read at $0.2/M, 40k out at $20/M.
USAGE = {'input_tokens': 10000, 'cache_creation_input_tokens': 20000, 'cache_read_input_tokens': 300000, 'output_tokens': 40000}


def line(kind, at, **extra):
    return json.dumps({'type': kind, 'timestamp': f'2026-12-01T10:{at}.000Z', **extra}, separators=(',', ':'))


def reply(at, message_id):
    message = {'id': message_id, 'model': 'claude-opus-5', 'usage': USAGE}
    return line('assistant', at, message=message)


def write(path, lines):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as file:
        file.write('\n'.join(lines) + '\n')


class TicketCostTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        project = os.path.join(self.folder.name, '-work-app')
        # A prompt, the same reply logged twice (two content blocks), a tool result, then a prompt after a long wait.
        write(os.path.join(project, 'session-1.jsonl'), [
            line('user', '00:00', message={'content': 'Fix it'}),
            reply('00:30', 'msg_a'), reply('00:30', 'msg_a'),
            line('user', '01:00', message={'content': [{'type': 'tool_result'}]}),
            reply('02:00', 'msg_b'),
            line('user', '50:00', message={'content': 'And this'}),
            reply('50:30', 'msg_c'),
        ])
        write(os.path.join(project, 'session-1', 'subagents', 'agent-x.jsonl'), [
            line('user', '00:10', message={'content': 'Look'}), reply('00:40', 'msg_d')])
        write(os.path.join(project, 'session-2.jsonl'), [line('user', '00:00', message={'content': 'Other'}), reply('00:10', 'msg_e')])
        patch = mock.patch('wb_usage.PROJECTS', self.folder.name)
        patch.start()
        self.addCleanup(patch.stop)
        chats = {'one': SimpleNamespace(id='session-1', meta={'ticket': '101-7'}),
                 'two': SimpleNamespace(id='session-2', meta={'scope': 'workbench'})}
        self.routes = wb_ticket_cost.routes(SimpleNamespace(chats=SimpleNamespace(chats=chats)))

    def test_a_tickets_cost(self):
        cost = self.routes['GET /api/flow/ticket-cost']({'projectId': '101', 'iid': '7'})
        self.assertEqual(cost['ticket'], '101-7')
        self.assertEqual((cost['chats'], cost['subagents'], cost['replies']), (1, 1, 4))
        self.assertEqual((cost['output'], cost['input'], cost['cacheRead']), (160000, 120000, 1200000))
        self.assertEqual(cost['cost'], 4.0)
        # 00:00→02:00 and 50:00→50:30 in the chat; the subagent's 00:10→00:40 overlaps and counts once.
        self.assertEqual(cost['activeMs'], (120 + 30) * 1000)

    def test_a_ticket_without_chats_costs_nothing(self):
        cost = self.routes['GET /api/flow/ticket-cost']({'projectId': '101', 'iid': '8'})
        self.assertEqual((cost['chats'], cost['replies'], cost['cost']), (0, 0, 0))

    def test_a_bad_ticket_is_refused(self):
        with self.assertRaises(ValueError):
            self.routes['GET /api/flow/ticket-cost']({'projectId': 'x', 'iid': '7'})

    def test_every_tickets_cost(self):
        costs = self.routes['GET /api/flow/ticket-costs']({})
        self.assertEqual(list(costs), ['101-7'])
        self.assertEqual(costs['101-7']['replies'], 4)

    def test_todays_cost_folds_the_small_ones_into_others(self):
        spent = {f'#{n}': float(n) for n in range(1, 11)}
        answer = wb_ticket_cost.by_cost({**spent, 'Others': 0.5})
        self.assertEqual(answer['rows'][0], ['#10', 10.0])
        self.assertEqual(answer['rows'][-1], ['Others', 3.5])
        self.assertEqual((len(answer['rows']), answer['cost']), (9, 55.5))
        self.assertEqual(wb_ticket_cost.by_cost({}), {'cost': 0, 'rows': []})


if __name__ == '__main__':
    unittest.main()

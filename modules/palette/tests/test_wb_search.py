"""Chat search reads what was said in each chat's event log (not tool calls), newest first, with a snippet around the
match, and reads a log again once it has grown."""

import json
import os
import tempfile
import unittest
from types import SimpleNamespace

import wb_search


class SearchTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        self.chats = SimpleNamespace(folder=self.folder, chats={})
        self.search = wb_search.routes(SimpleNamespace(chats=self.chats))['GET /api/search/chats']

    def write_chat(self, chat_id, events, **meta):
        self.chats.chats[chat_id] = SimpleNamespace(id=chat_id, meta={'title': chat_id.title(), **meta})
        with open(os.path.join(self.folder, f'{chat_id}.events.jsonl'), 'a', encoding='utf-8') as file:
            for event in events:
                file.write(json.dumps(event) + '\n')

    def test_finds_what_was_said_newest_first_with_its_chat(self):
        self.write_chat('older', [{'kind': 'user', 'at': 1, 'text': 'Fix the **login** page'}], scope='general')
        self.write_chat('newer', [{'kind': 'tool', 'at': 2, 'text': 'login in a tool call'},
                                  {'kind': 'assistant', 'at': 3, 'text': 'The login works now'}], ticket='101-7')
        found = self.search({'q': 'LOGIN'})
        self.assertFalse(found['more'])
        self.assertEqual([(r['chatId'], r['kind'], r['nth']) for r in found['results']],
                         [('newer', 'assistant', 0), ('older', 'user', 0)])
        self.assertEqual(found['results'][0]['ticket'], '101-7')
        self.assertEqual(found['results'][1]['snippet'], {'before': 'Fix the ', 'match': 'login', 'after': ' page'})

    def test_a_short_query_finds_nothing_and_the_limit_says_there_is_more(self):
        self.write_chat('one', [{'kind': 'user', 'at': n, 'text': f'note {n}'} for n in range(3)])
        self.assertEqual(self.search({'q': 'n'})['results'], [])
        found = self.search({'q': 'note', 'limit': '2'})
        self.assertEqual((len(found['results']), found['more']), (2, True))

    def test_a_grown_log_is_read_again(self):
        self.write_chat('one', [{'kind': 'user', 'at': 1, 'text': 'first'}])
        self.assertEqual(self.search({'q': 'second'})['results'], [])
        self.write_chat('one', [{'kind': 'assistant', 'at': 2, 'text': 'second'}])
        self.assertEqual(len(self.search({'q': 'second'})['results']), 1)


if __name__ == '__main__':
    unittest.main()

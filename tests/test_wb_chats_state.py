"""A chat's state and waiting count follow what Claude says: a prompt Claude withdraws stops waiting, a prompt left
open when you stop the turn is dropped, and a turn Claude starts by itself shows as working."""

import json
import tempfile
import time
import unittest
from unittest import mock

import wb_chats


class Manager:
    def __init__(self):
        self.folder = tempfile.mkdtemp()

    def on_assistant_text(self, chat, text):
        pass


def running_chat():
    chat = wb_chats.Chat(Manager(), {'id': 'test', 'createdAt': 0})
    chat.removed = True  # keeps its events off disk
    chat._write = lambda message: None
    chat._is_running = lambda: True
    return chat


def ask(chat, request_id):
    chat._handle({'type': 'control_request', 'request_id': request_id,
                  'request': {'subtype': 'can_use_tool', 'tool_name': 'Bash', 'input': {'command': 'ls'}}})


class ChatStateTest(unittest.TestCase):
    def test_a_withdrawn_prompt_stops_waiting(self):
        chat = running_chat()
        ask(chat, 'r1')
        self.assertEqual(chat.summary()['waiting'], 1)
        chat._handle({'type': 'control_cancel_request', 'request_id': 'r1'})
        self.assertEqual(chat.summary()['waiting'], 0)
        self.assertEqual(chat.pending, {})

    def test_stopping_drops_open_prompts(self):
        chat = running_chat()
        ask(chat, 'r1')
        chat.interrupt()
        self.assertEqual(chat.summary()['waiting'], 0)

    def test_a_turn_claude_starts_by_itself_is_working(self):
        chat = running_chat()
        chat.state = 'idle'
        chat._handle({'type': 'stream_event', 'event': {}})
        self.assertEqual(chat.state, 'working')
        chat._handle({'type': 'result'})
        self.assertEqual(chat.state, 'idle')

    def test_no_chat_signs_commits_or_merge_requests(self):
        for gitlab in (None, 'kept', 'asks', 'mrs'):
            chat = wb_chats.Chat(Manager(), {'id': 'test', 'createdAt': 0, 'title': 'Test', 'cwd': '/'})
            chat.manager.find_claude, chat.instructions = (lambda: 'claude'), (lambda: '')
            with self.subTest(gitlab=gitlab), mock.patch('wb_scopes.spec', return_value={'gitlab': gitlab}), mock.patch('subprocess.Popen', side_effect=OSError) as start:
                self.assertRaises(OSError, chat._start)
                args = start.call_args[0][0]
                told = json.loads(args[args.index('--settings') + 1])
                self.assertEqual((told['attribution'], told['includeCoAuthoredBy'], 'permissions' in told), ({'commit': '', 'pr': ''}, False, gitlab in ('asks', 'mrs')))

    # Review of phase 9, server 1 and 2: a reply's start and end around a start that fails, and the end off the reader.

    def turns(self, chat):
        seen = []
        chat.manager.on_turn = lambda chat, when: seen.append(when) or ({'changes': {'id': '1', 'files': 1}} if when == 'end' else {})
        return seen

    def test_a_start_that_fails_lets_the_next_message_note_the_files_again(self):
        chat = running_chat()
        seen = self.turns(chat)
        chat._is_running = lambda: False
        chat._start = mock.Mock(side_effect=FileNotFoundError('claude'))
        self.assertRaises(FileNotFoundError, chat.send, 'first')
        chat._start = lambda: None
        chat.send('again')
        self.assertEqual(seen, ['start', 'start'])

    def test_the_end_is_noted_off_the_reader_and_joins_its_turn(self):
        chat = running_chat()
        self.turns(chat)
        slow = mock.Mock(side_effect=lambda chat, when: (time.sleep(0.5), {'changes': {'id': '1', 'files': 1}})[1] if when == 'end' else {})
        chat.manager.on_turn = slow
        chat._handle({'type': 'stream_event', 'event': {}})
        started = time.time()
        chat._handle({'type': 'result'})
        self.assertLess(time.time() - started, 0.3)
        self.assertEqual(chat.state, 'idle')
        with chat.turn_lock:  # waits for the end to be noted
            pass
        end, changes = [e for e in chat.events if e['kind'] in ('turn_end', 'turn_changes')]
        self.assertEqual((changes['of'], changes['changes']), (end['seq'], {'id': '1', 'files': 1}))


if __name__ == '__main__':
    unittest.main()

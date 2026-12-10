"""A chat's state and waiting count follow what Claude says: a prompt Claude withdraws stops waiting, a prompt left
open when you stop the turn is dropped, and a turn Claude starts by itself shows as working."""

import tempfile
import unittest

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


if __name__ == '__main__':
    unittest.main()

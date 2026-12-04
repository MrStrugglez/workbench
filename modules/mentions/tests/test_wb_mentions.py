"""@ mentions: files are found in your clones (or one clone, as `<repo>/…`), and a message's refs are checked and told
to Claude: one that points at nothing, or outside your clones, is dropped."""

import json
import os
import tempfile
import unittest
from types import SimpleNamespace

import wb_mentions
from tests.helpers import commit, make_repo, write


class MentionsTest(unittest.TestCase):
    def setUp(self):
        self.repo = make_repo(tempfile.mkdtemp())
        write(self.repo, 'src/login.py', 'x = 1\n')
        write(self.repo, 'README.md', 'hi\n')
        commit(self.repo)
        self.name = os.path.basename(self.repo)
        self.chats_folder = tempfile.mkdtemp()
        chat = SimpleNamespace(id='c1', meta={'title': 'Other', 'cwd': '/tmp'})
        with open(os.path.join(self.chats_folder, 'c1.events.jsonl'), 'w', encoding='utf-8') as file:
            file.write(json.dumps({'kind': 'user', 'at': 1, 'text': 'Fix the login'}) + '\n')
        ticket = {'iid': 7, 'project': 'group/app', 'title': 'Login', 'webUrl': 'https://x/7', 'description': 'Broken'}
        self.app = SimpleNamespace(
            service={'repos': SimpleNamespace(by_project=lambda: {'group/app': self.repo}),
                     'tickets': SimpleNamespace(ticket=lambda project_id, iid: ticket)}.get,
            chats=SimpleNamespace(folder=self.chats_folder, get=lambda chat_id: chat if chat_id == 'c1' else None))
        self.files = wb_mentions.Files()

    def test_finds_files_by_name_and_inside_one_repo(self):
        known = wb_mentions.repos(self.app)
        self.assertEqual([f['rel'] for f in wb_mentions.find_files(self.files, known, 'log')], ['src/login.py'])
        self.assertEqual([f['rel'] for f in wb_mentions.find_files(self.files, known, f'{self.name}/')], ['README.md', 'src/login.py'])
        self.assertEqual(wb_mentions.find_files(self.files, known, 'l'), [])

    def test_a_message_carries_checked_refs_and_a_note(self):
        refs = [{'kind': 'file', 'label': '@app/src/login.py', 'path': os.path.join(self.repo, 'src/login.py')},
                {'kind': 'file', 'label': '@passwd', 'path': '/etc/passwd'},
                {'kind': 'ticket', 'label': '@app#7', 'projectId': 101, 'iid': 7},
                {'kind': 'chat', 'label': '@chat/other', 'chatId': 'c1'},
                {'kind': 'chat', 'label': '@chat/gone', 'chatId': 'nope'},
                {'kind': 'repo', 'label': 'no-at', 'path': self.repo}]
        kept, note = wb_mentions.incoming(self.app, {'text': 'look', 'refs': refs})
        self.assertEqual([ref['label'] for ref in kept], ['@app/src/login.py', '@app#7', '@chat/other'])
        self.assertIn('GitLab ticket #7 in group/app: Login', note)
        self.assertIn('User: Fix the login', note)
        self.assertNotIn('passwd', note)

    def test_an_empty_message_carries_nothing(self):
        self.assertEqual(wb_mentions.incoming(self.app, {'text': ' ', 'refs': [{'kind': 'repo', 'label': '@x'}]}), ([], ''))


if __name__ == '__main__':
    unittest.main()

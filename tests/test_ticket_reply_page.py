"""One reply's changes in a real WebKit page (specs/review.md, "One reply"; job 2 of docs/ticket-revamp/usability.md): Claude's reply changes
a file, its end in the chat says "See what changed", which shows only that reply's change, and All changes goes back."""

import shutil
import unittest

from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.test_ticket_start_page import HANDS
from tests.ticket_page import TicketServer, look

REPLY = """
const till = async (test, what) => { for (let n = 0; n < 300; n += 1) { const found = test(); if (found) return found; await wait(100); } throw new Error('never: ' + what); };
const shown = () => [...document.querySelectorAll('.cr-file')].map((each) => each.dataset.path);
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class ReplyPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()

    def test_one_replys_changes(self):
        with TicketServer() as server:
            target = server.paths[0]
            report = look(server, '#t/101/355', probe(HANDS + REPLY + f"""
              await till(() => $('.cr-file'), 'the diff');
              const before = shown().length;
              const input = $('#chat-input'); input.focus();
              await type('Write {target}: changed by the reply');
              await hand({{ key: 'Enter' }});
              const see = await till(() => [...document.querySelectorAll('#chat-log .turn-end button')].find((each) => each.innerText === 'See what changed'), 'See what changed');
              const ended = $('#chat-log .turn-end').innerText;
              await click(see);
              await till(() => location.hash.includes('/reply-') && $('.cr-tools')?.innerText.includes('What Claude changed') && shown().length === 1, 'the reply');
              const reply = {{ tools: $('.cr-tools .cr-compared').innerText, files: shown(), stat: $('.cr-file .cr-stat').innerText }};
              $('.cr-file').scrollIntoView({{ block: 'end' }});
              reply.added = await till(() => $('.cr-file').innerText.includes('changed by the reply') && $('.cr-file').innerText, 'the added line');
              await click([...document.querySelectorAll('.cr-tools button')].find((each) => each.innerText.trim() === 'All changes'));
              await till(() => location.hash.endsWith('/all') && shown().length > 1, 'all changes again');
              return {{ before, ended, reply, after: shown().length }};
            """), SIZES[0], seconds='1', frames=True, timeout=180)
        self.assertEqual(report['errors'], [], report)
        seen = report['probe']
        self.assertIsInstance(seen, dict, report)
        self.assertRegex(seen['ended'], r'^Done · \d+s · See what changed$')
        self.assertRegex(seen['reply']['tools'], r'^What Claude changed in its reply of \d')
        self.assertEqual(seen['reply']['files'], [target])
        self.assertEqual(seen['reply']['stat'], '+1 −98')  # the stand-in writes the whole file
        self.assertIn('changed by the reply', seen['reply']['added'])
        self.assertEqual(seen['after'], seen['before'])


if __name__ == '__main__':
    unittest.main()

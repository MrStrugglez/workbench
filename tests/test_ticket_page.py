"""The new ticket page in a real WebKit page, over a made-up project (tests/ticket_page.py): every screen opens from its tab, its
key and its address, and closing it returns to where you were, with the same text; Escape closes one thing at a time; what's
kept per ticket comes back."""

import json
import shutil
import unittest

from tests.test_page import build_page_check
from tests.ticket_page import TicketServer, look

SIZES = ('1512x945', '1280x800')
HELPERS = """
const $ = (q) => document.querySelector(q), wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const until = async (test, what) => { for (let n = 0; n < 60; n += 1) { const found = test(); if (found) return found; await wait(100); } throw new Error('never: ' + what); };
const press = async (key, target = document.activeElement || document.body) => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); await wait(); };
const screen = () => $('.tf-screen')?.dataset.screen || null;
"""


def probe(body):
    return f'(async () => {{ {HELPERS} {body} }})()'


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()
        cls.server = TicketServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def see(self, address, body, size=SIZES[0]):
        report = look(self.server, address, probe(body), size, seconds='3')
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if r['status'] in (0, 500)], [], report)
        return report['probe']

    def test_every_screen_returns_to_the_same_place(self):
        for size in SIZES:
            with self.subTest(size=size):
                found = self.see('#t/101/355', """
                  await until(() => $('[data-panel=git] .tf-fact')?.textContent.trim(), 'the Git tab');
                  $('#chat-input').value = 'half a message'; $('#chat-input').dispatchEvent(new Event('input', { bubbles: true }));
                  await until(() => $('.cr-paper [data-new]'), 'the diff');
                  const scroller = $('.cr-paper');
                  scroller.scrollTop = 120; await wait();
                  const top = scroller.scrollTop, home = location.hash, seen = [];
                  for (const panel of WB.tickets.frame.panels()) {
                    const tab = $(`[data-panel="${panel.id}"] .tf-tab`);
                    tab.click(); await until(() => screen() === panel.id, panel.id);
                    const wide = document.documentElement.scrollWidth <= window.innerWidth;
                    await press('Escape');
                    seen.push([panel.id, screen(), scroller.isConnected && scroller.scrollTop === top, location.hash === home, wide, $('#chat-input').value]);
                  }
                  return seen;""", size)
                self.assertIsInstance(found, list, found)
                self.assertGreaterEqual(len(found), 7)
                for name, *rest in found:
                    self.assertEqual(rest, [None, True, True, True, 'half a message'], name)

    def test_keys_open_and_close_and_do_nothing_while_typing(self):
        self.assertEqual(self.see('#t/101/355', """
          await until(() => $('[data-panel=git] .tf-fact')?.textContent.trim(), 'the Git tab');
          const seen = [];
          for (const key of ['g', 'm', 'm', 'u']) { await press(key); seen.push(screen()); }
          await press('Escape');
          $('#chat-input').focus(); await press('g'); seen.push(screen());
          return seen;"""), ['git', 'merge-request', None, 'tokens', None])

    def test_escape_closes_one_thing_at_a_time(self):
        self.assertEqual(self.see('#t/101/355/git', """
          await until(() => screen() === 'git', 'Git');
          WB.sidePanel.open({ label: 'A log', component: () => WB.ui.html`<p>log</p>` }); await wait();
          const now = () => [!!$('.side-panel'), screen()], seen = [now()];
          await press('Escape'); seen.push(now()); await press('Escape'); seen.push(now());
          return seen;"""), [[True, 'git'], [False, 'git'], [False, None]])

    def test_back_and_another_ticket_keep_the_open_screen(self):
        self.assertEqual(self.see('#t/101/355', """
          await until(() => $('[data-panel=git] .tf-fact')?.textContent.trim(), 'the Git tab');
          const seen = [];
          $('[data-panel=git] .tf-tab').click(); await wait(); history.back(); await wait(500); seen.push(screen());
          history.forward(); await wait(500); seen.push(screen());
          $('#chat-input').value = 'for 355'; $('#chat-input').dispatchEvent(new Event('input', { bubbles: true }));
          location.hash = '#t/101/361'; await wait(800); seen.push(screen(), $('#chat-input').value);
          location.hash = '#t/101/355'; await wait(800); seen.push(screen(), $('#chat-input').value);
          return seen;"""), [None, 'git', None, '', 'git', 'for 355'])

    def test_a_ticket_not_started_keeps_git_run_and_pipelines_shut(self):
        self.assertEqual(self.see('#t/101/361', """
          await until(() => $('[data-panel=git].is-off'), 'Git off');
          const seen = [];
          for (const id of ['git', 'run', 'pipelines']) { $(`[data-panel=${id}] .tf-tab`).click(); await wait(); seen.push(screen()); }
          return [...seen, !!$('[data-panel="merge-request"]')];"""), [None, None, None, False])

    def test_the_old_page_is_one_switch_away(self):
        report = look(self.server, '#t/101/355', "[!!document.querySelector('.ws-tabs'), !!document.querySelector('.tf-bar')]", new_page=False, seconds='3')
        self.assertEqual((report['errors'], report['probe']), ([], [True, False]), json.dumps(report))


if __name__ == '__main__':
    unittest.main()

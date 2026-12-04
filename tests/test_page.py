"""The page boots clean in WebKit, as the app shows it: each view (and the offline glab's ticket) loads with no script
error, no request answered 500 or more (or not at all), and WB.emit('ready') ran, with the chat panel held by the
view's own chat place (or by Tickets, which holds it whenever no other view does; with Tickets off it stays in its home,
and a ticket's address opens the Workbench view). Then the same with each module
turned off, and with all of them off: no view of theirs shows and the rest still boot clean. Uses
tools/page-check.swift, built into tools/build/ when it's missing or older than its source."""

import json
import os
import shutil
import subprocess
import unittest
from concurrent.futures import ThreadPoolExecutor

import wb_modules
from tests.boot import ROOT, BootedServer

SOURCE = os.path.join(ROOT, 'tools', 'page-check.swift')
PROGRAM = os.path.join(ROOT, 'tools', 'build', 'page-check')
WATCH_SECONDS = '5'
# Pages checked at once: more than this overflows the server's connection backlog, which one real page never does.
AT_ONCE = 3
TICKET_HASH = 't/101/7'
# Where the chat panel is, and whose chats it shows.
CHAT_PROBE = ("({ scope: WB.chatScope, pane: document.getElementById('chat').closest('[data-pane]')?.dataset.pane || 'home' })")
CHAT_HELD_BY = {'general': {'scope': 'general', 'pane': 'general'}, 'workbench': {'scope': 'workbench', 'pane': 'workbench'}}
HELD_BY_TICKETS = {'scope': 'ticket', 'pane': 'tickets'}
UNHELD = {'scope': None, 'pane': 'home'}


def build_page_check():
    if os.path.exists(PROGRAM) and os.path.getmtime(PROGRAM) >= os.path.getmtime(SOURCE):
        return
    os.makedirs(os.path.dirname(PROGRAM), exist_ok=True)
    subprocess.run(['xcrun', 'swiftc', '-O', '-o', PROGRAM, SOURCE], check=True, capture_output=True, timeout=300)


def view_hashes(report):
    """Every view the sidebar shows (as the page itself reports them), and one ticket's page."""
    return report['views'] + [TICKET_HASH]


def chat_held_by(view, tickets_on):
    if view in CHAT_HELD_BY:
        return CHAT_HELD_BY[view]
    if tickets_on:
        return HELD_BY_TICKETS
    return CHAT_HELD_BY['workbench'] if view == TICKET_HASH else UNHELD


def check_page(url, probe='null'):
    result = subprocess.run([PROGRAM, url, WATCH_SECONDS, probe], capture_output=True, text=True, timeout=60)
    return json.loads(result.stdout)


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class PageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()
        cls.server = BootedServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def assert_clean(self, report):
        failed = [r for r in report['requests'] if r['status'] == 0 or r['status'] >= 500]
        self.assertTrue(report['loaded'], report)
        self.assertTrue(report['ready'], report)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual(failed, [], report)

    def test_every_view_boots_clean(self):
        self.check_every_view(self.server)

    def test_page_each_off(self):
        manifests, _ = wb_modules.read(os.path.join(ROOT, 'modules'))
        movable = sorted(name for name, manifest in manifests.items() if not manifest.get('inPlace'))
        off_sets = {tuple(wb_modules.switched(manifests, [], name, False)) for name in movable} | {tuple(movable)}
        for off in sorted(off_sets):
            gone = {view['id'] for name in off for view in manifests[name].get('views', [])}
            with self.subTest(off=off), BootedServer({'modulesOff': list(off)}) as server:
                views = self.check_every_view(server)
                self.assertEqual(sorted(gone & set(views)), [])

    def check_every_view(self, server):
        first = check_page(server.url)
        self.assert_clean(first)
        self.assertIn('workbench', first['views'])
        views = view_hashes(first)
        with ThreadPoolExecutor(max_workers=AT_ONCE) as pool:
            reports = list(pool.map(lambda view: check_page(f'{server.url}#{view}', CHAT_PROBE), views))
        for view, report in zip(views, reports):
            with self.subTest(view=view):
                self.assert_clean(report)
                self.assertEqual(report['probe'], chat_held_by(view, 'tickets' in first['views']))
        return views


if __name__ == '__main__':
    unittest.main()

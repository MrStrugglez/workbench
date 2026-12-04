"""The page boots clean in WebKit, as the app shows it: each view (and the offline glab's ticket) loads with no script
error, no request answered 500 or more (or not at all), and WB.emit('ready') ran. Uses tools/page-check.swift, built
into tools/build/ when it's missing or older than its source."""

import json
import os
import re
import shutil
import subprocess
import unittest
from concurrent.futures import ThreadPoolExecutor

from tests.boot import ROOT, BootedServer

SOURCE = os.path.join(ROOT, 'tools', 'page-check.swift')
PROGRAM = os.path.join(ROOT, 'tools', 'build', 'page-check')
WATCH_SECONDS = '5'
# Pages checked at once: more than this overflows the server's connection backlog, which one real page never does.
AT_ONCE = 3
TICKET_HASH = 't/101/7'


def build_page_check():
    if os.path.exists(PROGRAM) and os.path.getmtime(PROGRAM) >= os.path.getmtime(SOURCE):
        return
    os.makedirs(os.path.dirname(PROGRAM), exist_ok=True)
    subprocess.run(['xcrun', 'swiftc', '-O', '-o', PROGRAM, SOURCE], check=True, capture_output=True, timeout=300)


def view_hashes():
    """Every view the sidebar links to, and one ticket's page."""
    with open(os.path.join(ROOT, 'web', 'index.html'), encoding='utf-8') as file:
        views = re.findall(r'<a href="#(\w+)" data-view=', file.read())
    return views + [TICKET_HASH]


def check_page(url):
    result = subprocess.run([PROGRAM, url, WATCH_SECONDS], capture_output=True, text=True, timeout=60)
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
        views = view_hashes()
        with ThreadPoolExecutor(max_workers=AT_ONCE) as pool:
            reports = list(pool.map(lambda view: check_page(f'{self.server.url}#{view}'), views))
        for view, report in zip(views, reports):
            with self.subTest(view=view):
                self.assert_clean(report)


if __name__ == '__main__':
    unittest.main()

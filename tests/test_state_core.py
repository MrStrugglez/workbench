"""The page's state pieces (web/resource.js, loaded.js, act.js, clock.js, ui.js; docs/state.md) behave as the standard
says, checked in a real WebKit page by tests/state_probe.js."""

import os
import shutil
import unittest

from tests.boot import ROOT, BootedServer
from tests.test_page import build_page_check, check_page

PROBE = os.path.join(ROOT, 'tests', 'state_probe.js')


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class StateCoreTest(unittest.TestCase):
    def test_state_pieces(self):
        build_page_check()
        with open(PROBE, encoding='utf-8') as file:
            probe = file.read()
        with BootedServer() as server:
            report = check_page(f'{server.url}#workbench', probe)
        results = report['probe']
        self.assertIsInstance(results, dict, report)
        for failure in results['failed']:
            with self.subTest(check=failure['name']):
                self.fail(failure['why'])
        self.assertGreaterEqual(len(results['passed']), 12, results)

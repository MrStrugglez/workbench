"""wb_control: which part a changed file belongs to and what applies it, reading a unittest run's results, and
syntax-checking the page's scripts."""

import os
import shutil
import tempfile
import unittest

import wb_control

PASSED = """\
.....s..x
----------------------------------------------------------------------
Ran 9 tests in 0.512s

OK (skipped=1, expected failures=1)
"""

FAILED = """\
..F.E
======================================================================
ERROR: test_b (tests.test_x.XTest)
----------------------------------------------------------------------
Traceback (most recent call last):
KeyError: 'b'

======================================================================
FAIL: test_a (tests.test_x.XTest)
----------------------------------------------------------------------
AssertionError: 1 != 2

----------------------------------------------------------------------
Ran 5 tests in 0.100s

FAILED (failures=1, errors=1)
"""

CRASHED = """\
Traceback (most recent call last):
  File "x.py", line 1
SyntaxError: invalid syntax
"""


class TestSummaryTest(unittest.TestCase):
    def test_a_passing_run(self):
        self.assertEqual(wb_control.test_summary(0, PASSED), {'ok': True, 'summary': '9 tests passed', 'output': ''})

    def test_a_failing_run_keeps_its_output(self):
        found = wb_control.test_summary(1, FAILED)
        self.assertFalse(found['ok'])
        self.assertTrue(found['summary'].startswith('5 tests ran: FAILED'), found['summary'])
        self.assertIn('ERROR: test_b', found['output'])
        self.assertIn('AssertionError: 1 != 2', found['output'])

    def test_a_run_that_never_started_shows_everything(self):
        found = wb_control.test_summary(1, CRASHED)
        self.assertEqual((found['ok'], found['summary'], found['output']), (False, "The tests didn't run", CRASHED.strip()))


@unittest.skipUnless(shutil.which('osascript'), 'needs macOS osascript')
class CheckPageTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def write(self, name, data):
        path = os.path.join(self.folder.name, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as file:
            file.write(data)

    def test_reports_only_the_files_that_do_not_parse(self):
        self.write('good.js', b"(() => { const a = `x${1}`; WB.ok = a; })();\n")
        self.write('bad.js', b'function broken( {\n}\n')
        self.write('not-utf8.js', b'const a = "\xff\xfe";\n')
        self.write('engine/skipped.js', b'this is not javascript {\n')
        self.write('modules/m/module.json', b'{"name": "m", "title": "M", "about": "A module.", "scripts": ["web/m.js"]}')
        self.write('modules/m/web/m.js', b'function broken( {\n')
        self.write('modules/m/web/frame/skipped.js', b'import { a } from "./b.js";\n')
        found = wb_control.check_page(self.folder.name, os.path.join(self.folder.name, 'modules'))
        self.assertEqual((found['ok'], found['checked']), (False, 4))
        self.assertEqual([e['file'] for e in found['errors']], ['bad.js', 'not-utf8.js', 'm.js'])
        self.assertIn('SyntaxError', found['errors'][0]['error'])

    def test_code_is_parsed_not_run(self):
        marker = os.path.join(self.folder.name, 'ran')
        self.write('side-effect.js', f"$.NSFileManager.defaultManager.createFileAtPathContentsAttributes('{marker}', $(), $());\n".encode())
        self.assertTrue(wb_control.check_page(self.folder.name, self.folder.name)['ok'])
        self.assertFalse(os.path.exists(marker))

    def test_the_page_itself_parses(self):
        found = wb_control.check_page()
        self.assertTrue(found['ok'], found['errors'])
        self.assertGreater(found['checked'], 10)


class ChangedFilesTest(unittest.TestCase):
    def test_what_applies_each_kind_of_file(self):
        cases = {'server/wb_app.py': 'restart', 'server/lib/wb_git.py': 'restart', 'web/app.js': 'reload',
                 'mac/App.swift': 'rebuild', 'modules/m/module.json': 'restart', 'modules/m/server/wb_m.py': 'restart',
                 'modules/m/web/m.css': 'reload', 'modules/m/parts/p/module.json': 'restart',
                 'modules/m/parts/p/server/domain/wb_p.py': 'restart', 'modules/m/parts/p/web/ui/p.js': 'reload',
                 'modules/m/parts/p/tests/test_p.py': None, 'modules/m/tests/test_m.py': None, 'docs/modules.md': None,
                 'tests/test_boot.py': None, 'README.md': None}
        self.assertEqual({path: wb_control.apply_for(path) for path in cases}, cases)

    def test_files_belong_to_core_or_their_module(self):
        self.assertEqual([wb_control.part_of(p) for p in ['web/app.js', 'modules/m/web/m.js', 'modules/README.md', 'modules/m/parts/p/web/p.js']],
                         ['core', 'm', 'core', 'm-p'])

    def test_lists_uncommitted_and_recent_files(self):
        found = wb_control.changed_files(0)
        self.assertTrue(found['files'])
        self.assertTrue(all(set(file) == {'path', 'part', 'git', 'apply', 'changedAt'} for file in found['files']))
        self.assertFalse(any('__pycache__' in file['path'] for file in found['files']))


if __name__ == '__main__':
    unittest.main()

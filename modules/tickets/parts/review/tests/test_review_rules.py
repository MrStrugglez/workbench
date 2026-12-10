"""The diff's rules of the page (web/domain), run in macOS's own JavaScript: the tree's order, gaps, side by side, comments
staying with their code, and finding your place again in a file that changed."""

import json
import os
import shutil
import subprocess
import unittest

DOMAIN = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'web', 'domain')
HELPERS = """
const same = (n, count) => Array.from({ length: count }, (_, i) => ({ type: 'context', old: n + i, new: n + i, text: `line ${n + i}` }));
const flat = (model) => model.blocks.flatMap((block) => block.rows);
const files = (...paths) => paths.map((path) => ({ path }));
"""


def run(body):
    script = 'const WB = {};\n'
    for name in ('review-tree.js', 'review-rows.js', 'review-threads.js'):
        with open(os.path.join(DOMAIN, name), encoding='utf-8') as file:
            script += file.read()
    script += f'{HELPERS} JSON.stringify((() => {{ const R = WB.reviewPage; {body} }})())'
    done = subprocess.run(['osascript', '-l', 'JavaScript', '-'], input=script, capture_output=True, text=True, timeout=30)
    if done.returncode:
        raise AssertionError(done.stderr)
    return json.loads(done.stdout)


@unittest.skipUnless(shutil.which('osascript'), 'needs macOS')
class TreeTest(unittest.TestCase):
    def test_folders_first_by_name_and_lone_folders_joined(self):
        self.assertEqual(run("""
          const all = files('README.md', 'lib/b/two10.dart', 'lib/b/two9.dart', 'lib/a/deep/one.dart', 'test/x.dart');
          return [R.tree.rows(all).map((row) => [row.depth, row.label || row.name]), R.tree.order(all).map((file) => file.path)];"""), [
              [[0, 'lib'], [1, 'a/deep'], [2, 'one.dart'], [1, 'b'], [2, 'two9.dart'], [2, 'two10.dart'], [0, 'test'], [1, 'x.dart'], [0, 'README.md']],
              ['lib/a/deep/one.dart', 'lib/b/two9.dart', 'lib/b/two10.dart', 'test/x.dart', 'README.md']])

    def test_a_folded_folder_still_knows_its_files(self):
        self.assertEqual(run("""
          return R.tree.rows(files('lib/a/one.dart', 'lib/b/two.dart', 'z.md'), ['lib']).map((row) => [row.label || row.name, row.files?.length]);"""),
                         [['lib', 2], ['z.md', None]])


@unittest.skipUnless(shutil.which('osascript'), 'needs macOS')
class RowsTest(unittest.TestCase):
    CHANGED = """const lines = [...same(1, 20), { type: 'del', old: 21, new: null, text: 'was' }, { type: 'add', old: null, new: 21, text: 'is' },
      { type: 'add', old: null, new: 22, text: 'and more' }, ...same(22, 20).map((line) => ({ ...line, new: line.new + 1 }))];"""

    def test_three_lines_around_a_change_and_gaps_that_open(self):
        self.assertEqual(run(self.CHANGED + """
          const rows = flat(R.rows.of(lines, {}));
          const opened = flat(R.rows.of(lines, { open: [rows[0].gap.id] }));
          return [rows.map((row) => row.gap?.count || row.line.type), opened.filter((row) => row.gap).length, opened.length];"""),
                         [[17, *['context'] * 3, 'del', 'add', 'add', *['context'] * 3, 17], 1, 27])

    def test_a_comment_keeps_its_stretch_open_and_follows_its_code(self):
        self.assertEqual(run(self.CHANGED + """
          const on = (thread) => { const found = R.rows.of(lines, { threads: [thread] }); return [flat(found).find((row) => row.threads)?.line.text || null, found.gone.length]; };
          return [on({ side: 'new', line: 2, text: 'line 5' }), on({ side: 'new', line: 21, text: 'no longer there' }), on({ side: 'old', line: 21, text: 'was' })];"""),
                         [['line 5', 0], [None, 1], ['was', 0]])

    def test_side_by_side_pairs_removed_with_added(self):
        self.assertEqual(run(self.CHANGED + """
          return flat(R.rows.of(lines, { split: true })).filter((row) => row.pair && row.pair[0] !== row.pair[1]).map((row) => row.pair.map((line) => line?.text ?? null));"""),
                         [['was', 'is'], [None, 'and more']])

    def test_heights_are_known_before_drawing(self):
        self.assertEqual(run("""
          const lines = [{ type: 'add', old: null, new: 1, text: 'x'.repeat(25) }, { type: 'add', old: null, new: 2, text: 'short' }];
          return [R.rows.wraps('aaaa bbbb cccc', 10), R.rows.wraps('x'.repeat(25), 10), R.rows.wraps('', 10), R.rows.of(lines, { columns: 10 }).blocks.map((block) => block.height)];"""),
                         [2, 3, 1, [80]])

    def test_your_place_is_found_again_when_lines_were_added_above(self):
        self.assertEqual(run("""
          const before = [...same(1, 10), { type: 'add', old: null, new: 11, text: 'yours' }, ...same(11, 4).map((line) => ({ ...line, new: line.new + 1 }))];
          const added = [1, 2, 3].map((n) => ({ type: 'add', old: null, new: n, text: `import ${n}` }));
          const after = [...added, ...before.map((line) => ({ ...line, new: line.new + 3 }))];
          const rows = flat(R.rows.of(before, {})), at = rows.findIndex((row) => row.line?.text === 'yours');
          const place = R.rows.placeOf(rows, at);
          const removed = after.filter((line) => line.text !== 'yours');
          return [place.line, R.rows.find(flat(R.rows.of(after, {})), place).line.new, R.rows.find(flat(R.rows.of(after, { split: true })), place).pair[1].new,
                  !!R.rows.find(flat(R.rows.of(removed, {})), place), R.rows.find([], place)];"""),
                         [11, 14, 14, True, None])


if __name__ == '__main__':
    unittest.main()

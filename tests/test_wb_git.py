"""wb_git: parsing diffs into files, hunks and line numbers, and the git calls built on it, in throwaway repos."""

import os
import tempfile
import unittest
from unittest import mock

from tests.helpers import GIT_ENV, commit, make_repo, run_git, write

import wb_git

MODIFIED = """\
diff --git a/src/app.py b/src/app.py
index 1111111111111111111111111111111111111111..2222222222222222222222222222222222222222 100644
--- a/src/app.py
+++ b/src/app.py
@@ -1,4 +1,5 @@ def main():
 one
-two
+TWO
+two and a half
 three
 four
\\ No newline at end of file
@@ -10 +11 @@
-ten
+TEN
"""

ADDED_DELETED_RENAMED = """\
diff --git a/new.txt b/new.txt
new file mode 100644
index 0000000000000000000000000000000000000000..3333333333333333333333333333333333333333
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+hello
+world
diff --git a/gone.txt b/gone.txt
deleted file mode 100644
index 4444444444444444444444444444444444444444..0000000000000000000000000000000000000000
--- a/gone.txt
+++ /dev/null
@@ -1 +0,0 @@
-bye
diff --git a/old name.txt b/new name.txt
similarity index 100%
rename from old name.txt
rename to new name.txt
diff --git a/logo.png b/logo.png
index 5555555555555555555555555555555555555555..6666666666666666666666666666666666666666 100644
Binary files a/logo.png and b/logo.png differ
"""


class ParseDiffTest(unittest.TestCase):
    def test_modified_file_lines_are_numbered_on_both_sides(self):
        [file] = wb_git.parse_diff(MODIFIED)
        self.assertEqual((file['path'], file['oldPath'], file['status']), ('src/app.py', 'src/app.py', 'M'))
        self.assertEqual((file['additions'], file['deletions']), (3, 2))
        self.assertEqual(file['version'], '2' * 40)
        first, second = file['hunks']
        self.assertEqual((first['oldStart'], first['newStart']), (1, 1))
        self.assertEqual([(l['type'], l['old'], l['new'], l['text']) for l in first['lines']], [
            ('context', 1, 1, 'one'), ('del', 2, None, 'two'), ('add', None, 2, 'TWO'),
            ('add', None, 3, 'two and a half'), ('context', 3, 4, 'three'), ('context', 4, 5, 'four')])
        self.assertTrue(first['lines'][-1].get('noNewline'))
        self.assertEqual([(l['old'], l['new']) for l in second['lines']], [(10, None), (None, 11)])

    def test_added_deleted_renamed_and_binary_files(self):
        added, deleted, renamed, binary = wb_git.parse_diff(ADDED_DELETED_RENAMED)
        self.assertEqual((added['status'], added['oldPath'], added['path'], added['additions']), ('A', None, 'new.txt', 2))
        self.assertEqual((deleted['status'], deleted['newPath'], deleted['path'], deleted['deletions']), ('D', None, 'gone.txt', 1))
        # A deleted file's new blob is all zeros: its version falls back to a hash of its diff.
        self.assertNotEqual(deleted['version'], '0' * 40)
        self.assertEqual(len(deleted['version']), 40)
        self.assertEqual((renamed['status'], renamed['oldPath'], renamed['path'], renamed['hunks']),
                         ('R', 'old name.txt', 'new name.txt', []))
        self.assertTrue(binary['binary'])
        self.assertEqual(binary['hunks'], [])

    def test_empty_and_junk_text_have_no_files(self):
        self.assertEqual(wb_git.parse_diff(''), [])
        self.assertEqual(wb_git.parse_diff('warning: something\n@@ -1 +1 @@\n+x\n'), [])

    def test_hunk_header_without_counts(self):
        match = wb_git.HUNK_HEADER.match('@@ -7 +9 @@')
        self.assertEqual(match.groups(), ('7', None, '9', None, ''))


class GitRepoTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        environment = mock.patch.dict(os.environ, GIT_ENV)
        environment.start()
        self.addCleanup(environment.stop)
        self.repo = make_repo(self.folder.name)
        write(self.repo, 'a.txt', 'one\ntwo\nthree\n')
        write(self.repo, 'keep.txt', 'same\n')
        self.base = commit(self.repo, 'base')

    def test_diff_against_working_tree_includes_untracked_files(self):
        write(self.repo, 'a.txt', 'one\nTWO\nthree\nfour\n')
        write(self.repo, 'dir/new.txt', 'fresh\n')
        files = {f['path']: f for f in wb_git.diff(self.repo, self.base, wb_git.working_tree(self.repo))}
        self.assertEqual(set(files), {'a.txt', 'dir/new.txt'})
        self.assertEqual(files['dir/new.txt']['status'], 'A')
        # Whole-file context: unchanged lines come too, so the page can show the full file.
        texts = [l['text'] for h in files['a.txt']['hunks'] for l in h['lines'] if l['type'] != 'del']
        self.assertEqual(texts, ['one', 'TWO', 'three', 'four'])
        self.assertIn('?? dir/', run_git(self.repo, 'status', '--porcelain'))  # the real index wasn't touched

    def test_uncommitted_files_can_leave_untracked_ones_out(self):
        write(self.repo, 'dir/new.txt', 'fresh\n')
        self.assertEqual(wb_git.uncommitted_files(self.repo), ['dir/new.txt'])
        self.assertEqual(wb_git.uncommitted_files(self.repo, untracked=False), [])
        write(self.repo, 'a.txt', 'changed\n')
        self.assertEqual(wb_git.uncommitted_files(self.repo, untracked=False), ['a.txt'])

    def test_changed_lines_lists_new_side_line_numbers(self):
        write(self.repo, 'a.txt', 'one\nTWO\nthree\nfour\nfive\n')
        run_git(self.repo, 'rm', '-q', 'keep.txt')
        head = commit(self.repo)
        found = wb_git.changed_lines(self.repo, self.base, head)
        self.assertEqual(found, {'a.txt': [2, 4, 5], 'keep.txt': []})

    def test_changed_lines_follows_renames(self):
        run_git(self.repo, 'mv', 'a.txt', 'b.txt')
        write(self.repo, 'b.txt', 'one\ntwo\nthree\nfour\n')
        head = commit(self.repo)
        self.assertEqual(wb_git.changed_lines(self.repo, self.base, head), {'b.txt': [4]})

    def test_changed_lines_lists_a_pure_rename(self):
        run_git(self.repo, 'mv', 'a.txt', 'b.txt')
        head = commit(self.repo)
        self.assertEqual(wb_git.changed_lines(self.repo, self.base, head), {'b.txt': []})

    def test_diff_versions_and_merge_blob(self):
        old = wb_git.blob_ids(self.repo, self.base, ['a.txt'])['a.txt']
        write(self.repo, 'a.txt', 'one\ntwo\nthree\nfour\n')
        new = wb_git.blob_ids(self.repo, commit(self.repo), ['a.txt'])['a.txt']
        between = wb_git.diff_versions(self.repo, old, new)
        self.assertEqual((between['additions'], between['deletions']), (1, 0))
        self.assertIsNone(wb_git.diff_versions(self.repo, 'not-a-blob', new))
        # Someone else's edit to line 1 on top of 'new' merges cleanly with the change from old to new.
        write(self.repo, 'a.txt', 'ONE\ntwo\nthree\n')
        theirs = wb_git.blob_ids(self.repo, commit(self.repo), ['a.txt'])['a.txt']
        merged = wb_git.merge_blob(self.repo, new, old, theirs)
        self.assertEqual(run_git(self.repo, 'cat-file', 'blob', merged), 'ONE\ntwo\nthree\nfour')

    def test_renames_are_found_as_gitlab_finds_them(self):
        write(self.repo, 'old.txt', ''.join(f'line {n} of the old file\n' for n in range(10)))
        before = commit(self.repo)
        os.remove(os.path.join(self.repo, 'old.txt'))
        write(self.repo, 'new.txt', ''.join(f'line {n} of the old file\n' if n < 4 else f'{n} is something else now\n' for n in range(10)))
        after = commit(self.repo)
        self.assertEqual(wb_git.changed_names(self.repo, before, after), [('R', 'old.txt', 'new.txt')])
        self.assertEqual([file['status'] for file in wb_git.diff(self.repo, before, after)], ['R'])

    def test_rev_and_ref_exists(self):
        self.assertEqual(wb_git.rev(self.repo, 'HEAD'), self.base)
        self.assertIsNone(wb_git.rev(self.repo, 'no-such-branch'))
        self.assertFalse(wb_git.ref_exists(self.repo, 'origin/main'))

    def test_slug(self):
        self.assertEqual(wb_git.slug('Fix: the Login page (again)!'), 'fix-the-login-page-again')


if __name__ == '__main__':
    unittest.main()

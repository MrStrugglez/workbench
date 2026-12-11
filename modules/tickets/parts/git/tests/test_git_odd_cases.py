"""Phase 6's acts where git does more than was asked, or less than it seems: odd names, links, submodules, edits git was told not to look at,
a repository nested in an ignored folder, hooks that fail after their work is done, and an index.lock left behind."""

import os
import subprocess

from git_folders import LINES, GitCase, read
from test_git_getting_back import ConflictCase
from tests.helpers import commit, make_repo, write

ODD = ['naïve café.txt', 'quote"d.txt', '-dash.txt', 'star*.txt', 'starX.txt', 'new\nline.txt', '[brackets].txt', ':colon.txt', 'sp ace/ x .txt']
BUSY = 'Git is busy in this folder. Try again in a moment.'


class OddNamesTest(GitCase):
    def setUp(self):
        super().setUp()
        for path in ODD:
            write(self.folder, path, 'committed\n')
        commit(self.folder, 'Odd names')
        for path in ODD:
            write(self.folder, path, f'changed {path}\n')
        write(self.folder, 'new*.txt', 'new\n')
        self.before = self.everything(self.folder)

    def test_discard_takes_only_the_file_named_never_a_pattern(self):
        self.undoing.discard(self.shown(paths=['star*.txt', 'new*.txt', 'new\nline.txt']))
        self.assertEqual((read(self.folder, 'star*.txt'), read(self.folder, 'starX.txt')), (b'committed\n', b'changed starX.txt\n'))
        self.assertFalse(os.path.exists(os.path.join(self.folder, 'new*.txt')))
        self.assertEqual(read(self.folder, 'new\nline.txt'), b'committed\n')
        copy = self.look()['kept'][0]
        self.acts.restore(self.shown(id=copy['id']))
        self.assertEqual(self.everything(self.folder), self.before)

    def test_stash_and_restore_all_of_them(self):
        self.undoing.stash(self.shown(iid=355))
        self.assertEqual(self.git(self.folder, 'status', '--porcelain'), '')
        state = self.look()
        self.assertEqual(sorted(state['stashes'][0]['files']), sorted([*ODD, 'new*.txt']))
        self.undoing.unstash(self.shown(state, id=state['stashes'][0]['id']))
        self.assertEqual(self.everything(self.folder), self.before)


class LinksAndSubmodulesTest(GitCase):
    def test_a_link_is_discarded_and_comes_back_as_a_link(self):
        os.symlink('a.txt', os.path.join(self.folder, 'link'))
        commit(self.folder, 'Link')
        os.remove(os.path.join(self.folder, 'link'))
        os.symlink('b.txt', os.path.join(self.folder, 'link'))
        os.symlink('lib', os.path.join(self.folder, 'new link'))
        before = self.everything(self.folder)
        self.undoing.discard(self.shown(paths=['link', 'new link']))
        self.assertEqual((os.readlink(os.path.join(self.folder, 'link')), os.path.lexists(os.path.join(self.folder, 'new link'))), ('a.txt', False))
        self.acts.restore(self.shown(id=self.look()['kept'][0]['id']))
        self.assertEqual(self.everything(self.folder), before)

    def test_a_submodule_is_neither_discarded_nor_stashed(self):
        library = make_repo(os.path.join(self.root, 'library'))
        write(library, 'x.txt', 'one\n')
        commit(library, 'One')
        self.git(self.folder, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', library, 'lib/library')
        commit(self.folder, 'Submodule')
        write(os.path.join(self.folder, 'lib/library'), 'x.txt', 'two\n')
        commit(os.path.join(self.folder, 'lib/library'), 'Two')
        write(self.folder, 'a.txt', 'mine\n')
        state = self.look()
        self.assertEqual(sorted(self.paths(state)), ['a.txt', 'lib/library'])
        words = 'lib/library is a submodule. Workbench leaves its commit as it is: change it in Terminal.'
        self.assertEqual(self.refused(self.undoing.discard, self.shown(state, paths=['a.txt', 'lib/library'])), words)
        self.assertEqual(self.refused(self.undoing.stash, self.shown(state, iid=355)), words)
        self.undoing.discard(self.shown(state, paths=['a.txt']))
        self.assertEqual(self.paths(), ['lib/library'])


class HiddenEditsTest(GitCase):
    def test_edits_git_was_told_not_to_look_at_stay_through_discard_stash_and_undo(self):
        for path, how in (('a.txt', '--skip-worktree'), ('b.txt', '--assume-unchanged')):
            self.git(self.folder, 'update-index', how, path)
            write(self.folder, path, f'local {path}\n')
        write(self.folder, 'lib/c.txt', 'mine\n')
        write(self.folder, 'new.txt', 'new\n')
        self.undoing.discard(self.shown(paths=self.paths()))
        write(self.folder, 'lib/c.txt', 'mine\n')
        self.undoing.stash(self.shown(iid=355))
        self.assertEqual((read(self.folder, 'a.txt'), read(self.folder, 'b.txt')), (b'local a.txt\n', b'local b.txt\n'))
        state = self.look()
        self.undoing.unstash(self.shown(state, id=state['stashes'][0]['id']))
        self.commit('lib/c.txt')
        self.undoing.undo_commit(self.shown(commit=self.look()['head']))
        self.assertEqual((read(self.folder, 'a.txt'), read(self.folder, 'b.txt'), read(self.folder, 'lib/c.txt')), (b'local a.txt\n', b'local b.txt\n', b'mine\n'))

    def test_a_stash_is_not_put_over_them(self):
        write(self.folder, 'a.txt', 'stashed\n')
        self.undoing.stash(self.shown(iid=355))
        self.git(self.folder, 'update-index', '--skip-worktree', 'a.txt')
        write(self.folder, 'a.txt', 'local\n')
        state = self.look()
        self.assertEqual(self.refused(self.undoing.unstash, self.shown(state, id=state['stashes'][0]['id'])), 'a.txt has changed since. Commit or stash it first.')
        self.assertEqual(read(self.folder, 'a.txt'), b'local\n')


class NestedTest(GitCase):
    def test_a_repository_in_an_ignored_folder_is_left_alone(self):
        inside = make_repo(os.path.join(self.folder, 'build', 'package'))
        write(inside, 'x.txt', 'only here\n')
        write(self.folder, 'a.txt', 'mine\n')
        self.undoing.stash(self.shown(iid=355))
        self.undoing.unstash(self.shown(id=self.look()['stashes'][0]['id']))
        self.undoing.discard(self.shown(paths=['a.txt']))
        self.assertEqual(read(inside, 'x.txt'), b'only here\n')

    def test_a_repository_of_its_own_in_the_folder_is_never_stashed(self):
        inside = make_repo(os.path.join(self.folder, 'vendor', 'tool'))
        write(inside, 'x.txt', 'only here\n')
        write(self.folder, 'a.txt', 'mine\n')
        self.assertEqual(self.look()['nested'], ['vendor/tool/'])
        self.undoing.stash(self.shown(iid=355))
        self.assertEqual((read(inside, 'x.txt'), self.look()['nested']), (b'only here\n', ['vendor/tool/']))


class HooksAfterTheWorkTest(ConflictCase):
    def test_a_failing_post_checkout_hook_does_not_stop_choosing_or_undoing(self):
        self.hook('post-checkout', 'exit 1')
        self.start()
        self.resolving.use_version(self.shown(path='a.txt', side='ours'))
        self.resolving.unresolve(self.shown(path='a.txt'))
        self.assertEqual(self.look()['merging']['unresolved'], 2)


class IndexLockTest(ConflictCase):
    def test_every_act_says_git_is_busy_and_leaves_the_lock(self):
        lock = os.path.join(self.git(self.folder, 'rev-parse', '--absolute-git-dir'), 'index.lock')
        with open(lock, 'w', encoding='utf-8'):
            pass
        state = self.look()
        for act, body in ((self.undoing.discard, {'paths': ['own.txt']}), (self.undoing.stash, {}), (self.acts.merge, {'resolve': True})):
            with self.subTest(act=act.__name__):
                self.assertEqual(self.refused(act, self.shown(state, **body)), BUSY)
        os.remove(lock)
        self.start()
        with open(lock, 'w', encoding='utf-8'):
            pass
        state = self.look()
        for act, body in ((self.resolving.use_version, {'path': 'a.txt', 'side': 'ours'}), (self.resolving.abort, {}), (self.resolving.commit_merge, {'message': 'M'})):
            with self.subTest(act=act.__name__):
                self.assertIn(self.refused(act, self.shown(state, **body)), (BUSY, 'Commit merge: 2 still to resolve'))
        self.assertTrue(os.path.exists(lock))
        os.remove(lock)
        self.resolving.abort(self.shown())
        self.assertEqual(self.everything(self.folder), self.before)


class UndoCommitOddTest(GitCase):
    def test_a_commit_without_a_parent_cannot_be_undone(self):
        lone = make_repo(os.path.join(self.root, 'lone'))
        write(lone, 'x.txt', 'x\n')
        commit(lone, 'First')
        self.assertEqual(int(subprocess.run(['git', '-C', lone, 'rev-list', '--count', 'HEAD'], capture_output=True, text=True).stdout), 1)
        from wb_git_rules import undo_hidden
        state = {'folder': lone, 'merged': None, 'operation': None, 'newest': {'id': 'x', 'parents': 0, 'onGitLab': False}}
        self.assertEqual(undo_hidden(state), 'It is the first commit')

    def test_with_edits_made_after_the_undo_the_redo_keeps_them(self):
        write(self.folder, 'a.txt', LINES.replace('line 1\n', 'committed\n'))
        self.commit('a.txt')
        made = self.look()['head']
        self.undoing.undo_commit(self.shown(commit=made))
        write(self.folder, 'a.txt', LINES.replace('line 1\n', 'edited after\n'))
        self.undoing.redo_commit(self.shown(commit=made))
        self.assertEqual((self.look()['head'], read(self.folder, 'a.txt')), (made, LINES.replace('line 1\n', 'edited after\n').encode()))

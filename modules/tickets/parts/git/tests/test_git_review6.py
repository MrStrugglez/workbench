"""The second review of phase 6 (server): each finding as the case that lost work, on real repositories in a temporary folder. Also rule 12's
drop of a restored stash, and copies that bring back only what their act changed."""

import os
import subprocess

from git_folders import LINES, GitCase, read
from test_git_getting_back import ConflictCase
from tests.helpers import commit, write


def git_allowing_files(folder, *args):
    return subprocess.run(['git', '-c', 'protocol.file.allow=always', *args], cwd=folder, capture_output=True, text=True, check=True).stdout.strip()


class StagedAgainTest(ConflictCase):
    def test_what_git_add_staged_during_the_merge_is_not_put_back_to_the_older_version(self):
        self.start()
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'both\n'))
        self.git(self.folder, 'rm', '-q', 'b.txt')
        self.git(self.folder, 'add', '-A')  # as Claude often does: staged.txt's newer text goes in the merge
        self.resolving.commit_merge(self.shown(self.look(), message='Merged'))
        self.assertEqual(self.git(self.folder, 'show', 'HEAD:staged.txt'), 'staged, then edited')
        self.assertEqual((self.git(self.folder, 'show', ':staged.txt'), self.git(self.folder, 'diff', '--cached', '--name-only')), ('staged, then edited', ''))

    def test_what_was_staged_comes_back_where_nothing_else_happened(self):
        self.start()
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'both\n'))
        self.resolving.use_version(self.shown(self.look(), path='b.txt', side='theirs'))
        self.resolving.commit_merge(self.shown(self.look(), message='Merged'))
        self.assertEqual((self.git(self.folder, 'show', ':staged.txt'), read(self.folder, 'staged.txt')), ('staged', b'staged, then edited\n'))


class MarkerlessTextTest(GitCase):
    def test_a_text_file_git_merges_as_binary_needs_a_version_chosen(self):
        write(self.folder, '.gitattributes', '*.txt binary\n')
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'mine\n'))
        commit(self.folder, 'Mine')
        self.someone_pushes('develop', 'a.txt', LINES.replace('line 3\n', 'theirs\n'))
        self.acts.fetch(self.ids)
        self.acts.merge(self.shown(self.look(), resolve=True))
        state = self.look()
        self.assertEqual([(each['path'], each['kind'], each['resolved']) for each in state['merging']['files']], [('a.txt', 'binary', False)])
        self.assertEqual(state['off']['commitMerge'], 'Commit merge: 1 still to resolve')


class SubmoduleVersionTest(GitCase):
    def test_develops_commit_of_a_submodule_is_the_one_staged(self):
        sub = os.path.join(self.root, 'subrepo')
        os.makedirs(sub)
        git_allowing_files(sub, 'init', '-q')
        write(sub, 's.txt', '0\n')
        first = commit(sub, 's0')
        write(sub, 's.txt', '1\n')
        ours = commit(sub, 's1')
        git_allowing_files(sub, 'checkout', '-q', '-b', 'other', first)
        write(sub, 't.txt', '2\n')
        theirs_commit = commit(sub, 's2')
        theirs = os.path.join(self.root, 'theirs')
        subprocess.run(['git', 'clone', '-q', self.origin, theirs], check=True)
        git_allowing_files(theirs, 'checkout', '-q', '-B', 'work', 'origin/develop')
        git_allowing_files(theirs, 'submodule', 'add', '-q', sub, 'sub')
        git_allowing_files(theirs, '-C', 'sub', 'checkout', '-q', first)
        git_allowing_files(theirs, 'add', 'sub')
        commit(theirs, 'add sub')
        git_allowing_files(theirs, 'push', '-q', 'origin', 'work:develop')
        self.git(self.folder, 'fetch', '-q', 'origin')
        self.git(self.folder, 'merge', '-q', 'origin/develop')
        git_allowing_files(self.folder, 'submodule', 'update', '-q', '--init')
        git_allowing_files(self.folder, '-C', 'sub', 'checkout', '-q', ours)
        git_allowing_files(self.folder, 'add', 'sub')
        commit(self.folder, 'sub to s1')
        git_allowing_files(theirs, '-C', 'sub', 'fetch', '-q')
        git_allowing_files(theirs, '-C', 'sub', 'checkout', '-q', theirs_commit)
        git_allowing_files(theirs, 'add', 'sub')
        commit(theirs, 'sub to s2')
        git_allowing_files(theirs, 'push', '-q', 'origin', 'work:develop')
        self.acts.fetch(self.ids)
        self.acts.merge(self.shown(self.look(), resolve=True))
        self.resolving.use_version(self.shown(self.look(), path='sub', side='theirs'))
        self.assertEqual(self.git(self.folder, 'ls-files', '-s', 'sub').split()[1], theirs_commit)
        self.resolving.commit_merge(self.shown(self.look(), message='Merged'))
        self.assertEqual(self.git(self.folder, 'rev-parse', 'HEAD:sub'), theirs_commit)


class InTheWayTest(GitCase):
    def untracked_secret(self):
        write(self.folder, 'settings.env', 'KEY=committed\n')
        commit(self.folder, 'settings')
        self.git(self.folder, 'rm', '-q', '--cached', 'settings.env')
        with open(os.path.join(self.folder, '.gitignore'), 'a', encoding='utf-8') as file:
            file.write('settings.env\n')
        write(self.folder, 'settings.env', 'KEY=my-real-secret\n')
        return self.everything(self.folder)

    def test_discard_of_a_file_taken_out_of_git_refuses_and_keeps_it(self):
        before = self.untracked_secret()
        self.assertEqual(self.refused(self.undoing.discard, self.shown(self.look(), paths=['settings.env'])),
                         "settings.env is no longer tracked, but it's still on disk and discarding would write over it. Move it away first.")
        self.assertEqual(self.everything(self.folder), before)

    def test_stash_of_it_refuses_before_git_starts(self):
        before = self.untracked_secret()
        self.assertIn('settings.env is no longer tracked', self.refused(self.undoing.stash, self.shown(self.look(), iid=355)))
        self.assertEqual((self.everything(self.folder), self.git(self.folder, 'stash', 'list')), (before, ''))

    def test_discard_of_a_file_that_is_a_folder_now_refuses(self):
        write(self.folder, 'notes', 'tracked file\n')
        commit(self.folder, 'notes')
        os.remove(os.path.join(self.folder, 'notes'))
        write(self.folder, 'notes/new.txt', 'my new work\n')
        write(self.folder, 'notes/build/out.bin', 'ignored build\n')
        before = self.everything(self.folder)
        self.assertEqual(self.refused(self.undoing.discard, self.shown(self.look(), paths=['notes'])),
                         "notes is a folder now. Discarding the file would delete it with what's in it: move the folder away first.")
        self.assertEqual((self.everything(self.folder), read(self.folder, 'notes/build/out.bin')), (before, b'ignored build\n'))

    def test_discard_of_a_file_whose_folder_is_a_file_now_refuses(self):
        write(self.folder, 'gone/x.txt', 'tracked\n')
        commit(self.folder, 'x')
        os.remove(os.path.join(self.folder, 'gone/x.txt'))
        os.rmdir(os.path.join(self.folder, 'gone'))
        write(self.folder, 'gone', 'a file now\n')
        self.assertEqual(self.refused(self.undoing.discard, self.shown(self.look(), paths=['gone/x.txt'])), 'gone is a file now. Discarding gone/x.txt would replace it: move it away first.')
        self.assertEqual(read(self.folder, 'gone'), b'a file now\n')


class CloneRestoreTest(GitCase):
    def test_a_worktrees_copy_restored_in_the_clone_leaves_the_clones_own_file(self):
        write(self.folder, 'config/dev.env', 'KEY=edited in worktree\n')
        write(self.clone, 'config/dev.env', 'KEY=clone own secret\n')
        self.folders.remove(self.shown(self.look()))
        self.git(self.clone, 'switch', '-q', '355-cover')
        state = self.look()
        self.assertEqual(state['folder'], self.clone)
        self.assertEqual(self.refused(self.acts.restore, self.shown(state, id=state['kept'][0]['id'])), 'dev.env has changed since. Move yours away first.')
        self.assertEqual(read(self.clone, 'config/dev.env'), b'KEY=clone own secret\n')


    def test_a_skipped_edit_comes_back_in_a_new_worktree_while_the_clone_has_its_own(self):
        self.git(self.folder, 'update-index', '--skip-worktree', 'b.txt')
        write(self.folder, 'b.txt', 'my local b.txt\n')
        write(self.clone, 'b.txt', "the clone's own edit\n")
        state = self.folders.remove(self.shown())['facts']
        self.folders.open(self.shown(state))
        state = self.look()
        self.acts.restore(self.shown(state, id=state['kept'][0]['id']))
        self.assertEqual((read(self.folder, 'b.txt'), read(self.clone, 'b.txt')), (b'my local b.txt\n', b"the clone's own edit\n"))


class EmptyCommitTest(GitCase):
    def test_undo_of_an_empty_commit_leaves_what_is_staged(self):
        self.git(self.folder, 'commit', '-q', '--allow-empty', '-m', 'Empty marker')
        write(self.folder, 'a.txt', 'staged\n')
        self.git(self.folder, 'add', 'a.txt')
        write(self.folder, 'a.txt', 'staged then edited\n')
        write(self.folder, 'b.txt', 'staged b\n')
        self.git(self.folder, 'add', 'b.txt')
        staged = self.git(self.folder, 'diff', '--cached')
        state = self.look()
        done = self.undoing.undo_commit(self.shown(state, commit=state['head']))
        self.assertEqual(self.git(self.folder, 'diff', '--cached'), staged)
        self.undoing.redo_commit(self.shown(commit=done['undone']['commit']))
        self.assertEqual(self.git(self.folder, 'diff', '--cached'), staged)


class OnlyWhatTheActChangedTest(ConflictCase):
    def test_after_abort_the_copy_offers_what_you_resolved_not_what_develop_brought(self):
        self.start()
        self.resolving.use_version(self.shown(self.look(), path='a.txt', side='theirs'))
        self.resolving.abort(self.shown(self.look()))
        kept = self.look()['kept']
        self.assertEqual(kept[0]['files'], ['a.txt'])
        self.acts.restore(self.shown(self.look(), id=kept[0]['id']))
        self.assertEqual(sorted(line.split()[-1] for line in self.git(self.folder, 'status', '--porcelain', '-uall').split('\n')), ['a.txt', 'own.txt', 'staged.txt'])
        self.assertFalse(os.path.exists(os.path.join(self.folder, 'lib/d.txt')))

    def test_undo_of_one_discard_brings_back_only_that_file(self):
        self.git(self.folder, 'reset', '-q')
        first = self.undoing.discard(self.shown(self.look(), paths=['own.txt']))
        self.undoing.discard(self.shown(self.look(), paths=['staged.txt']))
        self.acts.restore(self.shown(self.look(), id=first['copy']))
        self.assertEqual(read(self.folder, 'own.txt'), b'uncommitted\n')
        self.assertFalse(os.path.exists(os.path.join(self.folder, 'staged.txt')))


class StashDropTest(GitCase):
    def test_a_restored_stash_is_dropped_and_only_that_one(self):
        write(self.folder, 'a.txt', 'mine in 355\n')
        mine = self.undoing.stash(self.shown(iid=355))['stash']
        write(self.other, 'a.txt', 'mine in 356\n')
        theirs = self.undoing.stash(self.shown(self.look(356), projectId=101, iid=356))['stash']
        self.assertEqual(self.git(self.folder, 'stash', 'list', '--format=%H').split(), [theirs, mine])
        self.undoing.unstash(self.shown(self.look(), id=mine))
        self.assertEqual((self.git(self.folder, 'stash', 'list', '--format=%H').split(), read(self.folder, 'a.txt')), ([theirs], b'mine in 355\n'))
        self.undoing.unstash(self.shown(self.look(356), projectId=101, iid=356, id=theirs))
        self.assertEqual((self.git(self.folder, 'stash', 'list'), read(self.other, 'a.txt')), ('', b'mine in 356\n'))

    def test_a_stash_dropped_by_mistake_is_stored_again(self):
        import wb_git_stash
        write(self.folder, 'a.txt', 'mine\n')
        mine = self.undoing.stash(self.shown(iid=355))['stash']
        write(self.other, 'a.txt', 'theirs\n')
        theirs = self.undoing.stash(self.shown(self.look(356), projectId=101, iid=356))['stash']
        real = wb_git_stash.read

        def wrong_place(folder, *args, **how):
            if args[:2] == ('stash', 'drop'):
                args = (*args[:-1], 'stash@{0}')  # another program pushed meanwhile: the place looked up is someone else's now
            return real(folder, *args, **how)
        wb_git_stash.read = wrong_place
        try:
            self.undoing.unstash(self.shown(self.look(), id=mine))
        finally:
            wb_git_stash.read = real
        listed = self.git(self.folder, 'stash', 'list', '--format=%H %gs').split('\n')
        self.assertEqual(sorted(line.split(' ', 1)[0] for line in listed), sorted([mine, theirs]))
        self.assertIn(f'{theirs} On 356-', '\n'.join(listed))
        self.assertEqual(self.look()['stashes'], [])  # yours, put back, isn't offered again

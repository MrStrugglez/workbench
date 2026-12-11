"""Getting work back (docs/ticket-revamp/specs/git.md): the rows of phase 6, on real repositories in a temporary folder."""

import os
import subprocess
from unittest import mock

import wb_gitlab

import wb_git_staged
from git_folders import LINES, GitCase, read
from tests.helpers import commit, write
from wb_git_run import GitFailed

BINARY = bytes(range(256)) * 4


def write_bytes(folder, path, data):
    full = os.path.join(folder, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'wb') as file:
        file.write(data)


class UndoCommitTest(GitCase):
    def test_undo_and_undo_that_give_the_same_commit_and_files(self):
        write(self.folder, 'a.txt', 'mine\n')
        write(self.folder, 'new.txt', 'new\n')
        self.commit('a.txt', 'new.txt', message='Mine\n', description='Why it is so')
        made = self.git(self.folder, 'rev-parse', 'HEAD')
        before = self.everything(self.folder)
        state = self.look()
        self.assertEqual((state['newest']['id'], state['off']['undoCommit']), (made, None))
        done = self.undoing.undo_commit(self.shown(state, commit=made))
        self.assertEqual(done['undone'], {'commit': made, 'message': 'Mine', 'description': 'Why it is so', 'paths': ['a.txt', 'new.txt']})
        self.assertEqual((self.git(self.folder, 'rev-parse', 'HEAD'), sorted(self.paths())), (self.git(self.folder, 'rev-parse', 'HEAD~0'), ['a.txt', 'new.txt']))
        self.assertNotEqual(self.git(self.folder, 'rev-parse', 'HEAD'), made)
        self.assertEqual(read(self.folder, 'a.txt'), b'mine\n')
        self.assertEqual((self.git(self.folder, 'diff', '--cached', '--name-only'), self.git(self.folder, 'status', '--porcelain', '-uall', 'new.txt')), ('', '?? new.txt'))
        write(self.folder, 'b.txt', 'edited meanwhile\n')
        self.undoing.redo_commit(self.shown(commit=made))
        self.assertEqual((self.git(self.folder, 'rev-parse', 'HEAD'), read(self.folder, 'b.txt')), (made, b'edited meanwhile\n'))
        write(self.folder, 'b.txt', LINES)
        self.assertEqual(self.everything(self.folder), before)

    def test_what_is_staged_in_other_files_stays_staged(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.commit('a.txt')
        write(self.folder, 'b.txt', 'staged\n')
        self.git(self.folder, 'add', 'b.txt')
        self.undoing.undo_commit(self.shown(commit=self.look()['head']))
        self.assertEqual((self.git(self.folder, 'diff', '--cached', '--name-only'), self.git(self.folder, 'diff', '--name-only')), ('b.txt', 'a.txt'))

    def test_not_offered_for_a_pushed_commit_a_merge_or_while_claude_works(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.commit('a.txt')
        self.chat(self.folder, 'working')
        self.assertEqual(self.look()['off']['undoCommit'], 'Claude is working here. Stop it or let it finish first.')
        self.app.chats.chats.clear()
        self.git(self.folder, 'push', '-q', 'origin', '355-cover')
        self.acts.fetch(self.ids)
        self.assertEqual(self.look()['off']['undoCommit'], 'It is on GitLab')
        self.someone_pushes('develop', 'lib/c.txt', 'theirs\n')
        self.merge()
        self.assertEqual(self.look()['off']['undoCommit'], 'It is a merge')

    def test_a_commit_made_meanwhile_stops_it(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.commit('a.txt')
        state = self.look()
        write(self.folder, 'b.txt', 'theirs\n')
        theirs = commit(self.folder, 'Made in VS Code')
        self.assertEqual(self.refused(self.undoing.undo_commit, self.shown(state, commit=state['head'])), "There's a new commit since you looked.")
        self.assertEqual(self.git(self.folder, 'rev-parse', 'HEAD'), theirs)

    def test_the_push_refusal_offers_it(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.git(self.folder, 'commit', '-qam', 'Mine\n\nCo-Authored-By: Claude <noreply@anthropic.com>')
        state = self.look()
        words = self.refused(self.acts.push, self.shown(state, commit=state['head']))
        self.assertEqual((words, self.details), (f"{state['head'][:7]} names Claude as an author. Undo it, or ask for it to be reworded.", {'kind': 'named', 'undo': True}))


class DiscardTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'run.sh', 'echo hi\n')
        write_bytes(self.folder, 'logo.bin', BINARY)
        write(self.folder, 'gone.txt', 'gone\n')
        write(self.folder, 'old name.txt', LINES)
        write(self.folder, 'staged.txt', 'one\n')
        commit(self.folder, 'Files')
        write(self.folder, 'a.txt', 'changed\n')
        write(self.folder, 'new file.txt', 'new\n')
        write(self.folder, 'deep/er/new.txt', 'deep\n')
        os.remove(os.path.join(self.folder, 'gone.txt'))
        self.git(self.folder, 'mv', 'old name.txt', 'new name.txt')
        write_bytes(self.folder, 'logo.bin', BINARY[::-1])
        os.chmod(os.path.join(self.folder, 'run.sh'), 0o755)
        write(self.folder, 'staged.txt', 'two\n')
        self.git(self.folder, 'add', 'staged.txt')
        write(self.folder, 'staged.txt', 'three\n')
        self.before = self.everything(self.folder)

    def test_discard_all_and_get_them_back_byte_for_byte(self):
        state = self.look()
        shown = self.paths(state)
        done = self.undoing.discard(self.shown(state, paths=shown))
        self.assertEqual(self.git(self.folder, 'status', '--porcelain', '-uall'), '')
        self.assertFalse(os.path.exists(os.path.join(self.folder, 'deep')))
        state = self.look()
        copy = state['kept'][0]
        self.assertEqual((copy['id'], copy['act']), (done['copy'], 'discarding'))
        self.acts.restore(self.shown(state, id=copy['id']))
        self.assertEqual(self.everything(self.folder), self.before)

    def test_discard_one_leaves_the_others(self):
        state = self.look()
        self.undoing.discard(self.shown(state, paths=['new name.txt']))
        self.assertEqual(sorted(self.paths()), sorted(path for path in self.paths(state) if path != 'new name.txt'))
        self.assertEqual(read(self.folder, 'old name.txt'), LINES.encode())
        self.undoing.discard(self.shown(paths=['staged.txt']))
        self.assertEqual(read(self.folder, 'staged.txt'), b'one\n')
        state = self.look()
        for copy in state['kept']:
            self.acts.restore(self.shown(id=copy['id']))
        self.assertEqual(self.everything(self.folder), self.before)

    def test_nothing_is_discarded_when_the_copy_fails(self):
        state = self.look()
        with mock.patch('wb_git_kept.write', side_effect=GitFailed('disk full', 'commit-tree')):
            self.assertEqual(self.refused(self.undoing.discard, self.shown(state, paths=self.paths(state))), 'disk full')
        self.assertEqual(self.everything(self.folder), self.before)

    def test_nothing_is_discarded_when_the_copy_lacks_a_file(self):
        state = self.look()
        with mock.patch('wb_git_undoing.entries', return_value={}):
            self.assertIn("couldn't be kept", self.refused(self.undoing.discard, self.shown(state, paths=['a.txt'])))
        self.assertEqual(self.everything(self.folder), self.before)

    def test_a_file_changed_since_it_was_shown_is_not_discarded(self):
        state = self.look()
        write(self.folder, 'a.txt', 'typed later\n')
        self.assertEqual(self.refused(self.undoing.discard, self.shown(state, paths=['a.txt'])), 'The files changed since you looked. Look again.')
        self.assertEqual(read(self.folder, 'a.txt'), b'typed later\n')

    def test_refused_while_claude_works(self):
        self.chat(self.folder, 'working')
        self.assertEqual(self.refused(self.undoing.discard, self.shown(paths=['a.txt'])), 'Claude is working here. Stop it or let it finish first.')
        self.assertEqual(self.everything(self.folder), self.before)


class StashTest(GitCase):
    def test_two_worktrees_each_restore_their_own(self):
        write(self.folder, 'a.txt', 'mine in 355\n')
        write(self.folder, 'new.txt', 'new in 355\n')
        write(self.other, 'a.txt', 'mine in 356\n')
        mine, theirs = self.everything(self.folder), self.everything(self.other)
        done = self.undoing.stash(self.shown(iid=355))
        self.assertEqual((done['stashed'], self.git(self.folder, 'status', '--porcelain')), (2, ''))
        self.undoing.stash(self.shown(self.look(356), projectId=101, iid=356))
        self.assertEqual(self.git(self.other, 'status', '--porcelain'), '')
        state = self.look()
        self.assertEqual([(each['message'], each['files']) for each in state['stashes']], [('#355', ['a.txt', 'new.txt'])])
        self.undoing.unstash(self.shown(state, id=state['stashes'][0]['id']))
        self.assertEqual(self.everything(self.folder), mine)
        self.assertEqual(self.look()['stashes'], [])
        other = self.look(356)
        self.undoing.unstash(self.shown(other, projectId=101, iid=356, id=other['stashes'][0]['id']))
        self.assertEqual(self.everything(self.other), theirs)

    def test_a_file_in_the_way_refuses_and_nothing_changes(self):
        write(self.folder, 'a.txt', 'stashed\n')
        write(self.folder, 'new.txt', 'new\n')
        self.undoing.stash(self.shown(iid=355))
        write(self.folder, 'new.txt', 'in the way\n')
        before, state = self.everything(self.folder), self.look()
        self.assertEqual(self.refused(self.undoing.unstash, self.shown(state, id=state['stashes'][0]['id'])), 'new.txt has changed since. Commit or stash it first.')
        self.assertEqual((self.everything(self.folder), len(self.look()['stashes'])), (before, 1))

    def test_one_that_no_longer_fits_is_kept_and_the_files_are_as_before(self):
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'stashed\n'))
        write(self.folder, 'new.txt', 'new\n')
        self.undoing.stash(self.shown(iid=355))
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'committed\n'))
        commit(self.folder, 'Newer')
        before, state = self.everything(self.folder), self.look()
        self.assertEqual(self.refused(self.undoing.unstash, self.shown(state, id=state['stashes'][0]['id'])), "These changes don't fit the newer commits. The stash is kept.")
        self.assertEqual((self.everything(self.folder), len(self.look()['stashes'])), (before, 1))

    def test_what_was_staged_comes_back_staged(self):
        write(self.folder, 'a.txt', 'staged\n')
        self.git(self.folder, 'add', 'a.txt')
        write(self.folder, 'a.txt', 'staged, then edited\n')
        before = self.everything(self.folder)
        self.undoing.stash(self.shown(iid=355))
        state = self.look()
        self.undoing.unstash(self.shown(state, id=state['stashes'][0]['id']))
        self.assertEqual(self.everything(self.folder), before)


class ConflictCase(GitCase):
    """A merge of develop with conflicts in a.txt (text) and b.txt (this branch changed it, develop deleted it), while uncommitted work waits."""

    def setUp(self):
        super().setUp()
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'mine\n'))
        write(self.folder, 'b.txt', LINES.replace('line 9\n', 'mine\n'))
        commit(self.folder, 'Mine')
        self.someone_pushes('develop', 'a.txt', LINES.replace('line 3\n', 'theirs\n'))
        theirs = os.path.join(self.root, 'theirs')
        self.git(theirs, 'rm', '-q', 'b.txt')
        write(theirs, 'lib/d.txt', 'clean\n')
        commit(theirs, 'Theirs')
        self.git(theirs, 'push', '-q', 'origin', 'work:develop')
        write(self.folder, 'own.txt', 'uncommitted\n')
        write(self.folder, 'staged.txt', 'staged\n')
        self.git(self.folder, 'add', 'staged.txt')
        write(self.folder, 'staged.txt', 'staged, then edited\n')
        self.acts.fetch(self.ids)
        self.before = self.everything(self.folder)

    def start(self):
        state = self.look()
        self.assertEqual(state['conflicts'], ['a.txt', 'b.txt'])
        return self.acts.merge(self.shown(state, resolve=True))

    def own(self):
        """Your own files: their bytes, and what git says of them."""
        now = self.everything(self.folder)
        files = {path: now[3].get(path) for path in ('own.txt', 'staged.txt')}
        return files, [line for line in now[2].split('\n') if line[3:] in ('own.txt', 'staged.txt')]

    def own_before(self):
        return {path: self.before[3].get(path) for path in ('own.txt', 'staged.txt')}, [line for line in self.before[2].split('\n') if line[3:] in ('own.txt', 'staged.txt')]


class MergeConflictsTest(ConflictCase):
    def test_merge_resolve_and_commit_keeps_your_files(self):
        done = self.start()
        merging = done['facts']['merging']
        self.assertEqual(done['conflicts'], True)
        self.assertEqual([(each['path'], each['kind'], each['resolved'], each['count']) for each in merging['files']],
                         [('a.txt', 'text', False, 1), ('b.txt', 'deleted', False, 0)])
        self.assertEqual((merging['clean'], merging['unresolved'], sorted(merging['own']), merging['message']),
                         (1, 2, ['own.txt', 'staged.txt'], "Merge remote-tracking branch 'origin/develop' into 355-cover"))
        self.assertEqual(done['facts']['off']['commitMerge'], 'Commit merge: 2 still to resolve')
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'both\n'))
        state = self.look()
        self.assertEqual(([each['resolved'] for each in state['merging']['files']], state['operation']['unresolved']), ([True, False], 1))
        self.resolving.use_version(self.shown(state, path='b.txt', side='theirs'))
        state = self.look()
        self.assertEqual((state['merging']['unresolved'], state['off']['commitMerge']), (0, None))
        self.resolving.commit_merge(self.shown(state, message=state['merging']['message']))
        self.assertEqual(self.git(self.folder, 'show', 'HEAD:a.txt').split('\n')[2], 'both')
        self.assertEqual(self.git(self.folder, 'rev-list', '--parents', '-1', 'HEAD').count(' '), 2)
        self.assertEqual(self.git(self.folder, 'ls-tree', '--name-only', 'HEAD'), '.gitignore\na.txt\nlib')
        self.assertEqual(self.own(), self.own_before())

    def test_also_when_the_server_stops_between_the_steps(self):
        def stops(*_, **__):
            raise SystemExit

        state = self.look()
        with mock.patch.object(wb_git_staged, 'unstage', stops), self.assertRaises(SystemExit):
            self.acts.merge(self.shown(state, resolve=True))
        self.assertEqual(self.own()[0], self.own_before()[0])
        self.start()  # the next press stages again what was set apart first
        self.assertEqual(self.own()[0], self.own_before()[0])
        with mock.patch('wb_git_resolving.commit_merge', stops), self.assertRaises(SystemExit):
            self.use_and_commit()
        self.assertEqual(self.own()[0], self.own_before()[0])
        self.resolving.commit_merge(self.shown(message='Merged'))
        self.assertEqual(self.own(), self.own_before())

    def use_and_commit(self):
        for path in ('a.txt', 'b.txt'):
            self.resolving.use_version(self.shown(path=path, side='ours'))
        self.resolving.commit_merge(self.shown(message='Merged'))

    def test_a_hook_that_stops_the_merge_commit_keeps_the_merge(self):
        self.start()
        self.hook('commit-msg', 'echo no\nexit 1')
        for path in ('a.txt', 'b.txt'):
            self.resolving.use_version(self.shown(path=path, side='ours'))
        self.assertEqual(self.refused(self.resolving.commit_merge, self.shown(message='Merged')), 'The commit was stopped by a hook')
        self.assertEqual((self.look()['operation']['kind'], self.look()['merging']['unresolved']), ('merge', 0))

    def test_a_hook_that_fails_after_the_commit_was_made_does_not_count(self):
        self.start()
        self.hook('post-commit', 'exit 1')
        self.use_and_commit()
        self.assertEqual((self.look()['operation'], self.own()), (None, self.own_before()))

    def test_commit_merge_is_refused_while_claude_works_and_with_conflicts_left(self):
        self.start()
        self.assertEqual(self.refused(self.resolving.commit_merge, self.shown(message='Merged')), 'Commit merge: 2 still to resolve')
        self.chat(self.folder, 'working')
        self.assertEqual(self.refused(self.resolving.use_version, self.shown(path='a.txt', side='ours')), 'Claude is working here. Stop it or let it finish first.')

    def test_a_merge_started_by_hand_shows_the_same(self):
        self.git(self.folder, 'reset', '-q', 'staged.txt')  # git merges only with nothing staged
        with self.assertRaises(subprocess.CalledProcessError):
            self.git(self.folder, 'merge', '-q', 'origin/develop')
        state = self.look()
        self.assertEqual([each['path'] for each in state['merging']['files']], ['a.txt', 'b.txt'])

    def test_the_conflict_text_in_pieces(self):
        self.start()
        file = next(each for each in self.look()['files'] if each['path'] == 'a.txt')
        pieces = self.resolving.conflict({**self.ids, 'blob': file['blob']})['regions']
        self.assertEqual([piece.get('at') for piece in pieces], [1, 3, 8])
        self.assertEqual((pieces[1]['ours'], pieces[1]['theirs'], pieces[1]['base'], pieces[1]['oursName']), (['mine'], ['theirs'], None, 'HEAD'))


class UseOneVersionTest(ConflictCase):
    def test_hand_edits_come_back_from_the_kept_copy(self):
        self.start()
        conflicted = read(self.folder, 'a.txt').decode().replace('line 1\n', 'edited by hand\n')
        write(self.folder, 'a.txt', conflicted)
        self.resolving.use_version(self.shown(path='a.txt', side='theirs'))
        self.assertEqual(read(self.folder, 'a.txt'), LINES.replace('line 3\n', 'theirs\n').encode())
        state = self.look()
        self.assertTrue(state['merging']['files'][0]['resolved'])
        self.resolving.unresolve(self.shown(state, path='a.txt'))
        state = self.look()
        self.assertEqual((state['merging']['files'][0]['resolved'], state['merging']['files'][0]['count']), (False, 1))
        self.assertNotIn('edited by hand', read(self.folder, 'a.txt').decode())
        copy = next(each for each in state['kept'] if each['act'].startswith('using one version'))
        write(self.folder, 'a.txt', LINES)
        self.git(self.folder, 'merge', '--abort')
        self.acts.restore(self.shown(id=copy['id']))
        self.assertEqual(read(self.folder, 'a.txt').decode(), conflicted)

    def test_a_deleted_side_and_its_undo(self):
        self.start()
        self.resolving.use_version(self.shown(path='b.txt', side='theirs'))
        self.assertFalse(os.path.exists(os.path.join(self.folder, 'b.txt')))
        self.resolving.unresolve(self.shown(path='b.txt'))
        state = self.look()
        self.assertEqual((read(self.folder, 'b.txt'), state['merging']['files'][1]['resolved']), (LINES.replace('line 9\n', 'mine\n').encode(), False))


class AbortTest(ConflictCase):
    def test_the_branch_and_your_files_are_as_before_and_the_resolutions_kept(self):
        self.start()
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'resolved\n'))
        self.resolving.abort(self.shown())
        self.assertEqual(self.everything(self.folder), self.before)
        copy = next(each for each in self.look()['kept'] if each['act'].startswith('aborting'))
        self.assertIn('a.txt', copy['files'])
        self.acts.restore(self.shown(id=copy['id']))
        self.assertEqual(read(self.folder, 'a.txt'), LINES.replace('line 3\n', 'resolved\n').encode())

    def test_refused_while_claude_works(self):
        self.start()
        self.chat(self.folder, 'working')
        self.assertEqual(self.refused(self.resolving.abort, self.shown()), 'Claude is working here. Stop it or let it finish first.')
        self.assertEqual(self.look()['operation']['kind'], 'merge')


class HandOverTest(ConflictCase):
    def test_the_merge_is_started_then_handed_over(self):
        self.hands.hand(self.shown(job='merge'))
        self.assertEqual(self.app.said, ["Resolve the conflicts of merging develop, keeping what both sides meant. Ask me when it isn't clear. Don't commit the merge."])
        self.assertEqual(self.look()['merging']['unresolved'], 2)


class CleanUpTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'a.txt', 'mine\n')
        self.mine = commit(self.folder, 'Mine')
        self.git(self.folder, 'push', '-q', 'origin', '355-cover')
        theirs = self.someone_pushes('develop', 'a.txt', 'mine\n', 'Squashed: Mine')
        self.app.tickets.merged = {'projectId': 101, 'iid': 170, 'webUrl': '', 'title': 'Mine', 'mergedAt': '2026-12-05T10:00:00Z',
                                   'targetBranch': 'develop', 'sourceBranch': '355-cover'}
        self.ends = mock.patch('wb_gitlab.merge_request_ends', return_value={'head_sha': self.mine})
        self.ends.start()
        self.addCleanup(self.ends.stop)
        self.squashed = theirs

    def test_after_a_squash_the_deleted_branch_comes_back(self):
        state = self.acts.looks.facts(self.ids)
        self.assertEqual(state['cleanUp'], {'worktree': self.folder, 'branch': True, 'delete': True, 'stays': None})
        about = self.cleaning.about(self.ids)
        self.assertEqual(about['kept'], [])
        done = self.cleaning.clean_up(self.shown(state, deleteBranch=True))
        self.assertEqual((done['deleted'], os.path.exists(self.folder)), (True, False))
        self.assertEqual(self.git(self.clone, 'branch', '--list', '355-cover'), '')
        deleted = self.look()['deleted']
        self.assertEqual(deleted['branch'], '355-cover')
        self.cleaning.bring_back(self.shown(id=deleted['id']))
        self.assertEqual(self.git(self.clone, 'rev-parse', '355-cover'), self.mine)

    def test_one_more_local_commit_keeps_the_branch(self):
        write(self.folder, 'a.txt', 'one more\n')
        commit(self.folder, 'One more')
        state = self.acts.looks.facts(self.ids)
        self.assertEqual((state['cleanUp']['delete'], state['cleanUp']['stays']), (False, 'The branch stays: 1 of its commits was never merged.'))
        self.cleaning.clean_up(self.shown(state, deleteBranch=True))
        self.assertEqual((os.path.exists(self.folder), self.git(self.clone, 'rev-parse', '355-cover')), (False, self.git(self.clone, 'rev-parse', '355-cover')))
        self.assertTrue(self.git(self.clone, 'branch', '--list', '355-cover'))

    def test_refused_with_uncommitted_files(self):
        write(self.folder, 'new.txt', 'new\n')
        state = self.acts.looks.facts(self.ids)
        self.assertEqual(self.refused(self.cleaning.clean_up, self.shown(state, deleteBranch=True)), 'Commit or stash your 1 file first')
        self.assertTrue(os.path.exists(os.path.join(self.folder, 'new.txt')))

    def test_gitlab_away_keeps_the_branch(self):
        self.ends.stop()
        with mock.patch('wb_gitlab.merge_request_ends', side_effect=wb_gitlab.GitLabError('away')):
            state = self.acts.looks.facts(self.ids)
        self.ends.start()
        self.assertFalse(state['cleanUp']['delete'])
        self.assertIn("can't tell", state['cleanUp']['stays'])

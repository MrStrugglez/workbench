"""Where git itself does more than was asked, or less than it seems: each of these once lost, committed or published something."""

import os
import subprocess
import threading
import time
from unittest import mock

import wb_git_commit
import wb_git_merge
import wb_git_remote
import wb_git_run
from git_folders import LINES, GitCase, read
from tests.helpers import commit, write
from wb_git_kept import keep
from wb_git_snapshot import take

IGNORES = 'config/*.env\nbuild/\n'


class SnapshotTest(GitCase):
    """A file that was taken out of git stays out, whatever is on disk."""

    def shown_files(self):
        return [(each['status'], each['old'], each['path']) for each in self.look()['files']]

    def track_settings(self):
        write(self.folder, 'settings.env', 'KEY=dummy\n')
        commit(self.folder, 'Settings')

    def test_an_untracked_file_is_deleted_in_git_and_its_text_is_never_committed(self):
        self.track_settings()
        write(self.folder, 'settings.env', 'KEY=secret\n')
        write(self.folder, '.gitignore', f'{IGNORES}settings.env\n')
        self.assertEqual(self.shown_files(), [('M', None, '.gitignore'), ('M', None, 'settings.env')])
        self.git(self.folder, 'rm', '-q', '--cached', 'settings.env')
        self.assertEqual(self.shown_files(), [('M', None, '.gitignore'), ('D', None, 'settings.env')])
        self.commit('.gitignore', 'settings.env')
        self.assertEqual(self.git(self.folder, 'ls-tree', '--name-only', 'HEAD', 'settings.env'), '')
        self.assertEqual((read(self.folder, 'settings.env'), self.git(self.folder, 'status', '--porcelain')), (b'KEY=secret\n', ''))

    def test_taken_out_of_git_but_not_ignored_it_still_shows_as_it_is(self):
        self.track_settings()
        self.git(self.folder, 'rm', '-q', '--cached', 'settings.env')
        self.assertEqual(self.shown_files(), [])
        write(self.folder, 'settings.env', 'KEY=other\n')
        self.assertEqual(self.shown_files(), [('M', None, 'settings.env')])

    def test_a_rename_of_only_the_case(self):
        self.git(self.folder, 'config', 'core.ignorecase', 'true')
        self.git(self.folder, 'mv', '-f', 'a.txt', 'A.txt')
        self.assertEqual(self.shown_files(), [('R', 'a.txt', 'A.txt')])
        self.commit('A.txt')
        self.assertEqual(self.git(self.folder, 'ls-tree', '--name-only', 'HEAD').split(), ['.gitignore', 'A.txt', 'b.txt', 'lib'])
        self.assertEqual(self.git(self.folder, 'status', '--porcelain'), '')

    def test_a_folder_replaced_by_a_link(self):
        os.rename(os.path.join(self.folder, 'lib'), os.path.join(self.root, 'moved'))
        os.symlink(os.path.join(self.root, 'moved'), os.path.join(self.folder, 'lib'))
        self.assertEqual(self.shown_files(), [('A', None, 'lib'), ('D', None, 'lib/c.txt')])
        self.commit('lib', 'lib/c.txt')
        self.assertEqual(self.paths(), [])
        self.assertTrue(os.path.exists(os.path.join(self.root, 'moved', 'c.txt')))


class OthersCommitTest(GitCase):
    def test_a_commit_made_right_after_ours_stays(self):
        write(self.folder, 'a.txt', 'mine\n')
        state = self.look()
        write(self.folder, 'claude.txt', 'theirs\n')
        self.hook('post-commit', '[ "$(git log -1 --format=%s)" = Mine ] && sleep 2; exit 0')

        def other():
            while self.git(self.folder, 'log', '-1', '--format=%s') != 'Mine':
                time.sleep(0.05)
            self.git(self.folder, 'add', 'claude.txt')
            self.git(self.folder, 'commit', '-q', '-m', 'Theirs', 'claude.txt')

        meanwhile = threading.Thread(target=other)
        meanwhile.start()
        done = self.commit('a.txt', message='Mine', state=state, push=True)
        meanwhile.join()
        self.assertEqual(self.git(self.folder, 'log', '--format=%s').split('\n'), ['Theirs', 'Mine', 'First'])
        self.assertEqual((done['commit'], self.git(self.origin, 'rev-parse', '355-cover')), (self.git(self.folder, 'rev-parse', 'HEAD~1'),) * 2)
        self.assertEqual(self.git(self.folder, 'status', '--porcelain'), '')

    def test_a_hook_that_amends_our_commit(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.hook('post-commit', '[ -n "$AGAIN" ] && exit 0; AGAIN=1 git commit -q --amend -m "Amended"')
        done = self.commit('a.txt')
        self.assertEqual((done['commit'], self.git(self.folder, 'log', '--format=%s')), (self.git(self.folder, 'rev-parse', 'HEAD'), 'Amended\nFirst'))

    def sneak_in(self, after=''):
        """Another program commits after we looked, just before git starts on ours."""
        real = wb_git_commit.act_with_hooks

        def sneaked(*args, **how):
            self.git(self.folder, 'commit', '-q', '--allow-empty', '-m', 'Sneaked in')
            done = real(*args, **how)
            if after:
                self.git(self.folder, 'commit', '-q', '--allow-empty', '-m', after)
            return done
        return mock.patch.object(wb_git_commit, 'act_with_hooks', sneaked)

    def test_ours_on_top_of_one_that_was_not_shown_is_taken_back(self):
        write(self.folder, 'a.txt', 'mine\n')
        with self.sneak_in():
            self.assertEqual(self.refused(self.commit, 'a.txt'), "There's a new commit since you looked.")
        self.assertEqual((self.git(self.folder, 'log', '--format=%s').split('\n'), self.paths()), (['Sneaked in', 'First'], ['a.txt']))

    def test_unless_someone_built_on_it_already(self):
        write(self.folder, 'a.txt', 'mine\n')
        with self.sneak_in(after='Later'):
            self.assertIn('Your commit is on the branch', self.refused(self.commit, 'a.txt', push=True))
        self.assertEqual(self.git(self.folder, 'log', '--format=%s').split('\n'), ['Later', 'Work', 'Sneaked in', 'First'])
        self.assertNotIn('355-cover', self.git(self.origin, 'for-each-ref'))


class HookTest(GitCase):
    def test_what_a_hook_added_is_not_reverted_by_the_next_commit(self):
        write(self.folder, 'version.txt', '1\n')
        commit(self.folder, 'Version')
        self.hook('pre-commit', 'echo 2 > version.txt; echo made > generated.txt; git add version.txt generated.txt')
        write(self.folder, 'a.txt', 'mine\n')
        self.commit('a.txt')
        self.assertEqual(self.git(self.folder, 'status', '--porcelain'), '')

    def test_a_commit_is_made_also_when_the_index_stays_busy_after_it(self):
        write(self.folder, 'a.txt', 'mine\n')
        lock = os.path.join(self.git(self.folder, 'rev-parse', '--absolute-git-dir'), 'index.lock')
        self.hook('post-commit', f'touch "{lock}"')
        with mock.patch.object(wb_git_commit, 'LOCK_LOOKS', 2):
            done = self.commit('a.txt')
        self.assertEqual((done['commit'], done['indexBusy']), (self.git(self.folder, 'rev-parse', 'HEAD'), True))

    def test_hooks_that_fail_after_the_work_is_done_do_not_undo_half_of_it(self):
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        for where in (self.folder, self.clone):
            with self.subTest(fails=where):
                self.hook('post-checkout', f'[ "$(pwd -P)" = "{where}" ] && {{ echo "git-lfs was not found" >&2; exit 2; }}; exit 0')
                facts = self.folders.lend(self.shown())['facts']
                self.assertEqual((facts['place'], facts['lent'], self.on(self.folder), self.on(self.clone)), ('clone', True, '', '355-cover'))
                facts = self.folders.hand_back(self.shown())['facts']
                self.assertEqual((facts['place'], self.on(self.folder), self.on(self.clone)), ('worktree', '355-cover', 'develop'))

    def test_also_when_a_worktree_is_opened_or_commits_come_in(self):
        for name in ('post-checkout', 'post-merge', 'post-rewrite'):
            self.hook(name, 'exit 2')
        self.git_anyway(self.folder, 'switch', '--detach')
        self.assertEqual(self.folders.open(self.shown())['facts']['folder'], self.folder)
        self.folders.remove(self.shown())
        self.assertEqual(self.folders.open(self.shown())['facts']['folder'], self.folder)
        self.git(self.folder, 'push', '-q', 'origin', '355-cover')
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        self.someone_pushes('355-cover', 'lib/c.txt', 'theirs\n')
        self.acts.fetch(self.ids)
        self.assertEqual(self.acts.pull(self.shown())['facts']['toPull'], 0)
        self.someone_pushes('develop', 'b.txt', 'theirs\n')
        self.assertEqual(self.merge()['facts']['behind'], 0)

    def on(self, folder):
        return self.git(folder, 'branch', '--show-current')

    def git_anyway(self, folder, *args):
        subprocess.run(['git', *args], cwd=folder, capture_output=True, check=False)


class PullTrapsTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'x.txt', 'mine\n')
        write(self.folder, 'settings.env', 'KEY=dummy\n')
        commit(self.folder, 'Pushed')
        self.git(self.folder, 'push', '-q', 'origin', '355-cover')

    def refused_as_it_was(self, words, path='y.txt', text='colleague\n'):
        self.someone_pushes('355-cover', path, text)
        self.acts.fetch(self.ids)
        before = self.everything(self.folder)
        self.assertIn(words, self.look()['off']['pull'] or '')
        self.assertIn(words, self.refused(self.acts.pull, self.shown()))
        self.assertEqual(self.everything(self.folder), before)

    def untrack(self, path):
        self.git(self.folder, 'rm', '-q', '--cached', path)
        write(self.folder, '.gitignore', f'{IGNORES}{path}\n')
        self.git(self.folder, 'add', '.gitignore')
        self.git(self.folder, 'commit', '-q', '-m', f'Untrack {path}')
        write(self.folder, path, 'KEY=my real one\n')

    def test_an_ignored_file_gitlab_still_has(self):
        self.untrack('settings.env')
        self.refused_as_it_was('settings.env')

    def test_an_ignored_file_that_one_of_your_own_commits_had(self):
        write(self.folder, 'own.env', 'KEY=dummy\n')
        commit(self.folder, 'Own')
        self.untrack('own.env')
        self.refused_as_it_was('own.env')

    def test_a_new_file_that_one_of_your_own_commits_had(self):
        write(self.folder, 'own.txt', 'once\n')
        commit(self.folder, 'Own')
        self.git(self.folder, 'rm', '-q', 'own.txt')
        self.git(self.folder, 'commit', '-q', '-m', 'Without')
        write(self.folder, 'own.txt', 'new again\n')
        self.refused_as_it_was('own.txt')

    def test_what_was_changed_by_hand_in_a_merge(self):
        self.someone_pushes('develop', 'b.txt', 'base\n')
        self.git(self.folder, 'fetch', '-q')
        self.git(self.folder, 'merge', '-q', '--no-commit', '--no-ff', 'origin/develop')
        write(self.folder, 'x.txt', 'adapted to develop\n')
        write(self.folder, 'fix.txt', 'needed\n')
        commit(self.folder, 'Merge develop, adapt x')
        self.refused_as_it_was('a merge with changes made by hand')

    def test_edits_git_was_told_not_to_look_at(self):
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        self.git(self.folder, 'update-index', '--assume-unchanged', 'b.txt')
        write(self.folder, 'b.txt', 'my local settings\n')
        write(self.folder, 'lib/c.txt', 'uncommitted\n')
        self.refused_as_it_was('b.txt')

    def test_skipped_edits_stay_when_what_comes_in_does_not_touch_them(self):
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        self.git(self.folder, 'update-index', '--skip-worktree', 'b.txt')
        write(self.folder, 'b.txt', 'my local settings\n')
        write(self.folder, 'lib/c.txt', 'uncommitted\n')
        self.someone_pushes('355-cover', 'y.txt', 'colleague\n')
        self.acts.pull(self.shown())
        self.assertEqual((read(self.folder, 'b.txt'), read(self.folder, 'lib/c.txt')), (b'my local settings\n', b'uncommitted\n'))
        write(self.folder, 'a.txt', 'mine again\n')
        self.commit('a.txt')
        self.refused_as_it_was('b.txt', 'b.txt', 'theirs\n')

    def test_a_rebase_of_your_own_is_never_put_back(self):
        write(self.folder, 'z.txt', 'mine\n')
        commit(self.folder, 'Mine')
        self.someone_pushes('355-cover', 'y.txt', 'colleague\n')
        with mock.patch.object(wb_git_merge, 'forget_journal', side_effect=SystemExit), self.assertRaises(SystemExit):
            self.acts.pull(self.shown())
        self.assertIsNone(self.look()['operation'])
        write(self.folder, 'a.txt', 'my a\n')
        commit(self.folder, 'My a')
        self.someone_pushes('develop', 'a.txt', 'their a\n')
        self.git(self.folder, 'fetch', '-q')
        with self.assertRaises(subprocess.CalledProcessError):
            self.git(self.folder, 'rebase', 'origin/develop')
        write(self.folder, 'a.txt', 'resolved by hand\n')
        self.git(self.folder, 'add', 'a.txt')
        state = self.look()
        self.assertEqual((state['operation']['kind'], state['operation']['ours']), ('rebase', False))
        self.assertEqual(self.refused(self.acts.put_back, self.shown(state)), 'Nothing to put back')
        self.assertEqual(read(self.folder, 'a.txt'), b'resolved by hand\n')


class FolderTrapsTest(GitCase):
    def test_removing_keeps_edits_git_was_told_not_to_look_at(self):
        for flag, path in (('--skip-worktree', 'b.txt'), ('--assume-unchanged', 'a.txt')):
            self.git(self.folder, 'update-index', flag, path)
            write(self.folder, path, f'my local {path}\n')
        self.git(self.folder, 'update-index', '--skip-worktree', 'lib/c.txt')
        os.remove(os.path.join(self.folder, 'lib/c.txt'))  # as a sparse checkout has it
        self.assertEqual(sorted(self.folders.about_removing(self.ids)['kept']), ['a.txt', 'b.txt'])
        state = self.folders.remove(self.shown())['facts']
        state = self.folders.open(self.shown(state))['facts']
        state = self.look()
        self.assertEqual(sorted(state['kept'][0]['files']), ['a.txt', 'b.txt'])
        self.acts.restore(self.shown(state, id=state['kept'][0]['id']))
        self.assertEqual((read(self.folder, 'a.txt'), read(self.folder, 'b.txt')), (b'my local a.txt\n', b'my local b.txt\n'))

    def test_opening_never_leaves_commits_without_a_branch(self):
        self.folders.lend(self.shown())
        self.git(self.clone, 'switch', '-q', 'develop')
        write(self.folder, 'a.txt', 'made without a branch\n')
        made = commit(self.folder, 'Loose')
        self.assertIn('is on 1 commit that no branch has', self.refused(self.folders.open, self.shown()))
        self.assertEqual(self.git(self.folder, 'rev-parse', 'HEAD'), made)

    def test_restoring_never_goes_over_a_file_git_ignores_now(self):
        write(self.folder, 'local.env', 'old\n')
        keep(self.folder, '101-355', 'a pull', take(self.folder))
        write(self.folder, '.gitignore', f'{IGNORES}local.env\n')
        commit(self.folder, 'Ignore it')
        write(self.folder, 'local.env', 'newer, and ignored\n')
        state = self.look()
        self.assertEqual(self.refused(self.acts.restore, self.shown(state, id=state['kept'][0]['id'])), 'local.env has changed since. Move yours away first.')
        self.assertEqual(read(self.folder, 'local.env'), b'newer, and ignored\n')

    def test_restoring_never_goes_over_edits_git_was_told_not_to_look_at(self):
        write(self.folder, 'b.txt', 'old\n')
        keep(self.folder, '101-355', 'a pull', take(self.folder))
        write(self.folder, 'b.txt', LINES)
        self.git(self.folder, 'update-index', '--refresh')
        self.git(self.folder, 'update-index', '--skip-worktree', 'b.txt')
        write(self.folder, 'b.txt', 'my local settings\n')
        state = self.look()
        self.assertIn('b.txt has changed since', self.refused(self.acts.restore, self.shown(state, id=state['kept'][0]['id'])))
        self.assertEqual(read(self.folder, 'b.txt'), b'my local settings\n')


class PublicTrapsTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'a.txt', 'mine\n')
        self.mine = commit(self.folder, 'Mine')

    def push(self):
        return self.acts.push(self.shown(commit=self.mine))

    def test_a_push_sends_the_branch_and_no_tags(self):
        self.git(self.folder, 'tag', '-a', 'private-note', '-m', 'x')
        self.git(self.clone, 'config', 'push.followTags', 'true')
        self.push()
        self.assertEqual(self.git(self.origin, 'for-each-ref', '--format=%(refname)').split(), ['refs/heads/355-cover', 'refs/heads/develop'])

    def test_a_push_never_takes_submodules_along(self):
        self.git(self.clone, 'config', 'push.recurseSubmodules', 'on-demand')
        with mock.patch.object(wb_git_remote, 'act_with_hooks', side_effect=wb_git_remote.act_with_hooks) as ran:
            self.push()
        self.assertIn('--recurse-submodules=no', ran.call_args[0])

    def test_a_fetch_leaves_your_own_tags(self):
        self.git(self.folder, 'tag', 'mine-only')
        self.git(self.clone, 'config', 'fetch.pruneTags', 'true')
        self.acts.fetch(self.ids)
        self.assertEqual(self.git(self.clone, 'tag'), 'mine-only')

    def test_a_branch_that_only_moved_on_with_the_base_can_be_pushed(self):
        self.git(self.folder, 'reset', '-q', '--soft', 'origin/develop')
        self.git(self.folder, 'restore', '--staged', '--worktree', 'a.txt')
        self.git(self.folder, 'push', '-q', 'origin', '355-cover')
        self.someone_pushes('develop', 'n.txt', 'n\n')
        facts = self.merge()['facts']
        self.assertEqual((facts['toPush'], facts['allPushed'], facts['off']['push']), (0, False, None))
        facts = self.acts.push(self.shown(commit=facts['head']))['facts']
        self.assertEqual((facts['allPushed'], facts['off']['push'], facts['pushed']), (True, 'All pushed', facts['head']))

    def test_a_slow_hook_gets_its_time_and_a_failing_one_its_words(self):
        self.hook('pre-push', 'echo "test failed: Connection refused"; exit 1')
        self.assertEqual(self.refused(self.push), 'The push was stopped by a hook')
        self.assertEqual((self.details['hook'], self.details['output'].split('\n')[0]), ('pre-push', 'test failed: Connection refused'))
        self.hook('pre-push', 'sleep 3')
        with mock.patch.object(wb_git_remote, 'NETWORK_SECONDS', 1):
            self.assertEqual(self.push()['pushed'], 1)

    def test_a_hook_that_never_ends_is_named(self):
        self.hook('pre-push', 'echo started; sleep 20')
        with mock.patch.object(wb_git_run, 'ACT_SECONDS', 2):
            self.assertEqual(self.refused(self.push), 'The push was stopped by a hook')
        self.assertIn('took too long', self.details['output'])

    def test_only_the_commits_that_were_shown_are_merged(self):
        seen = self.someone_pushes('develop', 'n.txt', 'n\n')
        self.acts.fetch(self.ids)
        state = self.look()
        self.someone_pushes('develop', 'unseen.txt', 'n\n')
        done = self.acts.merge(self.shown(state))
        self.assertEqual((done['merged'], self.git(self.folder, 'rev-parse', 'HEAD^2'), done['facts']['behind']), (1, seen, 1))
        self.assertFalse(os.path.exists(os.path.join(self.folder, 'unseen.txt')))
        self.assertIn('Look again', self.refused(self.acts.merge, self.shown(base=self.mine)))

    def test_signed_commits_with_signatures_shown_in_the_log(self):
        key = os.path.join(self.root, 'key')
        subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', key], check=True)
        for name, value in (('gpg.format', 'ssh'), ('user.signingkey', f'{key}.pub'), ('log.showSignature', 'true')):
            self.git(self.clone, 'config', name, value)
        self.git(self.folder, 'commit', '-q', '--allow-empty', '-S', '-m', 'Signed')
        state = self.look()
        self.assertEqual((state['last']['id'], state['last']['subject']), (state['head'], 'Signed'))
        self.assertEqual(self.pages.history(self.ids)['rows'][0]['id'], state['head'])
        self.acts.push(self.shown(state, commit=state['head']))

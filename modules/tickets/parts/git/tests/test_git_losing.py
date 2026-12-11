"""Getting work back (docs/ticket-revamp/specs/git.md): the rows of phase 5, on real repositories."""

import os
import shutil
from unittest import mock

import wb_git_merge
import wb_git_staged
from git_folders import LINES, GitCase, read
from tests.helpers import commit, make_repo, write
from wb_git_run import GitFailed


class CommitTest(GitCase):
    def test_a_commit_has_the_text_as_shown_and_the_later_text_stays(self):
        write(self.folder, 'a.txt', 'as shown\n')
        write(self.folder, 'b.txt', 'mine too\n')
        state = self.look()
        write(self.folder, 'a.txt', 'typed later\n')
        self.commit('a.txt', state=state)
        self.assertEqual(self.git(self.folder, 'show', 'HEAD:a.txt'), 'as shown')
        self.assertEqual(self.git(self.folder, 'show', '--name-only', '--format=', 'HEAD'), 'a.txt')
        self.assertEqual(read(self.folder, 'a.txt'), b'typed later\n')
        self.assertEqual(self.paths(), ['a.txt', 'b.txt'])

    def test_what_is_staged_in_other_files_stays_staged(self):
        write(self.folder, 'a.txt', 'one\n')
        write(self.folder, 'b.txt', 'staged\n')
        self.git(self.folder, 'add', 'b.txt')
        self.commit('a.txt')
        self.assertEqual(self.git(self.folder, 'diff', '--cached', '--name-only'), 'b.txt')

    def test_a_commit_made_meanwhile_stops_it(self):
        write(self.folder, 'a.txt', 'one\n')
        state = self.look()
        theirs = commit(self.folder, 'Made in VS Code')
        self.assertEqual(self.refused(self.commit, 'a.txt', state=state), "There's a new commit since you looked.")
        self.assertEqual(self.git(self.folder, 'rev-parse', 'HEAD'), theirs)

    def test_a_commit_made_while_git_commits_stops_it_and_the_branch_is_put_back(self):
        """The hook commits on the branch itself, so ours would come on top of something that wasn't shown."""
        write(self.folder, 'a.txt', 'one\n')
        write(self.folder, 'b.txt', 'two\n')
        self.hook('prepare-commit-msg', '[ -n "$INNER" ] && exit 0\nunset GIT_INDEX_FILE\nINNER=1 git commit -q -m "Sneaked in" b.txt')
        self.refused(self.commit, 'a.txt')
        self.assertEqual(self.git(self.folder, 'log', '-1', '--format=%s'), 'Sneaked in')
        self.assertEqual(read(self.folder, 'a.txt'), b'one\n')

    def test_a_hook_that_fails_leaves_all_as_it_was_and_its_words_are_told(self):
        write(self.folder, 'a.txt', 'one\n')
        write(self.folder, 'b.txt', 'staged\n')
        self.git(self.folder, 'add', 'b.txt')
        self.hook('pre-commit', 'echo "a.txt: too short"\nexit 1')
        before = self.everything(self.folder)
        self.assertEqual(self.refused(self.commit, 'a.txt'), 'The commit was stopped by a hook')
        self.assertEqual((self.details['hook'], self.details['output']), ('pre-commit', 'a.txt: too short'))
        self.assertEqual(self.everything(self.folder), before)

    def test_a_hook_may_use_patterns_and_change_what_is_committed(self):
        write(self.folder, 'a.txt', 'one\n')
        self.hook('pre-commit', "echo formatted > a.txt\ngit add '*.txt'")
        self.commit('a.txt')
        self.assertEqual((self.git(self.folder, 'show', 'HEAD:a.txt'), self.paths()), ('formatted', []))


class MergeTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'mine\n'))
        commit(self.folder, 'Mine')
        write(self.folder, 'b.txt', 'uncommitted\n')
        write(self.folder, 'staged.txt', 'staged\n')
        self.git(self.folder, 'add', 'staged.txt')
        write(self.folder, 'staged.txt', 'staged, then edited\n')
        write(self.folder, 'new.txt', 'new\n')
        self.before = self.everything(self.folder)

    def files_now(self, *but):
        now = self.everything(self.folder)
        return {path: entry for path, entry in now[3].items() if path not in but}, now[2]

    def test_uncommitted_files_are_the_same_after_a_clean_merge(self):
        self.someone_pushes('develop', 'lib/c.txt', 'theirs\n')
        done = self.merge()
        self.assertEqual((done['astray'], read(self.folder, 'lib/c.txt')), ([], b'theirs\n'))
        self.assertEqual(self.files_now('lib/c.txt'), ({path: entry for path, entry in self.before[3].items() if path != 'lib/c.txt'}, self.before[2]))
        self.assertEqual(self.git(self.folder, 'log', '-1', '--format=%s'), "Merge remote-tracking branch 'origin/develop' into 355-cover")
        self.assertEqual((done['facts']['behind'], done['facts']['toPush'], done['facts']['kept']), (0, 2, []))

    def test_also_when_the_server_stops_between_the_steps(self):
        self.someone_pushes('develop', 'lib/c.txt', 'theirs\n')
        self.acts.fetch(self.ids)
        state = self.look()

        def stops(*_, **__):
            raise SystemExit

        for step, where in ((wb_git_merge, 'act_with_hooks'), (wb_git_staged, 'unstage')):
            with self.subTest(step=where), mock.patch.object(step, where, stops), mock.patch.object(wb_git_merge, 'read', side_effect=wb_git_merge.read):
                with self.assertRaises(SystemExit):
                    self.acts.merge(self.shown(state))
            self.assertEqual(self.files_now()[0], self.before[3])
        with mock.patch('wb_git_acts.settle', stops), self.assertRaises(SystemExit):
            self.merge()
        self.assertEqual(self.files_now('lib/c.txt')[0], {path: entry for path, entry in self.before[3].items() if path != 'lib/c.txt'})

    def test_refused_when_the_base_also_changed_an_uncommitted_file(self):
        self.someone_pushes('develop', 'b.txt', 'theirs\n')
        self.assertEqual(self.refused(self.merge), 'develop also changed b.txt. Commit or stash it first.')
        self.someone_pushes('develop', 'b.txt', LINES)
        self.someone_pushes('develop', 'New.txt', 'theirs\n')
        self.assertEqual(self.refused(self.merge), 'develop also changed new.txt. Commit or stash it first.')
        self.assertEqual(self.everything(self.folder), self.before)

    def test_refused_when_a_new_file_would_go_over_an_ignored_one(self):
        theirs = self.someone_pushes('develop', '.gitignore', '')
        self.someone_pushes('develop', 'build/out.txt', 'theirs\n')
        write(self.folder, 'build/out.txt', 'ignored here\n')
        self.assertTrue(theirs)
        self.assertIn('you have one there that git ignores', self.refused(self.merge))
        self.assertEqual(read(self.folder, 'build/out.txt'), b'ignored here\n')

    def test_refused_with_conflicts_and_nothing_changes(self):
        self.someone_pushes('develop', 'a.txt', LINES.replace('line 3\n', 'theirs\n'))
        self.assertEqual(self.refused(self.merge), '1 file will conflict')
        self.assertEqual(self.everything(self.folder), self.before)

    def test_a_hook_that_stops_the_merge_leaves_all_as_it_was(self):
        self.someone_pushes('develop', 'lib/c.txt', 'theirs\n')
        self.hook('commit-msg', 'echo no\nexit 1')
        self.assertEqual(self.refused(self.merge), 'The merge was stopped by a hook')
        self.assertEqual(self.everything(self.folder), self.before)


class PullTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'pushed\n'))
        commit(self.folder, 'Pushed')
        self.git(self.folder, 'push', '-q', '-u', 'origin', '355-cover')
        self.theirs = self.someone_pushes('355-cover', 'lib/c.txt', 'theirs\n')

    def test_your_commits_and_uncommitted_files_are_there(self):
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'mine\n'))
        commit(self.folder, 'Mine')
        write(self.folder, 'b.txt', 'uncommitted\n')
        write(self.folder, 'new.txt', 'new\n')
        self.acts.fetch(self.ids)
        self.assertEqual(self.look()['off']['push'], 'Pull first')
        done = self.acts.pull(self.shown())
        self.assertEqual((done['pulled'], done['onTop'], done['astray']), (1, True, []))
        self.assertEqual(self.git(self.folder, 'log', '--format=%s', '-3').split('\n'), ['Mine', 'From a colleague', 'Pushed'])
        self.assertEqual((read(self.folder, 'b.txt'), read(self.folder, 'new.txt'), read(self.folder, 'lib/c.txt')), (b'uncommitted\n', b'new\n', b'theirs\n'))
        self.assertEqual((self.paths(), self.git(self.folder, 'stash', 'list')), (['b.txt', 'new.txt'], ''))

    def test_without_commits_of_your_own_the_branch_just_moves_on(self):
        write(self.folder, 'b.txt', 'uncommitted\n')
        done = self.acts.pull(self.shown())
        self.assertEqual((done['pulled'], done['onTop'], self.git(self.folder, 'rev-parse', 'HEAD')), (1, False, self.theirs))
        self.assertEqual(read(self.folder, 'b.txt'), b'uncommitted\n')

    def test_a_conflict_leaves_exactly_what_was(self):
        write(self.folder, 'lib/c.txt', 'mine\n')
        commit(self.folder, 'Mine')
        write(self.folder, 'a.txt', 'uncommitted\n')
        write(self.folder, 'b.txt', 'staged\n')
        self.git(self.folder, 'add', 'b.txt')
        write(self.folder, 'new.txt', 'new\n')
        before = self.everything(self.folder)
        self.assertEqual(self.refused(self.acts.pull, self.shown()), 'Your commits conflict with the ones on GitLab, so nothing changed.')
        self.assertEqual(self.everything(self.folder), before)
        self.assertEqual((self.git(self.folder, 'stash', 'list'), self.look()['operation']), ('', None))

    def test_the_bases_commits_that_were_merged_in_are_not_written_anew(self):
        self.someone_pushes('develop', 'b.txt', 'base\n')
        self.merge()
        base = self.git(self.clone, 'rev-parse', 'origin/develop')
        done = self.acts.pull(self.shown())
        self.assertEqual(done['pulled'], 1)
        self.git(self.folder, 'merge-base', '--is-ancestor', base, 'HEAD')
        self.git(self.folder, 'merge-base', '--is-ancestor', self.theirs, 'HEAD')

    def test_a_pull_that_was_cut_off_shows_and_can_be_put_back(self):
        write(self.folder, 'lib/c.txt', 'mine\n')
        mine = commit(self.folder, 'Mine')
        write(self.folder, 'a.txt', 'uncommitted\n')
        with mock.patch.object(wb_git_merge, 'put_back', side_effect=SystemExit), self.assertRaises(SystemExit):
            self.acts.pull(self.shown())
        state = self.look()
        self.assertEqual((state['folder'], state['operation'], state['off']['putBack']), (self.folder, {'kind': 'rebase', 'ours': True, 'unresolved': 1}, None))
        self.acts.put_back(self.shown(state))
        self.assertEqual((self.git(self.folder, 'rev-parse', '355-cover'), self.git(self.folder, 'branch', '--show-current')), (mine, '355-cover'))
        self.assertEqual(read(self.folder, 'a.txt'), b'uncommitted\n')


class LendTest(GitCase):
    def test_lend_and_hand_back(self):
        write(self.folder, 'a.txt', 'mine\n')
        mine = commit(self.folder, 'Mine')
        self.git(self.clone, 'switch', '-q', '-c', 'my-own')
        facts = self.acts_lend()
        self.assertEqual((facts['place'], facts['lent'], facts['back'], facts['folder']), ('clone', True, 'my-own', self.clone))
        self.assertEqual((self.git(self.clone, 'branch', '--show-current'), self.git(self.clone, 'rev-parse', 'HEAD')), ('355-cover', mine))
        facts = self.folders.hand_back(self.shown())['facts']
        self.assertEqual((facts['place'], facts['folder'], self.git(self.clone, 'branch', '--show-current')), ('worktree', self.folder, 'my-own'))

    def acts_lend(self):
        return self.folders.lend(self.shown())['facts']

    def test_the_second_switch_fails_and_both_are_where_they_were(self):
        """The branch has a file where the clone has an ignored one of its own: git won't write over it."""
        write(self.folder, 'config/dev2.env', 'from the branch\n')
        self.git(self.folder, 'add', '-f', 'config/dev2.env')
        commit(self.folder, 'Mine')
        write(self.clone, 'config/dev2.env', "the clone's\n")
        before = self.everything(self.folder), self.everything(self.clone)
        self.refused(self.folders.lend, self.shown())
        self.assertEqual((self.everything(self.folder), self.everything(self.clone)), before)
        self.assertEqual(self.app.saved.get('lent.json'), {})

    def test_handing_back_fails_and_both_are_where_they_were(self):
        write(self.folder, 'config/dev2.env', 'from the branch\n')
        self.git(self.folder, 'add', '-f', 'config/dev2.env')
        commit(self.folder, 'Mine')
        self.acts_lend()
        self.git(self.folder, 'switch', '-q', '--detach', 'develop')
        write(self.folder, 'config/dev2.env', 'in the way\n')
        before = self.everything(self.folder), self.everything(self.clone)
        self.refused(self.folders.hand_back, self.shown())
        self.assertEqual((self.everything(self.folder), self.everything(self.clone)), before)
        self.assertTrue(self.look()['lent'])

    def test_new_files_refuse_it_in_either_folder(self):
        write(self.folder, 'new.txt', 'new\n')
        self.assertEqual(self.refused(self.folders.lend, self.shown()), 'Commit or stash your 1 file first')
        os.remove(os.path.join(self.folder, 'new.txt'))
        write(self.clone, 'x.txt', 'x\n')
        write(self.clone, 'y.txt', 'y\n')
        self.assertEqual(self.refused(self.folders.lend, self.shown()), 'Your clone has 2 uncommitted files. Commit or stash them first.')

    def test_commits_only_the_clone_has_refuse_it(self):
        self.git(self.clone, 'switch', '-q', '--detach')
        write(self.clone, 'a.txt', 'loose\n')
        commit(self.clone, 'Loose')
        self.assertIn('is on 1 commit that no branch has', self.refused(self.folders.lend, self.shown()))

    def test_claude_may_work_in_neither(self):
        chat = self.chat(os.path.join(self.clone, 'lib'), 'working')
        self.assertEqual(self.refused(self.folders.lend, self.shown()), 'Claude is working in your clone. Stop it or let it finish first.')
        chat.meta['cwd'] = self.folder
        self.assertEqual(self.refused(self.folders.lend, self.shown()), 'Claude is working here. Stop it or let it finish first.')

    def test_the_worktree_is_made_again_when_it_is_gone(self):
        self.acts_lend()
        shutil.rmtree(self.folder)
        facts = self.folders.hand_back(self.shown())['facts']
        self.assertEqual((facts['place'], facts['folder'], read(self.folder, 'config/dev.env')), ('worktree', self.folder, b'KEY=clone\n'))


class RemoveTest(GitCase):
    def remove(self):
        return self.folders.remove(self.shown())

    def test_refused_with_a_new_file(self):
        write(self.folder, 'new.txt', 'new\n')
        self.assertEqual(self.refused(self.remove), 'Commit or stash your 1 file first')
        self.assertEqual(read(self.folder, 'new.txt'), b'new\n')

    def test_an_edited_ignored_file_comes_back_and_the_branch_opens_again(self):
        write(self.folder, 'a.txt', 'mine\n')
        mine = commit(self.folder, 'Mine')
        write(self.folder, 'config/dev.env', 'KEY=edited\n')
        self.assertEqual(self.folders.about_removing(self.ids)['kept'], ['config/dev.env'])
        done = self.remove()
        self.assertEqual((done['kept'], done['facts']['place'], os.path.exists(self.folder)), (['config/dev.env'], None, False))
        facts = self.folders.open(self.shown(done['facts']))['facts']
        self.assertEqual((facts['folder'], facts['head'], read(self.folder, 'config/dev.env')), (self.folder, mine, b'KEY=clone\n'))
        facts = self.look()
        self.assertEqual([copy['files'] for copy in facts['kept']], [['config/dev.env']])
        self.acts.restore(self.shown(facts, id=facts['kept'][0]['id']))
        self.assertEqual((read(self.folder, 'config/dev.env'), self.look()['kept'], self.paths()), (b'KEY=edited\n', [], []))

    def test_refused_while_something_runs_there(self):
        self.app.slots.fill('folder.busy', lambda folder: [{'what': 'The app', 'kind': 'app', 'refuses': ['remove', 'lend']}] if folder == self.folder else [], 'run')
        self.assertEqual(self.refused(self.remove), 'The app is running here. Stop it first.')
        self.assertIsNone(self.look()['off']['merge'] if self.look()['behind'] else None)

    def test_refused_with_commits_no_branch_has(self):
        self.folders.lend(self.shown())
        write(self.folder, 'a.txt', 'loose\n')
        commit(self.folder, 'Loose')
        self.assertIn('is on 1 commit that no branch has', self.refused(self.remove))

    def test_a_repository_in_an_ignored_folder_with_work_of_its_own_refuses_it(self):
        inside = make_repo(os.path.join(self.folder, 'build', 'package'))
        write(inside, 'x.txt', 'only here\n')
        commit(inside, 'Only here')
        self.assertIn('build/package is a git repository of its own', self.refused(self.remove))
        self.assertTrue(os.path.exists(os.path.join(inside, 'x.txt')))

    def test_a_clean_copy_of_something_elsewhere_goes_along(self):
        os.makedirs(os.path.join(self.folder, 'build'))
        self.git(self.root, 'clone', '-q', self.origin, os.path.join(self.folder, 'build', 'package'))
        self.remove()
        self.assertFalse(os.path.exists(self.folder))

    def test_a_folder_deleted_by_hand_opens_again(self):
        shutil.rmtree(self.folder)
        state = self.look()
        self.assertEqual((state['place'], state['gone']), (None, self.folder))
        self.assertEqual(self.folders.open(self.shown(state))['facts']['folder'], self.folder)


class KeptTest(GitCase):
    """A merge whose files didn't come back as they were leaves its copy on the list."""

    def copy(self):
        write(self.folder, 'a.txt', 'mine\n')
        write(self.folder, 'new file.txt', 'new\n')
        os.remove(os.path.join(self.folder, 'b.txt'))
        self.someone_pushes('develop', 'lib/c.txt', 'theirs\n')
        with mock.patch('wb_git_acts.settle'):
            self.merge()
        return self.look()

    def test_restoring_writes_only_where_the_file_is_as_committed(self):
        state = self.copy()
        self.assertEqual(state['kept'], [])  # everything is still there
        write(self.folder, 'a.txt', 'something else\n')
        os.remove(os.path.join(self.folder, 'new file.txt'))
        write(self.folder, 'b.txt', LINES)
        state = self.look()
        self.assertEqual(sorted(state['kept'][0]['files']), ['a.txt', 'b.txt', 'new file.txt'])
        self.assertEqual(self.refused(self.acts.restore, self.shown(state, id=state['kept'][0]['id'])), 'a.txt has changed since. Commit or stash it first.')
        write(self.folder, 'a.txt', LINES)
        self.acts.restore(self.shown(id=state['kept'][0]['id']))
        self.assertEqual((read(self.folder, 'a.txt'), read(self.folder, 'new file.txt'), os.path.exists(os.path.join(self.folder, 'b.txt'))), (b'mine\n', b'new\n', False))

    def test_old_copies_go_after_30_days_and_are_never_pushed(self):
        self.copy()
        from wb_git_kept import DAY_MS, clear_old, listed
        self.acts.push(self.shown(commit=self.look()['head']))
        self.assertNotIn('workbench', self.git(self.origin, 'for-each-ref'))
        at = listed(self.folder, '101-355')[0]['at']
        clear_old(self.folder, at + 29 * DAY_MS)
        self.assertEqual(len(listed(self.folder, '101-355')), 1)
        clear_old(self.folder, at + 31 * DAY_MS)
        self.assertEqual(listed(self.folder, '101-355'), [])

    def test_nothing_is_merged_when_the_copy_fails(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.someone_pushes('develop', 'lib/c.txt', 'theirs\n')
        before = self.everything(self.folder)
        with mock.patch('wb_git_kept.write', side_effect=GitFailed('disk full', 'commit-tree')):
            self.assertEqual(self.refused(self.merge), 'disk full')
        self.assertEqual(self.everything(self.folder), before)

"""wb_compare on small real repos (a clone with a fake GitLab as origin): what each level compares, what counts as reviewed, and
a merged ticket's diff."""

import os
import tempfile
import unittest
from unittest import mock

from tests.helpers import GIT_ENV, commit, make_repo, run_git, write

import wb_compare
import wb_review_git


def lines(diff, kind):
    return [line['text'] for hunk in diff['hunks'] for line in hunk['lines'] if line['type'] == kind]


class RepoTest(unittest.TestCase):
    """main has a.txt (lines 1 to 9) and b.txt; the branch 7-login starts there."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        environment = mock.patch.dict(os.environ, GIT_ENV)
        environment.start()
        self.addCleanup(environment.stop)
        self.origin = os.path.join(folder.name, 'origin.git')
        os.makedirs(self.origin)
        run_git(self.origin, 'init', '-q', '--bare')
        self.repo = make_repo(os.path.join(folder.name, 'clone'))
        run_git(self.repo, 'remote', 'add', 'origin', self.origin)
        self.lines = [str(n) for n in range(1, 10)]
        self.put('a.txt')
        write(self.repo, 'b.txt', 'b\n')
        commit(self.repo, 'start')
        run_git(self.repo, 'push', '-q', 'origin', 'main')
        run_git(self.repo, 'switch', '-q', '-c', '7-login')
        self.review = {'approved': {}}
        self.workspace = {'key': '1-7', 'repo': self.repo, 'folder': self.repo, 'branch': '7-login', 'target': 'main', 'targetFrom': 'default',
                          'localBranch': True, 'remoteBranch': False, 'mr': None, 'merged': None}

    def put(self, path, **changed):
        """Writes lines 1 to 9 with some changed: put('a.txt', l2='two'). Changes add up."""
        for name, text in changed.items():
            self.lines[int(name[1:]) - 1] = text
        write(self.repo, path, '\n'.join(self.lines) + '\n')

    def push(self):
        run_git(self.repo, 'push', '-q', '-f', 'origin', '7-login')
        self.workspace['remoteBranch'] = True

    def on_main(self, change, message='on main'):
        """Someone else's commit on GitLab's main."""
        run_git(self.repo, 'switch', '-q', 'main')
        change()
        commit(self.repo, message)
        run_git(self.repo, 'push', '-q', 'origin', 'main')
        run_git(self.repo, 'switch', '-q', '7-login')

    def edit_on_main(self, path, old, new):
        def change():
            with open(os.path.join(self.repo, path), encoding='utf-8') as file:
                text = file.read()
            write(self.repo, path, text.replace(old, new))
        self.on_main(change)

    def merge_main(self):
        run_git(self.repo, 'merge', '-q', '--no-edit', 'main')

    def compare(self, level='all', **options):
        return wb_compare.compare(wb_review_git, self.workspace, self.review, level, **options)

    def files(self, level='all'):
        return {file['path']: file for file in self.compare(level)['files']}

    def mark(self, path):
        """Marks a file reviewed as the page and service do."""
        file = self.files()[path]
        wb_review_git.pin_review(self.repo, '1-7', path, file['nowVersion'])
        self.review['approved'][path] = {'version': file['nowVersion'], 'at': 0, 'base': wb_review_git.left_at(self.repo, self.workspace['target'], '7-login')}

    def reviewed(self, path):
        return wb_compare.is_reviewed(self.review['approved'], self.files()[path])


class AllTest(RepoTest):
    def test_each_line_is_marked_with_where_it_is(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.push()
        self.put('a.txt', l3='three')
        commit(self.repo)
        self.put('a.txt', l4='four')
        found = self.compare()
        [file] = found['files']
        self.assertEqual(file['layers'], {'uncommitted': [4], 'local': [3]})
        self.assertTrue(file['uncommitted'] and file['unpushed'])
        self.assertEqual(found['counts'], {'all': 1, 'reviewed': 0, 'since': 1, 'uncommitted': 1})
        self.assertEqual((found['target'], found['targetFrom'], found['checkedOut']), ('main', 'default', True))

    def test_merging_the_target_in_once_and_twice_shows_only_the_branchs_own(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        for word in ('once', 'twice'):
            self.on_main(lambda: write(self.repo, f'{word}.txt', 'x\n'))
            self.merge_main()
            [file] = self.compare()['files']
            self.assertEqual((file['path'], lines(file, 'add'), lines(file, 'del')), ('a.txt', ['two'], ['2']))

    def test_the_target_moving_on_changes_nothing(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.edit_on_main('b.txt', 'b', 'B')
        self.assertEqual(list(self.files()), ['a.txt'])

    def test_rebased(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.edit_on_main('b.txt', 'b', 'B')
        run_git(self.repo, 'rebase', '-q', 'main')
        self.assertEqual(list(self.files()), ['a.txt'])

    def test_another_target_compares_with_that(self):
        write(self.repo, 'c.txt', 'c\n')
        commit(self.repo)
        run_git(self.repo, 'branch', '-q', 'epic')
        self.put('a.txt', l2='two')
        self.assertEqual(sorted(self.files()), ['a.txt', 'c.txt'])
        self.workspace['target'] = 'epic'
        self.assertEqual(sorted(self.files()), ['a.txt'])

    def test_every_kind_of_file(self):
        for path, text in (('gone.txt', 'bye\n'), ('old.txt', 'same\nlines\n'), ('run.sh', 'echo\n')):
            self.on_main(lambda: write(self.repo, path, text))
        self.merge_main()
        with open(os.path.join(self.repo, 'logo.png'), 'wb') as file:
            file.write(b'\x89PNG\0\1\2')
        os.remove(os.path.join(self.repo, 'gone.txt'))
        run_git(self.repo, 'mv', 'old.txt', 'new.txt')
        os.chmod(os.path.join(self.repo, 'run.sh'), 0o755)
        write(self.repo, 'empty.txt', '')
        files = self.files()
        self.assertEqual({path: file['status'] for path, file in files.items()},
                         {'logo.png': 'A', 'gone.txt': 'D', 'new.txt': 'R', 'run.sh': 'M', 'empty.txt': 'A'})
        self.assertTrue(files['logo.png']['binary'])
        self.assertIsNone(files['gone.txt']['nowVersion'])
        self.assertTrue(all(file['uncommitted'] and file['unpushed'] for file in files.values()))
        self.assertEqual(self.compare('uncommitted')['counts']['uncommitted'], 5)
        for path in files:
            self.mark(path)
        self.assertEqual(self.compare()['counts'], {'all': 5, 'reviewed': 5, 'since': 0, 'uncommitted': 5})

    def test_not_checked_out_it_ends_at_the_last_commit(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.push()
        run_git(self.repo, 'switch', '-q', 'main')
        self.workspace['folder'] = None
        self.assertEqual(lines(self.files()['a.txt'], 'add'), ['two'])
        self.assertEqual(self.compare('uncommitted')['note'], wb_compare.NOT_CHECKED_OUT)
        run_git(self.repo, 'branch', '-q', '-D', '7-login')
        self.workspace['localBranch'] = False
        self.assertEqual(lines(self.files()['a.txt'], 'add'), ['two'])
        self.workspace['remoteBranch'] = False
        self.assertEqual(self.compare()['note'], 'No branch yet.')

    def test_in_a_worktree(self):
        run_git(self.repo, 'switch', '-q', 'main')
        folder = f'{self.repo}-worktree'
        run_git(self.repo, 'worktree', 'add', '-q', folder, '7-login')
        self.workspace['folder'] = folder
        write(folder, 'new.txt', 'x\n')
        self.assertEqual(list(self.files()), ['new.txt'])

    def test_a_base_that_isnt_here_is_fetched_once(self):
        run_git(self.repo, 'push', '-q', 'origin', 'main:epic')
        run_git(self.repo, 'update-ref', '-d', 'refs/remotes/origin/epic')
        self.workspace['target'] = 'epic'
        self.assertIn("epic isn't on this Mac", self.compare(fingerprint_only=True)['fingerprint'])
        self.assertNotIn('note', self.compare())
        self.workspace['target'] = 'nowhere'
        with mock.patch.object(wb_review_git.wb_git, 'fetch_quietly') as fetch:
            notes = {self.compare()['note'], self.compare()['note']}
        self.assertEqual((len(notes), fetch.call_count), (1, 1))

    def test_the_fingerprint_changes_with_the_files_and_the_marks(self):
        def fingerprint():
            return self.compare(fingerprint_only=True)['fingerprint']
        before = fingerprint()
        self.assertEqual(before, fingerprint())
        self.assertEqual(before, self.compare()['fingerprint'])
        write(self.repo, 'c.txt', 'new\n')
        changed = fingerprint()
        self.assertNotEqual(before, changed)
        self.mark('c.txt')
        self.assertNotEqual(changed, fingerprint())


class ReviewedTest(RepoTest):
    def setUp(self):
        super().setUp()
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.mark('a.txt')

    def test_a_change_after_shows_only_itself(self):
        self.assertTrue(self.reviewed('a.txt'))
        self.put('a.txt', l5='five')
        file = self.files()['a.txt']
        self.assertFalse(self.reviewed('a.txt'))
        self.assertEqual((lines(file['sinceReview'], 'add'), lines(file, 'add')), (['five'], ['two', 'five']))

    def test_the_target_merged_in_without_touching_it(self):
        self.edit_on_main('b.txt', 'b', 'B')
        self.merge_main()
        self.assertTrue(self.reviewed('a.txt'))

    def test_the_target_merged_in_touching_it(self):
        self.edit_on_main('a.txt', '9', 'nine')
        self.merge_main()
        self.assertTrue(self.reviewed('a.txt'))
        with open(os.path.join(self.repo, 'a.txt'), encoding='utf-8') as file:
            text = file.read()
        write(self.repo, 'a.txt', text.replace('5', 'five'))
        file = self.files()['a.txt']
        self.assertEqual((lines(file['sinceReview'], 'add'), file['sinceReview']['target']), (['five'], 'applied'))

    def test_both_changed_the_same_line(self):
        self.edit_on_main('a.txt', '2', 'zwei')
        run_git(self.repo, 'merge', '-q', '--no-edit', '-X', 'ours', 'main')
        self.assertTrue(self.reviewed('a.txt'))
        self.put('a.txt', l2='two!')
        self.assertEqual(self.files()['a.txt']['sinceReview']['target'], 'overlap')

    def test_taken_back_after_the_review(self):
        self.put('a.txt', l2='2')
        found = self.compare()
        [file] = found['files']
        self.assertTrue(file['undone'])
        self.assertEqual((lines(file, 'add'), lines(file, 'del')), (['2'], ['two']))
        self.assertEqual(found['counts'], {'all': 0, 'reviewed': 0, 'since': 1, 'uncommitted': 1})
        self.mark('a.txt')
        self.assertEqual(self.compare()['files'], [])

    def test_merged_into_the_target_by_someone_else_is_not_taken_back(self):
        self.edit_on_main('a.txt', '2', 'two')
        self.merge_main()
        self.assertEqual(self.compare()['files'], [])

    def test_deleted_and_restored(self):
        os.remove(os.path.join(self.repo, 'a.txt'))
        file = self.files()['a.txt']
        self.assertEqual((file['status'], lines(file['sinceReview'], 'del')), ('D', [*'1', 'two', *'3456789']))
        self.mark('a.txt')
        self.assertTrue(self.reviewed('a.txt'))
        commit(self.repo)
        self.edit_on_main('a.txt', '9', 'nine')
        run_git(self.repo, 'merge', '-q', '--no-edit', '-s', 'ours', 'main')
        self.assertTrue(self.reviewed('a.txt'))
        self.put('a.txt')
        self.assertEqual(lines(self.files()['a.txt']['sinceReview'], 'add'), self.lines)

    def test_renamed_after_the_review(self):
        run_git(self.repo, 'mv', 'a.txt', 'renamed.txt')
        self.assertEqual(list(self.files()), ['renamed.txt'])
        self.assertTrue(self.reviewed('renamed.txt'))

    def test_a_version_git_no_longer_has(self):
        self.review['approved'] = {'a.txt': {'version': '921edbf9161dc89b76223f5ba3f0cbcf3816df56', 'at': 0, 'base': None},
                                   'b.txt': {'version': '921edbf9161dc89b76223f5ba3f0cbcf3816df56', 'at': 0, 'base': None}}
        [file] = self.compare()['files']
        self.assertEqual((file['path'], file['sinceReview']), ('a.txt', None))
        wb_review_git.pin_review(self.repo, '1-9', 'x.txt', '921edbf9161dc89b76223f5ba3f0cbcf3816df56')
        self.assertEqual(run_git(self.repo, 'for-each-ref', 'refs/workbench/reviewed/1-9'), '')


class UncommittedTest(RepoTest):
    def test_only_what_isnt_committed_and_how_much_more_there_is(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.put('a.txt', l8='eight')
        write(self.repo, 'new.txt', 'x\n')
        files = self.files('uncommitted')
        self.assertEqual((lines(files['a.txt'], 'add'), files['a.txt']['unseen'], files['new.txt']['unseen']), (['eight'], 2, 0))
        self.assertNotIn('layers', files['a.txt'])

    def test_what_you_reviewed_before_isnt_unseen(self):
        self.put('a.txt', l2='two')
        commit(self.repo)
        self.mark('a.txt')
        self.put('a.txt', l8='eight')
        self.assertEqual(self.files('uncommitted')['a.txt']['unseen'], 0)
        self.mark('a.txt')
        self.assertEqual(self.files('uncommitted')['a.txt']['unseen'], 0)


class MergedTest(RepoTest):
    def setUp(self):
        super().setUp()
        self.base = run_git(self.repo, 'rev-parse', 'main')
        self.put('a.txt', l2='two')
        commit(self.repo, 'one')
        self.put('a.txt', l3='three')
        self.head = commit(self.repo, 'two')
        self.push()
        self.workspace['merged'] = {'iid': 3, 'projectId': 1, 'webUrl': 'x'}

    def ends(self, base=None, head=None):
        run_git(self.origin, 'update-ref', 'refs/merge-requests/3/head', head or self.head)
        patcher = mock.patch.object(wb_review_git.wb_gitlab, 'merge_request_ends', return_value={'base_sha': base or self.base, 'head_sha': head or self.head})
        self.addCleanup(patcher.stop)
        return patcher.start()

    def shown(self):
        found = self.compare()
        return [(file['path'], lines(file, 'add')) for file in found['files']], found['left']

    EXPECTED = [('a.txt', ['two', 'three'])]

    def test_squash_merged(self):
        self.ends()
        self.on_main(lambda: write(self.repo, 'a.txt', '\n'.join(self.lines) + '\n'), 'squashed')
        self.assertEqual(self.shown(), (self.EXPECTED, []))

    def test_fast_forwarded(self):
        self.ends()
        run_git(self.repo, 'push', '-q', 'origin', '7-login:main')
        self.assertEqual(self.shown(), (self.EXPECTED, []))

    def test_rebased_on_gitlab_and_the_branch_gone_there(self):
        self.edit_on_main('b.txt', 'b', 'B')
        base = run_git(self.repo, 'rev-parse', 'main')
        run_git(self.repo, 'switch', '-q', '-c', 'copy')
        run_git(self.repo, 'rebase', '-q', 'main')
        head = run_git(self.repo, 'rev-parse', 'HEAD')
        run_git(self.repo, 'push', '-q', 'origin', 'copy:main')
        run_git(self.repo, 'switch', '-q', '7-login')
        run_git(self.repo, 'branch', '-q', '-D', 'copy')
        self.ends(base, head)
        self.assertEqual(self.shown(), (self.EXPECTED, []))

    def test_its_commits_are_fetched_once_and_kept(self):
        ask = self.ends()
        run_git(self.repo, 'switch', '-q', 'main')
        run_git(self.repo, 'branch', '-q', '-D', '7-login')
        run_git(self.repo, 'update-ref', '-d', 'refs/remotes/origin/7-login')
        run_git(self.repo, 'reflog', 'expire', '--expire=now', '--all')
        run_git(self.repo, 'gc', '-q', '--prune=now')
        self.assertIsNone(wb_review_git.commit_of(self.repo, self.head))
        self.workspace.update(localBranch=False, remoteBranch=False, folder=None)
        self.assertEqual(self.shown(), (self.EXPECTED, []))
        self.assertEqual(self.shown(), (self.EXPECTED, []))
        self.assertEqual(ask.call_count, 1)

    def test_work_left_behind_is_named(self):
        self.ends()
        write(self.repo, 'committed.txt', 'x\n')
        commit(self.repo, 'after the merge')
        write(self.repo, 'loose.txt', 'x\n')
        self.assertEqual(self.shown(), (self.EXPECTED, ['committed.txt', 'loose.txt']))
        before = self.compare(fingerprint_only=True)['fingerprint']
        write(self.repo, 'another.txt', 'x\n')
        self.assertNotEqual(before, self.compare(fingerprint_only=True)['fingerprint'])

    def test_when_gitlabs_commits_cant_be_had(self):
        with mock.patch.object(wb_review_git.wb_gitlab, 'merge_request_ends', return_value={'base_sha': self.base, 'head_sha': '9' * 40}):
            self.assertIn("couldn't be fetched", self.compare()['note'])
        self.workspace['merged']['projectId'] = 2
        self.assertIn('another project', self.compare()['note'])


class StartTest(RepoTest):
    def test_where_each_level_starts(self):
        main = run_git(self.repo, 'rev-parse', 'main')
        self.put('a.txt', l2='two')
        head = commit(self.repo)
        self.assertEqual(wb_compare.start_of(wb_review_git, self.workspace, 'all'), (main, 'where it left main'))
        self.assertEqual(wb_compare.start_of(wb_review_git, self.workspace, 'uncommitted'), (head, 'the last commit'))


if __name__ == '__main__':
    unittest.main()

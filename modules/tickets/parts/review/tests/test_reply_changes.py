"""One reply's changes (specs/review.md, "One reply"): the files when a reply started and when it ended are kept in git, only when they
differ; the level 'reply' shows the files it changed, also when you edited before it, and says what of the branch's change it doesn't show."""

from unittest import mock

from test_wb_compare import RepoTest, lines
from tests.helpers import commit, run_git, write

import wb_compare
import wb_reply_git
import wb_review_git
import wb_review_replies


class ReplyTest(RepoTest):
    def chat(self):
        return mock.Mock(id='c1', meta={'ticket': '1-7', 'cwd': self.repo})

    def reply(self, change):
        replies, chat = wb_review_replies.Replies(), self.chat()
        replies.turn(chat, 'start')
        change()
        return replies.turn(chat, 'end')

    def compare(self, reply_id):
        ends = wb_reply_git.ends(self.repo, '1-7', reply_id)
        return wb_compare.compare(wb_review_git, self.workspace, self.review, 'reply', reply=ends)

    def test_a_reply_that_changes_nothing_keeps_nothing(self):
        self.assertEqual(self.reply(lambda: None), {})
        self.assertEqual(run_git(self.repo, 'for-each-ref', 'refs/workbench/replies'), '')

    def test_one_replys_changes_without_what_came_before(self):
        self.put('a.txt', l2='mine, before the reply')
        commit(self.repo, 'mine')
        write(self.repo, 'c.txt', 'yours\n')
        ended = self.reply(lambda: (self.put('a.txt', l8='the reply'), write(self.repo, 'new.txt', 'made by the reply\n')))
        self.assertEqual(ended['changes']['files'], 2)
        found = self.compare(ended['changes']['id'])
        self.assertEqual(sorted(file['path'] for file in found['files']), ['a.txt', 'new.txt'])
        a = next(file for file in found['files'] if file['path'] == 'a.txt')
        self.assertEqual((lines(a, 'add'), lines(a, 'del')), (['the reply'], ['8']))
        self.assertEqual(a['unseen'], 2)
        self.assertEqual(found['counts']['all'], 3)

    def test_a_reply_no_longer_kept_says_so(self):
        found = self.compare('12345')
        self.assertEqual((found['files'], found['note']), ([], wb_compare.GONE_REPLY))

    def test_only_the_newest_are_kept(self):
        with mock.patch.object(wb_reply_git, 'KEPT', 2):
            for n in range(3):
                self.reply(lambda n=n: write(self.repo, 'a.txt', f'{n}\n'))
        self.assertEqual(len(run_git(self.repo, 'for-each-ref', 'refs/workbench/replies/1-7/').splitlines()), 2)

    def test_a_chat_without_a_ticket_or_folder_is_left_alone(self):
        replies = wb_review_replies.Replies()
        self.assertEqual(replies.turn(mock.Mock(id='g', meta={'cwd': self.repo}), 'start'), {})
        self.assertEqual(replies.turn(mock.Mock(id='g', meta={'ticket': '1-7', 'cwd': '/nonexistent'}), 'end'), {})


class SnapshotCostTest(RepoTest):
    """Review of phase 9, server 2, 3 and 8: snapshots are quick, leave big untracked files out, skip what can't be read,
    and go with the ticket's worktree."""

    def chat(self, folder=None):
        return mock.Mock(id='c1', meta={'ticket': '1-7', 'cwd': folder or self.repo})

    def test_untracked_files_are_hashed_once_not_each_reply(self):
        for n in range(30):
            write(self.repo, f'untracked/{n}.txt', f'{n}\n')
        wb_reply_git.snapshot(self.repo)
        with mock.patch.object(wb_reply_git.wb_git, 'git', wraps=wb_reply_git.wb_git.git) as git:
            wb_reply_git.snapshot(self.repo)
        copies = [call for call in git.call_args_list if call.args[1:2] == ('add',)]
        self.assertEqual(len(copies), 1)
        import os
        self.assertTrue(os.path.exists(os.path.join(self.repo, '.git', 'workbench-replies.index')))
        self.assertEqual(run_git(self.repo, 'status', '--short', '--', 'a.txt'), '')  # the real index is untouched

    def test_a_big_untracked_file_is_left_out(self):
        with mock.patch.object(wb_reply_git, 'BIGGEST', 1000):
            ended = ReplyTest.reply(self, lambda: (write(self.repo, 'dev.sqlite', 'x' * 5000), write(self.repo, 'small.txt', 'made\n')))
        found = run_git(self.repo, 'diff', '--name-only', f"refs/workbench/replies/1-7/{ended['changes']['id']}^", f"refs/workbench/replies/1-7/{ended['changes']['id']}")
        self.assertEqual(found.split(), ['small.txt'])

    def test_a_file_that_cant_be_read_doesnt_stop_it(self):
        import os
        write(self.repo, 'root-owned/locked.txt', 'x\n')
        os.chmod(os.path.join(self.repo, 'root-owned', 'locked.txt'), 0)
        self.addCleanup(os.chmod, os.path.join(self.repo, 'root-owned', 'locked.txt'), 0o644)
        ended = ReplyTest.reply(self, lambda: write(self.repo, 'b.txt', 'made by the reply\n'))
        self.assertEqual(ended['changes']['files'], 1)

    def test_replies_go_with_their_worktree(self):
        import os, shutil
        worktree = os.path.join(self.repo + '-wt')
        run_git(self.repo, 'worktree', 'add', '-q', '-b', 'feature', worktree)
        replies = wb_review_replies.Replies()
        replies.turn(self.chat(worktree), 'start')
        write(worktree, 'w.txt', 'in the worktree\n')
        self.assertTrue(replies.turn(self.chat(worktree), 'end'))
        run_git(self.repo, 'worktree', 'remove', '--force', worktree)
        shutil.rmtree(worktree, ignore_errors=True)
        ReplyTest.reply(self, lambda: write(self.repo, 'later.txt', 'another reply\n'))
        kept = run_git(self.repo, 'for-each-ref', '--format=%(contents:body)', 'refs/workbench/replies/').split()
        self.assertNotIn(worktree, kept)
        self.assertEqual(len(run_git(self.repo, 'for-each-ref', 'refs/workbench/replies/').splitlines()), 1)

    def test_a_start_that_failed_is_not_the_next_ones(self):
        replies, chat = wb_review_replies.Replies(), self.chat()
        replies.turn(chat, 'start')
        write(self.repo, 'yours.txt', 'you, between\n')
        with mock.patch.object(wb_reply_git, 'snapshot', side_effect=wb_reply_git.wb_git.GitError('no')):
            replies.turn(chat, 'start')
        write(self.repo, 'claude.txt', 'the reply\n')
        self.assertEqual(replies.turn(chat, 'end'), {})  # not known, so nothing is charged to it

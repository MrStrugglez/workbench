"""Tickets' server side: where a ticket's work lives (no clone, the clone, nowhere) with worktrees off, what a ticket's
chat is told from the start (with the ticket.context fills), a chat refused while its branch is elsewhere, opening a
worktree refused while worktrees are off, what on an open MR needs you on the Dashboard, and the routes it serves."""

import os
import tempfile
import unittest
import unittest.mock
from types import SimpleNamespace

import wb_ticket_folders
import wb_tickets
from tests.helpers import commit, make_repo, run_git, write
from wb_shared import Conflict
from wb_slots import Slots

TICKET = {'projectId': 101, 'iid': 7, 'title': 'Fix the login', 'project': 'group/app', 'webUrl': 'https://x/7',
          'description': 'It breaks.\n\n![screen](/uploads/abc/screen.png)', 'mergeRequests': []}


class FakeApp:
    """The core App as a module sees it: repos on, worktrees off."""

    def __init__(self, clones):
        self.repos = SimpleNamespace(by_project=lambda: clones, remember=lambda path: None)
        self.slots = Slots()
        self.saved = {}
        self.chats = SimpleNamespace(for_ticket=lambda key: [], get=lambda chat_id: None)

    def service(self, name):
        return self.repos if name == 'repos' else None

    def _load(self, name):
        return dict(self.saved.get(name, {}))

    def _save(self, name, value):
        self.saved[name] = dict(value)


class TicketsTest(unittest.TestCase):
    def setUp(self):
        self.clone = make_repo(os.path.realpath(tempfile.mkdtemp()))
        write(self.clone, 'README.md', 'hello\n')
        commit(self.clone, 'first')
        patcher = unittest.mock.patch.multiple('wb_tickets.wb_gitlab', cached_ticket=lambda project_id, iid: TICKET,
                                               default_branch=lambda project_id: 'main')
        patcher.start()
        self.addCleanup(patcher.stop)
        wb_tickets._made.clear()
        self.app = FakeApp({'group/app': self.clone})
        self.tickets = wb_tickets.Tickets(self.app)

    def test_without_a_clone_there_is_no_folder_and_the_target_is_gitlabs_default(self):
        found = wb_tickets.Tickets(FakeApp({})).locate(101, 7)
        self.assertEqual((found['repo'], found['place'], found['folder'], found['target']), (None, None, None, 'main'))
        self.assertEqual(found['branch'], '7-fix-the-login')

    def test_with_worktrees_off_the_branch_is_in_the_clone_or_nowhere(self):
        self.assertEqual(self.tickets.locate(101, 7)['place'], None)
        run_git(self.clone, 'switch', '-c', '7-fix-the-login')
        found = self.tickets.locate(101, 7)
        self.assertEqual((found['place'], found['folder'], found['worktree']), ('clone', self.clone, None))
        self.assertTrue(found['localBranch'])

    def test_opening_or_lending_a_worktree_is_refused_while_worktrees_are_off(self):
        run_git(self.clone, 'switch', '-c', '7-fix-the-login')
        for action in (self.tickets.open_worktree, self.tickets.lend_worktree):
            with self.assertRaises(Conflict) as refused:
                action({'projectId': 101, 'iid': 7})
            self.assertEqual(str(refused.exception), wb_ticket_folders.OFF)

    def test_a_chat_is_told_the_ticket_and_what_the_context_fills_add(self):
        self.app.slots.fill('ticket.context', lambda ticket, workspace: 'Related: #6', 'test')
        self.app.slots.fill('ticket.context', lambda ticket, workspace: '', 'test')
        told = wb_tickets.ticket_context(self.app, TICKET, {'branch': '7-fix', 'place': 'clone', 'repo': self.clone})
        self.assertIn('GitLab ticket #7 in group/app: Fix the login', told)
        self.assertIn('[image: screen]', told)
        self.assertNotIn('git worktree', told)
        self.assertTrue(told.endswith('[image: screen]\n\nRelated: #6'))

    def test_a_chat_cant_send_while_its_branch_is_checked_out_elsewhere(self):
        run_git(self.clone, 'switch', '-c', '7-fix-the-login')
        check_send = wb_tickets.fills(self.app)['chat.scopes']()['ticket']['check_send']
        check_send(SimpleNamespace(meta={'ticket': '101-7', 'cwd': self.clone}))
        with self.assertRaises(Conflict):
            check_send(SimpleNamespace(meta={'ticket': '101-7', 'cwd': '/somewhere/else'}))

    def test_remembers_where_a_new_branch_started(self):
        self.tickets.remember_start(self.clone, '7-fix', 'develop')
        self.assertEqual(self.tickets.started_from(self.clone, '7-fix'), 'develop')


class MergedAndToPushTest(unittest.TestCase):
    """A clone with a fake GitLab (origin): main, and the ticket's branch 7-login with two commits, pushed."""

    def setUp(self):
        root = os.path.realpath(tempfile.mkdtemp())
        origin = os.path.join(root, 'origin.git')
        os.makedirs(origin)
        run_git(origin, 'init', '-q', '--bare')
        self.clone = make_repo(os.path.join(root, 'clone'))
        run_git(self.clone, 'remote', 'add', 'origin', origin)
        self.commit('a.txt', '1\n')
        run_git(self.clone, 'push', '-q', 'origin', 'main')
        run_git(self.clone, 'switch', '-q', '-c', '7-login')
        self.commit('a.txt', '1\n2\n')
        self.commit('a.txt', '1\n2\n3\n')
        run_git(self.clone, 'push', '-q', 'origin', '7-login')
        self.ticket = {**TICKET, 'mergeRequests': []}
        patcher = unittest.mock.patch.multiple('wb_tickets.wb_gitlab', cached_ticket=lambda project_id, iid: self.ticket,
                                               default_branch=lambda project_id: 'main', username=lambda: 'me')
        patcher.start()
        self.addCleanup(patcher.stop)
        self.app = FakeApp({'group/app': self.clone})
        self.tickets = wb_tickets.Tickets(self.app)

    def commit(self, path, text):
        write(self.clone, path, text)
        return commit(self.clone, f'{path} {len(text)}')

    def on_main(self, path, text):
        """A commit on GitLab's main, from someone else."""
        branch = run_git(self.clone, 'branch', '--show-current')
        run_git(self.clone, 'switch', '-q', 'main')
        self.commit(path, text)
        run_git(self.clone, 'push', '-q', 'origin', 'main')
        run_git(self.clone, 'switch', '-q', branch)

    def merge_request(self, state, merged_at=None, target='main'):
        self.ticket['mergeRequests'] = [{'iid': 3, 'projectId': 101, 'state': state, 'sourceBranch': '7-login', 'targetBranch': target,
                                         'description': '', 'mergedAt': merged_at, 'people': ['me'], 'draft': False}]

    def test_a_squash_merged_ticket_has_nothing_to_push(self):
        self.on_main('a.txt', '1\n2\n3\n')
        run_git(self.clone, 'push', '-q', 'origin', '--delete', '7-login')
        self.merge_request('merged', '2100-01-01T00:00:00.000Z')
        found = self.tickets.workspace(101, 7)
        self.assertEqual((found['merged']['iid'], found['unpushedCommits'], found['aheadOfTarget']), (3, [], 0))
        self.assertEqual((found['branch'], found['target'], found['folder']), ('7-login', 'main', self.clone))

    def test_a_merged_ticket_whose_branch_is_gone_is_still_merged(self):
        run_git(self.clone, 'switch', '-q', 'main')
        run_git(self.clone, 'branch', '-q', '-D', '7-login')
        run_git(self.clone, 'push', '-q', 'origin', '--delete', '7-login')
        self.merge_request('merged', '2100-01-01T00:00:00.000Z')
        found = self.tickets.workspace(101, 7)
        self.assertEqual((found['merged']['iid'], found['localBranch'], found['branch']), (3, False, '7-login'))

    def test_a_commit_after_the_merge_is_new_work(self):
        self.merge_request('merged', '2020-01-01T00:00:00.000Z')
        found = self.tickets.workspace(101, 7)
        self.assertEqual((found['merged'], found['branch'], found['targetFrom']), (None, '7-login', 'started'))

    def test_merging_the_target_in_counts_as_one_commit_to_push(self):
        for n in range(3):
            self.on_main(f'other{n}.txt', 'x\n')
        run_git(self.clone, 'merge', '-q', '--no-edit', 'main')
        self.merge_request('opened')
        self.assertEqual(len(self.tickets.workspace(101, 7)['unpushedCommits']), 1)

    def test_a_branch_not_on_gitlab_counts_its_own_commits(self):
        run_git(self.clone, 'push', '-q', 'origin', '--delete', '7-login')
        self.assertEqual(len(self.tickets.workspace(101, 7)['unpushedCommits']), 2)

    def test_the_count_works_without_the_target_on_this_mac(self):
        self.merge_request('opened', target='elsewhere')
        self.commit('a.txt', '4\n')
        found = self.tickets.workspace(101, 7)
        self.assertEqual((found['target'], found['targetFrom'], len(found['unpushedCommits'])), ('elsewhere', 'mr', 1))

    def test_the_target_is_the_mrs_then_where_it_started_then_the_default(self):
        def target():
            found = self.tickets.locate(101, 7)
            return found['target'], found['targetFrom']
        self.assertEqual(target(), ('main', 'default'))
        run_git(self.clone, 'branch', '-q', 'epic', 'main')
        self.tickets.remember_start(self.clone, '7-login', 'epic')
        self.assertEqual(target(), ('epic', 'started'))
        run_git(self.clone, 'branch', '-q', '-D', 'epic')
        self.assertEqual(target(), ('main', 'default'))
        self.merge_request('opened', target='release')
        self.assertEqual(target(), ('release', 'mr'))


class WaitingThreadsTest(unittest.TestCase):
    """Which comments wait for you on the page is My tickets' own rule, though GitLab is asked in another way."""

    def waiting(self, *threads, people=('you',), bots=()):
        """threads: (who wrote in it, one after another; whether it can be resolved; whether it is). Answers the numbers of those waiting."""
        asked = [{'id': n, 'resolvable': resolvable, 'resolved': resolved, 'notes': [{'username': who, 'at': f'2026-12-06T{10 + n + m:02}:00:00Z'} for m, who in enumerate(names)]}
                 for n, (names, resolvable, resolved) in enumerate(threads)]
        known = [{'mergeRequests': [{'threads': [{'notes': [{'who': {'username': bot, 'bot': True}}]} for bot in bots]}]}]
        tickets = wb_tickets.Tickets.__new__(wb_tickets.Tickets)
        with unittest.mock.patch.object(wb_tickets.wb_gitlab, 'tickets', lambda: known), unittest.mock.patch.object(wb_tickets.wb_gitlab, 'username', lambda: 'you'):
            return tickets.waiting_threads({'people': list(people)}, asked)

    def test_a_colleague_had_the_last_word(self):
        self.assertEqual(self.waiting((['lena'], True, False), (['lena', 'you'], True, False), (['lena'], True, True)), {0})

    def test_a_plain_comment_until_you_write_after_it(self):
        self.assertEqual(self.waiting((['lena'], False, False)), {0})
        self.assertEqual(self.waiting((['lena'], False, False), (['you'], False, False)), set())

    def test_a_bot_never_waits_for_you(self):
        self.assertEqual(self.waiting((['sonar'], True, False), (['lena', 'you', 'sonar'], True, False), bots=['sonar']), set())

    def test_on_someone_elses_only_where_you_wrote(self):
        self.assertEqual(self.waiting((['lena'], True, False), (['you', 'lena'], True, False), people=['tom']), {1})


class PipelinesAndRoutesTest(unittest.TestCase):
    def test_only_a_failed_pipeline_or_a_blocked_open_mr_needs_you(self):
        mr = {'iid': 3, 'state': 'opened', 'pipeline': 'failed', 'mergeStatus': 'ci_must_pass', 'webUrl': 'https://x/mr/3'}
        found = wb_tickets.mr_attention([{**TICKET, 'mergeRequests': [mr]},
                                         {**TICKET, 'iid': 8, 'mergeRequests': [{**mr, 'pipeline': 'success', 'mergeStatus': 'mergeable'}]},
                                         {**TICKET, 'iid': 9, 'mergeRequests': [{**mr, 'state': 'merged'}]},
                                         {**TICKET, 'iid': 10, 'mergeRequests': [{**mr, 'mergeStatus': 'conflict'}]},
                                         {**TICKET, 'iid': 11, 'mergeRequests': [{**mr, 'pipeline': None, 'mergeStatus': 'not_approved'}]}])
        self.assertEqual([(f['ticket'], f['what']) for f in found],
                         [('101-7', 'Pipeline failed on !3'), ('101-10', '!3 has merge conflicts')])

    def test_serves_opening_and_lending_a_tickets_worktree_but_not_uploads(self):
        wb_tickets._made.clear()
        routes = set(wb_tickets.routes(FakeApp({})))
        self.assertLessEqual({'POST /api/worktree/open', 'POST /api/worktree/lend', 'GET /api/workspace'}, routes)
        self.assertNotIn('GET /api/upload', routes)


if __name__ == '__main__':
    unittest.main()

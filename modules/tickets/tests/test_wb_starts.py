"""Starting a ticket for real: a clone with a git server beside it, the real worktrees, a made-up GitLab and a stand-in for Claude. Each step
failing in turn, Workbench stopping before and after each, presses that come twice, and Undo it all never losing work."""

import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import wb_start_git
import wb_start_hands
import wb_tickets
from tests.helpers import commit, make_repo, run_git, write
from wb_app import App
from wb_gitlab import GitLabError
from wb_shared import Conflict
from wb_slots import Slots
from wb_start_steps import ORDER, WAYS
from wb_starts import Starts

# The worktrees module, for real: tickets run with or without it.
sys.path.append(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))), 'modules', 'worktrees', 'server'))
import wb_worktree_actions  # noqa: E402
import wb_worktrees  # noqa: E402

PROJECT, IID, KEY = 101, 7, '101-7'
DOING, REVIEW = 'Development: In Progress', 'Code: Review'
BRANCH = '7-fix-the-login'


def cases(*ways, first=0):
    """(way, step) for every step of these ways; your own words only differ in what Claude is told."""
    return [(way, step) for way in ways for step in WAYS[way][first:]] + [('own', 'claude')]


class Stopped(BaseException):
    """Workbench is gone, at this moment."""


class GitLab:
    """What GitLab has, and what it refuses."""

    def __init__(self):
        self.mrs, self.labels, self.columns, self.refuses, self.sent = [], ['Bug'], [DOING, REVIEW], {}, []

    def api(self, path, fields=None, method='GET'):
        self.refuse(path, method)
        url = urlparse(path)
        if url.path.endswith('/boards'):
            return [{'lists': [{'label': {'name': name}, 'position': n} for n, name in enumerate(self.columns)]}] if self.columns else []
        if url.path.endswith('/merge_requests'):
            return [mr for mr in self.mrs if mr['source_branch'] == parse_qs(url.query)['source_branch'][0]]
        if method == 'PUT':
            self.sent.append('card')
            self.labels = [label for label in self.labels if label not in fields.get('remove_labels', '').split(',')] + [fields['add_labels']]
        if '/issues/' in url.path:
            return {'labels': self.labels}
        return {'namespace': None}

    def api_json(self, path, payload):
        self.refuse(path, 'POST')
        self.sent.append('mr')
        self.mrs.append({'iid': 88 + len(self.mrs), **payload})
        return self.mrs[-1]

    def refuse(self, path, method):
        for part, error in self.refuses.items():
            if f'{method} {path}'.startswith(part.split('…')[0]) and f'{method} {path}'.endswith(part.split('…')[1]):
                raise error


class Chat:
    def __init__(self, meta):
        self.id, self.meta, self.events, self.state = meta['id'], meta, [], 'idle'

    def send(self, text, source, images, blocks, refs, note):
        self.events.append({'kind': 'user', 'text': text, 'source': source})


class Chats:
    def __init__(self):
        self.chats, self.breaks = {}, None

    def create(self, ticket, cwd, title, mode='auto', facts=''):
        if self.breaks:
            raise self.breaks
        chat = Chat({'id': f'chat-{len(self.chats)}', 'ticket': ticket, 'cwd': cwd, 'title': title, 'createdAt': int(time.time() * 1000), 'facts': facts})
        self.chats[chat.id] = chat
        return chat

    def get(self, chat_id):
        return self.chats.get(chat_id)

    def remove(self, chat_id):
        self.chats.pop(chat_id)

    def for_ticket(self, key):
        return [chat for chat in self.chats.values() if chat.meta['ticket'] == key]


class FakeApp:
    require_quiet, busy_in, working_in, deliver, _load, _save = App.require_quiet, App.busy_in, App.working_in, App.deliver, App._load, App._save

    def __init__(self, root, clone, chats):
        self.data, self.clone, self.chats, self.slots, self.settings = os.path.join(root, 'data'), clone, chats, Slots(), {}
        os.makedirs(self.data, exist_ok=True)
        self.images = SimpleNamespace(blocks=lambda images: [])
        self.repos = SimpleNamespace(by_project=lambda: {'group/app': clone}, roots=lambda: [root], forget=lambda **more: None, remember=lambda path: None)
        self.worktrees = wb_worktree_actions.Worktrees(self)

    def service(self, name):
        return {'repos': self.repos, 'worktrees': self.worktrees}[name]

    def config(self):
        return self.settings


class AtOnce(Starts):
    """Runs the steps before it answers."""

    def run(self, body, key, hands):
        self.run_all(key, hands)
        return self.answer(body)


def make_project(root):
    """A clone on main, and the git server it pushes to, with main and develop."""
    clone = make_repo(os.path.join(root, 'app'))
    os.makedirs(os.path.join(root, 'origin.git'))
    run_git(os.path.join(root, 'origin.git'), 'init', '-q', '--bare')
    write(clone, 'a.txt', '1\n')
    write(clone, '.gitignore', '*.local\n')
    commit(clone)
    run_git(clone, 'branch', 'develop')
    run_git(clone, 'remote', 'add', 'origin', '../origin.git')
    run_git(clone, 'push', '-q', 'origin', 'main', 'develop')


class StartsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.project = tempfile.mkdtemp()
        cls.addClassCleanup(shutil.rmtree, cls.project, ignore_errors=True)
        make_project(cls.project)

    def setUp(self):
        self.root = os.path.join(os.path.realpath(tempfile.mkdtemp()), 'project')
        self.addCleanup(shutil.rmtree, os.path.dirname(self.root), ignore_errors=True)
        shutil.copytree(self.project, self.root)
        self.origin, self.clone = os.path.join(self.root, 'origin.git'), os.path.join(self.root, 'app')
        self.gitlab, self.chats = GitLab(), Chats()
        self.ticket = {'projectId': PROJECT, 'iid': IID, 'title': 'Fix the login', 'project': 'group/app', 'webUrl': 'https://x/7', 'description': '',
                       'labels': [{'name': 'Bug'}], 'mergeRequests': []}
        for patch in (unittest.mock.patch.multiple('wb_gitlab', api=lambda *args, **more: self.gitlab.api(*args, **more),
                                                   api_json=lambda *args, **more: self.gitlab.api_json(*args, **more), me=lambda: {'id': 1, 'username': 'me'},
                                                   cached_ticket=lambda project_id, iid: self.ticket,
                                                   note_ticket=lambda project_id, iid, **changes: self.ticket.update(changes), default_branch=lambda project_id: 'develop',
                                                   forget_tickets=lambda: None),
                      unittest.mock.patch.object(wb_start_hands, 'LOOK_SECONDS', 0.02)):
            patch.start()
            self.addCleanup(patch.stop)
        self.app = FakeApp(self.root, self.clone, self.chats)
        self.workbench()

    def workbench(self, kind=AtOnce):
        """Starts Workbench (again): all it knows is on disk, on GitLab and in git."""
        self.tickets = wb_tickets.Tickets(self.app)
        self.starts = kind(self.app, self.tickets)
        return self.starts

    def body(self, **more):
        return {'projectId': PROJECT, 'iid': IID, **more}

    def begin(self, way='all', branch=BRANCH, **more):
        return self.starts.begin(self.body(way=way, branch=branch, base='develop', **({'text': 'Look first'} if way == 'own' else {}), **more))

    def look(self, gitlab=True):
        return self.starts.answer(self.body(), gitlab)

    def refused(self, act, *args, **more):
        with self.assertRaises(Conflict) as refused:
            act(*args, **more)
        return refused.exception

    @property
    def worktree(self):
        return os.path.join(self.root, '.worktrees', 'app-7')

    def remote(self, branch=BRANCH):
        return run_git(self.origin, 'for-each-ref', '--format=%(objectname)', f'refs/heads/{branch}')

    def local(self, branch=BRANCH):
        return run_git(self.clone, 'for-each-ref', '--format=%(objectname)', f'refs/heads/{branch}')

    def assert_nothing_made(self):
        self.assertEqual((self.local(), self.remote(), os.path.exists(self.worktree), self.gitlab.sent, self.chats.chats), ('', '', False, [], {}))
        self.assertIsNone(self.look()['start'])

    def assert_all_there(self, way='all'):
        found = self.look()['start']
        self.assertEqual((found['phase'], found['missing']), ('own' if way == 'own' else 'ready', []))
        self.assertTrue(self.local() and os.path.exists(self.worktree))
        self.assertEqual(run_git(self.worktree, 'branch', '--show-current'), BRANCH)
        told = [event['text'] for chat in self.chats.chats.values() for event in chat.events]
        self.assertEqual(told, {'all': ['/handle-ticket'], 'only': [], 'own': ['Look first']}[way])
        if way == 'own':
            self.assertEqual((self.remote(), self.gitlab.sent, self.gitlab.labels), ('', [], ['Bug']))
        else:
            self.assertEqual(self.remote(), self.local())
            self.assertEqual((self.gitlab.sent, self.gitlab.labels), (['mr', 'card'], ['Bug', DOING]))


class WaysTest(StartsTest):
    def test_each_way_makes_what_the_table_says_once(self):
        for way in WAYS:
            with self.subTest(way):
                self.setUp()
                self.begin(way)
                self.assert_all_there(way)
                self.workbench()
                self.assert_all_there(way)

    def test_the_merge_request_is_open_yours_and_names_only_the_ticket(self):
        self.ticket['title'] = 'Draft: Fix the login'
        self.begin('only', BRANCH)
        made = self.gitlab.mrs[0]
        self.assertEqual({name: made[name] for name in ('title', 'description', 'source_branch', 'target_branch', 'assignee_id')},
                         {'title': 'Fix the login', 'description': 'Related to #7', 'source_branch': BRANCH, 'target_branch': 'develop', 'assignee_id': 1})
        self.assertNotIn('reviewer_ids', made)

    def test_your_own_words_go_to_gitlab_only_with_the_button(self):
        self.begin('own')
        self.assertEqual(self.look()['start']['offers'], ['share'])
        self.starts.again(self.body(share=True))
        self.assertEqual((self.look()['start']['phase'], self.gitlab.sent, len(self.chats.chats)), ('ready', ['mr', 'card'], 1))

    def test_the_base_is_remembered_and_a_name_of_your_own_is_the_tickets_branch(self):
        write(self.clone, 'b.txt', 'b')
        tip = commit(self.clone)
        run_git(self.clone, 'push', '-q', 'origin', 'main')
        self.starts.begin(self.body(way='only', branch='login fix', base='main'))
        self.assertEqual(self.local('login-fix'), tip)
        found = self.workbench().tickets.locate(PROJECT, IID)
        self.assertEqual((found['branch'], found['target'], found['place']), ('login-fix', 'main', 'worktree'))

    def test_a_board_without_the_column_has_no_such_step(self):
        self.gitlab.columns = [REVIEW]
        self.begin()
        self.assertEqual([step['id'] for step in self.look()['start']['steps']], list(ORDER[:-1]))
        self.assertEqual(self.gitlab.sent, ['mr'])

    def test_without_gitlab_it_starts_here_and_the_rest_waits(self):
        self.gitlab.refuses = {'GET …': GitLabError('Can’t reach GitLab.', 'network'), 'POST …': GitLabError('Can’t reach GitLab.', 'network')}
        shutil.move(self.origin, f'{self.origin}.gone')
        self.begin()
        found = self.look()['start']
        self.assertEqual((found['stuck']['step'], found['stuck']['kind'], len(self.chats.chats)), ('push', 'here', 1))
        shutil.move(f'{self.origin}.gone', self.origin)
        self.gitlab.refuses = {}
        self.starts.again(self.body())
        self.assert_all_there()

    def test_claude_waits_for_the_setup_and_a_failing_one_holds_nothing_up(self):
        self.app.settings = {'worktreeSetup': {'group/app': {'setup': 'sleep 0.2; exit 3'}}}
        order = []
        with unittest.mock.patch.object(GitLab, 'api_json', lambda gitlab, path, payload: order.append(len(self.chats.chats)) or {'iid': 88}):
            self.begin()
        self.assertEqual((order, len(self.chats.chats), wb_worktrees.setup_state(self.worktree)['state']), ([0], 1, 'failed'))


class CloneTest(StartsTest):
    def test_the_clone_switches_and_undo_brings_it_back(self):
        self.gitlab.refuses = {'POST …merge_requests': GitLabError('403 Forbidden')}
        self.begin('only', where='clone')
        self.assertEqual(run_git(self.clone, 'branch', '--show-current'), BRANCH)
        self.starts.undo(self.body())
        self.assertEqual((run_git(self.clone, 'branch', '--show-current'), self.local(), self.remote()), ('main', '', ''))

    def test_refused_with_uncommitted_files_and_while_claude_works_there(self):
        write(self.clone, 'new.txt', 'mine')
        why = self.refused(self.begin, where='clone')
        self.assertEqual((why.details['about'], 'uncommitted' in str(why)), ('where', True))
        os.remove(os.path.join(self.clone, 'new.txt'))
        chat = self.chats.create('other', self.clone, 'Other work')
        chat.state = 'working'
        self.assertIn('Claude is working in your clone', str(self.refused(self.begin, where='clone')))
        self.chats.chats.clear()
        self.assert_nothing_made()

    def test_refused_on_commits_no_branch_has(self):
        run_git(self.clone, 'switch', '-q', '--detach')
        write(self.clone, 'c.txt', 'c')
        commit(self.clone)
        self.assertIn('no branch has', str(self.refused(self.begin, where='clone')))
        self.assert_nothing_made()


class NameTest(StartsTest):
    def test_taken_on_gitlab_or_here_makes_nothing(self):
        run_git(self.clone, 'push', '-q', self.origin, f'main:refs/heads/{BRANCH}', 'main:refs/heads/login')
        why = self.refused(self.begin)
        self.assertEqual((why.details, 'already exists on GitLab' in str(why)), ({'about': 'name', 'use': True}, True))
        self.assertEqual(self.refused(self.begin, branch='login', use=True).details['use'], False)
        run_git(self.clone, 'branch', 'here')
        self.assertIn('on this Mac', str(self.refused(self.begin, branch='here')))
        self.assertEqual((self.local(), os.path.exists(self.worktree), self.gitlab.sent), ('', False, []))

    def test_the_tickets_own_branch_is_used_with_its_commits_and_undo_leaves_it_on_gitlab(self):
        write(self.clone, 'b.txt', 'b')
        tip = commit(self.clone)
        run_git(self.clone, 'push', '-q', self.origin, f'main:refs/heads/{BRANCH}')
        self.gitlab.refuses = {'POST …merge_requests': GitLabError('403 Forbidden')}
        self.begin('only', use=True)
        self.assertEqual((self.local(), self.remote()), (tip, tip))
        self.starts.undo(self.body())
        self.assertEqual((self.local(), self.remote(), os.path.exists(self.worktree)), ('', tip, False))

    def test_names_and_bases_git_refuses(self):
        self.assertEqual(self.refused(self.begin, branch='7..x').details['about'], 'name')
        run_git(self.clone, 'branch', 'x')
        self.assertIn('Nothing was made', str(self.refused(self.begin, branch='x/y')))
        self.assertEqual(self.refused(self.starts.begin, self.body(way='all', branch=BRANCH, base='gone')).details['about'], 'base')
        self.assert_nothing_made()

    def test_something_in_the_worktrees_place(self):
        write(self.worktree, 'mine.txt', 'mine')
        self.assertEqual(self.refused(self.begin).details['about'], 'where')
        self.assertEqual(self.local(), '')

    def test_a_merged_ticket_is_offered_a_new_name(self):
        self.ticket['mergeRequests'] = [{'iid': 80, 'projectId': PROJECT, 'state': 'merged', 'sourceBranch': BRANCH, 'targetBranch': 'develop', 'description': '',
                                         'mergedAt': '2026-12-01T10:00:00Z', 'people': ['me']}]
        offer = self.look()['offer']
        self.assertEqual((offer['name'], offer['merged']), (f'{BRANCH}-2', True))
        self.begin('only', f'{BRANCH}-2')
        found = self.look()
        self.assertEqual((found['start']['phase'], self.tickets.locate(PROJECT, IID)['branch']), ('ready', f'{BRANCH}-2'))


class FailureTest(StartsTest):
    """Every step failing in turn: it can be finished, and what it made can be undone until Claude or a merge request is there."""

    def break_step(self, step):
        def do(hands):
            raise wb_start_hands.Conflict('It broke.')
        patch = unittest.mock.patch.object(wb_start_hands.Hands, f'do_{step}', do)
        patch.start()
        return patch.stop

    def test_each_step_failing_then_finished(self):
        for way, step in cases('all', first=1):
            with self.subTest(way=way, step=step):
                self.setUp()
                mend = self.break_step(step)
                found = self.begin(way)['start']
                mend()
                self.assertEqual((found['phase'], found['stuck']['step'], found['stuck']['said']), ('failed', step, 'It broke.'))
                self.assertIn('again', found['offers'])
                self.workbench()
                self.starts.again(self.body())
                self.assert_all_there(way)

    def test_each_step_failing_then_undone(self):
        for way, step in cases('all', 'only', first=1):
            with self.subTest(way=way, step=step):
                self.setUp()
                mend = self.break_step(step)
                found = self.begin(way)['start']
                mend()
                used = bool(self.chats.chats or self.gitlab.mrs)
                self.assertEqual('undo' in found['offers'], not used)
                if used:
                    self.refused(self.starts.undo, self.body())
                    self.assertTrue(self.local() and os.path.exists(self.worktree))
                    continue
                answer = self.starts.undo(self.body())
                self.assertEqual((answer['words'] or {}).get('text'), 'Look first' if way == 'own' else None)
                self.assert_nothing_made()
                self.assertIsNone(self.tickets.started_from(self.clone, BRANCH))

    def test_the_branch_failing_makes_nothing(self):
        mend = self.break_step('branch')
        self.refused(self.begin)
        mend()
        self.assert_nothing_made()

    def test_gitlabs_own_words_and_claude_works_on(self):
        self.gitlab.refuses = {'POST …merge_requests': GitLabError('glab: 403 Forbidden (HTTP 403)')}
        found = self.begin()['start']
        self.assertEqual(found['stuck'], {'step': 'mr', 'said': '403 Forbidden', 'kind': 'gitlab'})
        self.assertEqual((found['offers'], len(self.chats.chats)), (['again', 'leave'], 1))

    def test_a_push_gitlab_refuses(self):
        hook = os.path.join(self.origin, 'hooks', 'pre-receive')
        write(self.origin, 'hooks/pre-receive', '#!/bin/sh\necho "GitLab: You are not allowed to push code to this project." >&2\nexit 1\n')
        os.chmod(hook, 0o755)
        found = self.begin('only')['start']
        self.assertEqual(found['stuck'], {'step': 'push', 'said': 'You are not allowed to push code to this project.', 'kind': 'gitlab'})
        self.starts.undo(self.body())
        self.assert_nothing_made()

    def test_left_for_now_then_made_after_all(self):
        self.gitlab.refuses = {'POST …merge_requests': GitLabError('403 Forbidden')}
        self.begin()
        found = self.starts.leave(self.body())['start']
        self.assertEqual((found['phase'], found['missing'], found['offers']), ('left', ['mr', 'card'], ['again']))
        self.gitlab.refuses = {}
        self.starts.again(self.body())
        self.assert_all_there()

    def test_leaving_it_before_claude_gives_your_words_back(self):
        self.chats.breaks = Conflict('Claude Code isn’t installed.')
        self.begin('own')
        answer = self.starts.leave(self.body())
        self.assertEqual((answer['words']['text'], answer['start']['phase'], answer['start']['words']), ('Look first', 'own', None))

    def test_a_merge_request_you_made_yourself_is_found(self):
        self.gitlab.refuses = {'POST …merge_requests': GitLabError('403 Forbidden')}
        self.begin()
        self.gitlab.mrs.append({'iid': 90, 'source_branch': BRANCH})
        self.assertEqual((self.look()['start']['missing'], self.look(False)['start']['missing']), (['card'], ['card']))
        self.starts.again(self.body())
        self.assertEqual((self.gitlab.sent, self.look()['start']['mr']), (['card'], 90))

    def test_a_mistake_in_a_step_leaves_it_to_be_run_again(self):
        with unittest.mock.patch.object(wb_start_hands.Hands, 'do_mr', lambda hands: 1 / 0), unittest.mock.patch('traceback.print_exc'):
            found = self.begin()['start']
        self.assertEqual((found['phase'], found['stuck']['step']), ('failed', 'mr'))
        self.starts.again(self.body())
        self.assert_all_there()


class StopTest(StartsTest):
    """Workbench stopping right before and right after what each step does: nothing is made twice, and nothing is lost."""

    def stop_at(self, way, step, when):
        real = getattr(wb_start_hands.Hands, f'do_{step}')

        def do(hands):
            if when == 'after':
                real(hands)
            raise Stopped()
        with unittest.mock.patch.object(wb_start_hands.Hands, f'do_{step}', do), self.assertRaises(Stopped):
            self.begin(way)
        self.workbench()

    def each(self, way):
        for way, step in cases(way):
            for when in ('before', 'after'):
                with self.subTest(way=way, step=step, when=when):
                    self.setUp()
                    self.stop_at(way, step, when)
                    yield way, step, when

    def test_then_finished(self):
        for way, step, when in self.each('all'):
            found = self.look()
            if step == 'branch' and when == 'before':
                self.assert_nothing_made()
                self.begin(way)
            elif found['start']['missing']:
                self.assertEqual((found['start']['phase'], found['start']['offers'][0]), ('halfway', 'again'))
                self.starts.again(self.body())
            self.assert_all_there(way)

    def test_then_undone(self):
        for way, step, when in self.each('only'):
            found = self.look()['start']
            if not found:
                continue
            if 'undo' in found['offers']:
                self.starts.undo(self.body())
                self.assert_nothing_made()
            else:
                self.assertTrue(self.chats.chats or self.gitlab.mrs)
                self.refused(self.starts.undo, self.body())
                self.assertTrue(self.local() and os.path.exists(self.worktree))

    def test_between_making_the_worktree_and_setting_it_up(self):
        def stop(*args):
            raise Stopped()
        with unittest.mock.patch.object(wb_start_hands.Hands, 'set_up', stop), self.assertRaises(Stopped):
            self.begin()
        self.app.settings = {'worktreeSetup': {'group/app': {'setup': 'touch set-up.local'}}}
        self.workbench()
        self.assertEqual(self.look()['start']['missing'], list(ORDER[1:]))
        self.starts.again(self.body())
        self.assert_all_there()
        self.assertTrue(os.path.exists(os.path.join(self.worktree, 'set-up.local')))


class LaterTest(StartsTest):
    """Things that happen after a start, long or short."""

    def test_the_clone_moved(self):
        self.begin('only')
        moved = os.path.join(self.root, 'elsewhere')
        os.rename(self.clone, moved)
        self.app.repos.by_project = lambda: {'group/app': moved}
        self.workbench()
        self.assertEqual(self.look()['start']['branch'], BRANCH)
        self.assertEqual(self.starts.store.get(KEY)['repo'], moved)

    def test_the_clone_is_gone_and_nothing_stays_claimed(self):
        self.begin('only')
        shutil.rmtree(self.clone)
        self.app.repos.by_project = lambda: {}
        self.workbench()
        for _ in range(2):
            self.assertIn('nothing left of this start', str(self.refused(self.starts.again, self.body())))
        self.assertEqual(self.starts.running, {})
        with unittest.mock.patch.object(self.starts, 'known_now', side_effect=OSError('made up')), self.assertRaises(OSError):
            self.starts.again(self.body())
        self.assertEqual(self.starts.running, {})

    def test_sharing_after_the_chat_is_gone_tells_claude_nothing(self):
        self.begin('own')
        self.chats.chats.clear()
        self.starts.again(self.body(share=True))
        self.assertEqual((self.chats.chats, self.gitlab.sent), ({}, ['mr', 'card']))

    def test_a_branch_under_the_chosen_name_isnt_the_tickets(self):
        self.begin('only', branch='login', where='clone')
        self.assertEqual(self.tickets.existing_branch(self.clone, IID), 'login')
        run_git(self.clone, 'switch', '-q', 'main')
        run_git(self.clone, 'branch', '-D', 'login')
        run_git(self.clone, 'update-ref', '-d', 'refs/remotes/origin/login')
        run_git(self.clone, 'branch', 'login/someone-elses')
        self.assertIsNone(self.tickets.existing_branch(self.clone, IID))

    def test_a_run_that_ends_leaves_the_next_ones_claim(self):
        mine = {}
        self.starts.running[KEY] = {'step': 'branch'}
        self.starts.release(KEY, mine)
        self.assertIn(KEY, self.starts.running)


class TwiceTest(StartsTest):
    def test_two_presses_at_the_same_moment_start_once(self):
        self.workbench(Starts)
        ready, answers = threading.Barrier(6), []

        def press():
            ready.wait()
            answers.append(self.begin())
        presses = [threading.Thread(target=press) for _ in range(6)]
        for each in presses:
            each.start()
        for each in presses:
            each.join()
        self.wait()
        self.assertEqual(len(answers), 6)
        self.assert_all_there()

    def wait(self):
        for _ in range(500):
            if KEY not in self.starts.running:
                return
            time.sleep(0.02)
        self.fail('It didn’t end.')

    def test_a_press_after_it_is_done_and_your_words_arent_dropped(self):
        self.begin()
        self.begin('only', 'another-name')
        self.refused(self.begin, 'own')
        self.assertEqual(self.local('another-name'), '')
        self.assert_all_there()

    def test_while_it_runs_the_page_gets_answers_and_undo_waits(self):
        self.workbench(Starts)
        go = threading.Event()
        real = GitLab.api_json
        with unittest.mock.patch.object(GitLab, 'api_json', lambda gitlab, *args: go.wait(10) and real(gitlab, *args)):
            self.begin('only')
            for _ in range(500):
                found = self.look()['start']
                if found['done'] == 3:
                    break
                time.sleep(0.01)
            self.assertEqual((found['phase'], found['steps'][3]), ('running', {'id': 'mr', 'state': 'run'}))
            self.refused(self.starts.undo, self.body())
            self.refused(self.starts.leave, self.body())
            self.starts.again(self.body())
            go.set()
            self.wait()
        self.assert_all_there('only')


class UndoLosesNothingTest(StartsTest):
    def setUp(self):
        super().setUp()
        self.gitlab.refuses = {'POST …merge_requests': GitLabError('403 Forbidden')}
        self.begin('only')
        self.assertIn('undo', self.look()['start']['offers'])

    def assert_kept(self):
        why = self.refused(self.starts.undo, self.body())
        self.assertIn('Nothing was undone', str(why))
        self.assertTrue(self.local() and self.remote() and os.path.exists(self.worktree))
        self.assertEqual(self.look()['start']['phase'], 'failed')

    def test_a_changed_a_new_and_an_ignored_file(self):
        for name in ('a.txt', 'new.txt', 'keys.local'):
            with self.subTest(name):
                self.setUp()
                write(self.worktree, name, 'mine')
                self.assert_kept()
                self.assertTrue(os.path.exists(os.path.join(self.worktree, name)))

    def test_a_file_in_an_ignored_repository_inside_it(self):
        inner = make_repo(os.path.join(self.worktree, 'tool.local'))
        write(inner, 'mine.txt', '1\n')
        commit(inner)
        self.starts.store.get(KEY)['setUpAt'] = time.time()
        time.sleep(0.05)
        with open(os.path.join(inner, 'mine.txt'), 'a', encoding='utf-8') as file:
            file.write('my edit\n')
        self.assertIn('changed in its worktree', str(self.refused(self.starts.undo, self.body())))
        self.assertTrue(os.path.exists(os.path.join(inner, 'mine.txt')))

    def test_an_ignored_file_with_an_old_date(self):
        write(self.worktree, 'keys.local', 'mine')
        os.utime(os.path.join(self.worktree, 'keys.local'), (0, 0))
        self.assert_kept()

    def test_a_commit_also_one_taken_back(self):
        write(self.worktree, 'a.txt', 'mine')
        commit(self.worktree)
        self.assert_kept()
        run_git(self.worktree, 'reset', '-q', '--hard', 'HEAD~1')
        self.assert_kept()

    def test_a_stranger_pushed_to_it(self):
        write(self.clone, 'a.txt', 'theirs')
        theirs = commit(self.clone)
        run_git(self.clone, 'push', '-q', self.origin, f'main:refs/heads/{BRANCH}')
        self.assert_kept()
        self.assertEqual(self.remote(), theirs)

    def test_a_push_in_the_moment_before_its_removed(self):
        write(self.clone, 'a.txt', 'theirs')
        theirs = commit(self.clone)
        real = wb_start_git.remove_from_gitlab

        def pushed_first(*args):
            run_git(self.clone, 'push', '-q', self.origin, f'main:refs/heads/{BRANCH}')
            real(*args)
        with unittest.mock.patch.object(wb_start_git, 'remove_from_gitlab', pushed_first):
            self.assert_kept()
        self.assertEqual(self.remote(), theirs)

    def test_a_chat_of_your_own_or_a_merge_request_since(self):
        self.gitlab.mrs.append({'iid': 90, 'source_branch': BRANCH})
        self.assert_kept_with_mr()
        self.gitlab.mrs.clear()
        chat = self.chats.create(KEY, self.worktree, 'Mine')
        chat.events.append({'kind': 'user'})
        self.assertNotIn('undo', self.look()['start']['offers'])
        self.assertIn('Claude has started', str(self.refused(self.starts.undo, self.body())))
        self.assertTrue(self.local() and self.remote())

    def assert_kept_with_mr(self):
        self.assertIn('!90', str(self.refused(self.starts.undo, self.body())))
        self.assertTrue(self.local() and self.remote())

    def test_without_gitlab_nothing_goes(self):
        shutil.move(self.origin, f'{self.origin}.gone')
        why = self.refused(self.starts.undo, self.body())
        self.assertIn('Nothing was undone', str(why))
        self.assertTrue(self.local() and os.path.exists(self.worktree))

    def test_what_the_setup_wrote_goes_with_it(self):
        self.starts.undo(self.body())
        write(self.clone, 'copied.local', 'copied')
        self.app.settings = {'worktreeSetup': {'group/app': {'copy': ['*.local'], 'setup': 'echo built > built.local'}}}
        self.begin('only')
        for _ in range(250):
            if wb_worktrees.setup_state(self.worktree)['state'] == 'done':
                break
            time.sleep(0.02)
        self.assertTrue(os.path.exists(os.path.join(self.worktree, 'built.local')))
        self.starts.undo(self.body())
        self.assertFalse(os.path.exists(self.worktree))

    def test_undone_halfway_can_be_undone_further(self):
        with unittest.mock.patch.object(wb_start_git, 'remove_here', unittest.mock.Mock(side_effect=wb_start_git.wb_git.GitError('locked'))):
            self.assertIn('Not everything', str(self.refused(self.starts.undo, self.body())))
        self.workbench()
        self.assertEqual(json.dumps(self.look()['start']['offers']), '["again", "undo"]')
        self.starts.undo(self.body())
        self.assert_nothing_made()


if __name__ == '__main__':
    unittest.main()

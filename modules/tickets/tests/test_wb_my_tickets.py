"""My tickets end to end on the server, with a real clone and a made-up GitLab: what's asked again and when, what stays when asking
fails, the ticket.facts slot, and handing over."""

import os
import tempfile
import unittest
from unittest import mock
from types import SimpleNamespace

import wb_git_facts
import wb_gitlab
import wb_gitlab_facts
import wb_handing
import wb_known_tickets as known
import wb_my_tickets
import wb_tickets
from tests.helpers import commit, make_repo, run_git, write
from test_wb_next_step import APP, LENA, merged, mr, reviewer
from wb_gitlab import GitLabError
from wb_shared import Conflict
from wb_slots import Slots


def issue(iid, updated='1', labels=(), project=1):
    return {'project_id': project, 'iid': iid, 'title': f'Ticket {iid}', 'description': '', 'updated_at': updated, 'web_url': f'https://x/{iid}',
            'references': {'full': f'group/app#{iid}'}, 'labels': [{'name': name} for name in labels]}


def full(found, **more):
    return {'title': 'An MR', 'webUrl': 'https://x/group/app/-/merge_requests/1', 'commits': 1, **found, **more}


class FakeGitLab:
    """Counts what it's asked; `down` names the calls that fail."""
    ticket_of = staticmethod(wb_gitlab_facts.ticket_of)

    def __init__(self):
        self.issues, self.mrs, self.boards, self.down, self.asked, self.moved = [], {}, {1: list(APP)}, set(), [], []

    def ask(self, name, about=None):
        self.asked.append(name if about is None else (name, about))
        if name in self.down:
            raise GitLabError("Can't reach gitlab.example.com.", 'network')

    def me(self):
        return 'me'

    def assigned_issues(self):
        self.ask('list')
        return self.issues

    def related(self, about):
        self.ask('related', about['iid'])
        return [{**found, 'details': False, 'threads': [], 'reviewers': [{**r, 'state': None} for r in found['reviewers']]} for found in self.mrs.get(about['iid'], [])]

    def all_mrs(self):
        return [found for mrs in self.mrs.values() for found in mrs]

    def your_open_mrs(self):
        self.ask('yours')
        return [found for found in self.all_mrs() if found['state'] == 'opened' and 'me' in found['people']]

    def mrs_again(self, mrs):
        self.ask('again', tuple(found['iid'] for found in mrs))
        return [found for found in self.all_mrs() if found['iid'] in {each['iid'] for each in mrs}]

    def columns(self, project_id):
        self.ask('board')
        return self.boards[project_id]

    def move(self, ticket, column, names):
        if 'move' in self.down:
            return 'GitLab says no.'
        self.moved.append((ticket['iid'], column))
        return None

    def asks(self):
        asked, self.asked = self.asked, []
        return asked


class MyTicketsCase(unittest.TestCase):
    def setUp(self):
        self.clone = make_repo(os.path.realpath(tempfile.mkdtemp()))
        write(self.clone, 'README.md', 'hello\n')
        commit(self.clone, 'first')
        run_git(self.clone, 'branch', '-m', 'develop')
        self.chats, self.gitlab = {}, FakeGitLab()
        self.app = SimpleNamespace(slots=Slots(), chats=SimpleNamespace(for_ticket=lambda key: self.chats.get(key, [])),
                                   service=lambda name: SimpleNamespace(by_project=lambda: {'group/app': self.clone}) if name == 'repos' else None,
                                   _load=lambda name: {})
        self.app.slots.fill('ticket.facts', wb_git_facts.git_facts, 'tickets')
        self.tickets = wb_tickets.Tickets(self.app)
        self.mine = wb_my_tickets.MyTickets(self.app, self.tickets, self.gitlab)
        self.addCleanup(wb_gitlab.forget_tickets)
        self.addCleanup(wb_gitlab._default_branches.clear)
        wb_gitlab._default_branches[1] = (float('inf'), 'develop')

    def rows(self, **how):
        return {found['iid']: found for found in self.mine.answer(**how)['tickets']}

    def lines(self, **how):
        return {iid: (found['state'], [line['text'] for line in found['next']['lines']]) for iid, found in self.rows(**how).items()}


class DefaultBranchTest(unittest.TestCase):
    def test_gitlab_is_left_alone_for_a_while_after_it_failed(self):
        """Every look at this Mac needs the branch: without GitLab it's the known one, and not a wait each time."""
        self.addCleanup(wb_gitlab._default_branches.clear)
        wb_gitlab._default_branches[1] = (0, 'develop')
        with mock.patch.object(wb_gitlab, 'api', side_effect=wb_gitlab.GitLabError('unreachable')) as api:
            self.assertEqual([wb_gitlab.default_branch(1), wb_gitlab.default_branch(1)], ['develop', 'develop'])
        self.assertEqual(api.call_count, 1)


class FreshTest(MyTicketsCase):
    def test_related_mrs_are_asked_once_for_a_ticket_that_did_not_change(self):
        self.gitlab.issues, self.gitlab.mrs = [issue(355), issue(14)], {355: [full(mr())], 14: [full(merged(branch='14-x'))]}
        self.mine.answer(refresh=True)
        self.assertEqual(sorted(map(str, self.gitlab.asks())), sorted(map(str, ['list', ('related', 355), ('related', 14), 'yours', 'board'])))
        self.mine.answer(refresh=True)
        self.assertEqual(self.gitlab.asks(), ['list', 'yours'])
        self.gitlab.issues[1] = issue(14, updated='2')
        self.mine.answer(refresh=True)
        self.assertEqual(self.gitlab.asks(), ['list', ('related', 14), 'yours'])

    def test_answering_never_asks_gitlab(self):
        self.gitlab.issues = [issue(355)]
        self.assertEqual(self.mine.answer(), {'at': None, 'problem': None, 'tickets': []})
        self.mine.answer(refresh=True)
        self.gitlab.asks()
        self.mine.answer()
        self.mine.answer(look=True)
        self.assertEqual(self.gitlab.asks(), [])

    def test_a_new_merge_request_of_yours_is_found_without_asking_for_the_ticket(self):
        self.gitlab.issues = [issue(355)]
        self.mine.answer(refresh=True)
        self.gitlab.mrs = {355: [full(mr(reviewer(LENA)))]}
        self.assertEqual(self.rows(refresh=True)[355]['state'], 'review')

    def test_one_just_merged_is_asked_by_number(self):
        self.gitlab.issues, self.gitlab.mrs = [issue(355)], {355: [full(mr())]}
        self.mine.answer(refresh=True)
        self.gitlab.mrs = {355: [full(merged(), iid=177)]}
        self.gitlab.asks()
        self.assertEqual(self.rows(refresh=True)[355]['state'], 'merged')
        self.assertIn(('again', (177,)), self.gitlab.asks())
        self.mine.answer(refresh=True)
        self.assertEqual(self.gitlab.asks(), ['list', 'yours'])

    def test_a_ticket_without_one_is_asked_again_after_ten_minutes(self):
        seen = {'updatedAt': '1', 'askedAt': 1000}
        self.assertFalse(known.needs_related(issue(1), seen, False, 1599))
        self.assertTrue(known.needs_related(issue(1), seen, False, 1600))
        self.assertFalse(known.needs_related(issue(1), seen, True, 9999))
        self.assertTrue(known.needs_related(issue(1, updated='2'), seen, True, 1001))


class TroubleTest(MyTicketsCase):
    def test_gitlab_down_keeps_everything_and_says_so(self):
        self.gitlab.issues, self.gitlab.mrs = [issue(355)], {355: [full(mr())]}
        before = self.mine.answer(refresh=True, look=True)
        self.gitlab.down = {'list'}
        after = self.mine.answer(refresh=True)
        self.assertEqual((after['tickets'], after['at'], after['problem']['kind']), (before['tickets'], before['at'], 'network'))
        self.gitlab.down = set()
        self.assertIsNone(self.mine.answer(refresh=True)['problem'])

    def test_gitlab_down_with_nothing_known(self):
        self.gitlab.down = {'list'}
        found = self.mine.answer(refresh=True)
        self.assertEqual((found['at'], found['tickets'], found['problem']['kind']), (None, [], 'network'))

    def test_the_mr_request_fails(self):
        self.gitlab.issues, self.gitlab.mrs, self.gitlab.down = [issue(355)], {355: [full(mr(reviewer(LENA)))]}, {'yours', 'again'}
        self.assertEqual(self.lines(refresh=True, look=True)[355], ('review', []))
        self.gitlab.down = set()
        self.assertEqual(self.lines(refresh=True)[355], ('review', ['Waiting for Lena']))
        self.gitlab.down, self.gitlab.issues = {'yours', 'again'}, [issue(355, updated='2')]
        self.assertEqual(self.lines(refresh=True)[355], ('review', ['Waiting for Lena']))

    def test_related_fails_for_a_new_ticket(self):
        self.gitlab.issues, self.gitlab.down = [issue(355)], {'related'}
        self.assertEqual(self.lines(refresh=True)[355], ('assigned', []))

    def test_a_board_that_cannot_be_read(self):
        self.gitlab.issues, self.gitlab.mrs, self.gitlab.down = [issue(355)], {355: [full(merged())]}, {'board'}
        self.assertEqual(self.lines(refresh=True)[355], ('merged', []))

    def test_a_ticket_that_left_the_list_still_has_its_place(self):
        self.gitlab.issues = [issue(355)]
        self.mine.answer(refresh=True)
        self.gitlab.issues = []
        self.assertEqual(self.mine.answer(refresh=True)['tickets'], [])
        self.assertEqual(self.tickets.ticket(1, 355)['title'], 'Ticket 355')


class HereTest(MyTicketsCase):
    def start_branch(self):
        run_git(self.clone, 'switch', '-q', '-c', '355-fix')

    def test_a_branch_on_this_mac(self):
        self.gitlab.issues = [issue(355), issue(14)]
        self.assertEqual(self.lines(refresh=True, look=True)[355], ('assigned', ['Start it']))
        self.start_branch()
        self.assertEqual(self.lines(look=True)[355], ('progress', ['Nothing changed yet']))
        write(self.clone, 'a.txt', 'one\n')
        self.assertEqual(self.lines(look=True)[355], ('progress', ['Commit 1 file']))
        commit(self.clone, 'own')
        self.assertEqual(self.lines(look=True)[355], ('progress', ['Push 1 commit']))
        self.assertEqual(self.lines(look=True)[14], ('assigned', ['Start it']))

    def test_conflicts_are_the_branch_as_it_is_here(self):
        self.gitlab.issues, self.gitlab.mrs = [issue(355)], {355: [full(mr())]}
        self.start_branch()
        write(self.clone, 'README.md', 'mine\n')
        commit(self.clone, 'mine')
        run_git(self.clone, 'switch', '-q', 'develop')
        write(self.clone, 'README.md', 'theirs\n')
        commit(self.clone, 'theirs')
        self.assertEqual(self.lines(refresh=True, look=True)[355], ('progress', ['Conflicts with develop', 'Push 1 commit']))

    def test_before_the_first_look_nothing_is_claimed(self):
        self.gitlab.issues, self.gitlab.mrs = [issue(355)], {355: [full(mr())]}
        found = self.rows(refresh=True)[355]
        self.assertEqual((found['state'], found['next']['lines'], found['group']), ('progress', [], 'waiting'))

    def test_a_fill_that_fails_is_not_known_and_one_that_is_not_there_is_none(self):
        self.gitlab.issues, self.gitlab.mrs = [issue(355)], {355: [full(mr())]}
        self.start_branch()
        write(self.clone, 'a.txt', 'one\n')
        commit(self.clone, 'own')
        run_git(self.clone, 'update-ref', 'refs/remotes/origin/355-fix', 'HEAD')
        self.assertEqual(self.lines(refresh=True, look=True)[355][1], ['Assign a reviewer'])

        def broken(tickets):
            raise RuntimeError('made up')
        broken.facts = ('filesToReview',)
        self.app.slots.fill('ticket.facts', broken, 'a part')
        self.assertEqual(self.lines(look=True)[355][1], [])

    def test_chats_count_at_once(self):
        self.gitlab.issues = [issue(355)]
        self.mine.answer(refresh=True)
        chat = SimpleNamespace(state='working', waiting_requests=lambda: [])
        self.chats['1-355'] = [chat]
        self.assertEqual((self.lines()[355][1], self.rows()[355]['group']), (['Claude is working'], 'claude'))
        chat.waiting_requests = lambda: [{'requestId': 'x'}]
        self.assertEqual((self.lines()[355][1], self.rows()[355]['group']), (['Claude asks you something'], 'yours'))


class HandTest(MyTicketsCase):
    def setUp(self):
        super().setUp()
        self.gitlab.issues = [issue(iid, labels=['Code: Review']) for iid in (355, 14)] + [issue(7)]
        self.gitlab.mrs = {355: [full(merged())], 14: [full(merged(branch='14-x'), iid=15)]}
        self.mine.answer(refresh=True)

    def test_moves_each_card(self):
        self.assertEqual(self.mine.hand({'tickets': ['1-14', '1-355']}), {'tickets': [{'key': '1-14', 'moved': True, 'why': None}, {'key': '1-355', 'moved': True, 'why': None}]})
        self.assertEqual(self.gitlab.moved, [(14, APP[2]), (355, APP[2])])

    def test_says_why_one_did_not(self):
        found = self.mine.hand({'tickets': ['1-14', '1-7']})['tickets']
        self.assertEqual([each['moved'] for each in found], [True, False])
        self.assertEqual(found[1]['why'], wb_handing.NOT_READY)
        self.gitlab.down = {'move'}
        self.assertEqual(self.mine.hand({'tickets': ['1-355']})['tickets'][0]['why'], 'GitLab says no.')

    def test_nothing_moves_when_the_testing_column_was_renamed(self):
        self.gitlab.boards = {1: ['Doing', 'QA']}
        with self.assertRaisesRegex(Conflict, 'The board changed'):
            self.mine.hand({'tickets': ['1-14', '1-355']})
        self.assertEqual(self.gitlab.moved, [])
        self.assertEqual(self.rows()[14]['columns']['testing'], 'QA')

    def test_only_tickets_on_your_list(self):
        for keys in ([], ['1-999']):
            with self.assertRaises(Conflict):
                self.mine.hand({'tickets': keys})


class ShapeTest(unittest.TestCase):
    """GitLab's GraphQL answer about one merge request, as the rules want it."""

    def test_a_merge_request(self):
        lena = {'username': 'lena', 'name': 'Lena Novak', 'bot': False}
        note = lambda at, system=False, action=None, who=lena: {'system': system, 'createdAt': at, 'author': who, 'systemNoteMetadata': action and {'action': action}}
        node = {'iid': '177', 'projectId': 1, 'state': 'opened', 'detailedMergeStatus': 'MERGEABLE', 'headPipeline': {'status': 'FAILED'}, 'author': None,
                'assignees': {'nodes': [{'username': 'me'}]}, 'webUrl': 'https://x/group/app/-/merge_requests/177',
                'reviewers': {'nodes': [{**lena, 'mergeRequestInteraction': {'reviewState': 'REQUESTED_CHANGES', 'approved': False, 'updatedAt': '2026-12-05T10:00:00Z'}}]},
                'discussions': {'nodes': [{'resolvable': False, 'resolved': False, 'notes': {'nodes': [note('2026-12-04T10:00:00Z', True, 'commit')]}},
                                          {'resolvable': False, 'resolved': False, 'notes': {'nodes': [note('2026-12-06T10:00:00Z', True, 'commit')]}},
                                          {'resolvable': False, 'resolved': False, 'notes': {'nodes': [note('2026-12-07T10:00:00Z', True, 'title')]}},
                                          {'resolvable': True, 'resolved': False, 'notes': {'nodes': [note('2026-12-05T09:00:00Z')]}}]}}
        found = wb_gitlab_facts.from_graphql(node)
        self.assertEqual((found['iid'], found['mergeStatus'], found['pipeline'], found['people'], found['author']['name']), (177, 'mergeable', 'failed', ['me'], 'Someone'))
        self.assertEqual(found['reviewers'], [{**lena, 'state': 'requested_changes', 'approved': False, 'since': '2026-12-05T10:00:00Z'}])
        self.assertEqual(found['threads'], [{'resolvable': True, 'resolved': False, 'notes': [{'who': lena, 'at': '2026-12-05T09:00:00Z'}]}])
        self.assertEqual(found['pushedAt'], '2026-12-06T10:00:00Z')
        self.assertEqual(wb_gitlab_facts.project_of(found), 'group/app')


if __name__ == '__main__':
    unittest.main()

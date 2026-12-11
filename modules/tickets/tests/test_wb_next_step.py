"""A ticket's state, next step, order and group: every row of the example table in docs/ticket-revamp/states.md (part 6), then
what the table doesn't show. Facts not named are none, as in the table."""

import unittest

import wb_next_step
import wb_ticket_list
import wb_ticket_state
from wb_merge_checks import stops
from wb_ticket_branch import own_merge_requests, seconds

ME = 'me'
APP = ['Development: In Progress', 'Code: Review', 'Testing: Staging Internal Track', 'Ready for Release Build', 'Testing: Prod Internal Track', 'Store: Review']
API = ['Development: In Progress']
MERGED_AT = '2026-12-01T10:00:00Z'


def person(name, username=None):
    return {'username': username or name.split()[0].lower(), 'name': name, 'bot': False}


YOU, LENA, TOM, SIPHO = person('Armand Riley', ME), person('Lena Novak'), person('Tom Baker'), person('Sipho Dlamini')
BOT = {**person('Project Bot'), 'bot': True}


def reviewer(who, state='unreviewed', approved=False, since='2026-12-05T10:00:00Z'):
    return {**who, 'state': state, 'approved': approved, 'since': since}


def approved(who):
    return reviewer(who, 'approved', True)


def thread(*people, at=5, resolvable=True, resolved=False):
    """Notes by these people, an hour apart from `at` o'clock on."""
    return {'resolvable': resolvable, 'resolved': resolved, 'notes': [{'who': who, 'at': f'2026-12-06T{at + n:02}:00:00Z'} for n, who in enumerate(people)]}


def mr(*reviewers, iid=177, branch='355-fix', state='opened', author=YOU, description='', status='mergeable', **more):
    return {'iid': iid, 'projectId': 1, 'state': state, 'sourceBranch': branch, 'targetBranch': 'develop', 'description': description,
            'mergedAt': MERGED_AT if state == 'merged' else None, 'author': author, 'people': [author['username']], 'draft': False,
            'mergeStatus': status, 'conflicts': False, 'needsRebase': False, 'autoMerge': False, 'pipeline': None, 'pushedAt': None, 'details': True,
            'reviewers': list(reviewers), 'approvedBy': [{key: each[key] for key in ('username', 'name', 'bot')} for each in reviewers if each['approved']],
            'threads': [], 'stops': stops(None, status, more.get('pipeline'), 1), **more}


def branch(name='355-fix', out=True, at=0):
    return {'name': name, 'checkedOut': out, 'ownCommitAt': at}


def merged(**more):
    return mr(iid=170, state='merged', **more)


def facts(*mrs, branches=(), card=None, columns=APP, clone=True, **more):
    ticket = {'projectId': 1, 'iid': 355, 'project': 'group/app', 'mergeRequests': list(mrs), 'branches': list(branches), 'clone': clone,
              'columns': columns, 'labels': ['Bug'] + ([card] if card else []), 'asks': False, 'works': False, 'conflicts': False, 'behind': 0,
              'unpushed': 0, 'uncommitted': 0, 'changed': True, 'filesToReview': 0, 'answered': 0, **more}
    return {**ticket, 'own': own_merge_requests(ticket)}


def worked_out(ticket):
    ticket = {**ticket, 'state': wb_ticket_state.state_of(ticket, ME)}
    ticket['next'] = wb_next_step.next_step(ticket, ME)
    return {**ticket, 'group': wb_ticket_list.group_of(ticket)}


def words(ticket):
    """(state, who, the line with its "+"), as the table writes them."""
    step = worked_out(ticket)['next']
    lines = [each['text'] for each in step['lines']]
    more = f' +{len(lines) - 1}' if len(lines) > 1 else ''
    who = f"{step['who']}{', stuck' if step['stuck'] else ''}" if step['who'] else ''
    return worked_out(ticket)['state'], who, (lines[0] if lines else '') + more


OLD = branch(at=seconds(MERGED_AT) - 60)
ASKED = reviewer(LENA, 'requested_changes')
SEEN = reviewer(LENA, 'reviewed')
PUSHED_SINCE = '2026-12-06T10:00:00Z'
EXAMPLES = {
    1: (facts(), 'assigned', 'you', 'Start it'),
    2: (facts(clone=False), 'assigned', 'you', 'Start it'),
    3: (facts(branches=[branch()], changed=False), 'progress', 'you', 'Nothing changed yet'),
    4: (facts(branches=[branch()], unpushed=2), 'progress', 'you', 'Push 2 commits'),
    5: (facts(branches=[branch(out=False)]), 'progress', 'you', 'Make the merge request'),
    6: (facts(mr(), changed=False), 'progress', 'you', 'Nothing changed yet'),
    7: (facts(mr()), 'progress', 'you', 'Assign a reviewer'),
    8: (facts(mr(), filesToReview=2), 'progress', 'you', '2 files to review'),
    9: (facts(mr(), conflicts=True, filesToReview=1), 'progress', 'you, stuck', 'Conflicts with develop +1'),
    10: (facts(mr(conflicts=True, status='conflict'), unpushed=1), 'progress', 'you', 'Push 1 commit'),
    11: (facts(mr(), conflicts=True, unpushed=1), 'progress', 'you, stuck', 'Conflicts with develop +1'),
    12: (facts(mr(), asks=True, conflicts=True, filesToReview=2), 'progress', 'you, stuck', 'Claude asks you something +2'),
    13: (facts(mr(pipeline='failed'), works=True), 'progress', 'claude', 'Claude is working'),
    14: (facts(mr(reviewer(LENA))), 'review', 'others', 'Waiting for Lena'),
    15: (facts(mr(reviewer(LENA), reviewer(TOM))), 'review', 'others', 'Waiting for Lena and Tom'),
    16: (facts(mr(reviewer(LENA), pipeline='failed')), 'review', 'you, stuck', 'Pipeline failed'),
    17: (facts(mr(reviewer(LENA), pipeline='failed'), unpushed=1), 'review', 'you', 'Push 1 commit'),
    18: (facts(mr(reviewer(LENA), pipeline='failed'), uncommitted=2), 'review', 'you, stuck', 'Pipeline failed +1'),
    19: (facts(mr(ASKED), filesToReview=1), 'review', 'you, stuck', 'Changes requested +1'),
    20: (facts(mr(ASKED), unpushed=2), 'review', 'you', 'Push 2 commits'),
    21: (facts(mr(ASKED, pushedAt=PUSHED_SINCE)), 'review', 'you', 'Ask Lena again'),
    22: (facts(mr(reviewer(LENA), approved(TOM), pipeline='failed', threads=[thread(TOM, at=9), thread(LENA, at=6)]), filesToReview=6, answered=3,
               uncommitted=2, unpushed=1), 'review', 'you, stuck', 'Answer Lena +5'),
    23: (facts(mr(SEEN, threads=[thread(LENA, YOU)])), 'review', 'others', 'Waiting for Lena'),
    24: (facts(mr(SEEN, threads=[thread(LENA)])), 'review', 'you, stuck', 'Answer Lena'),
    25: (facts(mr(approved(LENA))), 'review', 'you', 'Merge it'),
    26: (facts(mr(SEEN, threads=[thread(LENA, resolved=True)])), 'review', 'you', 'Merge it'),
    27: (facts(mr(SEEN, status='not_approved')), 'review', 'others', 'Waiting for Lena'),
    28: (facts(mr(approved(TOM), reviewer(LENA))), 'review', 'you', 'Merge it'),
    29: (facts(mr(approved(LENA), pipeline='running')), 'review', 'others', 'Pipeline running'),
    30: (facts(mr(approved(LENA), draft=True, status='draft_status')), 'review', 'you', 'Mark it ready'),
    31: (facts(mr(approved(LENA), status='locked_paths')), 'review', 'you', 'See what blocks it'),
    32: (facts(mr()), 'progress', 'you', 'Assign a reviewer'),
    33: (facts(mr(author=TOM, pipeline='failed')), 'progress', 'others', 'Waiting for Tom'),
    34: (facts(mr(reviewer(LENA), iid=180, author=TOM), mr()), 'progress', 'you', 'Assign a reviewer'),
    35: (facts(mr(branch='360-other', description='See also #355')), 'assigned', 'you', 'Start it'),
    36: (facts(mr(state='closed'), branches=[branch()]), 'progress', 'you', 'Make the merge request'),
    37: (facts(merged(), card='Code: Review'), 'merged', 'you', 'Hand it to testing'),
    38: (facts(merged()), 'merged', 'you', 'Hand it to testing'),
    39: (facts(merged(), card='Testing: Staging Internal Track'), 'merged', 'others', 'Waiting for testing'),
    41: (facts(merged(), columns=API), 'merged', 'you', 'Close it'),
    42: (facts(merged(), branches=[OLD], uncommitted=2), 'merged', 'you', 'Hand it to testing'),
    43: (facts(merged(), asks=True, uncommitted=2), 'merged', 'you, stuck', 'Claude asks you something'),
    44: (facts(merged(), mr()), 'progress', 'you', 'Assign a reviewer'),
    45: (facts(merged(), branches=[OLD, branch('355-again')], changed=False), 'progress', 'you', 'Nothing changed yet'),
    46: (facts(merged()), 'merged', 'you', 'Hand it to testing'),
    47: (facts(mr(reviewer(LENA)), filesToReview=None), 'review', '', ''),
    48: (facts(mr(reviewer(LENA), pipeline='failed'), filesToReview=None), 'review', 'you, stuck', 'Pipeline failed'),
    49: (facts(merged(), columns=None), 'merged', '', ''),
    50: (facts(mr(reviewer(LENA)), card='Store: Review'), 'review', 'others', 'Waiting for Lena'),
}


class ExamplesTest(unittest.TestCase):
    def test_every_row_of_the_table(self):
        for number, (ticket, *expected) in EXAMPLES.items():
            with self.subTest(example=number):
                self.assertEqual(words(ticket), tuple(expected))

    def test_40_past_testing_is_off_the_list(self):
        for card in ('Ready for Release Build', 'Testing: Prod Internal Track', 'Store: Review'):
            self.assertFalse(wb_ticket_list.is_listed(worked_out(facts(merged(), card=card))), card)
            self.assertIsNone(worked_out(facts(merged(), card=card))['group'])

    def test_every_row_is_here(self):
        self.assertEqual(sorted([*EXAMPLES, 40]), list(range(1, 51)))


class LinesTest(unittest.TestCase):
    def line(self, *args, **more):
        return words(facts(*args, **more))[2]

    def all_lines(self, *args, **more):
        return [each['text'] for each in worked_out(facts(*args, **more))['next']['lines']]

    def test_who_spoke_last_is_the_one_to_answer(self):
        self.assertEqual(self.line(mr(SEEN, threads=[thread(LENA, YOU, TOM)])), 'Answer Tom')

    def test_one_line_for_each_colleague_the_longest_waiting_first(self):
        threads = [thread(LENA, at=8), thread(TOM, at=6), thread(LENA, at=4), thread(SIPHO, at=5)]
        self.assertEqual(self.all_lines(mr(SEEN, threads=threads)), ['Answer Lena', 'Answer Sipho', 'Answer Tom'])

    def test_a_plain_comment_waits_until_you_write_anything_after_it(self):
        plain = thread(LENA, at=8, resolvable=False)
        self.assertEqual(self.line(mr(SEEN, threads=[plain])), 'Answer Lena')
        self.assertEqual(self.line(mr(SEEN, threads=[plain, thread(YOU, at=9, resolvable=False)])), 'Merge it')
        self.assertEqual(self.line(mr(SEEN, threads=[plain, thread(YOU, at=7, resolvable=False)])), 'Answer Lena')

    def test_bots_are_neither_answered_nor_reviewers(self):
        self.assertEqual(self.line(mr(reviewer(BOT), threads=[thread(BOT, resolvable=False)])), 'Assign a reviewer')
        self.assertEqual(self.line(mr(SEEN, threads=[thread(LENA, YOU, BOT, resolved=True)])), 'Merge it')

    def test_you_are_not_your_own_reviewer(self):
        self.assertEqual(words(facts(mr(approved(YOU))))[:2], ('progress', 'you'))

    def test_someone_elses_merge_request_asks_only_where_you_wrote(self):
        self.assertEqual(self.line(mr(author=TOM, conflicts=True, threads=[thread(LENA)]), filesToReview=3), 'Waiting for Tom')
        self.assertEqual(self.line(mr(author=TOM, threads=[thread(YOU, TOM)])), 'Answer Tom')
        self.assertEqual(self.line(mr(author=TOM), unpushed=1), 'Push 1 commit')

    def test_the_main_one_is_yours_also_as_its_assignee(self):
        self.assertEqual(self.line(mr(author=TOM, people=[ME, 'tom'])), 'Assign a reviewer')

    def test_asked_for_changes_by_two(self):
        both = [ASKED, reviewer(TOM, 'requested_changes', since='2026-12-07T10:00:00Z')]
        self.assertEqual(self.all_lines(mr(*both, pushedAt=PUSHED_SINCE)), ['Changes requested', 'Ask Lena again'])
        self.assertEqual(self.line(mr(*both, pushedAt='2026-12-08T10:00:00Z')), 'Ask Lena and Tom again')

    def test_behind_only_where_the_project_wants_it_up_to_date(self):
        self.assertEqual(self.line(mr(), behind=3), 'Assign a reviewer')
        self.assertEqual(words(facts(mr(needsRebase=True), behind=3))[1:], ('you, stuck', 'Behind develop'))
        self.assertEqual(self.line(mr(needsRebase=True), behind=0, unpushed=1), 'Push 1 commit')
        self.assertEqual(self.line(mr(needsRebase=True), clone=False), 'Behind develop')

    def test_without_a_clone_gitlab_says_whether_it_conflicts(self):
        self.assertEqual(self.line(mr(conflicts=True), clone=False), 'Conflicts with develop')

    def test_a_conflict_gitlab_knows_before_the_last_fetch(self):
        self.assertEqual(self.line(mr(conflicts=True)), 'Conflicts with develop')

    def test_a_merge_request_without_commits_doesnt_conflict(self):
        self.assertNotIn('Conflicts', self.line(mr(conflicts=True, commits=0)))

    def test_waiting_names_everyone_not_done(self):
        self.assertEqual(self.line(mr(reviewer(LENA), reviewer(TOM), reviewer(SIPHO))), 'Waiting for Lena, Tom and Sipho')
        self.assertEqual(self.line(mr(approved(TOM), reviewer(LENA), status='discussions_not_resolved')), 'Waiting for Lena')

    def test_full_names_when_two_share_a_first_name(self):
        other = person('Lena Smit', 'lsmit')
        self.assertEqual(self.line(mr(reviewer(LENA), reviewer(other))), 'Waiting for Lena Novak and Lena Smit')

    def test_set_to_merge_by_itself(self):
        self.assertEqual(self.line(mr(approved(LENA), autoMerge=True)), 'Pipeline running')

    def test_gitlab_checks_late(self):
        for status in ('checking', 'unchecked', 'preparing', 'approvals_syncing'):
            self.assertEqual(self.line(mr(approved(LENA), status=status)), 'Merge it', status)

    def test_an_approver_who_was_never_assigned_is_a_reviewer(self):
        self.assertEqual(words(facts(mr(approvedBy=[LENA]))), ('review', 'you', 'Merge it'))

    def test_a_cancelled_pipeline(self):
        self.assertEqual(self.line(mr(pipeline='canceled')), 'Pipeline cancelled')

    def test_one_is_one(self):
        self.assertEqual(self.all_lines(mr(), filesToReview=1, answered=1, uncommitted=1, unpushed=1),
                         ['1 file to review', 'Claude answered 1 comment', 'Commit 1 file', 'Push 1 commit'])


class NotKnownTest(unittest.TestCase):
    def test_each_fact_not_known_leaves_the_line_empty(self):
        for name in ('conflicts', 'filesToReview', 'answered', 'uncommitted', 'unpushed', 'changed'):
            with self.subTest(fact=name):
                self.assertEqual(words(facts(mr(), **{name: None})), ('progress', '', ''))

    def test_a_true_line_below_one_not_known_is_not_claimed_to_be_first(self):
        self.assertEqual(words(facts(mr(), filesToReview=None, unpushed=1))[2], '')

    def test_whether_a_push_fixes_it_has_to_be_known(self):
        self.assertEqual(words(facts(mr(pipeline='failed'), unpushed=None))[2], '')

    def test_a_merge_request_without_its_details_still_gives_the_state(self):
        seen = mr(reviewer(LENA), details=False)
        self.assertEqual(words(facts(seen, filesToReview=2)), ('review', '', ''))
        self.assertEqual(words(facts(seen, asks=True, filesToReview=2)), ('review', 'you, stuck', 'Claude asks you something +1'))

    def test_claude_is_known_whatever_else_is_not(self):
        self.assertEqual(words(facts(mr(details=False), works=True, filesToReview=None))[1:], ('claude', 'Claude is working'))


class ListTest(unittest.TestCase):
    def test_groups(self):
        for ticket, group in [(facts(mr()), 'yours'), (facts(mr(), works=True), 'claude'), (facts(mr(reviewer(LENA))), 'waiting'), (facts(), 'assigned'),
                              (facts(merged()), 'merged'), (facts(merged(), card=APP[2]), 'merged'), (facts(merged(), asks=True), 'yours'),
                              (facts(merged(), works=True), 'claude'), (facts(asks=True), 'yours'), (facts(works=True), 'claude'),
                              (facts(mr(), filesToReview=None), 'waiting'), (facts(merged(), columns=None), 'merged')]:
            with self.subTest(words=words(ticket)):
                self.assertEqual(worked_out(ticket)['group'], group)

    def test_order(self):
        tickets = [
            facts(asks=True), facts(mr(), conflicts=True), facts(mr(needsRebase=True), behind=1), facts(mr(pipeline='failed')), facts(mr(ASKED)),
            facts(mr(threads=[thread(LENA)])), facts(mr(), filesToReview=1), facts(mr(), answered=1), facts(mr(), uncommitted=1), facts(mr(), unpushed=1),
            facts(mr(ASKED, pushedAt=PUSHED_SINCE)), facts(mr(approved(LENA))), facts(mr(approved(LENA), draft=True, status='draft_status')), facts(mr()),
            facts(branches=[branch()]), facts(mr(), changed=False), facts(mr(approved(LENA), status='locked_paths')), facts(merged()),
            facts(merged(), columns=API), facts(), facts(mr(), works=True), facts(mr(reviewer(LENA)))]
        expected = [words(ticket)[2] for ticket in tickets]
        self.assertEqual(len(set(expected)), len(tickets))
        shuffled = sorted(map(worked_out, reversed(tickets)), key=wb_ticket_list.rank)
        self.assertEqual([ticket['next']['lines'][0]['text'] for ticket in shuffled], expected)

    def test_the_same_line_goes_by_number_then_project(self):
        tickets = [{**worked_out(facts()), 'iid': iid, 'project': project} for iid, project in [(3, 'b'), (9, 'b'), (9, 'a')]]
        self.assertEqual([(t['iid'], t['project']) for t in sorted(tickets, key=wb_ticket_list.rank)], [(9, 'a'), (9, 'b'), (3, 'b')])


if __name__ == '__main__':
    unittest.main()

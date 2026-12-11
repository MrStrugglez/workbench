"""The merge request's rules (docs/ticket-revamp/specs/merge-request.md): what blocks it and its heading, merging once, text and people that
overwrite nobody, and drafts that credit nobody."""

import unittest

import wb_mr_box
import wb_mr_drafts
import wb_mr_merging
import wb_mr_saving
from wb_merge_checks import checks_of, stops

NOTHING = {'files': 0, 'commits': 0}


def person(name, **more):
    approved = more.get('approved', False)
    return {'username': name.lower(), 'name': f'{name} Vogt', 'short': name, 'state': 'approved' if approved else 'unreviewed', 'approved': approved, 'done': approved, 'changes': False,
            'again': False, 'open': False, **more}


LENA, TOM = person('Lena'), person('Tom', approved=True)
WANTS = person('Lena', changes=True, state='requested_changes')


def check(**statuses):
    return [{'id': name, 'status': status} for name, status in statuses.items()]


def thread(resolved=False):
    return {'resolvable': True, 'resolved': resolved}


def mr(*reviews, checks=(), status='mergeable', pipeline='success', threads=(), **more):
    checks = list(checks)
    return {'state': 'opened', 'targetBranch': 'develop', 'commits': 3, 'pipeline': pipeline, 'autoMerge': False, 'threads': list(threads), 'reviews': list(reviews),
            'approvals': None, 'canMerge': True, 'stops': stops(checks, status, pipeline, sum(not each['resolved'] for each in threads)), **more}


def heading(found, work=NOTHING):
    return wb_mr_box.box(found, work)['heading']['text']


def lines(found):
    return [(each['text'], each['note']) for each in wb_mr_box.box(found, NOTHING)['lines']]


class ChecksTest(unittest.TestCase):
    def test_failed_and_warning_block_and_unused_ones_do_not(self):
        found = stops(checks_of([{'identifier': 'CONFLICT', 'status': 'SUCCESS'}, {'identifier': 'DRAFT_STATUS', 'status': 'FAILED'}, {'identifier': 'NOT_APPROVED', 'status': 'INACTIVE'},
                                 {'identifier': 'LOCKED_PATHS', 'status': 'WARNING'}]), 'draft_status', 'success', 0)
        self.assertEqual(found, {'checking': False, 'blocking': ['draft_status', 'locked_paths'], 'count': 2, 'waits': False})

    def test_each_open_thread_counts_and_requested_changes_count_with_approvals(self):
        checks = check(discussions_not_resolved='failed', not_approved='failed', requested_changes='failed', conflict='failed')
        self.assertEqual(stops(checks, 'conflict', None, 2)['count'], 4)
        self.assertEqual(stops(checks, 'conflict', None, 2)['blocking'], ['conflict', 'requested_changes', 'not_approved', 'discussions_not_resolved'])

    def test_still_checking_has_no_count(self):
        for checks, status in ((check(conflict='checking', draft_status='failed'), 'checking'), (None, 'unchecked'), (check(conflict='success'), 'checking')):
            found = stops(checks, status, None, 0)
            self.assertEqual((found['checking'], found['count']), (True, None))

    def test_a_running_pipeline_that_must_pass_is_not_a_blocker(self):
        for status in ('failed', 'checking'):
            self.assertEqual(stops(check(ci_must_pass=status), 'ci_still_running', 'running', 0), {'checking': False, 'blocking': [], 'count': 0, 'waits': True})
        self.assertEqual(stops(check(ci_must_pass='failed'), 'ci_must_pass', 'failed', 0)['count'], 1)

    def test_an_older_gitlab_says_one_reason(self):
        self.assertEqual(stops(None, 'mergeable', None, 0)['count'], 0)
        self.assertEqual(stops(None, 'broken_status', None, 0)['blocking'], ['conflict'])
        self.assertEqual(stops([], 'discussions_not_resolved', None, 3)['count'], 3)
        self.assertEqual(stops(None, 'ci_still_running', None, 0)['waits'], True)


class HeadingTest(unittest.TestCase):
    def test_the_first_that_matches_wins(self):
        blocked = {'checks': check(conflict='failed', discussions_not_resolved='failed'), 'threads': [thread(), thread()]}
        self.assertEqual(heading(mr(LENA, state='merged')), 'Merged into develop')
        self.assertEqual(heading(mr(LENA, state='closed')), 'Closed without merging')
        self.assertEqual(heading(mr(commits=0, checks=check(commits_status='failed'))), 'Nothing to merge yet')
        self.assertEqual(heading(mr(**blocked)), 'Ready for a review?')
        self.assertEqual(heading(mr(LENA, status='checking')), 'GitLab is still checking')
        self.assertEqual(heading(mr(LENA, **blocked)), 'Merge blocked: 3 things to clear')
        self.assertEqual(heading(mr(TOM, checks=check(draft_status='failed'))), 'Merge blocked: 1 thing to clear')
        self.assertEqual(heading(mr(LENA)), 'Waiting for Lena')
        self.assertEqual(heading(mr(LENA, TOM, checks=check(not_approved='failed'))), 'Waiting for Lena')
        self.assertEqual(heading(mr(TOM, checks=check(ci_must_pass='checking'), pipeline='running')), 'Only the pipeline is left')
        self.assertEqual(heading(mr(LENA, TOM), {'files': 0, 'commits': 1}), 'Ready, but some work isn’t in it')
        self.assertEqual(heading(mr(LENA, TOM)), 'Ready to merge')

    def test_blockers_are_listed_before_there_is_a_reviewer(self):
        found = wb_mr_box.box(mr(checks=check(draft_status='failed')), NOTHING)
        self.assertEqual((found['heading']['kind'], found['count'], [each['id'] for each in found['lines'] if each['needed']]), ('ask', 1, ['draft_status']))


class LinesTest(unittest.TestCase):
    def test_the_words_and_their_order(self):
        checks = check(need_rebase='failed', draft_status='failed', discussions_not_resolved='failed', requested_changes='failed', not_approved='failed', ci_must_pass='failed', conflict='failed',
                       locked_paths='failed', some_new_check='failed')
        found = mr(WANTS, TOM, checks=checks, pipeline='failed', failedAt='build', threads=[thread(), thread()], approvals={'required': 2, 'given': 1})
        self.assertEqual(lines(found), [('Conflicts with develop', ''), ('Pipeline failed at build', ''), ('Lena requested changes', '1 of 2 approvals, Tom approved'), ('2 open threads', ''),
                                        ('It’s still a draft', ''), ('GitLab wants develop merged in first', ''), ('It changes files somebody locked', ''), ('Some new check', '')])

    def test_what_is_not_needed_shows_and_does_not_count(self):
        found = mr(TOM, pipeline='failed', threads=[thread()])
        self.assertEqual(lines(found), [('Pipeline failed', 'not needed to merge'), ('Tom approved', ''), ('1 open thread', 'not needed to merge'), ('No conflicts with develop', '')])
        self.assertEqual(wb_mr_box.box(found, NOTHING)['count'], 0)

    def test_a_number_of_approvals_only_where_gitlab_wants_one(self):
        self.assertIn(('Tom approved, waiting for Lena', ''), lines(mr(TOM, LENA)))
        self.assertIn(('1 of 2 approvals', 'Tom approved, waiting for Lena'), lines(mr(TOM, LENA, checks=check(not_approved='failed'), approvals={'required': 2, 'given': 1})))
        self.assertIn(('Lena requested changes', 'Tom approved, not needed to merge'), lines(mr(WANTS, TOM)))

    def test_no_pipeline_where_one_must_pass(self):
        self.assertIn(('No pipeline has passed yet', ''), lines(mr(TOM, checks=check(ci_must_pass='failed'), pipeline=None)))
        self.assertIn(('No conflicts with develop, and every thread is resolved', ''), lines(mr(TOM, threads=[thread(True)])))


class MergeButtonTest(unittest.TestCase):
    def merge(self, *reviews, **more):
        return wb_mr_box.box(mr(*reviews, **more), NOTHING)['merge']

    def test_there_wherever_gitlab_allows_it(self):
        self.assertEqual(self.merge(TOM), {'now': True, 'auto': False, 'outlined': False, 'caution': '', 'set': False, 'why': None})
        self.assertEqual((self.merge()['outlined'], self.merge()['caution']), (True, 'Nobody has reviewed it.'))
        self.assertEqual((self.merge(LENA)['outlined'], self.merge(LENA)['caution']), (True, 'Lena hasn’t reviewed it.'))
        self.assertEqual((self.merge(WANTS)['outlined'], self.merge(WANTS)['caution']), (True, 'Lena requested changes.'))

    def test_not_while_blocked_checking_or_empty(self):
        self.assertIsNone(self.merge(TOM, checks=check(draft_status='failed')))
        self.assertIsNone(self.merge(TOM, status='unchecked'))
        self.assertIsNone(self.merge(TOM, commits=0))

    def test_with_a_pipeline_running(self):
        must = self.merge(TOM, checks=check(ci_must_pass='checking'), pipeline='running')
        self.assertEqual((must['now'], must['auto']), (False, True))
        may = self.merge(TOM, pipeline='running')
        self.assertEqual((may['now'], may['auto']), (True, True))
        self.assertTrue(self.merge(TOM, pipeline='running', autoMerge=True)['set'])

    def test_off_when_you_may_not(self):
        self.assertEqual(self.merge(TOM, canMerge=False)['why'], 'You can’t merge into develop. Ask a maintainer.')


class MergingTest(unittest.TestCase):
    SHA = 'a' * 40

    def run_merge(self, answer, *reads, **wanted):
        self.sent, self.read = [], list(reads)

        def send(payload):
            self.sent.append(payload)
            return answer
        return wb_mr_merging.merged(send, lambda: self.read.pop(0) if self.read else None, {'sha': self.SHA, **wanted})['outcome']

    def test_what_is_sent(self):
        self.run_merge({'mr': {'state': 'merged', 'autoMerge': False}}, squash=True, message=' All of it \n', remove=True)
        self.assertEqual(self.sent, [{'sha': self.SHA, 'squash': True, 'squash_commit_message': 'All of it', 'should_remove_source_branch': True}])
        self.run_merge({'mr': {'state': 'opened', 'autoMerge': True}}, auto=True, message='unused')
        self.assertEqual(self.sent, [{'sha': self.SHA, 'squash': False, 'should_remove_source_branch': False, 'auto_merge': True}])
        for sha in (None, '', 'HEAD'):
            with self.assertRaises(ValueError):
                wb_mr_merging.payload({'sha': sha})

    def test_every_answer_sends_once(self):
        opened, merged = {'state': 'opened', 'autoMerge': False}, {'state': 'merged', 'autoMerge': False}
        refused = lambda status, said='': {'status': status, 'said': said, 'unreached': False}
        silent = {'status': None, 'said': '', 'unreached': True}
        for answer, reads, outcome in (({'mr': merged}, [], 'merged'), (refused(409, 'SHA does not match HEAD of source branch: b'), [], 'moved'), (refused(405), [opened], 'refused'),
                                       (refused(405), [merged], 'merged'), (refused(403), [], 'forbidden'), (refused(401), [merged], 'merged'), (silent, [merged], 'merged'), (silent, [opened], 'checking'),
                                       (silent, [], 'checking'), (refused(502), [merged], 'merged'), ({'mr': opened}, [merged], 'merged')):
            with self.subTest(answer=answer, reads=reads):
                self.assertEqual(self.run_merge(answer, *reads), outcome)
                self.assertEqual(len(self.sent), 1)


class SavingTest(unittest.TestCase):
    def save(self, there, was, now, refuses=0, keeps=lambda text: text):
        self.written, left = [], [refuses]
        self.there = {'lockVersion': 4, **there}

        def write(fields, lock):
            if left[0]:
                left[0] -= 1
                return False
            self.written.append(fields)
            self.there.update({name: keeps(text) for name, text in fields.items()})
            return True
        return wb_mr_saving.save_text(lambda: dict(self.there), write, was, now)

    OLD, NEW = {'title': 'Old', 'description': 'One\n'}, {'title': 'Old', 'description': 'Two\n\n'}

    def test_only_what_changed_is_written(self):
        found = self.save(self.OLD, self.OLD, self.NEW)
        self.assertEqual((found['saved'], found['whole'], self.written), (True, True, [{'description': 'Two\n\n'}]))
        self.save(self.OLD, self.OLD, {**self.OLD, 'title': '  New '})
        self.assertEqual(self.written, [{'title': 'New'}])
        self.assertTrue(self.save(self.OLD, self.OLD, self.OLD)['saved'])
        self.assertEqual(self.written, [])

    def test_text_someone_else_changed_is_never_overwritten(self):
        theirs = {**self.OLD, 'description': 'Theirs'}
        found = self.save(theirs, self.OLD, self.NEW)
        self.assertEqual((found['saved'], found['clash'], self.written), (False, theirs, []))
        # Theirs is in what you didn't touch: yours is saved, and theirs stays.
        found = self.save({**self.OLD, 'title': 'Theirs'}, self.OLD, self.NEW)
        self.assertEqual((found['saved'], found['text']['title']), (True, 'Theirs'))

    def test_gitlab_refusing_the_version_reads_again(self):
        self.assertTrue(self.save(self.OLD, self.OLD, self.NEW, refuses=1)['saved'])
        self.assertFalse(self.save(self.OLD, self.OLD, self.NEW, refuses=9)['saved'])
        self.assertEqual(self.written, [])

    def test_a_cut_description_is_told(self):
        self.assertFalse(self.save(self.OLD, self.OLD, self.NEW, keeps=lambda text: text[:2])['whole'])

    def test_line_ends_are_not_a_change(self):
        found = self.save({**self.OLD, 'description': 'One\r\n'}, self.OLD, self.NEW)
        self.assertTrue(found['saved'])

    def test_others_people_stay(self):
        self.assertEqual(wb_mr_saving.applied([1, 9], [1], [2]), [9, 2])
        self.assertEqual(wb_mr_saving.applied([9], [], [2, 9]), [9, 2])
        self.assertEqual(wb_mr_saving.applied([], [1], [1]), [])

    def test_where_the_card_goes(self):
        self.assertEqual([wb_mr_saving.card_step(was, now) for was, now in (([], [1]), ([1], []), ([1], [2]), ([], []))], ['review', 'progress', None, None])

    def test_draft_comes_off_a_title(self):
        self.assertEqual([wb_mr_saving.without_draft(title) for title in ('Draft: Draft: Fix', '[DRAFT] Fix', 'Drafting board')], ['Fix', 'Fix', 'Drafting board'])


class DraftTest(unittest.TestCase):
    def test_title_and_description(self):
        self.assertEqual(wb_mr_drafts.draft_from('Title: Fall back\n\nRelated to #355\n\n- One', 'Old'), {'title': 'Fall back', 'description': 'Related to #355\n\n- One'})
        self.assertEqual(wb_mr_drafts.draft_from('```\n**Title:** `Fall back`\n\nText\n```', 'Old'), {'title': 'Fall back', 'description': 'Text'})
        self.assertEqual(wb_mr_drafts.draft_from('Titles are trimmed now', 'Old'), {'title': 'Old', 'description': 'Titles are trimmed now'})
        self.assertIsNone(wb_mr_drafts.draft_from('Title: Only that', 'Old'))

    def test_nobody_is_credited(self):
        text = 'Title: Fix\n\n- One\n\n🤖 Generated with [Claude Code](https://x)\n\nCo-Authored-By: Claude <noreply@anthropic.com>\nWritten by an AI'
        self.assertEqual(wb_mr_drafts.draft_from(text, '')['description'], '- One')
        self.assertEqual(wb_mr_drafts.uncredited('Fix it\n\nCo-authored-by: Lena Vogt <lena@x>'), 'Fix it\n\nCo-authored-by: Lena Vogt <lena@x>')


if __name__ == '__main__':
    unittest.main()

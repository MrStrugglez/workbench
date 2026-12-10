"""Starting a ticket, the rules: the steps and their order, what's offered when, names that are taken, and what Undo it all may remove."""

import unittest

from wb_start_names import LONGEST, NotStarted, check_free, check_name, cleaned, suggested
from wb_start_steps import NOT_NEEDED, ORDER, UNKNOWN, Refused, card_is_there, run_steps, status, steps_for, with_steps
from wb_start_undo import NotUndone, to_remove

COLUMNS = ['Development: In Progress', 'Code: Review', 'Testing: Staging']


def start(way='all', column='Development: In Progress', **more):
    return {'way': way, 'steps': steps_for(way, column), 'worked': [], 'failed': {}, 'left': False, 'finished': False, 'made': {}, 'repo': '/clone', 'tip': 'aaa', **more}


class Hands:
    """`there`: the steps done already. refuses: {step: what's said}. setup: how many looks the worktree's setup still takes."""

    def __init__(self, there=(), refuses=None, setup=0, again_at=None, not_needed=()):
        self.there, self.refuses, self.setup, self.again_at, self.not_needed = set(there), refuses or {}, setup, again_at, not_needed
        self.did = []

    def is_done(self, step):
        return step in self.there

    def do(self, step):
        self.did.append(step)
        if step in self.refuses:
            raise Refused(self.refuses[step], 'gitlab')
        if step in self.not_needed:
            return NOT_NEEDED
        self.there.add(step)

    def is_ready(self, step):
        return step != 'claude' or self.setup == 0

    def wait(self):
        self.setup -= 1

    def is_asked_again(self):
        if self.again_at == self.setup:
            self.refuses, self.again_at = {}, None
            return True
        return False


def ran(started, hands):
    run_steps(started, hands, lambda: None)
    return started


class StepsTest(unittest.TestCase):
    def test_each_way_has_the_steps_of_the_table(self):
        self.assertEqual(steps_for('all', 'Doing'), ['branch', 'folder', 'claude', 'push', 'mr', 'card'])
        self.assertEqual(steps_for('only', 'Doing'), ['branch', 'folder', 'push', 'mr', 'card'])
        self.assertEqual(steps_for('own', 'Doing'), ['branch', 'folder', 'claude'])

    def test_the_card_isnt_a_step_without_its_column_and_is_while_the_board_isnt_known(self):
        self.assertNotIn('card', steps_for('all', None))
        self.assertIn('card', steps_for('all', UNKNOWN))

    def test_gitlabs_steps_come_after_your_own_words(self):
        self.assertEqual(with_steps(start('own'), ('push', 'mr', 'card'), UNKNOWN), list(ORDER))

    def test_runs_in_order_this_mac_first(self):
        hands = Hands()
        self.assertTrue(ran(start(), hands)['finished'])
        self.assertEqual(hands.did, list(ORDER))

    def test_what_is_there_isnt_done_again(self):
        hands = Hands(there=('branch', 'folder', 'push'))
        ran(start(), hands)
        self.assertEqual(hands.did, ['claude', 'mr', 'card'])

    def test_a_refusal_by_gitlab_stops_its_steps_and_never_claude(self):
        for step in ('push', 'mr', 'card'):
            for setup in (0, 2):
                hands = Hands(refuses={step: '403 Forbidden'}, setup=setup)
                started = ran(start(), hands)
                self.assertIn('claude', started['worked'])
                self.assertEqual(hands.did[-1 if setup == 0 else -2], step)
                self.assertEqual(started['failed'], {step: {'said': '403 Forbidden', 'kind': 'gitlab'}})

    def test_gitlabs_steps_go_on_while_the_setup_runs(self):
        hands = Hands(setup=2)
        ran(start(), hands)
        self.assertEqual(hands.did, ['branch', 'folder', 'push', 'mr', 'card', 'claude'])

    def test_try_again_while_claude_waits_for_the_setup(self):
        hands = Hands(refuses={'mr': 'no'}, setup=3, again_at=2)
        started = ran(start(), hands)
        self.assertEqual(hands.did, ['branch', 'folder', 'push', 'mr', 'mr', 'card', 'claude'])
        self.assertTrue(started['finished'])

    def test_without_a_branch_or_folder_nothing_else_is_done(self):
        for step in ('branch', 'folder'):
            hands = Hands(refuses={step: 'no'})
            ran(start(), hands)
            self.assertEqual(hands.did[-1], step)

    def test_claude_failing_doesnt_stop_what_needs_him(self):
        self.assertEqual(ran(start(), Hands(refuses={'claude': 'not installed'}))['worked'], ['branch', 'folder'])

    def test_a_card_without_a_column_turns_out_not_to_be_a_step(self):
        started = ran(start(column=UNKNOWN), Hands(not_needed=('card',)))
        self.assertEqual((started['finished'], started['steps'][-1]), (True, 'mr'))

    def test_the_card_is_there_once_its_in_its_column_or_was_moved_on(self):
        self.assertFalse(card_is_there(COLUMNS, ['Bug'], None))
        self.assertTrue(card_is_there(COLUMNS, ['Development: In Progress'], None))
        self.assertTrue(card_is_there(COLUMNS, ['Testing: Staging'], None), 'moved on since')
        self.assertFalse(card_is_there(COLUMNS, ['Testing: Staging'], 'Testing: Staging'), 'it was there before: starting again brings it back')


class StatusTest(unittest.TestCase):
    def failed(self, step, worked, way='all', **more):
        return start(way, worked=list(worked), failed={step: {'said': 'no', 'kind': 'gitlab'}}, **more)

    def test_while_it_runs(self):
        found = status(start(worked=['branch']), {}, {'step': 'folder', 'waits': False})
        self.assertEqual((found['phase'], found['done'], found['offers']), ('running', 1, []))
        self.assertEqual([each['state'] for each in found['steps']], ['done', 'run', 'wait', 'wait', 'wait', 'wait'])

    def test_a_refused_merge_request_before_claude_and_after(self):
        before = status(self.failed('mr', ['branch', 'folder', 'push'], 'only'), {}, undoable=True)
        self.assertEqual((before['phase'], before['stuck']['step'], before['offers']), ('failed', 'mr', ['again', 'leave', 'undo']))
        after = status(self.failed('mr', ['branch', 'folder', 'claude', 'push']), {}, undoable=False)
        self.assertEqual(after['offers'], ['again', 'leave'])

    def test_refused_while_claude_waits_for_the_setup_only_try_again(self):
        self.assertEqual(status(self.failed('mr', ['branch', 'folder', 'push']), {}, {'step': 'claude', 'waits': True}, True)['offers'], ['again'])

    def test_without_a_folder_it_cant_be_left(self):
        self.assertEqual(status(self.failed('folder', ['branch']), {}, undoable=True)['offers'], ['again', 'undo'])

    def test_cut_off_halfway_the_missing_steps_are_offered_as_git_and_gitlab_have_them(self):
        found = status(start(worked=['branch']), {'branch': True, 'folder': True, 'claude': False, 'push': True, 'mr': False}, undoable=True)
        self.assertEqual((found['phase'], found['missing'], found['offers']), ('halfway', ['claude', 'mr', 'card'], ['again', 'leave', 'undo']))

    def test_left_own_and_ready(self):
        self.assertEqual(status(start(worked=['branch', 'folder', 'claude', 'push'], left=True), {})['offers'], ['again'])
        self.assertEqual(status(start('own', worked=list(ORDER[:3])), {})['offers'], ['share'])
        self.assertEqual(status(start(worked=list(ORDER)), {})['phase'], 'ready')


class NamesTest(unittest.TestCase):
    def test_the_name_filled_in(self):
        self.assertEqual(suggested(355, 'fix-the-login', set()), '355-fix-the-login')
        self.assertEqual(suggested(355, 'fix-the-login', {'355-fix-the-login', '355-fix-the-login-2'}), '355-fix-the-login-3')
        self.assertEqual(suggested(355, '', set()), '355')
        self.assertLessEqual(len(suggested(355, 'long-word' * 40, set())), LONGEST + 5)
        self.assertTrue(suggested(355, 'word-' * 40, set()).endswith('-word'))

    def test_spaces_become_dashes(self):
        self.assertEqual(cleaned('  355 fix  the login '), '355-fix-the-login')

    def refusal(self, act, *args, **more):
        with self.assertRaises(NotStarted) as refused:
            act(*args, **more)
        return refused.exception

    def test_a_name_git_refuses_none_or_one_for_another_ticket(self):
        self.refusal(check_name, '', 355, False)
        self.refusal(check_name, '355-a..b', 355, False)
        self.assertIn('#356', str(self.refusal(check_name, '356-fix', 355, True)))
        check_name('login', 355, True)

    def test_a_taken_name(self):
        taken = dict(own=set(), merged=set(), use=False)
        check_free('355-fix', 355, None, None, **taken)
        self.assertTrue(self.refusal(check_free, '355-fix', 355, 'aaa', None, **taken).use, 'the ticket\'s own: it can be used')
        self.assertIn('on this Mac', str(self.refusal(check_free, 'fix', 355, None, 'aaa', **taken)))
        self.assertFalse(self.refusal(check_free, 'fix', 355, 'aaa', None, **{**taken, 'use': True}).use, 'not its own: never used')
        self.assertFalse(self.refusal(check_free, '355-fix', 355, 'aaa', None, own=set(), merged={'355-fix'}, use=True).use, 'merged: that work is done')
        check_free('355-fix', 355, 'aaa', 'aaa', own=set(), merged=set(), use=True)


class UndoTest(unittest.TestCase):
    made = {'branch': True, 'worktree': '/wt', 'remote': True}
    facts = {'claude': False, 'mr': None, 'changes': [], 'settingUp': False, 'branch': 'aaa', 'remote': 'aaa', 'ownCommits': 0, 'holds': '/wt'}

    def of(self, made=None, **facts):
        return to_remove(start(made=self.made if made is None else made), {**self.facts, **facts})

    def test_all_it_made_gitlab_first(self):
        self.assertEqual(self.of(), ['remote', 'worktree', 'branch'])

    def test_only_what_it_made_and_is_there(self):
        self.assertEqual(self.of({**self.made, 'remote': False}), ['worktree', 'branch'])
        self.assertEqual(self.of({'worktree': '/wt'}), ['worktree'])
        self.assertEqual(self.of(remote=None, holds=None), ['branch'])
        self.assertEqual(self.of({'branch': True, 'clone': {'branch': 'develop'}}, holds='/clone'), ['clone', 'branch'])

    def test_one_sign_of_use_and_everything_stays(self):
        for facts in ({'claude': True}, {'mr': 88}, {'changes': ['a.txt changed']}, {'settingUp': True}, {'remote': 'bbb'}, {'branch': 'bbb'},
                      {'ownCommits': 1}, {'holds': '/elsewhere'}):
            with self.subTest(facts), self.assertRaises(NotUndone):
                self.of(**facts)


if __name__ == '__main__':
    unittest.main()

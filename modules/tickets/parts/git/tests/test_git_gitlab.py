"""Pushing, fetching and what's counted, against a made-up GitLab."""

import os
import shutil
import threading
import unittest
from unittest import mock

import wb_git_acts
import wb_git_turn
from git_folders import BRANCHES, LINES, GitCase
from tests.helpers import commit, write
from wb_git_authors import assistant_in, refusal, without_assistant
from wb_git_facts import branch_facts


class PushTest(GitCase):
    def setUp(self):
        super().setUp()
        self.pushed = []
        self.app.slots.fill('ticket.pushed', lambda *what: self.pushed.append(what), 'test')
        write(self.folder, 'a.txt', 'mine\n')
        self.mine = commit(self.folder, 'Mine')

    def on_gitlab(self, branch='355-cover'):
        return self.git(self.origin, 'rev-parse', branch)

    def test_the_commit_that_was_shown_goes_and_nothing_newer(self):
        state = self.look()
        write(self.folder, 'a.txt', 'newer\n')
        commit(self.folder, 'Newer')
        done = self.acts.push(self.shown(state, commit=state['head']))
        self.assertEqual((self.on_gitlab(), done['pushed'], done['facts']['toPush']), (self.mine, 1, 1))
        self.assertEqual(self.pushed, [('group/app', '355-cover', None)])
        self.assertEqual(self.git(self.folder, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/355-cover')

    def test_a_branch_without_commits_of_its_own_can_go(self):
        self.assertEqual(self.look(356)['toPush'], 0)
        self.assertIsNone(self.look(356)['off']['push'])

    def test_gitlab_has_more_and_nothing_is_forced(self):
        self.acts.push(self.shown(commit=self.mine))
        self.assertEqual(self.look()['off']['push'], 'All pushed')
        theirs = self.someone_pushes('355-cover', 'b.txt', 'theirs\n')
        write(self.folder, 'a.txt', 'newer\n')
        commit(self.folder, 'Newer')
        self.assertEqual(self.refused(self.acts.push, self.shown(commit=self.look()['head'])), "GitLab has 1 commit you don't.")
        self.assertEqual((self.on_gitlab(), self.look()['toPull'], self.look()['off']['push']), (theirs, 1, 'Pull first'))

    def test_gitlabs_own_words_when_it_refuses(self):
        hook = os.path.join(self.origin, 'hooks', 'pre-receive')
        with open(hook, 'w', encoding='utf-8') as file:
            file.write('#!/bin/sh\necho "You are not allowed to push to this branch." >&2\nexit 1\n')
        os.chmod(hook, 0o755)
        self.assertEqual(self.refused(self.acts.push, self.shown(commit=self.mine)), 'You are not allowed to push to this branch.')
        self.assertEqual(self.pushed, [])

    def test_gitlab_away_keeps_the_commit(self):
        self.git(self.clone, 'remote', 'set-url', 'origin', 'ssh://git@127.0.0.1:1/x.git')
        write(self.folder, 'b.txt', 'more\n')
        done = self.commit('b.txt', push=True)
        self.assertIn("Can't reach", done['pushError']['message'])
        self.assertEqual((done['facts']['toPush'], self.paths()), (2, []))
        self.assertIn("Can't reach", self.refused(self.acts.fetch, self.ids))
        self.assertIn("Can't reach", self.refused(self.acts.merge, self.shown()))

    def test_commit_and_push_in_one(self):
        write(self.folder, 'b.txt', 'more\n')
        done = self.commit('b.txt', push=True)
        self.assertEqual((done['pushed'], self.on_gitlab(), done['facts']['toPush']), (2, done['commit'], 0))

    def test_a_merge_of_the_base_counts_as_one(self):
        self.acts.push(self.shown(commit=self.mine))
        for number in range(3):
            self.someone_pushes('develop', 'b.txt', f'{number}\n')
        self.acts.fetch(self.ids)
        self.assertEqual(self.look()['behind'], 3)
        self.assertEqual(self.acts.merge(self.shown())['facts']['toPush'], 1)

    def test_a_merged_ticket_shows_no_counts(self):
        self.app.tickets.merged = {'projectId': 101, 'iid': 9, 'webUrl': '', 'title': '', 'mergedAt': None}
        self.someone_pushes('develop', 'b.txt', 'x\n')
        self.git(self.clone, 'fetch', '-q')
        state = self.look()
        self.assertEqual((state['toPush'], state['toPull'], state['behind'], state['off']['push'], state['off']['merge']), (0, 0, 0, 'Merged', 'Merged'))

    def test_an_assistant_as_author_is_not_pushed(self):
        write(self.folder, 'a.txt', 'again\n')
        made = commit(self.folder, 'Again\n\nCo-Authored-By: Claude <noreply@anthropic.com>')
        self.assertEqual(self.refused(self.acts.push, self.shown(commit=made)), f'{made[:7]} names Claude as an author. Undo it, or ask for it to be reworded.')
        write(self.folder, 'b.txt', 'x\n')
        self.assertIn('names Claude', self.refused(self.commit, 'b.txt', description='Co-authored-by: Claude Code <x@y.z>'))

    def test_the_facts_of_my_tickets_agree_with_the_screen(self):
        self.someone_pushes('develop', 'a.txt', 'theirs\n')
        self.git(self.clone, 'fetch', '-q')
        write(self.folder, 'b.txt', 'x\n')
        self.assertEqual(branch_facts(self.app.tickets.locate(101, 355)), {'uncommitted': 1, 'unpushed': 1, 'behind': 1, 'conflicts': True, 'changed': True})

    def test_the_time_of_a_fetch_that_worked(self):
        self.acts.fetch(self.ids)
        before = self.look()['fetchedAt']
        shutil.move(self.origin, f'{self.origin}-away')
        self.refused(self.acts.fetch, self.ids)
        self.assertEqual(self.look()['fetchedAt'], before)


class GuardTest(GitCase):
    def setUp(self):
        super().setUp()
        write(self.folder, 'a.txt', 'mine\n')
        self.someone_pushes('develop', 'b.txt', 'theirs\n')
        self.git(self.clone, 'fetch', '-q')

    def test_while_claude_works_committing_goes_and_what_changes_files_does_not(self):
        self.chat(self.folder, 'working')
        off = self.look()['off']
        self.assertEqual((off['commit'], off['push']), (None, None))
        for act in ('merge', 'restore', 'lend', 'remove'):
            self.assertEqual(off[act], 'Claude is working here. Stop it or let it finish first.')
        self.commit('a.txt')

    def test_what_changes_files_compares_what_was_shown(self):
        state = self.look()
        write(self.folder, 'a.txt', 'typed by another program\n')
        self.assertEqual(self.refused(self.acts.merge, self.shown(state)), 'The files changed since you looked. Look again.')

    def test_a_task_refuses_a_merge_and_an_app_does_not(self):
        running = [{'what': 'The task Generate', 'kind': 'task', 'refuses': ['merge', 'pull']}]
        self.app.slots.fill('folder.busy', lambda folder: running if folder == self.folder else [], 'run')
        self.assertEqual(self.look()['off']['merge'], 'The task Generate is running here. Stop it first.')
        running[0]['refuses'] = ['lend']
        self.assertIsNone(self.look()['off']['merge'])

    def test_one_at_a_time_per_clone_and_the_page_keeps_the_last_state(self):
        shown = self.acts.looks.facts(self.ids)
        with mock.patch.object(wb_git_turn, 'WAIT_SECONDS', 0.1), mock.patch.object(wb_git_turn.turn.__wrapped__, '__defaults__', ('files', 0.1)):
            started, release = threading.Event(), threading.Event()

            def hold():
                with wb_git_turn.turn(self.clone, 'merge'):
                    started.set()
                    release.wait(20)

            holder = threading.Thread(target=hold)
            holder.start()
            started.wait(20)
            try:
                self.assertIn('Git is still busy', self.refused(self.commit, 'a.txt'))
                self.assertEqual(self.acts.looks.facts(self.ids), {**shown, 'acting': 'merge'})
            finally:
                release.set()
                holder.join()
        self.commit('a.txt')

    def test_a_turn_ends_also_when_what_it_was_for_fails(self):
        with self.assertRaises(ValueError), wb_git_turn.turn(self.clone, 'merge'):
            raise ValueError
        self.assertIsNone(wb_git_turn.doing(self.clone))

    def test_a_merge_someone_started_shows(self):
        commit(self.folder, 'Mine')
        self.git(self.folder, 'merge', '--no-commit', '--no-ff', 'origin/develop')
        state = self.look()
        self.assertEqual((state['operation'], state['off']['merge'], state['off']['push'], state['off']['commit']),
                         ({'kind': 'merge', 'ours': False, 'unresolved': 0}, 'Merging now', 'After the merge', 'Finish the merge first'))


class HandsTest(GitCase):
    def test_commit_and_push_is_told_until_its_turn_ends(self):
        write(self.folder, 'a.txt', 'mine\n')
        done = self.hands.hand(self.shown(job='commit'))
        self.assertEqual((self.app.said, done['facts']['handed']), (['Commit the uncommitted work in sensible commits, then push.'], True))
        chat = self.app.chats.chats[done['chatId']]
        chat.events.append({'kind': 'turn_end'})
        self.assertFalse(self.look()['handed'])

    def test_a_conflicting_merge_is_handed_over(self):
        write(self.folder, 'a.txt', LINES.replace('line 3\n', 'mine\n'))
        commit(self.folder, 'Mine')
        self.someone_pushes('develop', 'a.txt', LINES.replace('line 3\n', 'theirs\n'))
        self.acts.fetch(self.ids)
        self.hands.hand(self.shown(job='merge'))
        self.assertEqual(self.app.said, ["Resolve the conflicts of merging develop, keeping what both sides meant. Ask me when it isn't clear. Don't commit the merge."])
        self.assertEqual(self.look()['merging']['unresolved'], 1)

    def test_a_draft_is_of_the_ticked_files_as_shown(self):
        write(self.folder, 'a.txt', 'ticked change\n')
        write(self.folder, 'b.txt', 'other change\n')
        with mock.patch('wb_git_hands.one_shot', return_value='Change it\n\nWhy.\n\nCo-Authored-By: Claude <noreply@anthropic.com>') as asked:
            self.assertEqual(self.hands.draft(self.shown(paths=['a.txt'])), {'message': 'Change it', 'description': 'Why.'})
        self.assertIn('ticked change', asked.call_args[0][0])
        self.assertNotIn('other change', asked.call_args[0][0])


class HistoryTest(GitCase):
    def test_two_lanes_down_to_where_the_branch_starts(self):
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        self.someone_pushes('develop', 'b.txt', 'theirs\n', 'Theirs')
        self.merge()
        self.someone_pushes('develop', 'b.txt', 'later\n', 'Later')
        self.acts.fetch(self.ids)
        found = self.pages.history(self.ids)
        rows = {row['subject']: row for row in found['rows']}
        order = [row['subject'] for row in found['rows']]
        merge = "Merge remote-tracking branch 'origin/develop' into 355-cover"
        self.assertEqual({name: row['lane'] for name, row in rows.items()}, {'Later': 'base', merge: 'own', 'Theirs': 'base', 'Mine': 'own', 'First': 'before'})
        self.assertLess(order.index(merge), order.index('Theirs'))
        self.assertEqual((order[-1], rows['First']['starts'], found['older']), ('First', True, False))
        self.assertEqual((rows['Mine']['pushed'], rows['Theirs']['pushed'], rows['Later']['names'][0]['name']), (False, True, 'origin/develop'))
        self.assertEqual(self.pages.commit({**self.ids, 'id': rows[merge]['id']})['files'], [])
        self.assertEqual([each['path'] for each in self.pages.commit({**self.ids, 'id': rows['Mine']['id']})['files']], ['a.txt'])
        self.assertEqual([row['subject'] for row in self.pages.incoming(self.ids)['rows']], ['Later'])

    def test_a_commit_says_whether_it_is_on_gitlab(self):
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        mine = {**self.ids, 'id': self.git(self.folder, 'rev-parse', 'HEAD')}
        self.assertFalse(self.pages.commit(mine)['pushed'])
        self.git(self.folder, 'push', '-q', 'origin', BRANCHES[355])
        self.assertTrue(self.pages.commit(mine)['pushed'])

    def test_a_merged_tickets_history_begins_at_the_commit_it_became(self):
        write(self.folder, 'a.txt', 'mine\n')
        commit(self.folder, 'Mine')
        self.someone_pushes('develop', 'a.txt', 'mine\n', 'Squashed')
        self.acts.fetch(self.ids)
        squashed = self.git(self.clone, 'rev-parse', 'origin/develop')
        self.someone_pushes('develop', 'b.txt', 'later\n', 'Later')
        self.acts.fetch(self.ids)
        self.app.tickets.merged = {'projectId': 101, 'iid': 9, 'webUrl': '', 'title': '', 'mergedAt': None}
        subjects = lambda **more: {row['subject'] for row in self.pages.history({**self.ids, **more})['rows']}
        self.assertEqual(subjects(upto=squashed), {'Squashed', 'Mine', 'First'})
        self.assertEqual(subjects(), {'Later', 'Squashed', 'Mine', 'First'})
        self.assertEqual(subjects(upto='f' * 40), {'Later', 'Squashed', 'Mine', 'First'})

    def test_older_commits_come_thirty_at_a_time(self):
        for number in range(40):
            self.git(self.clone, 'commit', '-q', '--allow-empty', '-m', f'Old {number}')
        self.git(self.clone, 'push', '-q', 'origin', 'develop')
        self.git(self.folder, 'merge', '-q', 'develop')
        first, more = self.pages.history(self.ids), self.pages.history({**self.ids, 'more': '1'})
        self.assertEqual((len(first['rows']), first['older'], len(more['rows']), more['older']), (1, True, 31, True))
        self.assertEqual(len(self.pages.history({**self.ids, 'more': '2'})['rows']), 41)


class AuthorsTest(unittest.TestCase):
    def test_who_is_not_a_person(self):
        for line in ('Co-Authored-By: Claude <noreply@anthropic.com>', 'co-authored-by: Claude Opus 4.5 <x@y.z>', 'Co-authored-by: Gloop <g@x.y>', 'Co-authored-by: AI <a@b.c>',
                     '🤖 Generated with [Claude Code](https://claude.com/claude-code)', 'Co-authored-by: Somebody <noreply@anthropic.com>'):
            self.assertIsNotNone(assistant_in(f'Fix it\n\n{line}'), line)
        for line in ('Co-authored-by: Claude Dupont <claude@example.com>', 'Show what Claude says in the chat', 'Claude: stop the chat', 'Co-authored-by: Aida <a@b.c>',
                     'Cards generated with AI show a label', 'Covers made by Claude Dupont'):
            self.assertIsNone(assistant_in(f'Fix it\n\n{line}'), line)
        self.assertEqual(without_assistant('Fix\n\nWhy\n\nCo-Authored-By: Claude <noreply@anthropic.com>'), 'Fix\n\nWhy')

    def test_an_author_too(self):
        self.assertIn('names Claude', refusal([{'id': 'e93d5b8aaaa', 'author': 'Claude <noreply@anthropic.com>', 'message': 'x'}]))
        self.assertIsNone(refusal([{'id': 'e93d5b8aaaa', 'author': 'Claude Martin <cm@example.com>', 'message': 'x'}]))

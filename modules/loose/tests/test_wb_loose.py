"""Loose ends: a clone's uncommitted changes and commits that are only here are your unfinished work, MRs waiting for
your review come from GitLab, and a branch untouched for a month whose work is all on GitLab is a leftover that can be
deleted (and only such a branch is). A chat untouched for a week can be cleared, unless its ticket is still yours and open."""

import json
import os
import tempfile
import time
import unittest
from unittest import mock

import wb_chats
import wb_gitlab
import wb_loose
from tests.helpers import commit, make_repo, run_git, write

DAY_MS = 24 * 3600 * 1000
MONTHS_AGO = time.strftime('%Y-%m-%dT%H:%M:%S', time.localtime(time.time() - 60 * 24 * 3600))
REVIEWS = {'currentUser': {'reviewRequestedMergeRequests': {'nodes': [{
    'iid': 3, 'title': 'Tidy', 'webUrl': 'https://gitlab.example/group/app/-/merge_requests/3', 'draft': False,
    'createdAt': '2026-12-01T10:00:00Z', 'project': {'fullPath': 'group/app'}, 'author': {'name': 'Sam'},
    'reviewers': {'nodes': [{'username': 'me', 'mergeRequestInteraction': {'reviewState': 'UNREVIEWED', 'approved': False}}]},
}]}}}


class Service:
    def __init__(self, clone, root):
        self.clone, self.worktrees_root = clone, root

    def by_project(self):
        return {'group/app': self.clone}

    def root(self):
        return self.worktrees_root


class FakeApp:
    def __init__(self, service, chats):
        self.found = service
        self.chats = chats

    def service(self, name):
        assert name in ('repos', 'worktrees')
        return self.found


class LooseEndsTest(unittest.TestCase):
    def setUp(self):
        folder = os.path.realpath(tempfile.mkdtemp())
        origin = os.path.join(folder, 'origin.git')
        run_git(folder, 'init', '-q', '--bare', origin)
        self.clone = make_repo(os.path.join(folder, 'app'))
        write(self.clone, 'README.md', 'hello\n')
        commit(self.clone, 'first')
        run_git(self.clone, 'remote', 'add', 'origin', origin)
        run_git(self.clone, 'push', '-q', '-u', 'origin', 'main')
        run_git(self.clone, 'remote', 'set-head', 'origin', 'main')
        run_git(self.clone, 'switch', '-q', '-c', 'old-spike')
        write(self.clone, 'spike.txt', 'tried\n')
        with mock.patch.dict(os.environ, GIT_AUTHOR_DATE=MONTHS_AGO, GIT_COMMITTER_DATE=MONTHS_AGO):
            commit(self.clone, 'spike')
        run_git(self.clone, 'push', '-q', '-u', 'origin', 'old-spike')
        run_git(self.clone, 'switch', '-q', '-c', '5-fix', 'main')
        write(self.clone, 'fix.txt', 'fixed\n')
        commit(self.clone, 'fix')
        write(self.clone, 'README.md', 'changed\n')
        self.chats = self.make_chats(folder)
        self.loose = wb_loose.LooseEnds(FakeApp(Service(self.clone, os.path.join(folder, '.worktrees')), self.chats))
        tickets = [{'projectId': 7, 'iid': 5, 'project': 'group/app', 'title': 'Fix', 'mergeRequests': []}]
        for name, value in (('api_pages', []), ('graphql', REVIEWS), ('username', 'me'), ('tickets', tickets)):
            patcher = mock.patch.object(wb_gitlab, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def make_chats(self, folder):
        """Three week-old chats (a general one, one of an open ticket of yours, one of a closed ticket) and a fresh one,
        with Claude Code's log of the first."""
        chats_folder, self.projects = os.path.join(folder, 'chats'), os.path.join(folder, 'projects')
        os.makedirs(chats_folder)
        os.makedirs(os.path.join(self.projects, '-app', 'old'))
        write(os.path.join(self.projects, '-app'), 'old.jsonl', '{}\n')
        now = int(time.time() * 1000)
        for chat_id, ticket, at in (('old', None, now - 9 * DAY_MS), ('open', '7-5', now - 9 * DAY_MS),
                                    ('closed', '7-4', now - 9 * DAY_MS), ('fresh', None, now - DAY_MS)):
            with open(os.path.join(chats_folder, f'{chat_id}.json'), 'w') as file:
                json.dump({'id': chat_id, 'ticket': ticket, 'title': chat_id, 'createdAt': at, 'scope': 'general'}, file)
        patcher = mock.patch.object(wb_chats, 'CLAUDE_PROJECTS', self.projects)
        patcher.start()
        self.addCleanup(patcher.stop)
        return wb_chats.ChatManager(chats_folder, None, lambda chat, text: None, lambda: {})

    def test_finds_your_unfinished_work_and_the_reviews_waiting(self):
        page = self.loose.page({})
        found = {(row['kind'], row['branch'], row['what']) for row in page['mine']}
        self.assertEqual(found, {('uncommitted', '5-fix', '1 uncommitted change'), ('unpushed', '5-fix', '1 commit, never pushed')})
        self.assertEqual([row['what'] for row in page['review']], ['!3 Tidy'])
        self.assertEqual(page['count'], 3)
        self.assertIsNone(page['gitlabError'])

    def test_offers_only_old_branches_whose_work_is_on_gitlab(self):
        cleanup = self.loose.page({})['cleanup']
        self.assertEqual([(row['kind'], row.get('branches')) for row in cleanup], [('branches', ['old-spike']), ('chats', None)])

    def test_deletes_only_leftover_branches(self):
        answer = self.loose.delete_branches({'repo': self.clone, 'branches': ['old-spike', '5-fix']})
        self.assertEqual(answer, {'deleted': 1, 'kept': 1})
        self.assertEqual(run_git(self.clone, 'branch', '--format=%(refname:short)').split(), ['5-fix', 'main'])

    def test_offers_week_old_chats_but_not_those_of_your_open_tickets(self):
        chats = next(row for row in self.loose.page({})['cleanup'] if row['kind'] == 'chats')['chats']
        self.assertEqual(sorted(chat['id'] for chat in chats), ['closed', 'old'])

    def test_clears_only_old_chats_with_claudes_log_of_them(self):
        answer = self.loose.clear_chats({'ids': ['old', 'fresh', 'open']})
        self.assertEqual(answer, {'cleared': 1, 'kept': 2})
        self.assertEqual(sorted(self.chats.chats), ['closed', 'fresh', 'open'])
        self.assertFalse(os.path.exists(os.path.join(self.chats.folder, 'old.json')))
        self.assertEqual(os.listdir(os.path.join(self.projects, '-app')), [])

    def test_refuses_a_folder_that_isnt_a_known_clone(self):
        with self.assertRaises(ValueError):
            self.loose.delete_branches({'repo': '/tmp', 'branches': ['main']})


if __name__ == '__main__':
    unittest.main()

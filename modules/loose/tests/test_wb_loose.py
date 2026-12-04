"""Loose ends: a clone's uncommitted changes and commits that are only here are your unfinished work, MRs waiting for
your review come from GitLab, and a branch untouched for a month whose work is all on GitLab is a leftover that can be
deleted (and only such a branch is)."""

import os
import tempfile
import time
import unittest
from unittest import mock

import wb_gitlab
import wb_loose
from tests.helpers import commit, make_repo, run_git, write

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
    def __init__(self, service):
        self.found = service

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
        self.loose = wb_loose.LooseEnds(FakeApp(Service(self.clone, os.path.join(folder, '.worktrees'))))
        for name, value in (('api_pages', []), ('graphql', REVIEWS), ('username', 'me'), ('tickets', [])):
            patcher = mock.patch.object(wb_gitlab, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_finds_your_unfinished_work_and_the_reviews_waiting(self):
        page = self.loose.page({})
        found = {(row['kind'], row['branch'], row['what']) for row in page['mine']}
        self.assertEqual(found, {('uncommitted', '5-fix', '1 uncommitted change'), ('unpushed', '5-fix', '1 commit, never pushed')})
        self.assertEqual([row['what'] for row in page['review']], ['!3 Tidy'])
        self.assertEqual(page['count'], 3)
        self.assertIsNone(page['gitlabError'])

    def test_offers_only_old_branches_whose_work_is_on_gitlab(self):
        cleanup = self.loose.page({})['cleanup']
        self.assertEqual([(row['kind'], row['branches']) for row in cleanup], [('branches', ['old-spike'])])

    def test_deletes_only_leftover_branches(self):
        answer = self.loose.delete_branches({'repo': self.clone, 'branches': ['old-spike', '5-fix']})
        self.assertEqual(answer, {'deleted': 1, 'kept': 1})
        self.assertEqual(run_git(self.clone, 'branch', '--format=%(refname:short)').split(), ['5-fix', 'main'])

    def test_refuses_a_folder_that_isnt_a_known_clone(self):
        with self.assertRaises(ValueError):
            self.loose.delete_branches({'repo': '/tmp', 'branches': ['main']})


if __name__ == '__main__':
    unittest.main()

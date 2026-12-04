"""General chats: where they start (chosen, else your clones' folder, else home), checking a chosen folder before it's
kept, and the agents started in that folder counting as Chat's."""

import os
import tempfile
import unittest

import wb_general
import wb_scopes
from wb_shared import Conflict


class FakeRepos:
    def __init__(self, roots, by_project):
        self._roots, self._by_project = roots, by_project

    def roots(self, config=None):
        return self._roots

    def by_project(self):
        return self._by_project


class FakeApp:
    def __init__(self, config, repos):
        self._config, self.repos_service = config, repos

    def config(self):
        return dict(self._config)

    def service(self, name):
        assert name == 'repos'
        return self.repos_service


class GeneralTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.clones = os.path.join(self.root, 'clones')
        os.makedirs(os.path.join(self.clones, 'app'))
        os.makedirs(os.path.join(self.clones, 'api'))

    def test_a_chosen_folder_wins_while_it_exists(self):
        self.assertEqual(wb_general.folder([self.clones], [], self.root), self.root)
        self.assertEqual(wb_general.folder([self.clones], [], os.path.join(self.root, 'gone')), self.clones)

    def test_else_the_first_clones_folder_then_the_folder_the_clones_share_then_home(self):
        self.assertEqual(wb_general.folder([os.path.join(self.root, 'gone'), self.clones], []), self.clones)
        repos = [os.path.join(self.clones, 'app'), os.path.join(self.clones, 'api')]
        self.assertEqual(wb_general.folder([], repos), self.clones)
        self.assertEqual(wb_general.folder([], []), os.path.expanduser('~'))

    def test_the_folder_comes_from_the_repos_service(self):
        general = wb_general.General(FakeApp({}, FakeRepos([self.clones], {})))
        self.assertEqual(general.folder(), self.clones)

    def test_a_chosen_folder_is_checked_before_it_is_kept(self):
        config = {}
        wb_general.save_folder({'generalFolder': f' {self.root} '}, config)
        self.assertEqual(config, {'generalFolder': self.root})
        with self.assertRaises(Conflict):
            wb_general.save_folder({'generalFolder': os.path.join(self.root, 'gone')}, config)
        wb_general.save_folder({'other': 1}, config)
        self.assertEqual(config, {'generalFolder': self.root})

    def test_agents_started_in_its_folder_are_its_own(self):
        general = wb_general.General(FakeApp({}, FakeRepos([self.clones], {'group/app': os.path.join(self.clones, 'app')})))
        before = dict(wb_scopes.SCOPES)
        self.addCleanup(lambda: (wb_scopes.SCOPES.clear(), wb_scopes.SCOPES.update(before)))
        wb_scopes.register({'general': general.scope()}, {})
        self.assertEqual(wb_scopes.claimed_folders(), {self.clones: 'general'})
        self.assertIn('group/app', wb_general.facts(general.repos.by_project(), '/wb'))


if __name__ == '__main__':
    unittest.main()

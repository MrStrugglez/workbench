"""Repos: clones are found in your folders (and picked by hand) by their origin on the GitLab server, Settings' changes
are checked before they're kept, and only folders it found can be opened."""

import os
import tempfile
import unittest
from unittest import mock

import wb_gitlab
import wb_repos
from tests.helpers import make_repo, run_git
from wb_shared import Conflict, NotFound

HOST = 'gitlab.example.com'


class FakeApp:
    def __init__(self, config):
        self.saved = dict(config)

    def config(self):
        return dict(self.saved)

    def write_config(self, config):
        self.saved = dict(config)


class ReposTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.clone = make_repo(os.path.join(self.root, 'app'))
        run_git(self.clone, 'remote', 'add', 'origin', f'git@{HOST}:group/app.git')
        os.makedirs(os.path.join(self.root, 'not-a-clone'))
        self.app = FakeApp({'roots': [self.root], 'gitlabHost': HOST})
        host = mock.patch.object(wb_gitlab, '_host', {'name': HOST})
        host.start()
        self.addCleanup(host.stop)
        self.repos = wb_repos.Repos(self.app)

    def test_finds_clones_by_their_origin_and_ones_picked_by_hand(self):
        self.assertEqual(self.repos.by_project(), {'group/app': self.clone})
        elsewhere = make_repo(tempfile.mkdtemp())
        run_git(elsewhere, 'remote', 'add', 'origin', f'https://{HOST}/group/other.git')
        self.repos.remember(elsewhere)
        self.assertEqual(self.app.saved['repos'], [elsewhere])
        self.assertEqual(self.repos.by_project(), {'group/app': self.clone, 'group/other': elsewhere})

    def test_a_change_is_checked_before_it_is_kept(self):
        config = self.app.config()
        with self.assertRaises(Conflict):
            self.repos.save({'roots': [os.path.join(self.root, 'missing')]}, config)
        with self.assertRaises(Conflict):
            self.repos.save({'gitlabHost': 'not a host'}, config)
        saved = self.repos.save({'gitlabHost': 'https://gitlab.other.org/', 'generalFolder': '/x'}, config)
        self.assertEqual(config['gitlabHost'], 'gitlab.other.org')
        self.assertNotIn('generalFolder', config)
        self.app.write_config(config)
        saved()
        self.assertEqual(wb_gitlab.host(), 'gitlab.other.org')

    def test_settings_show_the_folders_it_looks_in(self):
        with mock.patch('wb_setup.glab_hosts', return_value=[HOST]):
            values = self.repos.settings_values()
        self.assertEqual((values['roots'], values['repos'], values['gitlabHostNow']), ([self.root], [], HOST))
        self.assertEqual(set(self.repos.folders_shown()), {self.root, self.clone})

    def test_opens_only_a_clone_or_worktree_it_found(self):
        with self.assertRaises(NotFound):
            self.repos.open_folder({'path': os.path.join(self.root, 'not-a-clone')})
        with mock.patch('wb_setup.reveal') as reveal:
            self.repos.open_folder({'path': self.clone})
        reveal.assert_called_once_with(os.path.realpath(self.clone))


if __name__ == '__main__':
    unittest.main()

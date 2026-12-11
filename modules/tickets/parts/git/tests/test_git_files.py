"""Odd files, on real repositories: each can be committed alone, shows its change, and comes back from a kept copy."""

import json
import os

import wb_git_files
import wb_git_run
from git_folders import GitCase
from tests.helpers import commit, make_repo, run_git, write
from wb_git_files import NotPossible, chosen
from wb_git_overlap import arriving, overlap

ODD = ['with space.txt', ' ends with spaces ', 'é.txt', 'quo"te\'s.txt', 'new\nline.txt', 'tab\there.txt', ':(glob)*.txt', '-dash.txt', 'back\\slash', '日本/x y.txt', '*.txt']


def file(path, status='M', old=None, mode='100644'):
    return {'path': path, 'old': old, 'status': status, 'mode': mode, 'blob': 'b', 'oldMode': '100644', 'oldBlob': 'a'}


class OddFilesTest(GitCase):
    def names(self, *args):
        return [name for name in wb_git_run.read(self.folder, *args, '-z').split('\0') if name]

    def test_every_name_commits_alone_and_survives_the_way_to_the_page(self):
        for name in ODD:
            write(self.folder, name, f'{name}\n')
        state = json.loads(json.dumps(self.look()))
        self.assertEqual(set(self.paths(state)), set(ODD))
        for name in ODD:
            with self.subTest(name=name):
                self.commit(name, state=json.loads(json.dumps(self.look())))
                self.assertEqual(self.names('show', '--name-only', '--format=', 'HEAD'), [name])
        self.assertEqual(self.paths(), [])

    def test_a_rename_goes_with_both_its_names(self):
        os.rename(os.path.join(self.folder, 'a.txt'), os.path.join(self.folder, 'lib/é a.txt'))
        write(self.folder, 'b.txt', 'other\n')
        state = self.look()
        self.assertEqual([(each['status'], each['old'], each['path']) for each in state['files']], [('M', None, 'b.txt'), ('R', 'a.txt', 'lib/é a.txt')])
        self.commit('lib/é a.txt')
        self.assertEqual(self.paths(), ['b.txt'])
        self.assertEqual(self.names('ls-files'), ['.gitignore', 'b.txt', 'lib/c.txt', 'lib/é a.txt'])

    def test_links_and_the_executable_bit(self):
        os.symlink('a.txt', os.path.join(self.folder, 'link'))
        os.symlink('nowhere', os.path.join(self.folder, 'broken'))
        os.chmod(os.path.join(self.folder, 'b.txt'), 0o755)
        state = self.look()
        self.assertEqual({each['path']: (each['kind'], each['executable']) for each in state['files']},
                         {'b.txt': ('file', True), 'broken': ('link', None), 'link': ('link', None)})
        change = self.pages.file({**self.ids, 'old': state['files'][1]['oldBlob'], 'new': state['files'][1]['blob']})
        self.assertEqual([line['text'] for line in change['hunks'][0]['lines']], ['nowhere'])
        self.commit('link', 'b.txt')
        self.assertEqual(self.git(self.folder, 'ls-tree', 'HEAD', 'link', 'b.txt').split()[::4], ['100755', '120000'])
        self.assertEqual(self.paths(), ['broken'])

    def test_a_file_that_became_a_folder_goes_as_a_whole(self):
        os.remove(os.path.join(self.folder, 'a.txt'))
        write(self.folder, 'a.txt/inside.md', 'a folder now\n')
        self.assertEqual(self.refused(self.commit, 'a.txt/inside.md'), 'a.txt/inside.md takes the place of a.txt. Tick both, or neither.')
        self.commit('a.txt', 'a.txt/inside.md')
        self.assertEqual(self.paths(), [])

    def test_deleted_binary_empty_and_staged_then_edited(self):
        os.remove(os.path.join(self.folder, 'a.txt'))
        with open(os.path.join(self.folder, 'picture.png'), 'wb') as out:
            out.write(bytes(range(256)) * 20)
        write(self.folder, 'empty', '')
        write(self.folder, 'b.txt', 'staged\n')
        self.git(self.folder, 'add', 'b.txt')
        write(self.folder, 'b.txt', 'edited\n')
        state = self.look()
        picture = next(each for each in state['files'] if each['path'] == 'picture.png')
        self.assertEqual(self.pages.file({**self.ids, 'old': picture['oldBlob'], 'new': picture['blob']}), {'binary': True})
        self.commit('a.txt', 'b.txt', 'picture.png', 'empty')
        self.assertEqual((self.paths(), self.git(self.folder, 'show', 'HEAD:b.txt'), self.git(self.folder, 'status', '--porcelain')), ([], 'edited', ''))

    def test_a_submodule_counts_as_its_commit(self):
        library = make_repo(os.path.join(self.root, 'library'))
        write(library, 'x.txt', 'x\n')
        commit(library, 'Library')
        run_git(self.folder, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', library, 'library')
        commit(self.folder, 'With a library')
        write(os.path.join(self.folder, 'library'), 'x.txt', 'newer\n')
        self.assertEqual(self.paths(), [])
        newer = commit(os.path.join(self.folder, 'library'), 'Newer')
        self.assertEqual([(each['path'], each['kind'], each['blob']) for each in self.look()['files']], [('library', 'submodule', newer)])
        self.commit('library')
        self.assertEqual((self.paths(), self.git(self.folder, 'rev-parse', 'HEAD:library')), ([], newer))
        self.assertIn('is a submodule', self.refused(self.folders.remove, self.shown()))

    def test_a_repository_of_its_own_is_named_and_never_committed(self):
        inside = make_repo(os.path.join(self.folder, 'tools'))
        write(inside, 'x.txt', 'x\n')
        commit(inside, 'Inside')
        write(self.folder, 'a.txt', 'mine\n')
        state = self.look()
        self.assertEqual((self.paths(state), state['nested']), (['a.txt'], ['tools/']))
        self.commit('a.txt')
        self.assertEqual(self.refused(self.folders.lend, self.shown()), 'Commit or stash your 1 file first')

    def test_a_repository_without_commits(self):
        self.git(self.clone, 'worktree', 'remove', '--force', self.folder)
        self.git(self.clone, 'worktree', 'remove', '--force', self.other)
        empty = make_repo(os.path.join(self.root, 'empty'))
        run_git(empty, 'checkout', '-q', '-b', '355-cover')
        self.clone = empty
        write(empty, 'a.txt', 'first\n')
        write(empty, 'b.txt', 'second\n')
        state = self.look()
        self.assertEqual((state['head'], self.paths(state), state['off']['push']), (None, ['a.txt', 'b.txt'], 'Nothing to push'))
        self.assertEqual(self.pages.history(self.ids), {'rows': [], 'older': False})
        self.commit('a.txt')
        self.assertEqual((self.paths(), self.git(empty, 'log', '--format=%s')), (['b.txt'], 'Work'))

    def test_a_message_that_starts_with_a_ticket_number_or_has_two_parts(self):
        write(self.folder, 'a.txt', 'mine\n')
        self.commit('a.txt', message='#355 Show the cover', description='Because.\n\n# Not a comment')
        self.assertEqual(self.git(self.folder, 'log', '-1', '--format=%B'), '#355 Show the cover\n\nBecause.\n\n# Not a comment')

    def test_a_busy_index_is_told_and_never_deleted(self):
        write(self.folder, 'a.txt', 'mine\n')
        lock = os.path.join(self.git(self.folder, 'rev-parse', '--absolute-git-dir'), 'index.lock')
        with open(lock, 'w', encoding='utf-8'):
            pass
        self.assertEqual(self.refused(self.commit, 'a.txt'), 'Git is busy in this folder. Try again in a moment.')
        self.assertTrue(os.path.exists(lock))


class ChosenTest(GitCase):
    def setUp(self):
        pass

    def test_only_what_was_shown_can_be_ticked(self):
        files = [file('a'), file('b')]
        self.assertEqual([each['path'] for each in chosen(files, ['b'])], ['b'])
        for ticked, words in (([], 'Tick a file first.'), (['c'], 'The files changed since you looked. Look again.')):
            with self.assertRaises(NotPossible) as caught:
                chosen(files, ticked)
            self.assertEqual(str(caught.exception), words)

    def test_status_lines(self):
        self.assertEqual(wb_git_files.read_status('1 .M N... 100644 100644 100644 a b with space.txt\0? new one\0? inside/\0u UU N... 1 2 3 4 a b c both.txt\0'),
                         (['with space.txt', 'new one', 'both.txt'], ['inside/']))

    def test_overlap_is_as_a_disk_sees_it(self):
        self.assertEqual(overlap([file('lib/A.txt'), file('café'), file('x')], ['tools/'], [file('lib/a.txt'), file('café'), file('tools/y', 'A')]),
                         ['lib/A.txt', 'café', 'tools'])
        self.assertEqual(overlap([file('lib')], [], [file('lib/a.txt')]), ['lib'])
        self.assertEqual(overlap([file('library/a')], [], [file('lib/a')]), [])
        self.assertEqual(arriving([file('New', 'R', 'new'), file('b', 'A'), file('c', 'D'), file('c/d', 'A'), file('m')]), ['b'])

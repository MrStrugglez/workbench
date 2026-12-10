"""Showing a linked file in Finder (App.reveal_file): the file itself when it's there, else the nearest folder above
it; only a full path."""

import os
import tempfile
import unittest
from unittest import mock

import wb_app
from wb_shared import NotFound


def reveal(path):
    with mock.patch('wb_setup.reveal_file') as selected, mock.patch('wb_setup.reveal') as opened:
        result = wb_app.App.reveal_file(None, {'path': path})
    return result, selected, opened


class RevealFileTest(unittest.TestCase):
    def setUp(self):
        self.folder = os.path.realpath(tempfile.mkdtemp())
        self.file = os.path.join(self.folder, 'notes.md')
        open(self.file, 'w').close()

    def test_a_file_that_is_there_is_selected(self):
        result, selected, opened = reveal(self.file)
        selected.assert_called_once_with(self.file)
        opened.assert_not_called()
        self.assertNotIn('gone', result)

    def test_a_gone_file_shows_the_nearest_folder_still_there(self):
        result, selected, opened = reveal(os.path.join(self.folder, 'old', 'deeper', 'gone.py'))
        selected.assert_not_called()
        opened.assert_called_once_with(self.folder)
        self.assertTrue(result['gone'])

    def test_a_relative_path_is_refused(self):
        with self.assertRaises(NotFound):
            reveal('src/app.js')


if __name__ == '__main__':
    unittest.main()

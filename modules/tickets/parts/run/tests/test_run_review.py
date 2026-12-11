"""What the phase 7 review found in the run part: a task started twice by two presses at once, the old page's reload and stop reaching
another ticket's app, and deleted screenshots left in the bin for good."""

import os
import tempfile
import unittest
from unittest import mock

import wb_runs
from wb_app_run import Old
from wb_run_shots import Shots


class Folder(unittest.TestCase):
    def setUp(self):
        self.place = tempfile.TemporaryDirectory()
        self.addCleanup(self.place.cleanup)
        home = os.path.join(self.place.name, 'home')  # the login shell's profile: a throwaway one, never yours
        os.makedirs(home)
        patcher = mock.patch.dict(os.environ, {'HOME': home})
        patcher.start()
        self.addCleanup(patcher.stop)


class Runner:
    def __init__(self, folder):
        self.runs = wb_runs.Runs(folder)
        self.sent, self.stopped = [], []

    def send(self, run_id, what):
        self.sent.append(self.runs.get(run_id)['ticket'])

    def stop(self, run_id):
        self.stopped.append(self.runs.get(run_id)['ticket'])


class OldPageTest(Folder):
    def test_reload_and_stop_reach_the_app_the_page_shows(self):
        runner = Runner(os.path.join(self.place.name, 'runs'))
        mine = runner.runs.new({'kind': 'app', 'state': 'running', 'ticket': '101-10', 'folder': '/w/a', 'place': 'avd:P7'})
        runner.runs.new({'kind': 'app', 'state': 'running', 'ticket': '101-20', 'folder': '/w/b', 'place': 'avd:P9'})
        old = Old(None, runner)
        old.send({'what': 'reload', 'run': mine})
        old.stop({'run': mine})
        self.assertEqual((runner.sent, runner.stopped), (['101-10'], ['101-10']))


class ShotsBinTest(Folder):
    def test_two_deletes_leave_nothing_behind(self):
        shots = Shots(os.path.join(self.place.name, 'shots'))
        first = shots.keep('101-1', b'png1', 'avd:P7', 'Pixel 7')['name']
        second = shots.keep('101-1', b'png2', 'avd:P7', 'Pixel 7')['name']
        shots.delete('101-1', [first])
        shots.delete('101-1', [second])
        self.assertEqual([each['name'] for each in shots.undelete('101-1')], [second])
        self.assertEqual(os.listdir(os.path.join(shots.bin, '101-1')), [])  # the first one went for good
        self.assertEqual([each['name'] for each in shots.listed('101-1')], [second])


if __name__ == '__main__':
    unittest.main()

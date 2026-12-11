"""server/lib's run pieces: wb_runs (a command with its log and facts on disk, stopping that waits for the end, the last ten per ticket, and rule
49: after a crash a saved pid is ended only if it's surely the same process) and wb_build_errors (the tool's own words for a failed build)."""

import os
import subprocess
import tempfile
import time
import unittest
from unittest import mock

import wb_build_errors
import wb_runs


class RunsTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.runs = wb_runs.Runs(self.folder.name, keep=10)
        # The login shell reads its profile from HOME: a throwaway one, never yours.
        home = os.path.join(self.folder.name, 'home')
        os.makedirs(home)
        patcher = mock.patch.dict(os.environ, {'HOME': home})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_a_command_its_log_and_a_stop_that_waits_for_the_end(self):
        run_id = self.runs.new({'ticket': '101-1', 'state': 'starting'})
        self.runs.work(run_id, lambda: self.runs.command(run_id, "sh -c 'echo started; trap \"echo ending; exit 0\" TERM; while true; do sleep 0.1; done'", self.folder.name, whole=True))
        deadline = time.time() + 20
        while '\nstarted' not in (self.runs.tail(run_id)['text'] or '') and time.time() < deadline:
            time.sleep(0.1)
        pid = self.runs.get(run_id)['pid']
        self.runs.stop(run_id)
        self.assertTrue(self.runs.cancelled(run_id))
        with self.assertRaises(OSError):
            os.kill(pid, 0)
        self.assertIn('started', self.runs.tail(run_id)['text'])

    def test_stop_forces_what_outlives_the_command(self):
        # A child that ignores SIGTERM (xcodebuild under flutter, say) is ended by force, and stop answers only once it has.
        run_id = self.runs.new({'ticket': '101-1', 'state': 'starting'})
        line = "sh -c 'trap \"\" TERM; echo child; while true; do sleep 0.1; done' >/dev/null 2>&1 & echo lead; exec sleep 30"
        self.runs.work(run_id, lambda: self.runs.command(run_id, line, self.folder.name, whole=True))
        deadline = time.time() + 20
        while '\nlead' not in (self.runs.tail(run_id)['text'] or '') and time.time() < deadline:
            time.sleep(0.1)
        pid = self.runs.get(run_id)['pid']
        time.sleep(0.5)
        with mock.patch.object(wb_runs, 'STOP_SECONDS', 1):
            self.runs.stop(run_id)
        left = subprocess.run(['ps', '-o', 'pid=', '-g', str(pid)], capture_output=True, text=True).stdout.split()
        for each in left:
            os.kill(int(each), 9)
        self.assertEqual(left, [])

    def test_the_log_shows_what_it_is_told_not_the_secrets_line(self):
        run_id = self.runs.new({'ticket': '101-1', 'state': 'starting'})
        self.runs.work(run_id, lambda: self.runs.command(run_id, "export KEY=sk_live_abc; exec echo hello", self.folder.name, whole=True,
                                                         shown='echo hello  (with KEY set)'))
        self.runs.done[run_id].wait(20)
        text = self.runs.tail(run_id)['text']
        self.assertIn('$ echo hello  (with KEY set)\nhello', text)
        self.assertNotIn('sk_live_abc', text)

    def test_a_run_id_names_no_other_file(self):
        os.makedirs(self.runs.logs, exist_ok=True)
        with open(os.path.join(self.folder.name, 'secret.log'), 'w') as file:
            file.write('not a run')
        self.assertIsNone(self.runs.tail('../secret')['text'])

    def test_the_last_ten_per_ticket_and_never_a_live_one(self):
        live = self.runs.new({'ticket': '101-1', 'state': 'running'})
        for n in range(12):
            self.runs.set(self.runs.new({'ticket': '101-1', 'state': 'starting'}), state='stopped')
        other = self.runs.new({'ticket': '101-2', 'state': 'stopped'})
        mine = [run for run in self.runs.all() if run['ticket'] == '101-1']
        self.assertLessEqual(len(mine), 11)
        self.assertIn(live, [run['id'] for run in mine])
        self.assertIn(other, [run['id'] for run in self.runs.all()])
        # Kept on disk: a new Runs over the folder knows them.
        self.assertEqual(len(wb_runs.Runs(self.folder.name).all()), len(self.runs.all()))

    def test_after_a_crash_a_reused_pid_is_left_alone(self):
        stranger = subprocess.Popen(['sleep', '30'], start_new_session=True)
        self.addCleanup(stranger.wait)
        self.addCleanup(stranger.kill)
        ours = subprocess.Popen(['sleep', '30'], start_new_session=True)
        self.addCleanup(ours.wait)
        self.addCleanup(lambda: ours.poll() is None and ours.kill())
        wrong = self.runs.new({'ticket': '101-1', 'state': 'running'})
        self.runs.set(wrong, pid=stranger.pid, pidStart='Mon Jan  1 00:00:00 2024')
        right = self.runs.new({'ticket': '101-2', 'state': 'running'})
        self.runs.set(right, pid=ours.pid, pidStart=wb_runs.started_at(ours.pid))
        again = wb_runs.Runs(self.folder.name)
        again.recover('Workbench closed')
        self.assertIsNone(stranger.poll())
        self.assertIsNotNone(ours.wait(10))
        self.assertEqual({run['why'] for run in again.all()}, {'Workbench closed'})
        self.assertEqual({run['state'] for run in again.all()}, {'stopped'})


class BuildErrorsTest(unittest.TestCase):
    def test_the_compilers_words_win(self):
        text = ("lib/a.dart:41:18: Error: The getter 'fallbackWindow' isn't defined for the class 'A'.\n\nFAILURE: Build failed with an exception.\n\n"
                "* What went wrong:\nExecution failed for task ':app:compileFlutterBuildDebug'.\n")
        found = wb_build_errors.found(text, 1)
        self.assertIn("Error: The getter 'fallbackWindow' isn't defined", '\n'.join(found['lines']))

    def test_gradle_and_csharp_and_not_found(self):
        self.assertIn('SDK location not found', '\n'.join(wb_build_errors.found('* What went wrong:\nSDK location not found.\n', 1)['lines']))
        csharp = wb_build_errors.found('Books.cs(12,5): error CS1002: ; expected [/x/Api.csproj]\n', 1)
        self.assertIn('CS1002', '\n'.join(csharp['lines']))
        self.assertEqual(wb_build_errors.found('', 127)['kind'], 'missing')


if __name__ == '__main__':
    unittest.main()

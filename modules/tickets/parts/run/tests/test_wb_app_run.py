"""Runs kept apart: each task is a run with its own log, who started it is kept, the same task can't run twice at
once in a folder, a stopped one says so, and Claude's plain-text answers say how a task went."""

import json
import os
import tempfile
import time
import unittest

import wb_app_run
import wb_run_agent

TASKS = {'version': '2.0.0', 'tasks': [
    {'label': 'Say hi', 'type': 'shell', 'command': 'echo hi'},
    {'label': 'Fail', 'type': 'shell', 'command': 'echo nope; exit 3'},
    {'label': 'Wait', 'type': 'shell', 'command': 'sleep 30'},
]}


class Repos:
    def __init__(self, folder):
        self.folder = folder

    def folders_by_project(self):
        return {self.folder: 'group/app'}

    def by_project(self):
        return {'group/app': self.folder}


class App:
    def __init__(self, data, folder):
        self.data, self.repos = data, Repos(folder)

    def service(self, name):
        return self.repos if name == 'repos' else None


class RunnerTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.folder = os.path.realpath(os.path.join(self.temp.name, 'app'))
        os.makedirs(os.path.join(self.folder, '.vscode'))
        with open(os.path.join(self.folder, '.vscode', 'tasks.json'), 'w', encoding='utf-8') as file:
            json.dump(TASKS, file)
        self.runner = wb_app_run.Runner(App(os.path.join(self.temp.name, 'data'), self.folder))

    def tearDown(self):
        self.runner.stop_all()
        self.temp.cleanup()

    def wait(self, run_id):
        for _ in range(100):
            run = self.runner.run_facts(run_id)
            if not wb_app_run.is_live(run):
                return run
            time.sleep(0.1)
        self.fail('The run never ended.')

    def test_each_task_has_its_own_log(self):
        first = self.runner.run_task({'folder': self.folder, 'label': 'Say hi'})['started']
        second = self.runner.run_task({'folder': self.folder, 'label': 'Fail', 'by': 'claude'})['started']
        self.assertEqual(self.wait(first)['state'], 'done')
        failed = self.wait(second)
        self.assertEqual((failed['state'], failed['by']), ('failed', 'claude'))
        self.assertIn('hi', self.runner.log({'run': first})['text'])
        self.assertNotIn('nope', self.runner.log({'run': first})['text'])
        self.assertIn('nope', self.runner.log({'run': second})['text'])
        self.assertEqual([r['id'] for r in self.runner.current()['runs']], [second, first])

    def test_a_running_task_cannot_run_twice_and_stops(self):
        run_id = self.runner.run_task({'folder': self.folder, 'label': 'Wait'})['started']
        with self.assertRaises(wb_app_run.Conflict):
            self.runner.run_task({'folder': self.folder, 'label': 'Wait'})
        self.runner.stop({'run': run_id})
        self.assertEqual(self.wait(run_id)['state'], 'stopped')

    def test_old_runs_are_forgotten_with_their_logs(self):
        first = self.runner.run_task({'folder': self.folder, 'label': 'Say hi'})['started']
        self.wait(first)
        for _ in range(wb_app_run.KEEP_RUNS):
            self.wait(self.runner.run_task({'folder': self.folder, 'label': 'Say hi'})['started'])
        self.assertNotIn(first, self.runner.runs)
        self.assertFalse(os.path.exists(self.runner.log_path(first)))

    def test_claude_hears_how_a_task_went(self):
        agent = wb_run_agent.Agent(self.runner)
        text = agent.answer({'folder': self.folder, 'do': 'task', 'task': 'Fail'}).body.decode()
        self.assertIn('Task Fail: failed', text)
        self.assertIn('nope', text)
        self.assertIn('Unknown "do"', agent.answer({'folder': self.folder, 'do': 'dance'}).body.decode())


if __name__ == '__main__':
    unittest.main()

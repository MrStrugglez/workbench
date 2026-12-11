"""tasks.json read as VS Code reads it: comments, trailing commas, the macOS overrides, variables filled in, and a task
turned into its commands with its dependsOn first, each once; a loop, a missing task or ${input:…} is refused."""

import os
import tempfile
import unittest

import wb_tasks_json as wb_tasks

TASKS = '''{
  // build steps
  "version": "2.0.0",
  "tasks": [
    { "label": "Clean and build", "dependsOn": ["Pub get", "Build runner"], "dependsOrder": "sequence" },
    { "label": "Pub get", "type": "shell", "command": "flutter pub get", },
    { "label": "Build runner", "type": "shell", "command": "dart", "args": ["run", "build_runner", "build", "a b"],
      "dependsOn": "Pub get", "options": { "cwd": "${workspaceFolder}/app", "env": { "HOME_DIR": "${userHome}" } } },
    { "label": "Mac only", "command": "echo windows", "osx": { "command": "echo mac" } },
    { "label": "Hidden", "command": "true", "hide": true },
    { "label": "Loop A", "dependsOn": "Loop B" }, { "label": "Loop B", "dependsOn": "Loop A" },
    { "label": "Asks", "command": "echo ${input:name}" },
  ],
}'''


class TasksTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.folder, '.vscode'))
        with open(os.path.join(self.folder, '.vscode', 'tasks.json'), 'w', encoding='utf-8') as file:
            file.write(TASKS)
        self.tasks = wb_tasks.read(self.folder)

    def test_depends_on_runs_first_and_once(self):
        steps = wb_tasks.plan(self.tasks, 'Clean and build', self.folder)
        self.assertEqual([s['label'] for s in steps], ['Pub get', 'Build runner'])
        self.assertEqual(steps[1]['command'], "dart run build_runner build 'a b'")
        self.assertEqual(steps[1]['cwd'], os.path.join(self.folder, 'app'))
        self.assertEqual(steps[1]['env'], {'HOME_DIR': os.path.expanduser('~')})

    def test_mac_overrides(self):
        self.assertEqual(wb_tasks.plan(self.tasks, 'Mac only', self.folder)[0]['command'], 'echo mac')

    def test_refused(self):
        for label in ('Loop A', 'Asks', 'Nope'):
            with self.assertRaises(ValueError):
                wb_tasks.plan(self.tasks, label, self.folder)

    def test_listing_skips_hidden(self):
        labels = [t['label'] for t in wb_tasks.listing(self.folder)]
        self.assertNotIn('Hidden', labels)
        self.assertIn('Clean and build', labels)

    def test_clone_tasks_when_the_folder_has_none(self):
        empty = tempfile.mkdtemp()
        self.assertEqual(wb_tasks.tasks_file(empty, self.folder), os.path.join(self.folder, '.vscode', 'tasks.json'))

    def test_a_trailing_comma_with_a_comment_after_it(self):
        self.assertEqual(wb_tasks.read_jsonc('{"a": ["x", // the last\n], "b": "// not a comment", /* c */}'), {'a': ['x'], 'b': '// not a comment'})

    def test_why_a_run_asks(self):
        steps = [{'label': 'Project: Clean', 'command': 'flutter clean'}, {'label': 'Upload: iOS', 'command': 'dart tool/upload_build.dart'},
                 {'label': 'Flutter Build: Android | Prod', 'command': 'flutter build appbundle --flavor prod'}]
        self.assertEqual(wb_tasks.reasons(steps), [('public', 'Upload: iOS'), ('production', 'Flutter Build: Android | Prod')])
        self.assertEqual(wb_tasks.asks_about(steps[:1]), None)

    def test_production_after_an_equals_sign_asks(self):
        for command in ('flutter build ipa --flavor=prod', 'flutter build apk --dart-define=ENV=prod', 'ENV=production ./build.sh',
                        'flutter build apk --dart-define-from-file="config/env/env.prod"'):
            with self.subTest(command=command):
                self.assertEqual(wb_tasks.asks_about([{'label': 'Build', 'command': command}]), 'production')


if __name__ == '__main__':
    unittest.main()

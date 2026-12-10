"""launch.json read as VS Code reads it (comments, trailing commas, "//" inside strings kept), only its Dart launch
configurations, and one turned into `flutter run`'s arguments: the mode from flutterMode or a flag, args and toolArgs
both passed, ${workspaceFolder} filled in, and an env file the worktree lacks read from the clone."""

import os
import tempfile
import unittest

import wb_launch

LAUNCH = '''{
  // Flutter
  "version": "0.2.0",
  "configurations": [
    { "name": "Local Debug", "request": "launch", "type": "dart", "program": "lib/main.dart",
      "args": ["--flavor", "staging", "--debug"], "toolArgs": ["--dart-define-from-file=config/env/env.local"], },
    /* a profile one */
    { "name": "Staging Profile", "type": "dart", "flutterMode": "profile", "args": ["--flavor", "staging"],
      "toolArgs": ["--dart-define=URL=https://x//y", "--dart-define-from-file=${workspaceFolder}/config/env/env.staging"] },
    { "name": "Attach", "request": "attach", "type": "dart" },
    { "name": "Node", "type": "node" },
  ],
}'''


def write(folder, path, text=''):
    path = os.path.join(folder, path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as file:
        file.write(text)


class LaunchTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.clone = os.path.join(self.tmp.name, 'app')
        self.worktree = os.path.join(self.tmp.name, 'app-12')
        for folder in (self.clone, self.worktree):
            write(folder, '.vscode/launch.json', LAUNCH)
        write(self.clone, 'config/env/env.local', 'A=1')

    def tearDown(self):
        self.tmp.cleanup()

    def test_dart_launch_configs_only(self):
        self.assertEqual([c['name'] for c in wb_launch.configs(self.worktree)], ['Local Debug', 'Staging Profile'])
        self.assertEqual(wb_launch.configs(self.tmp.name), [])

    def test_mode(self):
        self.assertEqual(wb_launch.mode(wb_launch.find(self.clone, 'Local Debug')), 'debug')
        self.assertEqual(wb_launch.mode(wb_launch.find(self.clone, 'Staging Profile')), 'profile')
        self.assertEqual(wb_launch.mode({'flutterMode': 'profile', 'args': ['--release']}), 'release')

    def test_env_file_from_clone(self):
        cwd, args, borrowed = wb_launch.run_args(wb_launch.find(self.worktree, 'Local Debug'), self.worktree, self.clone)
        env = os.path.join(self.clone, 'config/env/env.local')
        self.assertEqual(cwd, self.worktree)
        self.assertEqual(args, ['--debug', '--target', 'lib/main.dart', f'--dart-define-from-file={env}', '--flavor', 'staging'])
        self.assertEqual(borrowed, [env])

    def test_own_file_kept_and_workspace_folder(self):
        write(self.worktree, 'config/env/env.local')
        _, args, borrowed = wb_launch.run_args(wb_launch.find(self.worktree, 'Local Debug'), self.worktree, self.clone)
        self.assertIn('--dart-define-from-file=config/env/env.local', args)
        self.assertEqual(borrowed, [])
        _, args, _ = wb_launch.run_args(wb_launch.find(self.worktree, 'Staging Profile'), self.worktree, self.clone)
        self.assertEqual(args[0], '--profile')
        self.assertIn('--dart-define=URL=https://x//y', args)
        self.assertIn(f'--dart-define-from-file={self.worktree}/config/env/env.staging', args)

    def test_unknown_config(self):
        with self.assertRaises(LookupError):
            wb_launch.find(self.clone, 'Nope')


if __name__ == '__main__':
    unittest.main()

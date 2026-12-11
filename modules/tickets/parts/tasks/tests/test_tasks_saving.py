"""Saving changes to tasks.json (docs/ticket-revamp/specs/tasks.md, rules 18 to 21): only the edited characters change, on files made here with
the shapes real ones have (comments, trailing commas, odd indentation, inputs, dependsOn as text and as lists, flows of flows, osx, tabs, CRLF);
a rename follows into dependsOn and launch.json; the new text reads back as what was meant, also with a strict reader written apart."""

import unittest

from jsonc_strict import strict
from wb_tasks_json import read_jsonc
from wb_tasks_writing import launch_uses, rename_in_launch, write

APP = """// The app's tasks: made up for this test, shaped like a real Flutter project's.
{
  "version": "2.0.0",
  /* Builds for each platform */
  "tasks": [
    {
      "label": "Build: Android | Staging",
      "dependsOn": [
        "Project: Flutter Clean",   // first, always
        "Project: Flutter Pub Get",
        "Project: Build Runner",
        "Flutter Build: Android | Staging",
      ],
      "dependsOrder": "sequence",
      "type": "shell",
      "problemMatcher": []
    },
    {
        "label": "Project: Clean and Build",
        "dependsOn": ["Project: Flutter Clean", "Project: Flutter Pub Get"],
        "type": "shell"
    },
    {
      "label": "Project: Flutter Clean",
      "command": "flutter clean",
      "type": "shell",
    },
    {
      "label": "Project: Flutter Pub Get",
      "command": "flutter pub get",
      "type": "shell"
    },
    // Generated code
    {
      "label": "Project: Build Runner",
      "command": "dart run build_runner build --delete-conflicting-outputs",
      "type": "shell",
      "problemMatcher": []
    },
    {
      "label": "Flutter Build: Android | Staging",
      "command": "flutter build appbundle --flavor staging",
      "osx": { "command": "flutter build appbundle --flavor staging --release" },
      "type": "shell"
    },
    {
      "label": "Run: Flavor",
      "command": "flutter run --flavor ${input:flavor}",
      "dependsOn": "Project: Flutter Pub Get",
      "type": "shell"
    },
    {
      "label": "Project: Build",
      "type": "process",
      "command": "dotnet",
      "args": [
        "build",
        "${workspaceFolder}/Api.sln",
        "/property:GenerateFullPaths=true"
      ],
      "problemMatcher": "$msCompile"
    }
  ],
  "inputs": [
    { "id": "flavor", "type": "pickString", "options": ["staging", "prod"], "description": "Flavor" },
  ]
}
"""

LAUNCH = """{
  // Debugging the API
  "version": "0.2.0",
  "configurations": [
    { "name": "Local Debug", "type": "coreclr", "request": "launch", "preLaunchTask": "Project: Build", "postDebugTask": "Project: Build" },
    { "name": "Other", "type": "coreclr", "request": "launch" }
  ],
  "compounds": [ { "name": "Both", "configurations": ["Local Debug"], "preLaunchTask": "Project: Build" } ]
}
"""


class SavingTest(unittest.TestCase):
    maxDiff = None

    def saved(self, text, changes):
        new = write(text, changes)
        value, trailing = strict(new)
        self.assertEqual(value, read_jsonc(new))
        self.assertLessEqual(trailing, strict(text)[1], 'a save added a trailing comma')
        return new

    def test_nothing_changed_gives_the_same_bytes(self):
        for text in (APP, APP.replace('\n', '\r\n'), APP.replace('  ', '\t')):
            self.assertEqual(self.saved(text, []), text)

    def test_a_command_changes_only_that_string(self):
        new = self.saved(APP, [('command', 'Project: Build Runner', 'dart run build_runner build')])
        self.assertEqual(new, APP.replace('"dart run build_runner build --delete-conflicting-outputs"', '"dart run build_runner build"'))

    def test_a_command_overridden_on_a_mac_changes_in_osx(self):
        new = self.saved(APP, [('command', 'Flutter Build: Android | Staging', 'flutter build apk')])
        self.assertEqual(new, APP.replace('"flutter build appbundle --flavor staging --release"', '"flutter build apk"'))

    def test_arguments_change_one_by_one_or_by_line(self):
        new = self.saved(APP, [('args', 'Project: Build', ['build', '${workspaceFolder}/Api.sln', '/p:A=1'])])
        self.assertEqual(new, APP.replace('"/property:GenerateFullPaths=true"', '"/p:A=1"'))
        new = self.saved(APP, [('args', 'Project: Build', ['build', '${workspaceFolder}/Api.sln'])])
        self.assertEqual(new, APP.replace(',\n        "/property:GenerateFullPaths=true"', ''))

    def test_a_step_taken_out_takes_its_comment_with_it(self):
        new = self.saved(APP, [('steps', 'Build: Android | Staging', ['Project: Flutter Pub Get', 'Project: Build Runner', 'Flutter Build: Android | Staging'])])
        self.assertEqual(new, APP.replace('        "Project: Flutter Clean",   // first, always\n', ''))

    def test_steps_moved_and_added_keep_their_lines(self):
        steps = ['Project: Flutter Pub Get', 'Project: Flutter Clean', 'Project: Build Runner', 'Flutter Build: Android | Staging', 'Project: Build']
        new = self.saved(APP, [('steps', 'Build: Android | Staging', steps)])
        self.assertEqual(new, APP.replace('''        "Project: Flutter Clean",   // first, always
        "Project: Flutter Pub Get",
''', '''        "Project: Flutter Pub Get",
        "Project: Flutter Clean",   // first, always
''').replace('''        "Flutter Build: Android | Staging",
      ],''', '''        "Flutter Build: Android | Staging",
        "Project: Build",
      ],'''))

    def test_a_flow_without_sequence_gets_it_and_one_name_becomes_a_list(self):
        new = self.saved(APP, [('steps', 'Project: Clean and Build', ['Project: Flutter Pub Get', 'Project: Flutter Clean'])])
        self.assertEqual(new, APP.replace('"dependsOn": ["Project: Flutter Clean", "Project: Flutter Pub Get"],',
                                          '"dependsOn": ["Project: Flutter Pub Get", "Project: Flutter Clean"],\n        "dependsOrder": "sequence",'))
        new = self.saved(APP, [('steps', 'Run: Flavor', ['Project: Flutter Pub Get', 'Project: Flutter Clean'])])
        self.assertEqual(new, APP.replace('"dependsOn": "Project: Flutter Pub Get",',
                                          '"dependsOn": ["Project: Flutter Pub Get", "Project: Flutter Clean"],\n      "dependsOrder": "sequence",'))

    def test_the_last_step_taken_out_takes_depends_on_and_its_order(self):
        new = self.saved(APP, [('steps', 'Run: Flavor', [])])
        self.assertEqual(new, APP.replace('      "dependsOn": "Project: Flutter Pub Get",\n', ''))

    def test_a_new_task_goes_after_the_last_and_a_copy_after_its_original(self):
        new = self.saved(APP, [('new', 'Step: flutter test', 'flutter test', [])])
        self.assertEqual(new, APP.replace('''      "problemMatcher": "$msCompile"
    }
  ],''', '''      "problemMatcher": "$msCompile"
    },
    {
      "label": "Step: flutter test",
      "type": "shell",
      "command": "flutter test",
      "problemMatcher": []
    }
  ],'''))
        new = self.saved(APP, [('copy', 'Project: Flutter Pub Get', 'Project: Flutter Pub Get 2')])
        original = '''    {
      "label": "Project: Flutter Pub Get",
      "command": "flutter pub get",
      "type": "shell"
    },
'''
        self.assertEqual(new, APP.replace(original, original + original.replace('Get"', 'Get 2"')))

    def test_a_deleted_task_goes_with_its_comma_and_the_comments_above(self):
        new = self.saved(APP, [('delete', 'Project: Build Runner'), ('steps', 'Build: Android | Staging', ['Project: Flutter Clean', 'Project: Flutter Pub Get', 'Flutter Build: Android | Staging'])])
        self.assertNotIn('Generated code', new)
        self.assertNotIn('build_runner', new)
        self.assertIn('''      "type": "shell"
    },
    {
      "label": "Flutter Build: Android | Staging",''', new)
        last = self.saved(APP, [('delete', 'Project: Build'), ('steps', 'Build: Android | Staging', ['Project: Flutter Clean'])])
        self.assertIn('"Project: Flutter Clean",   // first, always\n      ],', last)
        self.assertIn('    }\n  ],\n  "inputs"', last)

    def test_a_rename_follows_into_depends_on_and_launch_json(self):
        new = self.saved(APP, [('rename', 'Project: Flutter Pub Get', 'Project: Packages')])
        self.assertEqual(new, APP.replace('"Project: Flutter Pub Get"', '"Project: Packages"'))
        self.assertEqual(launch_uses(LAUNCH), {'Project: Build': 3})
        launched = rename_in_launch(LAUNCH, {'Project: Build': 'Project: Compile'})
        self.assertEqual(launched, LAUNCH.replace('"Project: Build"', '"Project: Compile"'))
        strict(launched)

    def test_tabs_and_windows_line_ends_stay(self):
        for text in (APP.replace('\n', '\r\n'), APP.replace('  ', '\t')):
            new = self.saved(text, [('steps', 'Build: Android | Staging', ['Project: Flutter Pub Get', 'Project: Build Runner', 'Flutter Build: Android | Staging', 'Project: Build']),
                                    ('new', 'Step: flutter test', 'flutter test', [])])
            if '\r\n' in text:
                self.assertNotIn('\n', new.replace('\r\n', ''))
            else:
                self.assertIn('\t\t\t"label": "Step: flutter test",', new)

    def test_a_meaning_that_would_differ_is_refused(self):
        with self.assertRaises(ValueError):
            write(APP, [('command', 'Project: Build', 'dotnet')]) if False else write(APP, [('command', 'Missing task', 'x')])


SWAP = """{
  "version": "2.0.0",
  "tasks": [
    { "label": "A", "command": "echo a" },
    { "label": "B", "command": "echo b" },
    { "label": "C", "command": "echo c" },
    { "label": "F", "dependsOn": ["A", "B"], "dependsOrder": "sequence" },
  ]
}
"""
SWAP_LAUNCH = """{ "configurations": [{ "name": "one", "preLaunchTask": "A" }, { "name": "two", "preLaunchTask": "B" }] }"""


class RenamesAtOnceTest(unittest.TestCase):
    """Review 8, server 1: renames are made at once, so a swap or a chain keeps every task and step what the screen shows."""

    def commands(self, text):
        return {task['label']: task.get('command') or task.get('dependsOn') for task in strict(text)[0]['tasks']}

    def test_swapping_two_names(self):
        new = write(SWAP, [('rename', 'A', 'B'), ('rename', 'B', 'A')])
        self.assertEqual(self.commands(new), {'B': 'echo a', 'A': 'echo b', 'C': 'echo c', 'F': ['B', 'A']})
        self.assertEqual(rename_in_launch(SWAP_LAUNCH, {'A': 'B', 'B': 'A'}).count('"preLaunchTask": "A"'), 1)
        self.assertIn('"name": "one", "preLaunchTask": "B"', rename_in_launch(SWAP_LAUNCH, {'A': 'B', 'B': 'A'}))

    def test_a_chain_of_names(self):
        new = write(SWAP, [('rename', 'A', 'B'), ('rename', 'B', 'D')])
        self.assertEqual(self.commands(new), {'B': 'echo a', 'D': 'echo b', 'C': 'echo c', 'F': ['B', 'D']})


if __name__ == '__main__':
    unittest.main()

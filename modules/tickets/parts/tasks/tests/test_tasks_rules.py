"""Tasks' rules without a server (docs/ticket-revamp/specs/tasks.md): rows, buttons, what's in front, what needs a PC (rules 7 to 9); every
question with and without its reason, and Claude's refusal (23 to 28); plain lines and errors (36 to 41); again from a step (29, 30); and what
a change affects, what can be added, and the changes in words (13 to 17)."""

import unittest

import wb_task_again as again
import wb_task_asks as asks
import wb_task_changes as changes
import wb_task_list as listing
import wb_task_words as words
import wb_tasks_json

FLUTTER = ['Project: Flutter Clean', 'Project: Flutter Pub Get', 'Project: Build Runner']


def step(label, said):
    return {'label': label, 'said': said, 'command': said}


def task(label, steps, flow=True, hidden=False, locked=None):
    return {'label': label, 'hidden': hidden, 'flow': flow, 'steps': steps, 'locked': locked}


CLEAN, GET, RUNNER = step(FLUTTER[0], 'flutter clean'), step(FLUTTER[1], 'flutter pub get'), step(FLUTTER[2], 'dart run build_runner build')
STAGING = step('Flutter Build: Android | Staging', 'flutter build appbundle --flavor staging')
PROD = step('Flutter Build: Android | Prod', 'flutter build appbundle --flavor prod')
UPLOAD = step('Upload: iOS | Staging', 'dart tool/upload_build.dart build/ios/ipa ipa app-staging')
WINDOWS = step('Flutter Build: Windows | Staging', 'flutter build windows')
TASKS = [task('Build: Android | Staging', [CLEAN, GET, RUNNER, STAGING]), task('Build: Android | Prod', [CLEAN, GET, RUNNER, PROD]),
         task('Build: iOS | Staging', [CLEAN, GET, RUNNER, UPLOAD]), task('Build: Windows | Staging', [CLEAN, WINDOWS]),
         task('Project: Clean and Build', [CLEAN, GET, RUNNER]), task(FLUTTER[0], [CLEAN], False), task('Create: Local msix', [step('Create: Local msix', 'dart run msix:create')], False),
         task('Flutter Build: Android | Staging', [STAGING], False), task('Hidden: Thing', [CLEAN], False, hidden=True),
         task('Run: Flavor', [step('Run: Flavor', 'flutter run --flavor ${input:flavor}')], False, locked='VS Code fills in ${input:flavor} when it starts')]


class ListTest(unittest.TestCase):
    def test_rows_buttons_and_what_is_in_front(self):
        found = listing.rows(TASKS, {'flutter clean': [3, 4, 2, 9, 3], 'flutter pub get': [6]})
        rows = {row['name']: [(each['button'], each['front']) for each in row['tasks']] for row in found['rows']}
        self.assertEqual([row['name'] for row in found['rows']][:3], ['Project', 'Create', 'Run'])
        self.assertEqual(rows['Build Android'], [('Staging', True), ('Prod', True)])
        self.assertEqual(rows['Build Windows'], [('Staging', False)])
        self.assertEqual(rows['Create'], [('Local msix', False)])
        self.assertEqual(rows['Flutter Build Android'], [('Staging', False)])
        self.assertNotIn('Hidden', rows)
        self.assertEqual(found['folded'], 4)
        windows = next(each for row in found['rows'] for each in row['tasks'] if each['label'] == 'Build: Windows | Staging')
        self.assertTrue(windows['pc'])
        clean = next(each for row in found['rows'] for each in row['tasks'] if each['label'] == FLUTTER[0])
        self.assertEqual(clean['time'], 3)

    def test_without_flows_everything_is_in_front(self):
        alone = [task('Project: Build', [step('Project: Build', 'dotnet build')], False), task('Project: Test', [step('Project: Test', 'dotnet test')], False)]
        self.assertEqual(listing.rows(alone, {})['folded'], 0)

    def test_a_flow_has_no_time_while_one_step_has_none(self):
        self.assertIsNone(listing.flow_time({'flutter clean': [3]}, [CLEAN, GET]))
        self.assertEqual(listing.flow_time({'flutter clean': [3], 'flutter pub get': [5, 7, 6]}, [CLEAN, GET]), 9)


class AskTest(unittest.TestCase):
    def found(self, steps, busy=()):
        return asks.found(steps, wb_tasks_json.reasons(steps), 355, list(busy))

    def test_nothing_to_ask(self):
        self.assertIsNone(asks.question(self.found([CLEAN, GET, RUNNER, STAGING])))

    def test_public_production_hot_reload_and_another_task(self):
        self.assertEqual(asks.question(self.found([CLEAN, UPLOAD]))['title'], 'Puts a build where others get it. Run anyway?')
        self.assertEqual(asks.question(self.found([GET, PROD]))['title'], "Builds production from #355's branch. Run anyway?")
        app = {'kind': 'app', 'what': "#355's app", 'reloads': 'Pixel 8'}
        self.assertEqual(asks.question(self.found([CLEAN, GET], [app]))['title'], 'Stops hot reload on Pixel 8. Run anyway?')
        self.assertIsNone(asks.question(self.found([GET], [app])))
        self.assertIsNone(asks.question(self.found([CLEAN], [{'kind': 'app', 'what': "#355's app"}])))
        other = {'kind': 'task', 'what': 'The task Build: iOS | Staging', 'run': '7'}
        said = asks.question(self.found([GET], [other]))
        self.assertEqual((said['title'], said['yes']), ('Only one task at a time in a folder', 'Stop it and run'))

    def test_several_reasons_make_one_question_public_first(self):
        other = {'kind': 'task', 'what': 'The task X', 'run': '7'}
        found = self.found([CLEAN, PROD, UPLOAD], [other, {'kind': 'app', 'what': 'app', 'reloads': 'Pixel 8'}])
        said = asks.question(found)
        self.assertEqual(said['title'], 'Puts a build where others get it. Run anyway?')
        self.assertEqual(len(said['lines']), 4)
        self.assertEqual([each['kind'] for each in found], ['public', 'production', 'reload', 'other'])

    def test_a_yes_holds_for_those_reasons_only(self):
        found = self.found([CLEAN, UPLOAD])
        yes = asks.question(found)['reasons']
        self.assertEqual(asks.missing(found, yes), [])
        more = self.found([CLEAN, UPLOAD], [{'kind': 'task', 'what': 'The task X', 'run': '8'}])
        self.assertEqual([each['kind'] for each in asks.missing(more, yes)], ['other'])
        self.assertTrue(asks.missing(found, []))

    def test_claude_cannot_say_yes(self):
        self.assertIn('ask them to press Run', asks.for_claude(self.found([UPLOAD])))
        self.assertIsNone(asks.for_claude(self.found([GET])))

    def test_a_task_started_elsewhere_is_named(self):
        found = self.found([GET], [{'kind': 'task', 'what': 'The task X'}])
        self.assertFalse(asks.foreign(found)['ours'])

    def test_words_split_at_capitals_and_marks(self):
        self.assertIn('upload', listing.words('tool/upload_build.dart'))
        self.assertIn('upload', listing.words('UploadBuild'))
        self.assertNotIn('upload', listing.words('uploaded'))


class WordsTest(unittest.TestCase):
    def test_plain_lines_of_passed_steps(self):
        cases = [('flutter clean', 'Deleting build...\n', 'Deleted the old build'),
                 ('flutter pub get', 'Got dependencies!\n22 packages have newer versions incompatible with dependency constraints.\n', 'Got the packages. 22 have newer versions'),
                 ('dart run build_runner build', '[INFO] Succeeded after 1m 12s with 412 outputs (2081 actions)\n', 'Wrote 412 generated files'),
                 ('flutter build appbundle', '✓ Built build/app/outputs/bundle/stagingRelease/app.aab (48.2MB)\n', 'Built the app, 48.2 MB'),
                 ('dotnet build', 'Build succeeded with 3 warning(s) in 4.1s\n', 'Built, 3 warnings'),
                 ('dotnet test', 'Passed!  - Failed: 0, Passed: 412, Skipped: 3, Total: 415\n', '412 tests passed, 3 skipped'),
                 ('echo hi', 'one\n/Users/me/a/b\n\x1b[32mAll good here\x1b[0m\n[=====>    ] 50%\n', 'All good here'),
                 ('true', '', 'Finished')]
        for command, output, said in cases:
            with self.subTest(command=command):
                self.assertEqual(words.passed_line(command, output, '/Users/me')[0], said)
        self.assertEqual(words.passed_line('dart tool/collect.dart', 'Saved /Users/me/Documents/builds/Staging/app.aab\n', '/Users/me'),
                         ('Saved it in ~/Documents/builds/Staging', '/Users/me/Documents/builds/Staging/app.aab'))

    def test_a_failed_step_keeps_the_tools_words_and_where(self):
        import wb_build_errors
        output = ("lib/a/b.dart:142:40: Error: The method 'artifactUrlFor' isn't defined for the class 'X'.\n\nFAILURE: Build failed with an exception.\n"
                  "* What went wrong:\nExecution failed for task ':app:compileFlutterBuildStagingRelease'.\n")
        found = wb_build_errors.found(output, 1)
        self.assertEqual(words.failed_line('flutter build', found, 1), "The Dart code doesn't compile")
        self.assertEqual(found['lines'][1], "Error: The method 'artifactUrlFor' isn't defined for the class 'X'.")
        self.assertEqual(words.place_of(found), ('lib/a/b.dart', 142))
        self.assertEqual(words.failed_line('flutter build', wb_build_errors.found('zsh: command not found: flutter', 127), 127), "flutter wasn't found by your login shell")
        code = words.code_round([f'line {n}' for n in range(1, 200)], 142)
        self.assertEqual([(each['n'], each['hit']) for each in code], [(140, False), (141, False), (142, True), (143, False)])


class AgainTest(unittest.TestCase):
    RUN = {'id': '1', 'state': 'failed', 'folder': '/w', 'started': 1000,
           'steps': [dict(CLEAN, state='done'), dict(GET, state='done'), dict(RUNNER, state='bad'), dict(STAGING, state='skip')]}
    NOW = [CLEAN, GET, RUNNER, STAGING]

    def test_again_from_the_failed_step_unless(self):
        self.assertEqual(again.again_from(self.RUN, self.NOW, '/w', None), {'from': 2, 'why': None})
        self.assertIn('another folder', again.again_from(self.RUN, self.NOW, '/clone', None)['why'])
        self.assertIn('others now', again.again_from(self.RUN, self.NOW[:3], '/w', None)['why'])
        changed = [CLEAN, dict(GET, said='flutter pub get --offline'), RUNNER, STAGING]
        self.assertIn('Flutter Pub Get', again.again_from(self.RUN, changed, '/w', None)['why'])
        self.assertIn('flutter clean', again.again_from(self.RUN, self.NOW, '/w', 2000)['why'])
        self.assertEqual(again.again_from(self.RUN, self.NOW, '/w', 500)['from'], 2)

    def test_kept_steps_and_their_time(self):
        steps = again.fresh_steps(self.NOW, 2, self.RUN)
        self.assertEqual([each['state'] for each in steps], ['kept', 'kept', 'wait', 'wait'])
        self.assertIsNone(steps[0]['took'])

    def test_stopped_and_failed_mark_the_rest(self):
        steps = again.fresh_steps(self.NOW)
        self.assertEqual([each['state'] for each in again.stopped(steps, 1)], ['wait', 'stopped', 'skip', 'skip'])
        self.assertEqual([each['state'] for each in again.failed(steps, 0)], ['wait', 'skip', 'skip', 'skip'])


def disk_task(label, steps=(), command=None, sequence=True):
    return {'label': label, 'steps': list(steps), 'command': command, 'args': [], 'hidden': False, 'sequence': sequence, 'osx': False}


DISK = [disk_task('Build: Android | Staging', FLUTTER + ['Flutter Build: Android | Staging']), disk_task('Build: Mobile | Staging', ['Project: Clean and Build', 'Flutter Build: Android | Staging']),
        disk_task('Project: Clean and Build', FLUTTER, sequence=False), disk_task(FLUTTER[0], command='flutter clean'), disk_task(FLUTTER[1], command='flutter pub get'),
        disk_task(FLUTTER[2], command='dart run build_runner build'), disk_task('Flutter Build: Android | Staging', command='flutter build appbundle')]


def touched(name, **more):
    base = next(each for each in DISK if each['label'] == name)
    return {'id': name, 'was': name, 'copyOf': None, 'label': name, 'steps': list(base['steps']), 'command': base['command'], 'args': [], 'gone': False, **more}


class ChangesTest(unittest.TestCase):
    def test_a_command_affects_every_task_that_runs_it(self):
        draft = {'tasks': [touched(FLUTTER[2], command='dart run build_runner build -v')]}
        tasks, _ = changes.wanted(DISK, draft)
        said = changes.in_words(DISK, draft, tasks)
        self.assertEqual(said[0]['lines'], [{'what': 'command', 'mac': False}])
        self.assertEqual(said[0]['affects'], ['Build: Android | Staging', 'Build: Mobile | Staging', 'Project: Clean and Build'])

    def test_steps_out_in_order_and_sequence(self):
        draft = {'tasks': [touched('Project: Clean and Build', steps=[FLUTTER[1], FLUTTER[0], {'command': 'flutter test --coverage now'}])]}
        tasks, made = changes.wanted(DISK, draft)
        self.assertEqual(made, {'Step: flutter test --coverage': 'flutter test --coverage now'})
        lines = changes.in_words(DISK, draft, tasks)[0]['lines']
        self.assertEqual([line['what'] for line in lines], ['out', 'in', 'order', 'sequence'])
        self.assertEqual(changes.step_name('flutter test --coverage', {'Step: flutter test --coverage'}), 'Step: flutter test --coverage 2')

    def test_a_rename_keeps_its_place_in_every_flow(self):
        draft = {'tasks': [touched(FLUTTER[0], label='Project: Clean')]}
        tasks, _ = changes.wanted(DISK, draft)
        self.assertEqual(next(each for each in tasks if each['label'] == 'Project: Clean and Build')['steps'][0], 'Project: Clean')
        self.assertIsNone(changes.problems(tasks))

    def test_what_can_be_added(self):
        tasks, _ = changes.wanted(DISK, {})
        offered = [each['label'] for each in changes.addable(tasks, 'Project: Clean and Build', {FLUTTER[2]: None})]
        self.assertNotIn('Project: Clean and Build', offered)
        self.assertNotIn('Build: Mobile | Staging', offered)
        self.assertNotIn(FLUTTER[0], offered)
        self.assertIn('Flutter Build: Android | Staging', offered)

    def test_what_cant_be_looked_at_yet(self):
        tasks, _ = changes.wanted(DISK, {'tasks': [touched(FLUTTER[0], command=' ')]})
        self.assertIn('empty command', changes.problems(tasks))
        tasks, _ = changes.wanted(DISK, {'tasks': [{'id': 'n', 'was': None, 'copyOf': None, 'label': 'New task', 'steps': [], 'command': None, 'gone': False}]})
        self.assertIn('no steps', changes.problems(tasks))
        tasks, _ = changes.wanted(DISK, {'tasks': [touched(FLUTTER[0], label=FLUTTER[1])]})
        self.assertIn('Two tasks', changes.problems(tasks))



class HiddenTasksTest(unittest.TestCase):
    """Review 8, server 7: VS Code's "hide": true keeps a task off the screen; it stays a step of the flows that run it."""

    def test_hide_keeps_a_task_off_the_list(self):
        import json
        import os
        import tempfile
        import wb_task_list
        from wb_tasks_model import Model
        with tempfile.TemporaryDirectory() as folder:
            os.makedirs(os.path.join(folder, '.vscode'))
            with open(os.path.join(folder, '.vscode', 'tasks.json'), 'w') as file:
                json.dump({'version': '2.0.0', 'tasks': [{'label': 'Outer', 'dependsOn': ['Inner']},
                                                         {'label': 'Inner', 'command': 'echo in', 'hide': True}]}, file)
            listed = wb_task_list.rows(Model(folder, None).gathered(), {})
        names = [task['label'] for row in listed['rows'] for task in row['tasks']]
        self.assertEqual(names, ['Outer'])


if __name__ == '__main__':
    unittest.main()

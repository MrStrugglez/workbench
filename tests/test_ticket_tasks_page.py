"""Tasks (docs/ticket-revamp/specs/tasks.md) over tests/tasks_page.py: the routes on a real server with stand-in flutter and dart, and
job 17 of usability.md in a real WebKit page: run a task, and find why it failed."""

import json
import os
import shutil
import sys
import unittest

from tests.tasks_page import TASKS, TasksServer
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.ticket_page import look

# The strict JSON-with-comments reader the part's own tests use.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'modules', 'tickets', 'parts', 'tasks', 'tests'))
from jsonc_strict import strict  # noqa: E402

STAGING, PROD, IOS = 'Build: Android | Staging', 'Build: Android | Prod', 'Build: iOS | Staging'


class TasksRoutesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = TasksServer(fail=True).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def ended(self, run_id):
        return self.server.wait(lambda: next((run for run in self.server.runs() if run['id'] == run_id and run['state'] != 'running'), None),
                                f'{run_id} ends', 60)

    def test_a_failed_flow_says_where_and_why_with_a_log_per_step(self):
        status, answer = self.server.run(STAGING)
        self.assertEqual(status, 200, answer)
        run = self.ended(answer['run']['id'])
        self.assertEqual(run['state'], 'failed')
        self.assertEqual([step['state'] for step in run['steps']], ['done', 'done', 'done', 'bad'])
        self.assertEqual(run['steps'][1]['line'], 'Got the packages. 22 have newer versions')
        error = run['steps'][3]['error']
        self.assertEqual((error['file'], error['at'], error['kind']), ('lib/core/network/network_file_0.dart', 5, 'dart'))
        self.assertEqual([line['n'] for line in error['code'] if line['hit']], [5])
        first = self.server.ask(f"/api/tasks/output?run={run['id']}&step=0")['text']
        last = self.server.ask(f"/api/tasks/output?run={run['id']}&step=3")['text']
        self.assertIn('Deleting build', first)
        self.assertNotIn('Deleting build', last)
        self.assertIn("isn't defined", last)
        again = self.server.ask(f"/api/tasks/again?projectId=101&iid=355&run={run['id']}")
        self.assertEqual(again['from'], 3, again)
        status, answer = self.server.run(STAGING, again=run['id'], **{'from': 3})
        self.assertEqual(status, 200, answer)
        rerun = self.ended(answer['run']['id'])
        self.assertEqual([step['state'] for step in rerun['steps']], ['kept', 'kept', 'kept', 'bad'])

    def test_production_and_public_ask_first_and_claude_is_refused(self):
        status, answer = self.server.run(PROD)
        self.assertEqual(status, 200, answer)
        self.assertIn('asks', answer)
        self.assertEqual(answer['asks']['reasons'], [f'production Flutter Build: Android | Prod'], answer)
        status, answer = self.server.run(IOS, yes=['production'])
        self.assertEqual((status, answer['asks']['reasons']), (200, ['public Upload: iOS | Staging']), answer)
        self.assertIn("Couldn't", self.server.said('/api/tasks/agent', do='run', task=IOS))
        # The run part's do=task said yes for Claude before: no more.
        self.assertIn('production', self.server.said('/api/app-run/agent', do='task', task=PROD))
        self.assertIn('passed — Got the packages', self.server.said('/api/tasks/agent', do='run', task='Project: Flutter Pub Get'))
        # Review 8, server 4: the run part's do=task and the old page's route run through Tasks, by its rules.
        self.assertIn('passed', self.server.said('/api/app-run/agent', do='task', task='Project: Build Runner'))
        self.assertTrue([run for run in self.server.runs() if run['label'] == 'Project: Build Runner' and run['by'] == 'claude'])
        status, old = self.server.post('/api/app-run/task', folder=self.server.worktree, label=PROD, projectId=101, iid=355)
        self.assertEqual(status, 409, old)
        self.assertIn('Tasks screen', old.get('error', ''))
        self.assertFalse([run for run in self.server.runs() if run['label'] in (PROD, IOS)])


    def test_a_running_task_fills_folder_busy_and_stops(self):
        status, answer = self.server.run('Project: Slow')
        self.assertEqual(status, 200, answer)
        run_id = answer['run']['id']
        try:
            # Git refuses to switch the branch under it (rule 34); another task asks first.
            status, other = self.server.run('Project: Flutter Pub Get')
            self.assertEqual(other['asks']['reasons'], [f'other {run_id}'], other)
            self.assertIn('Project: Slow', self.server.said('/api/app-run/agent', do='task', task='Project: Flutter Pub Get'))
            self.assertIn('Project: Slow', self.server.said('/api/tasks/agent', do='run', task='Project: Flutter Pub Get'))
            # Review 8, server 6: the older routes that move a branch or remove the folder ask folder.busy too.
            status, removed = self.server.send('/api/worktree/remove', {'path': self.server.worktree})
            self.assertEqual(status, 409, removed)
            self.assertIn('Project: Slow runs in the worktree', removed.get('error', ''))
        finally:
            status, stopped = self.server.post('/api/tasks/stop', run=run_id)
        self.assertEqual(status, 200, stopped)
        self.assertEqual(self.ended(run_id)['state'], 'stopped')

    def test_a_secret_from_the_environment_never_reaches_the_log(self):
        """Review 8, server 3: the log says the command as written; what ${env:…} stands for stays out of it and out of Claude's answer."""
        status, answer = self.server.run('Project: Token')
        run = self.ended(answer['run']['id'])
        text = self.server.ask(f"/api/tasks/output?run={run['id']}&step=0")['text']
        self.assertIn('$ echo calling --token=${env:FAKE_TOKEN}', text)
        self.assertNotIn('s3cr3t-value', text.split('\n', 1)[0])
        self.assertNotIn('$ echo calling --token=s3cr3t', self.server.said('/api/app-run/agent', do='task', task='Project: Token'))

    def test_handing_a_failure_to_the_chat_once(self):
        status, answer = self.server.run(STAGING)
        run = self.ended(answer['run']['id'])
        status, handed = self.server.post('/api/tasks/hand', projectId=101, iid=355, run=run['id'])
        self.assertEqual(status, 200, handed)
        told = self.server.wait(self.server.told, 'the chat is told')
        self.assertIn('artifactUrlFor', json.dumps(told))
        status, again = self.server.post('/api/tasks/hand', projectId=101, iid=355, run=run['id'])
        self.assertEqual(len(self.server.told()), len(told), again)

    def screen_and_entry(self):
        screen = self.server.ask('/api/tasks/screen?projectId=101&iid=355')
        disk = {task['label']: task for task in screen['tasks']}

        def entry(name, **change):
            task = disk[name]
            return {'id': name, 'was': name, 'copyOf': None, 'label': name, 'steps': task['steps'], 'command': task.get('command'),
                    'args': task.get('args'), 'gone': False, **change}
        return screen, disk, entry

    def save(self, draft, path='/api/tasks/save'):
        status, answer = self.server.post(path, projectId=101, iid=355, draft=draft)
        self.assertEqual(status, 200, answer)
        return answer

    def test_settling_one_conflict_leaves_the_others(self):
        """Review 8, page 1: Keep mine on one task changed on both sides; the other stays a conflict and Save refuses."""
        before = self.server.tasks_text()
        screen, disk, entry = self.screen_and_entry()
        windows, flavor = 'Flutter Build: Windows | Staging', 'Run: Flavor'
        base = {name: {key: disk[name].get(key) for key in ('label', 'steps', 'command', 'args')} for name in (windows, flavor)}
        draft = {'fingerprint': screen['file']['fingerprint'], 'base': base, 'tasks': [
            entry(windows, command='flutter build windows --MINE'), entry(flavor, command='flutter run --MINE')]}
        theirs = before.replace('"flutter build windows"', '"flutter build windows --THEIRS"').replace('--flavor ${input:flavor}', '--THEIRS')
        path = os.path.join(self.server.worktree, '.vscode', 'tasks.json')
        try:
            with open(path, 'w', encoding='utf-8') as file:
                file.write(theirs)
            looked = self.save(draft, '/api/tasks/preview')
            self.assertEqual(sorted(each['task'] for each in looked['conflicts']), [windows, flavor])
            mine = next(each for each in looked['conflicts'] if each['task'] == windows)
            kept = dict(draft, fingerprint=looked['fingerprint'], base=dict(base, **{windows: mine['theirs']}))
            self.assertEqual([each['task'] for each in self.save(kept, '/api/tasks/preview')['conflicts']], [flavor])
            self.assertFalse(self.save(kept)['saved'])
            self.assertEqual(self.server.tasks_text(), theirs)
        finally:
            with open(path, 'w', encoding='utf-8') as file:
                file.write(before)

    def test_a_file_that_appeared_meanwhile_is_shown_again(self):
        """Review 8, server 8: begun with no tasks.json (no fingerprint); one appears; Save shows the screen again instead of adding to it."""
        before = self.server.tasks_text()
        new = {'id': 'n', 'was': None, 'copyOf': None, 'label': 'Mine: New', 'steps': [], 'command': 'echo new', 'args': None, 'gone': False}
        answer = self.save({'fingerprint': None, 'base': {}, 'tasks': [new]})
        self.assertFalse(answer['saved'], answer)
        self.assertTrue(answer['meanwhile'], answer)
        self.assertEqual(self.server.tasks_text(), before)

    def test_saving_changes_only_what_was_changed_and_still_parses(self):
        before = self.server.tasks_text()
        screen, disk, entry = self.screen_and_entry()
        draft = {'fingerprint': screen['file']['fingerprint'], 'base': {}, 'tasks': [
            entry('Project: Slow', label='Project: Slower'),
            entry(PROD, steps=['Project: Flutter Clean', 'Project: Flutter Pub Get', 'Flutter Build: Android | Prod'])]}
        status, preview = self.server.post('/api/tasks/preview', projectId=101, iid=355, draft=draft)
        self.assertEqual(status, 200, preview)
        self.assertFalse(preview['conflicts'], preview)
        status, saved = self.server.post('/api/tasks/save', projectId=101, iid=355, draft=draft, fingerprint=preview['fingerprint'])
        self.assertEqual(status, 200, saved)
        after = self.server.tasks_text()
        strict(after)
        self.maxDiff = None
        self.assertEqual(after, before.replace('"label": "Project: Slow"', '"label": "Project: Slower"').replace(
            '["Project: Flutter Pub Get", "Flutter Build: Android | Prod"]', '["Project: Flutter Clean", "Project: Flutter Pub Get", "Flutter Build: Android | Prod"]'))
        # Saving the same draft again, over what's now on disk, changes nothing more (a write sent twice).
        status, twice = self.server.post('/api/tasks/save', projectId=101, iid=355, draft=draft, fingerprint=preview['fingerprint'])
        self.assertEqual(self.server.tasks_text(), after, twice)


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TasksPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()
        cls.server = TasksServer(fail=True).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def see(self, address, body, size=SIZES[0]):
        report = look(self.server, address, probe(body), size, seconds='3', frames=True)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if r['status'] in (0, 500)], [], report)
        return report['probe']

    def test_job_17_run_a_task_and_find_why_it_failed(self):
        for size in SIZES:
            with self.subTest(size=size):
                found = self.see('#t/101/355', """
                  await until(() => $('[data-panel=tasks] .tf-tab'), 'the Tasks tab');
                  await press('t'); await until(() => screen() === 'tasks', 'the Tasks screen');
                  const button = await until(() => $('[data-task="Build: Android | Staging"]'), 'the task');
                  await wait(800); button.click();  // after the 0.65 s guard on buttons that just appeared
                  const log = await until(() => $('.tk-log.is-failed'), 'the log of the failed run');
                  const error = await until(() => log.querySelector('.tk-err'), 'the error');
                  await wait(600);
                  const box = error.getBoundingClientRect();
                  return { marks: [...log.querySelectorAll('.tk-steps .tk-mark')].map((m) => m.getAttribute('aria-label')),
                    file: error.querySelector('.tk-file')?.textContent, hit: error.querySelector('.tk-code .hit')?.textContent,
                    arm: error.querySelector('.arm')?.getAttribute('aria-label'), again: error.querySelector('.tk-err-do .button')?.textContent,
                    seen: box.top >= 0 && box.top < innerHeight, wide: document.documentElement.scrollWidth <= innerWidth };""", size)
                self.assertIsInstance(found, dict, found)
                self.assertEqual(found['file'], 'lib/core/network/network_file_0.dart:5', found)
                self.assertTrue(found['hit'].startswith('5'), found)
                self.assertTrue(found['arm'] and 'failed at Flutter Build: Android | Staging' in found['arm'], found)
                self.assertIn('Run again from step 4', found['again'] or '', found)
                self.assertTrue(found['seen'] and found['wide'], found)

    def test_find_by_keys_runs_what_was_found(self):
        found = self.see('#t/101/355/tasks', """
          const input = await until(() => $('.tk-find input'), 'find');
          input.focus(); input.value = 'pub get'; input.dispatchEvent(new Event('input', { bubbles: true }));
          await until(() => $('.tk-rs.on'), 'a result');
          await press('Enter', input);
          const log = await until(() => $('.tk-log.is-done'), 'the log');
          return log.querySelector('.tk-facts')?.textContent;""")
        self.assertIn('Flutter Pub Get', found or '')

    def test_take_a_step_out_see_what_changes_and_save(self):
        before = self.server.tasks_text()
        found = self.see('#t/101/355/tasks', """
          const byText = (q, words) => [...document.querySelectorAll(q)].find((e) => e.textContent.includes(words));
          (await until(() => byText('.tk-top button', 'Change tasks'), 'Change tasks')).click();
          await until(() => byText('.tk-eh', 'Which task'), 'the Change tasks page');
          const card = await until(() => [...document.querySelectorAll('h3.tk-row')].find((h) => h.textContent === 'Build Android')?.nextElementSibling
            ?.querySelectorAll('.tk-t')[1], 'the task to change');
          await wait(800); card.click();
          const out = await until(() => $('[aria-label="Take Project: Flutter Pub Get out of this task"]'), 'the step');
          await wait(800); out.click();
          const see = await until(() => { const b = byText('.tk-save-bar button', 'See what changes'); return b && !b.disabled && b; }, 'See what changes');
          await wait(800); see.click();
          const save = await until(() => { const b = byText('button', 'Save tasks.json'); return b && !b.disabled && b; }, 'Save');
          const diff = document.querySelector('.tk-in')?.innerText || '';
          await wait(800); save.click();
          await until(() => !byText('button', 'Save tasks.json'), 'saved');
          return { diff: diff.includes('Flutter Pub Get'), screen: screen() };""")
        self.assertIsInstance(found, dict, found)
        self.assertTrue(found['diff'], found)
        after = self.server.tasks_text()
        strict(after)
        self.assertEqual(after, before.replace('"dependsOn": ["Project: Flutter Pub Get", "Flutter Build: Android | Prod"]',
                                               '"dependsOn": ["Flutter Build: Android | Prod"]'))


OPEN_EDIT = """
  const byText = (q, words) => [...document.querySelectorAll(q)].find((e) => e.textContent.includes(words));
  const row = (name, n) => [...document.querySelectorAll('h3.tk-row')].find((h) => h.textContent === name)?.nextElementSibling?.querySelectorAll('.tk-t')[n];
  (await until(() => byText('.tk-top button', 'Change tasks'), 'Change tasks')).click();
  await until(() => byText('.tk-eh', 'Which task'), 'the Change tasks page');
  const card = await until(() => row('Build Android', 0), 'Build Android | Staging');
  await wait(800); card.click();
  await until(() => $('.tk-st'), 'the cards');
"""
RUN = """
  const play = async (label) => { const b = await until(() => $(`[data-task="${label}"]`), label); await wait(800); b.click(); };
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workbench': '1' }, body: JSON.stringify(body) }).then((r) => r.json());
  const newestRun = async () => (await (await fetch('/api/tasks/runs?projectId=101&iid=355')).json()).runs[0];
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TasksReviewPageTest(unittest.TestCase):
    """Review 8's page findings, each in a page of its own server."""

    def see(self, body, fail=True):
        with TasksServer(fail=fail) as server:
            report = look(server, '#t/101/355/tasks', probe(body), SIZES[0], seconds='3', frames=True)
            self.server_text = server.tasks_text()
        self.assertEqual(report['errors'], [], report)
        return report['probe']

    def test_run_again_from_a_step_that_asks_first_still_runs_from_that_step(self):
        """Page 2: the yes to Prod's question, pressed from "Run again from step 2", keeps step 1."""
        found = self.see(RUN + """
          await play('Build: Android | Prod');
          (await until(() => $('.tk-ask .button.primary'), 'the question'));
          await wait(800); $('.tk-ask .button.primary').click();
          await until(() => $('.tk-log.is-failed .tk-err'), 'the failed run');
          const again = await until(() => [...document.querySelectorAll('.tk-err-do .button')].find((b) => b.textContent.includes('Run again from step 2')), 'again');
          await wait(800); again.click();
          await until(() => $('.tk-ask .button.primary'), 'the question again');
          await wait(800); $('.tk-ask .button.primary').click();
          await until(async () => (await newestRun())?.fromStep === 1, 'a run from step 2').catch(() => null);
          await wait(1500);
          const run = await newestRun();
          return { fromStep: run.fromStep, states: run.steps.map((step) => step.state) };""")
        self.assertEqual(found, {'fromStep': 1, 'states': ['kept', 'bad']}, found)

    def test_run_all_again_in_the_log_shows_the_new_run(self):
        """Page 3: Run all again pressed in a failed run's log moves the log to the new run."""
        found = self.see(RUN + """
          await play('Build: Android | Staging');
          await until(() => $('.tk-log.is-failed .tk-err'), 'the failed run');
          const first = (await newestRun()).id;
          const box = $('.tk-steps');
          $('.tk-earlier')?.click(); await wait(500); $('.tk-err').scrollIntoView({ block: 'start' }); await wait(400);
          box.dispatchEvent(new Event('scroll')); await wait(200);
          const all = await until(() => $('[data-again="all"]'), 'Run all again');
          await wait(800); all.click();
          await until(async () => (await newestRun()).id !== first, 'a new run');
          await wait(2500);
          return { newest: (await newestRun()).id !== first, selected: $('.tk-rt.on')?.getAttribute('title'), tabs: document.querySelectorAll('.tk-rt').length,
                   shownIsNew: $('.tk-rt.on') === $('.tk-rt') };""")
        self.assertTrue(found['newest'] and found['shownIsNew'] and found['tabs'] == 2, found)

    def test_a_moved_step_stays_chosen(self):
        """Page 4: choose the second step and move it right with the arrows; the choice and the panel below follow it."""
        found = self.see(OPEN_EDIT + """
          document.querySelectorAll('.tk-st')[1].querySelector('.tk-nm').click(); await wait(300);
          const grip = document.querySelectorAll('.tk-st')[1].querySelector('.tk-grip');
          grip.focus(); grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await wait(600);
          return { order: [...document.querySelectorAll('.tk-st .tk-nm')].map((b) => b.textContent), on: $('.tk-st.on .tk-nm')?.textContent,
                   panel: $('.tk-det')?.innerText.split('\\n')[0] };""")
        self.assertEqual(found['order'][2], 'Project: Flutter Pub Get', found)
        self.assertEqual(found['on'], 'Project: Flutter Pub Get', found)

    def test_a_new_question_in_place_takes_the_focus_and_waits(self):
        """Page 5: a yes that meets a new reason (another task started meanwhile) shows the new question with the focus on Don't run,
        and an at-once second press doesn't answer it."""
        found = self.see(RUN + """
          await play('Build: Android | Prod');
          await until(() => $('.tk-ask .button.primary'), 'the question');
          await post('/api/tasks/run', { projectId: 101, iid: 355, label: 'Project: Slow' });
          await wait(800); $('.tk-ask .button.primary').click();
          await until(() => $('.tk-ask')?.textContent.includes('Only one task'), 'the second question');
          await wait(100);
          const focus = document.activeElement?.textContent;
          $('.tk-ask .button.primary').click(); await wait(800);
          const runs = (await (await fetch('/api/tasks/runs?projectId=101&iid=355')).json()).runs;
          await post('/api/tasks/stop', { run: runs.find((run) => run.label === 'Project: Slow').id });
          return { focus, prod: runs.filter((run) => run.label === 'Build: Android | Prod').length };""")
        self.assertEqual(found, {'focus': "Don't run", 'prod': 0}, found)

    def test_undo_after_discard_keeps_changes_begun_since(self):
        """Page 6: Discard, change something new, then Undo: the new change stays."""
        found = self.see(OPEN_EDIT + """
          const out = () => $('.tk-st .tk-x');
          out().click(); await wait(400);
          const discard = await until(() => byText('.tk-save-bar button', 'Discard'), 'Discard');
          discard.click(); await wait(400);
          const undo = $('.toast-undo');
          await until(() => byText('.tk-top button', 'Change tasks'), 'the list');
          byText('.tk-top button', 'Change tasks').click();
          await until(() => byText('.tk-eh', 'Which task'), 'Change tasks');
          await wait(800); row('Build Android', 1).click();
          const cards = await until(() => document.querySelectorAll('.tk-st').length && document.querySelectorAll('.tk-st'), 'Prod');
          await wait(800); cards[0].querySelector('.tk-x').click(); await wait(400);
          undo.click(); await wait(600);
          return [$('.tk-title')?.value, document.querySelectorAll('.tk-st').length];""")
        self.assertEqual(found, [PROD, 1], found)

    def test_save_waits_a_moment_after_it_appears(self):
        """Page 7: a press on Save tasks.json the moment it shows up doesn't save."""
        found = self.see(OPEN_EDIT + """
          $('.tk-st .tk-x').click();
          const see = await until(() => { const b = byText('.tk-save-bar button', 'See what changes'); return b && !b.disabled && b; }, 'See what changes');
          await wait(800); see.click();
          const save = await until(() => { const b = byText('button', 'Save tasks.json'); return b && !b.disabled && b; }, 'Save');
          save.click(); await wait(600);
          return Boolean(byText('button', 'Save tasks.json'));""")
        self.assertTrue(found, found)
        self.assertEqual(self.server_text, TASKS)


if __name__ == '__main__':
    unittest.main()

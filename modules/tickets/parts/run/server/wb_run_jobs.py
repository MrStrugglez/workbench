"""One start of the app, in its own thread (docs/ticket-revamp/specs/run.md, rules 15 to 22, 28 to 35): the runs in the way stopped first, the
preLaunchTask, the device reached (booted if it's off), then `flutter run` or the API, following what their lines say until they end."""

import os
import re
import shlex
import threading

import wb_run_steps as steps_of
import wb_runs
import wb_tasks_json
from wb_launch_file import from_clone
from wb_run_api_rules import QUIET_SECONDS, address, command, in_use, open_target
from wb_run_configs import flutter_args
from wb_run_ports import listener
from wb_shared import Conflict


class Failed(Exception):
    def __init__(self, step, words, lines=()):
        super().__init__(words)
        self.step, self.words, self.lines = step, words, list(lines)


def flutter_steps(device, task):
    return steps_of.plan(device['kind'], device['state'] == 'off', task)


def api_steps(task, steps):
    return steps_of.api_plan({'label': task, 'command': ' '.join(each['command'] for each in steps)} if task else None)


class Job:
    def __init__(self, runner, run_id, config, folder, clone, task_steps, way):
        self.runner, self.runs, self.run_id = runner, runner.runs, run_id
        self.config, self.folder, self.clone, self.task_steps, self.way = config, folder, clone, task_steps, way
        self.facts = self.runs.get(run_id)
        self.ran = False
        self.lost = False

    def set(self, **changes):
        self.runs.set(self.run_id, **changes)

    def log(self, text):
        self.runs.write(self.run_id, text)

    def cancelled(self):
        return self.runs.cancelled(self.run_id)

    # The parts of a start

    def replace(self):
        """Rule 15.4: the runs in the way stop, and have ended, before anything starts. One that won't: the new run isn't started."""
        for run in self.way:
            try:
                self.runner.stop(run['id'], why=None if run.get('ticket') == self.facts['ticket'] else f"Replaced by {self.facts['label']}")
            except Conflict as error:
                raise Failed(None, f"{run.get('label')}'s app couldn't be stopped.") from error

    def pre_task(self, step):
        for task in self.task_steps:
            self.set(step=step)
            self.log(f"▶ Task: {task['label']}\n")
            code = self.runs.command(self.run_id, task['command'], task['cwd'], env=task['env'], whole=True, shown=task['said'])
            if self.cancelled():
                raise InterruptedError()
            if code:
                found = self.runner.failure(self.run_id, code)
                raise Failed(step, f"{self.title(step)}", found['lines'] or [found['says']])

    def title(self, step):
        return steps_of.title(self.facts.get('deviceName') if self.facts.get('appKind') == 'flutter' else None, step, self.facts.get('task'))

    def fail(self, failure):
        self.set(state='failed', step=None, failedStep=failure.step, error=failure.words, errorLines=failure.lines)

    def guarded(self, work):
        try:
            self.replace()
            work()
        except InterruptedError:
            self.set(state='stopped', step=None)
        except Failed as failure:
            self.log(f'{failure.words}\n')
            self.fail(failure)
        except (OSError, RuntimeError, LookupError, ValueError) as error:
            self.log(f'{error}\n')
            self.fail(Failed(self.runs.get(self.run_id).get('step'), str(error)))

    # Flutter

    def flutter(self):
        self.guarded(self._flutter)

    def _flutter(self):
        planned = self.facts['steps']
        if self.facts.get('task'):
            self.pre_task(self.facts['task'])
        boot = next((step for step in planned if step in steps_of.BOOT.values()), None)
        if boot:
            self.set(step=boot)
        try:
            target = self.runner.devices().reach(self.facts['device'], self.log, self.cancelled)
        except (RuntimeError, LookupError) as error:
            raise Failed(boot, f"Didn't start: {error}" if not boot else self.title(boot), [str(error)]) from error
        if self.cancelled():
            raise InterruptedError()
        self.set(step=steps_of.BUILD)
        fill = lambda text: wb_tasks_json.expand(str(text), self.folder)
        cwd, args = flutter_args(self.config, fill)
        cwd = os.path.join(self.folder, cwd) if cwd else self.folder
        args, borrowed = from_clone(args, cwd, self.folder, self.clone)
        for path in borrowed:
            self.log(f'{os.path.relpath(path, self.clone)} is read from your clone ({self.clone}).\n')
        pid_file = self.runs.pid_path(self.run_id)
        if os.path.exists(pid_file):
            os.remove(pid_file)
        line = ' '.join(shlex.quote(word) for word in ['flutter', '--no-color', 'run', '-d', target, '--pid-file', pid_file, *args])
        # A --dart-define's value may be a key: the log names it only.
        shown = ' '.join(shlex.quote(re.sub(r'^(--dart-define=[^=]+=).+', r'\1…', word)) for word in ['flutter', '--no-color', 'run', '-d', target, '--pid-file', pid_file, *args])
        code = self.runs.command(self.run_id, line, cwd, keep_stdin=True, on_line=self.follow, shown=shown)
        state, why, tone = steps_of.ended(code, self.cancelled(), self.ran, self.lost)
        if state == 'failed':
            step = self.runs.get(self.run_id).get('step')
            found = self.runner.failure(self.run_id, code)
            raise Failed(step, why or self.title(step), found['lines'] or [found['says']])
        self.set(state='stopped', step=None, why=why, whyTone=tone)

    def follow(self, line):
        text = line.strip()
        step = steps_of.from_line(text)
        if step == 'running' and not self.ran:
            self.ran = True
            self.set(state='running', step=None, ready=wb_runs.now_ms())
        elif step and not self.ran and step in self.facts['steps']:
            self.set(step=step)
        said = steps_of.note(text)
        if said and self.ran:
            self.set(note=said[0], noteTone=said[1], noteAt=wb_runs.now_ms())
        if text.startswith(steps_of.LOST):
            self.lost = True

    # .NET

    def api(self):
        self.guarded(self._api)

    def _api(self):
        planned = self.facts['steps']
        if self.facts.get('task'):
            self.pre_task(planned[0])
        self.set(step=steps_of.API_START)
        cwd, env, port = self.runner.api_place(self.config, self.folder)
        fill = lambda text: wb_tasks_json.expand(str(text), self.folder)
        words = command(fill(self.config.get('program') or ''), [fill(a) for a in self.config.get('args') or []])
        exports = ' '.join(f'{key}={shlex.quote(value)}' for key, value in env.items())
        said = ' '.join(shlex.quote(word) for word in words)
        line = f"{'export ' + exports + '; ' if exports else ''}exec {said}"
        # Its environment holds connection strings and keys: the log names them, never their values.
        shown = f"{said}  (with {', '.join(env)} set)" if env else said
        pattern = (self.config.get('serverReadyAction') or {}).get('pattern')
        quiet = threading.Timer(QUIET_SECONDS, self.quiet)
        quiet.daemon = True
        quiet.start()
        try:
            code = self.runs.command(self.run_id, line, cwd, whole=True, shown=shown, on_line=lambda text: self.listening(text, pattern))
        finally:
            quiet.cancel()
        if self.cancelled():
            raise InterruptedError()
        if self.ran:
            self.set(state='stopped', step=None, why='Stopped by itself' if code == 0 else f'Stopped by itself (exit {code})', whyTone=None if code == 0 else 'bad')
            return
        text = self.runs.tail(self.run_id).get('text') or ''
        if in_use(text):
            who = listener(port)
            raise Failed(steps_of.API_START, f"Port {port} is used by {who}." if who else f'Port {port} is in use.', [f'Port {port} is used by {who or "another program"}'])
        if code == 127:
            raise Failed(steps_of.API_START, "dotnet wasn't found by your login shell. Add it to your PATH.")
        found = self.runner.failure(self.run_id, code)
        raise Failed(steps_of.API_START, self.title(steps_of.API_START), found['lines'] or [found['says']])

    def listening(self, text, pattern):
        url = None if self.ran else address(text, pattern)
        if url:
            target, label = open_target(self.config.get('serverReadyAction'), url)
            self.ran = True
            self.set(state='running', step=None, ready=wb_runs.now_ms(), address=url, openUrl=target, openLabel=label)

    def quiet(self):
        """A process still alive after 60 seconds without its line counts as running, without an address (rule 32)."""
        run = self.runs.find(self.run_id)
        if not self.ran and run and run.get('state') == 'starting' and run.get('step') == steps_of.API_START:
            self.ran = True
            self.set(state='running', step=None, ready=wb_runs.now_ms())

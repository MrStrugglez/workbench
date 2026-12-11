"""One task run, in its own thread (docs/ticket-revamp/specs/tasks.md, rules 12, 29, 31, 32, 35 to 41): each step in turn in the login shell,
its output in its own file, then its plain line, its time, or its error with the code round it. A step that fails ends the run; Stop ends it."""

import os
import re
import shlex
import time

import wb_build_errors
from wb_task_again import failed, stopped
from wb_task_files import file_lines
from wb_task_words import code_round, failed_line, passed_line, place_of

DEFINES = re.compile(r'--dart-define-from-file=(\S+)')


def from_clone(command, cwd, clone):
    """(command, notes): a --dart-define-from-file the folder lacks and the clone has is read from the clone, as Run does (rule 35)."""
    notes = []

    def swap(found):
        name = found.group(1).strip('\'"')
        if not clone or os.path.isabs(name) or os.path.exists(os.path.join(cwd, name)) or not os.path.exists(os.path.join(clone, name)):
            return found.group(0)
        notes.append(f'{name} isn\'t in this folder, so it\'s read from your clone.\n')
        return '--dart-define-from-file=' + shlex.quote(os.path.join(clone, name))
    return DEFINES.sub(swap, command), notes


class Job:
    def __init__(self, runner, run_id, steps, clone, project):
        self.runner, self.runs, self.run_id, self.steps, self.clone, self.project = runner, runner.runs, run_id, steps, clone, project

    def facts(self):
        return self.runs.get(self.run_id)

    def put(self, n, **changes):
        steps = self.facts()['steps']
        steps[n] = {**steps[n], **changes}
        self.runs.set(self.run_id, steps=steps)

    def __call__(self):
        at = 0
        try:
            for at, step in enumerate(self.steps):
                if self.facts()['steps'][at]['state'] == 'kept':
                    continue
                if not self.one(at, step):
                    return
            self.runs.set(self.run_id, state='done', step=None, now=None)
        except InterruptedError:
            self.runs.set(self.run_id, state='stopped', step=None, now=None, steps=stopped(self.facts()['steps'], at))
        finally:
            self.runs.end_step(self.run_id)

    def one(self, n, step):
        """Runs step n; whether the run goes on."""
        self.runs.begin(self.run_id, n)
        self.runs.set(self.run_id, step=step['label'], now=n)
        self.put(n, state='run', began=int(time.time() * 1000))
        command, notes = from_clone(step['command'], step['cwd'], self.clone)
        for note in notes:
            self.runs.write(self.run_id, note)
        began = time.time()
        try:
            code = self.runs.command(self.run_id, command, step['cwd'], env=step['env'], whole=True, shown=step['said'])
        except OSError as error:
            self.runs.write(self.run_id, f"It couldn't start: {error}\n")
            return self.failing(n, step, {'kind': 'other', 'says': "It couldn't start", 'lines': [str(error)], 'more': 0}, None, time.time() - began)
        took = time.time() - began
        if self.runs.cancelled(self.run_id):
            raise InterruptedError()
        if code:
            found = wb_build_errors.found(self.runs.looked_at(self.run_id, n), code)
            return self.failing(n, step, found, code, took)
        line, saved = passed_line(step['said'], self.runs.output(self.run_id, n) or '', os.path.expanduser('~'))
        self.put(n, state='done', took=round(took, 1), code=0, line=line, saved=saved)
        self.runner.times.passed(self.project, step['said'], took)
        return True

    def failing(self, n, step, found, code, took):
        error = {'says': found['says'], 'lines': found['lines'], 'more': found['more'], 'kind': found['kind'], 'file': None, 'at': None, 'code': None}
        place = place_of(found)
        if place:
            lines = file_lines(step['cwd'], place[0])
            if lines is not None:
                folder = self.facts()['folder']
                error.update(file=os.path.relpath(os.path.realpath(os.path.join(step['cwd'], place[0])), folder), at=place[1],
                             code=code_round(lines, place[1]))
        self.put(n, state='bad', took=round(took, 1), code=code, line=failed_line(step['said'], found, code), error=error)
        steps = failed(self.facts()['steps'], n)
        self.runs.set(self.run_id, state='failed', step=None, now=None, steps=steps, failedStep=step['label'], error=error['says'])
        return False

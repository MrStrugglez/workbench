"""Task runs on disk (docs/ticket-revamp/specs/tasks.md, rules 43 to 45): wb_runs' runs, with one output file per step. An output over 5 MB keeps
its first 1 MB and its end, with a line saying so; the lines that look like an error are kept aside while it runs, so the error is never in the
part that was cut. The usual times are kept apart, in times.json, and outlive the runs."""

import json
import os
import re
import threading

import wb_runs

BIGGEST = 5_000_000
HEAD = 1_000_000
KEPT_END = 2_000_000
SAD = re.compile(r'error|failed|what went wrong|exception', re.I)
KEPT_LINES = 400
AFTER = 4
TIMES_KEPT = 5


class TaskRuns(wb_runs.Runs):
    def __init__(self, folder):
        super().__init__(folder, keep=10, group=lambda run: run.get('ticket') or run.get('folder'))
        self.at = {}       # run id → the step whose output is being written
        self.step_sizes = {}
        self.sad = {}      # (run id, step) → lines that look like an error, with a few after each
        self.after = {}

    def step_path(self, run_id, step):
        return os.path.join(self.logs, f'{wb_runs._checked(run_id)}.{int(step)}.log')

    def files_of(self, run_id):
        run = self.runs.get(run_id) or {}
        return [self.step_path(run_id, n) for n in range(len(run.get('steps') or []))]

    def begin(self, run_id, step):
        """What's written from now on is the step's output."""
        self.at[run_id] = step
        self.step_sizes[(run_id, step)] = 0
        self.sad[(run_id, step)] = []
        with open(self.step_path(run_id, step), 'w', encoding='utf-8'):
            pass

    def write(self, run_id, text):
        step = self.at.get(run_id)
        if step is None:
            return super().write(run_id, text)
        path = self.step_path(run_id, step)
        with open(path, 'a', encoding='utf-8') as file:
            file.write(text)
        self._watch(run_id, step, text)
        size = self.step_sizes.get((run_id, step), 0) + len(text)
        self.step_sizes[(run_id, step)] = size
        if size > BIGGEST:
            self._cut(path)
            self.step_sizes[(run_id, step)] = os.path.getsize(path)

    def _watch(self, run_id, step, text):
        kept, key = self.sad[(run_id, step)], (run_id, step)
        for line in text.splitlines():
            if self.after.get(key):
                kept.append(line)
                self.after[key] -= 1
            elif SAD.search(line) and len(kept) < KEPT_LINES:
                kept.append(line)
                self.after[key] = AFTER

    def _cut(self, path):
        with open(path, 'rb') as file:
            head = file.read(HEAD)
            file.seek(max(HEAD, os.path.getsize(path) - KEPT_END))
            end = file.read()
        with open(path, 'wb') as file:
            file.write(head.rpartition(b'\n')[0] + '\n… The output was over 5 MB, so its middle was left out here. …\n'.encode('utf-8') + end.partition(b'\n')[2])

    def output(self, run_id, step):
        """The step's output, or None once it's no longer kept."""
        try:
            with open(self.step_path(run_id, step), encoding='utf-8', errors='replace') as file:
                return file.read()
        except (OSError, LookupError, ValueError):
            return None

    def looked_at(self, run_id, step):
        """What to look for the error in: the output with the lines kept aside put back where a cut left them out."""
        text = self.output(run_id, step) or ''
        kept = self.sad.get((run_id, step)) or []
        cut = '… The output was over 5 MB'
        return text.replace(cut, '\n'.join(kept) + '\n' + cut, 1) if cut in text and kept else text

    def end_step(self, run_id):
        step = self.at.pop(run_id, None)
        if step is not None:
            self.sad.pop((run_id, step), None)
            self.after.pop((run_id, step), None)


class Times:
    """command (as written) → the seconds of its last five passed runs, per project (rule 36)."""

    def __init__(self, folder):
        self.path = os.path.join(folder, 'times.json')
        self.lock = threading.Lock()

    def all(self):
        try:
            with open(self.path, encoding='utf-8') as file:
                found = json.load(file)
        except (OSError, ValueError):
            return {}
        return found if isinstance(found, dict) else {}

    def of(self, project):
        return self.all().get(project) or {}

    def passed(self, project, said, seconds):
        with self.lock:
            found = self.all()
            mine = found.setdefault(project, {})
            mine[said] = [*(mine.get(said) or []), round(seconds, 1)][-TIMES_KEPT:]
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            part = f'{self.path}.{os.getpid()}.part'
            with open(part, 'w', encoding='utf-8') as file:
                json.dump(found, file)
            os.replace(part, self.path)

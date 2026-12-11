"""Runs of a command, each with its log and its facts on disk: starting it in your login shell, its output into its log, stopping it and
everything it started, the last few kept per group, and what's left after a crash (docs/ticket-revamp/specs/run.md, rules 28, 47 to 49).
Run and Tasks each make their own, with their own folder. Which device or port a run holds, and "one per", are theirs, not this file's.

    runs = Runs(folder, keep=10, group=lambda run: run.get('ticket'))
    run_id = runs.new({'kind': 'app', 'state': 'starting', ...})
    runs.work(run_id, lambda: ...)            # the run's own thread; ended() once it's back
    runs.command(run_id, 'flutter run', cwd)  # in the thread: the exit code
    runs.stop(run_id)                         # SIGTERM, by force after 8 s; answers once it has really ended"""

import json
import os
import shlex
import signal
import subprocess
import threading
import time

LIVE = ('starting', 'running')
STOP_SECONDS = 8
END_SECONDS = 20
TAIL = 200_000
BIGGEST = 20_000_000
HEAD = 1_000_000
KEPT_END = 4_000_000


def now_ms():
    return int(time.time() * 1000)


def is_live(run):
    return bool(run) and run.get('state') in LIVE


def started_at(pid):
    """When a process started, as ps says it, so a pid that's now another process's is told apart; None when it's gone."""
    try:
        out = subprocess.run(['ps', '-o', 'stat=,lstart=', '-p', str(int(pid))], capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    state, _, start = out.partition(' ')
    # One that has ended but isn't reaped yet (Z) is gone too.
    return start.strip() or None if state and not state.startswith('Z') else None


def end_group(pid, wait):
    """SIGTERM to the process's group, by force after STOP_SECONDS; answers whether all of it ended. wait(seconds) answers whether the
    leader ended; what it started (xcodebuild under flutter, say) can outlive it, so the group itself must be empty too."""
    try:
        os.killpg(pid, signal.SIGTERM)
    except OSError:
        return True
    if _emptied(pid, wait, STOP_SECONDS):
        return True
    try:
        os.killpg(pid, signal.SIGKILL)
    except OSError:
        return True
    return _emptied(pid, wait, STOP_SECONDS)


def _emptied(pid, wait, seconds):
    end = time.time() + seconds
    while True:
        led = wait(0.2)
        if led and not _group_alive(pid):
            return True
        if time.time() >= end:
            return False
        if led:
            time.sleep(0.2)


def _group_alive(pid):
    try:
        os.killpg(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class Runs:
    def __init__(self, folder, keep=10, group=lambda run: run.get('ticket')):
        self.folder, self.keep, self.group = folder, keep, group
        self.logs = os.path.join(folder, 'runs')
        self.index = os.path.join(folder, 'runs.json')
        self.lock = threading.RLock()
        self.runs = {}      # id → its facts, oldest first
        self.procs = {}     # id → its process, while one runs
        self.cancels = {}   # id → set once it's being stopped
        self.done = {}      # id → set once its thread is back
        self.cleared = {}   # id → (where Clear was pressed in its log, when)
        self.sizes = {}
        self.next_id = now_ms()
        self._load()

    # Facts

    def _load(self):
        try:
            with open(self.index, encoding='utf-8') as file:
                kept = json.load(file)
        except (OSError, ValueError):
            kept = []
        for run in kept if isinstance(kept, list) else []:
            if isinstance(run, dict) and run.get('id'):
                self.runs[str(run['id'])] = run
                self.next_id = max(self.next_id, int(run['id']) if str(run['id']).isdigit() else 0)

    def _save(self):
        os.makedirs(self.folder, exist_ok=True)
        part = f'{self.index}.{os.getpid()}.part'
        with open(part, 'w', encoding='utf-8') as file:
            json.dump(list(self.runs.values()), file)
        os.replace(part, self.index)

    def new(self, facts):
        """Keeps a new run (and forgets the oldest ended ones of its group past `keep`, with their logs); its id."""
        os.makedirs(self.logs, exist_ok=True)
        with self.lock:
            self.next_id += 1
            run_id = str(self.next_id)
            self.runs[run_id] = {'id': run_id, 'started': now_ms(), 'stepAt': now_ms(), 'at': now_ms(), 'ended': None, 'error': None, 'by': 'you', **facts}
            self.cancels[run_id], self.done[run_id] = threading.Event(), threading.Event()
            self._tidy(self.group(self.runs[run_id]))
            self._save()
        with open(self.log_path(run_id), 'w', encoding='utf-8') as log:
            log.write(f"{facts.get('title', '')}\n")
        return run_id

    def _tidy(self, group):
        mine = [key for key, run in self.runs.items() if self.group(run) == group]
        ended = [key for key in mine if not is_live(self.runs[key])]
        for key in ended[:max(0, len(mine) - self.keep)]:
            for kept in (self.runs, self.cancels, self.done, self.cleared, self.sizes):
                kept.pop(key, None)
            for path in (self.log_path(key), self.pid_path(key), *self.files_of(key)):
                if os.path.exists(path):
                    os.remove(path)

    def files_of(self, run_id):
        """More files of a run, forgotten with it: none here; Tasks keeps one output per step."""
        return []

    def get(self, run_id):
        with self.lock:
            if run_id not in self.runs:
                raise LookupError('That run is no longer kept.')
            return dict(self.runs[run_id])

    def find(self, run_id):
        with self.lock:
            run = self.runs.get(run_id)
            return dict(run) if run else None

    def all(self):
        """Every run kept, newest first."""
        with self.lock:
            return [dict(run) for run in reversed(list(self.runs.values()))]

    def set(self, run_id, **changes):
        with self.lock:
            run = self.runs.get(run_id)
            if not run:
                return
            if 'step' in changes and changes['step'] != run.get('step'):
                changes['stepAt'] = now_ms()
            if changes.get('state') and changes['state'] not in LIVE and is_live(run):
                changes['ended'] = now_ms()
            run.update(changes, at=now_ms())
            self._save()

    # The command

    def log_path(self, run_id):
        return os.path.join(self.logs, f'{_checked(run_id)}.log')

    def pid_path(self, run_id):
        return os.path.join(self.logs, f'{_checked(run_id)}.pid')

    def write(self, run_id, text):
        with open(self.log_path(run_id), 'a', encoding='utf-8') as log:
            log.write(text)
        size = self.sizes.get(run_id, 0) + len(text)
        self.sizes[run_id] = size
        if size > BIGGEST:
            self._cap(run_id)

    def _cap(self, run_id):
        """Over 20 MB: its first 1 MB and its end, with a line saying so."""
        path = self.log_path(run_id)
        with open(path, 'rb') as file:
            head = file.read(HEAD)
            file.seek(max(HEAD, os.path.getsize(path) - KEPT_END))
            end = file.read()
        with open(path, 'wb') as file:
            file.write(head.rpartition(b'\n')[0] + '\n… The log was over 20 MB, so its middle was left out here. …\n'.encode('utf-8') + end.partition(b'\n')[2])
        self.sizes[run_id] = os.path.getsize(path)
        self.cleared.pop(run_id, None)

    def cancelled(self, run_id):
        event = self.cancels.get(run_id)
        return bool(event and event.is_set())

    def work(self, run_id, job):
        """Runs job() in the run's own thread; the run counts as ended once it's back."""
        def whole():
            try:
                job()
            finally:
                self.done[run_id].set()
        threading.Thread(target=whole, daemon=True).start()

    def command(self, run_id, line, cwd, env=None, keep_stdin=False, on_line=None, whole=False, shown=None):
        """Runs a line in your login shell, its output into the run's log (each line to on_line too); its exit code. keep_stdin leaves its
        input open, never written, so `flutter run` doesn't take an ended input as quitting. whole runs it as a shell line (`a && b`). shown is
        what the log says was run, in its place: a line that sets secrets (`export K=V; …`) never reaches the log, nor Claude from it."""
        self.write(run_id, f'$ {line if shown is None else shown}\n')
        if self.cancelled(run_id):
            raise InterruptedError()
        # An interactive zsh ignores SIGTERM, so it never stays: a whole line runs in a plain sh in its place.
        said = f'exec /bin/sh -c {shlex.quote(line)}' if whole else f'exec {line}'
        # Tests: the login shell puts the system's folders first (path_helper), so the stand-ins' PATH is put back, and no real flutter or dotnet runs.
        if os.environ.get('WORKBENCH_OFFLINE'):
            said = f"export PATH={shlex.quote(os.environ.get('PATH', ''))}; {said}"
        proc = subprocess.Popen([os.environ.get('SHELL') or '/bin/zsh', '-l', '-i', '-c', said], cwd=cwd,
                                stdin=subprocess.PIPE if keep_stdin else subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                start_new_session=True, text=True, errors='replace', bufsize=1, env={**os.environ, **env} if env else None)
        with self.lock:
            self.procs[run_id] = proc
        self.set(run_id, pid=proc.pid, pidStart=started_at(proc.pid))
        if self.cancelled(run_id):
            end_group(proc.pid, lambda seconds: _waited(proc, seconds))
        for text in proc.stdout:
            self.write(run_id, text)
            if on_line:
                on_line(text.rstrip('\n'))
        code = proc.wait()
        proc.stdout.close()
        with self.lock:
            if self.procs.get(run_id) is proc:
                del self.procs[run_id]
        return code

    def stop(self, run_id):
        """Stops the run and everything it started, and answers once it has really ended; RuntimeError if even force didn't end it."""
        event = self.cancels.get(run_id)
        if event is None:
            return
        event.set()
        with self.lock:
            proc = self.procs.get(run_id)
        if proc and not end_group(proc.pid, lambda seconds: _waited(proc, seconds)):
            raise RuntimeError("couldn't be stopped")
        if not self.done[run_id].wait(END_SECONDS):
            raise RuntimeError("couldn't be stopped")

    def stop_all(self, why):
        """Workbench stops: every live run is stopped, and says why (rule 48)."""
        for run in self.all():
            if is_live(run):
                said = why
                try:
                    self.stop(run['id'])
                except RuntimeError:
                    said = f"{why}; it couldn't be stopped"
                self.set(run['id'], state='stopped', step=None, why=said)

    def recover(self, why):
        """At start: a run saved as live belonged to a Workbench that's gone. Its process is ended if it's surely the same one (pid and start
        time), and the run says why (rule 49)."""
        for run in self.all():
            if not is_live(run):
                continue
            pid, start = run.get('pid'), run.get('pidStart')
            if pid and start and started_at(pid) == start:
                end_group(int(pid), lambda seconds, pid=pid: _gone(pid, start, seconds))
            self.set(run['id'], state='stopped', step=None, why=why)
            with self.lock:
                self.done.setdefault(run['id'], threading.Event()).set()
                self.cancels.setdefault(run['id'], threading.Event()).set()

    # The log

    def tail(self, run_id, whole=False):
        """The log since Clear (all of it with whole, else its last 200 KB), and when it was cleared; text None once the file is gone."""
        cleared, cleared_at = self.cleared.get(run_id, (0, None))
        since = 0 if whole else cleared
        try:
            path = self.log_path(run_id)
            with open(path, 'rb') as file:
                end = os.path.getsize(path)
                cut = 0 if whole else end - TAIL
                file.seek(max(since, cut, 0))
                text = file.read().decode('utf-8', errors='replace')
        except (OSError, LookupError):
            return {'run': run_id, 'text': None, 'clearedAt': None}
        # Cut mid-line, the first line is only its end: it starts at the next one.
        return {'run': run_id, 'text': text.partition('\n')[2] if cut > since else text, 'clearedAt': cleared_at if since else None}

    def clear(self, run_id, undo=False):
        try:
            size = os.path.getsize(self.log_path(run_id))
        except OSError:
            size = 0
        if undo:
            self.cleared.pop(run_id, None)
        else:
            self.cleared[run_id] = (size, now_ms())
        return self.tail(run_id)


def _checked(run_id):
    """A run id is digits: one from a request (`../..`) never names a file outside the logs."""
    if not str(run_id).isdigit():
        raise LookupError('That run is no longer kept.')
    return run_id


def _waited(proc, seconds):
    try:
        proc.wait(timeout=seconds)
        return True
    except subprocess.TimeoutExpired:
        return False


def _gone(pid, start, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if started_at(pid) != start:
            return True
        time.sleep(0.2)
    return False

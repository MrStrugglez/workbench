"""The files Tasks reads and writes (docs/ticket-revamp/specs/tasks.md, rules 21, 22, 35): which tasks.json is the folder's (the clone's only when
git ignores it), its text and fingerprint, launch.json beside it, and writing one or two files so that both change or neither does."""

import hashlib
import os
import subprocess

TASKS = os.path.join('.vscode', 'tasks.json')
LAUNCH = os.path.join('.vscode', 'launch.json')


def _ignored(folder, relative):
    """Whether git ignores the path in the folder."""
    try:
        return subprocess.run(['git', '-C', folder, 'check-ignore', '-q', '--', relative], capture_output=True, timeout=20).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def tasks_path(folder, clone):
    """(path or None, from the clone): the folder's tasks.json; missing and ignored by git, the clone's (rule 35)."""
    own = os.path.join(folder, TASKS)
    if os.path.exists(own):
        return own, False
    if clone and os.path.realpath(clone) != os.path.realpath(folder) and _ignored(folder, TASKS):
        theirs = os.path.join(clone, TASKS)
        if os.path.exists(theirs):
            return theirs, True
    return None, False


def read_text(path):
    """(text, fingerprint); ('', None) when there's no file."""
    try:
        with open(path, 'rb') as file:
            raw = file.read()
    except FileNotFoundError:
        return '', None
    return raw.decode('utf-8'), fingerprint(raw)


def fingerprint(raw):
    return hashlib.sha256(raw if isinstance(raw, bytes) else raw.encode('utf-8')).hexdigest()[:20]


def write_all(files):
    """files: [(path, new text)]. Each goes to a temporary file first, then is swapped in; if a later one fails, the earlier ones are put back
    (rule 21). OSError when it couldn't be written."""
    done = []
    try:
        for path, text in files:
            try:
                with open(path, 'rb') as file:
                    before = file.read()
            except FileNotFoundError:
                before = None
                os.makedirs(os.path.dirname(path), exist_ok=True)
            _swap(path, text.encode('utf-8'))
            done.append((path, before))
    except OSError:
        for path, before in reversed(done):
            if before is None:
                os.remove(path)
            else:
                _swap(path, before)
        raise


def _swap(path, raw):
    part = f'{path}.{os.getpid()}.workbench'
    try:
        with open(part, 'wb') as file:
            file.write(raw)
        if os.path.exists(path):
            os.chmod(part, os.stat(path).st_mode & 0o777)
        os.replace(part, path)
    finally:
        if os.path.exists(part):
            os.remove(part)


def file_lines(folder, name):
    """A source file's lines, when it's inside the folder (rule 41); None otherwise."""
    place = os.path.realpath(os.path.join(folder, name))
    root = os.path.realpath(folder)
    if not place.startswith(root + os.sep) or not os.path.isfile(place):
        return None
    try:
        with open(place, encoding='utf-8', errors='replace') as file:
            return file.read().splitlines()
    except OSError:
        return None


def relative(folder, name):
    place = os.path.realpath(os.path.join(folder, name))
    return os.path.relpath(place, os.path.realpath(folder))

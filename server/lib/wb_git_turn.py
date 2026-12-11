"""One git action at a time per clone (its worktrees share refs and objects): `with turn(clone, 'merge'):`. Whoever comes second waits
a while, then gets Busy. The same thread may take its own turn again. Nothing is asked of GitLab while a turn is held: fetches have a
turn of their own (`line='gitlab'`)."""

import contextlib
import os
import threading

import wb_git

WAIT_SECONDS = 20
_guard = threading.Lock()
_turns = {}  # (clone, line) -> Turn


class Busy(wb_git.GitError):
    pass


class Turn:
    def __init__(self):
        self.lock = threading.RLock()
        self.held = []  # what its holder is doing, the innermost last


def _turn(clone, line):
    with _guard:
        return _turns.setdefault((os.path.realpath(clone), line), Turn())


@contextlib.contextmanager
def turn(clone, doing, line='files', wait=WAIT_SECONDS):
    found = _turn(clone, line)
    if not found.lock.acquire(timeout=wait):
        raise Busy('Git is still busy with something else in this project. Try again in a moment.')
    try:
        found.held.append(doing)
        yield
    finally:
        found.held.pop()
        found.lock.release()


def doing(clone):
    """What's being done in the clone or its worktrees now, as given to turn(), or None."""
    held = _turn(clone, 'files').held
    return held[0] if held else None

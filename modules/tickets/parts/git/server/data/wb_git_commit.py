"""Committing chosen files exactly as they were shown, whatever is on disk by now (docs/ticket-revamp/specs/git.md, rules 2 and 3)."""

import os
import tempfile
import time
import uuid
from collections import namedtuple

from wb_git_files import index_lines, names_of
from wb_git_run import GitFailed, act_with_hooks, read, zero_ended
from wb_git_snapshot import files_between, head_of

LOCK_LOOKS = 25
LOCK_LOOK_SECONDS = 0.2


class Moved(Exception):
    """Someone else committed on the branch meanwhile. Nothing of ours is on it."""


class Landed(Exception):
    """Ours went on top of a commit that wasn't shown, and someone built on it already, so it stays."""


Made = namedtuple('Made', 'commit index_busy')


def commit(folder, head, files, message):
    """Commits `files` (as wb_git_files has them) on top of `head`. Hooks and signing run. Newer edits stay in the files, and what was staged
    in other files stays staged. Made(the commit, whether another program kept git's index so that it still has them staged)."""
    if head_of(folder) != head:
        raise Moved()
    mark = f'workbench {uuid.uuid4().hex}'
    with tempfile.TemporaryDirectory() as place:
        env = {'GIT_INDEX_FILE': os.path.join(place, 'index'), 'GIT_REFLOG_ACTION': mark}
        read(folder, 'read-tree', *([head] if head else ['--empty']), env=env)
        read(folder, 'update-index', '--add', '-z', '--index-info', stdin=zero_ended(index_lines(files)), env=env)
        act_with_hooks(folder, '-c', 'core.logAllRefUpdates=true', 'commit', '--quiet', '--cleanup=whitespace', '-F', '-', stdin=message, env=env)
    made = ours(folder, head, mark)
    try:
        unstage(folder, names_of(files) + names_of(files_between(folder, head, made)))
    except GitFailed as error:
        if 'index.lock' not in error.said:
            raise
        return Made(made, True)
    return Made(made, False)


def ours(folder, head, mark):
    """The commit git just made for us, told by its line in the branch's log: also when another program committed right after, or a hook
    amended it. One that went on top of something not shown is taken back while nothing came on it."""
    lines = read(folder, 'log', '-g', '-n', '30', '--format=%H%x1f%P%x1f%gs', 'HEAD', ok=(0, 128)).splitlines()
    marked = [line.split('\x1f')[:2] for line in lines if line.split('\x1f')[-1].startswith(f'{mark}: ')]
    on_head = [commit for commit, parents in marked if parents.split() == ([head] if head else [])]
    if on_head:
        return on_head[0]
    tip = head_of(folder)
    first = marked[-1][0] if marked else tip
    if first != tip:
        raise Landed()
    parent = read(folder, 'rev-list', '--parents', '-1', tip).split()[1:]
    if parent:
        read(folder, 'update-ref', '-m', 'workbench: not on what was shown', 'HEAD', parent[0], tip)
    raise Moved()


def unstage(folder, paths=None):
    """The folder's index as the last commit has these paths (None: all of it). Files on disk aren't touched. Another program may hold the
    index for a moment. No paths (an empty commit's) is nothing to do: an empty pathspec would reset the whole index."""
    if paths is not None and not paths:
        return
    chosen = [] if paths is None else ['--pathspec-from-file=-', '--pathspec-file-nul']
    for look in range(LOCK_LOOKS):
        try:
            read(folder, 'reset', '--quiet', *chosen, stdin=zero_ended(paths or []), timeout=120)
            return
        except GitFailed as error:
            if 'index.lock' not in error.said or look == LOCK_LOOKS - 1:
                raise
            time.sleep(LOCK_LOOK_SECONDS)

"""What's in a folder now, as git objects: its last commit (head) and its files as a tree (seen), the new ones too and ignored ones not.
The folder's own index isn't touched. Made again only when something changed."""

import functools
import hashlib
import os
import shutil
import tempfile
import threading
from collections import namedtuple

import wb_git
from wb_git_files import read_changes, sorted_status
from wb_git_run import asked, git_dir, read, to_bytes, zero_ended

KEPT = 64
Snapshot = namedtuple('Snapshot', 'head seen nested')
_known = {}  # folder -> (signature, Snapshot)
_lock = threading.Lock()


def take(folder):
    head = head_of(folder)
    status = read(folder, 'status', '--porcelain=v2', '-z', '--no-renames', '--untracked-files=all')
    paths, nested, _ = sorted_status(status)
    signature = sign(folder, head, status, paths)
    with _lock:
        known = _known.get(folder)
    if known and known[0] == signature and wb_git.git(folder, 'cat-file', '-t', known[1].seen, check=False).strip() == 'tree':
        return known[1]
    found = Snapshot(head, write(folder, paths), tuple(nested))
    with _lock:
        _known.pop(folder, None)
        _known[folder] = signature, found
        while len(_known) > KEPT:
            _known.pop(next(iter(_known)))
    return found


def head_of(folder):
    """The last commit, or None in a repository without one."""
    return asked(folder, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}')


def sign(folder, head, status, paths):
    """What changes when anything shown would: the last commit, git's own account (what's staged, deleted, flagged) and each file on disk."""
    lines = [head or '', status]
    for path in paths:
        try:
            info = os.lstat(os.path.join(to_bytes(folder), to_bytes(path)))
            lines.append(f'{path}|{info.st_mode}|{info.st_size}|{info.st_mtime_ns}|{info.st_ctime_ns}')
        except OSError:
            lines.append(path)
    # A submodule's files are its own: what counts here is the commit it's at.
    lines += [asked(os.path.join(folder, path), 'rev-parse', 'HEAD') or '' for path in paths if os.path.isdir(os.path.join(to_bytes(folder), to_bytes(path)))]
    return hashlib.sha1(to_bytes('\0'.join(lines))).hexdigest()


def write(folder, paths):
    """A copy of the folder's index with these paths as the disk has them: gone where there's nothing, or nothing git may read."""
    gone = [path for path in paths if not readable(folder, path)]
    there = [path for path in paths if path not in set(gone)]
    with tempfile.TemporaryDirectory() as place:
        index, real = os.path.join(place, 'index'), os.path.join(git_dir(folder), 'index')
        if os.path.exists(real):
            shutil.copyfile(real, index)
        env = {'GIT_INDEX_FILE': index}
        if gone:
            read(folder, 'update-index', '--force-remove', '-z', '--stdin', stdin=zero_ended(gone), env=env, timeout=120)
        if there:
            read(folder, 'update-index', '--add', '--remove', '--replace', '-z', '--stdin', stdin=zero_ended(there), env=env, timeout=120)
        return read(folder, 'write-tree', env=env).strip()


def readable(folder, path):
    """Whether something is at the path, and not behind a link: git doesn't follow those."""
    parts = path.split('/')
    place = to_bytes(folder)
    for part in parts[:-1]:
        place = os.path.join(place, to_bytes(part))
        if os.path.islink(place) or not os.path.isdir(place):
            return False
    return os.path.lexists(os.path.join(place, to_bytes(parts[-1])))


def empty_tree(folder):
    return read(folder, 'hash-object', '-w', '-t', 'tree', '--stdin').strip()


@functools.lru_cache(maxsize=256)
def files_between(folder, old, new):
    """The files that differ between two commits or trees (None: no commit yet). Their ids never change, so each pair is worked out once."""
    return read_changes(read(folder, 'diff-tree', '-r', '-z', '--raw', '--no-abbrev', wb_git.RENAMES, old or empty_tree(folder), new, timeout=120))


def is_tree(folder, name):
    return bool(wb_git.BLOB_ID.match(name or '')) and asked(folder, 'cat-file', '-t', name) == 'tree'

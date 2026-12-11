"""Taking uncommitted work or the newest commit back (rules 8 and 9). Each is done only once a kept copy has the files; the files on disk
are never touched by an undone commit."""

import os

from wb_git_commit import unstage
from wb_git_files import names_of
from wb_git_run import GitFailed, read, read_unless_done, to_bytes, zero_ended
from wb_git_snapshot import files_between


def tracked(folder, paths):
    """Those of the paths that the last commit or the index has."""
    if not paths:
        return set()
    listed = read(folder, 'ls-files', '-z').split('\0')
    committed = read(folder, 'ls-tree', '-r', '-z', '--name-only', '--full-tree', 'HEAD', ok=(0, 128)).split('\0')
    return set(paths) & {*listed, *committed}


def discard(folder, paths):
    """The files as the last commit has them, staged and on disk; new ones git doesn't track are deleted, with folders they leave empty."""
    known = tracked(folder, paths)
    if known:
        read_unless_done(folder, lambda: not still_changed(folder, known), 'restore', '--source=HEAD', '--staged', '--worktree', '--pathspec-from-file=-',
                         '--pathspec-file-nul', stdin=zero_ended(sorted(known)), timeout=120)
    for path in paths:
        if path not in known:
            delete(folder, path)


def in_the_way(folder, gone):
    """Of files shown as deleted, the first where something else lies on disk that putting the file back would write over or delete: a
    folder where it was, a file git no longer tracks (or ignores) there, or a file where one of its folders should be. (path, what, where)."""
    top = to_bytes(folder)
    for path in gone:
        full = os.path.join(top, to_bytes(path))
        if os.path.isdir(full) and not os.path.islink(full):
            return path, 'folder', path
        if os.path.lexists(full):
            return path, 'file', path
        parts = path.split('/')[:-1]
        for count in range(1, len(parts) + 1):
            above = '/'.join(parts[:count])
            place = os.path.join(top, to_bytes(above))
            if os.path.lexists(place) and (os.path.islink(place) or not os.path.isdir(place)):
                return path, 'above', above
    return None


def still_changed(folder, paths):
    """Those of the paths git lists as changed, staged or not."""
    listed = read(folder, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=no').split('\0')
    return {entry[3:] for entry in listed if entry} & set(paths)


def delete(folder, path):
    full = os.path.join(to_bytes(folder), to_bytes(path))
    if not os.path.lexists(full):
        return
    if os.path.isdir(full) and not os.path.islink(full):
        raise GitFailed(f'{path} is a folder of its own. Move it away by hand.', 'discard')
    os.remove(full)
    place, top = os.path.dirname(full), to_bytes(folder)
    while place != top and place.startswith(top + b'/'):
        try:
            os.rmdir(place)
        except OSError:
            return
        place = os.path.dirname(place)


def undo_commit(folder, commit, parent):
    """The branch back to the commit's parent, if it's still at the commit; its files unstaged, as they were before it was committed."""
    read(folder, 'update-ref', '-m', 'workbench: undo commit', 'HEAD', parent, commit)
    unstage(folder, names_of(files_between(folder, parent, commit)))


def redo_commit(folder, commit, parent):
    """The undone commit back on the branch, if it's still at the parent."""
    read(folder, 'update-ref', '-m', 'workbench: undo of undo commit', 'HEAD', commit, parent)
    unstage(folder, names_of(files_between(folder, parent, commit)))

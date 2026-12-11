"""Edits git was told not to look at (`git update-index --assume-unchanged` or `--skip-worktree`, often kept for local settings): git status
doesn't list them, but a pull or a removed folder can still lose them."""

import os

from wb_git_run import read, to_bytes


def hidden_edits(folder):
    """{path: whether git was told to skip it (rather than to assume it unchanged)} for those whose file on disk isn't as git has it. One that
    isn't on disk is left out: a sparse checkout has it so, and there's nothing to lose."""
    found = {}
    for line in filter(None, read(folder, 'ls-files', '-v', '-s', '-z').split('\0')):
        about, path = line.split('\t', 1)
        tag, mode, blob, _ = about.split(' ')
        if tag != 'S' and not tag.islower():
            continue
        now = disk_entry(folder, path)
        if now and now[1] != blob:
            found[path] = tag.upper() == 'S'
    return found


def disk_entry(folder, path):
    """(mode, blob) of what's on disk at the path, as git would store it; ('040000', None) for a folder; None for nothing."""
    full = os.path.join(to_bytes(folder), to_bytes(path))
    if os.path.islink(full):
        return '120000', read(folder, 'hash-object', '--stdin', stdin=os.readlink(full).decode('utf-8', 'surrogateescape')).strip()
    if os.path.isdir(full):
        return '040000', None
    if not os.path.isfile(full):
        return None
    blob = read(folder, 'hash-object', f'--path={path}', '--', path).strip()
    return ('100755' if os.access(full, os.X_OK) else '100644'), blob

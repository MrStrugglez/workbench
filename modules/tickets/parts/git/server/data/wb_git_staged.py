"""What was staged is set apart while a merge runs (git wants nothing staged then) and staged again afterwards. It's written down first, in
the folder's git files, so it comes back also after a merge that stopped at conflicts, or a Workbench that stopped meanwhile."""

import json
import os

from wb_git_commit import unstage
from wb_git_files import NO_FILE, read_changes
from wb_git_run import git_dir, read, zero_ended

JOURNAL = 'workbench-staged.json'
NONE = '0' * 40


def staged(folder):
    """The staged files: as wb_git_files has changed ones, against the last commit."""
    return read_changes(read(folder, 'diff-index', '--cached', '--raw', '-z', '--no-renames', '--no-abbrev', 'HEAD'))


def set_apart(folder):
    """Writes down what's staged and unstages it."""
    found = staged(folder)
    if not found:
        return
    with open(path_of(folder), 'w', encoding='utf-8') as file:
        json.dump([{name: each[name] for name in ('path', 'mode', 'blob', 'oldMode', 'oldBlob')} for each in found], file)
    unstage(folder)


def stage_again(folder):
    """Stages again what was set apart, only where the index still has what it had then (the version of the commit it was set apart from):
    once anything else was staged or committed there, git's version is newer and is left alone. Then it's forgotten."""
    entries = written(folder)
    if entries is None:
        return
    now = index_entries(folder, [each['path'] for each in entries])
    lines = [line_of(each) for each in entries if now.get(each['path']) == before(each)]
    if lines:
        read(folder, 'update-index', '--add', '-z', '--index-info', stdin=zero_ended(lines))
    forget(folder)


def before(each):
    """What the index had at the path before it was staged: (mode, blob), or None for a file new then."""
    return None if each['oldMode'] == NO_FILE else (each['oldMode'], each['oldBlob'])


def line_of(each):
    if each['mode'] == NO_FILE:
        return f"0 {NONE}\t{each['path']}"
    return f"{each['mode']} {each['blob']}\t{each['path']}"


def index_entries(folder, paths):
    """{path: (mode, blob)} of what the index has at stage 0; nothing for a path it hasn't or that's unmerged."""
    wanted, found = set(paths), {}
    out = read(folder, 'ls-files', '--stage', '-z') if wanted else ''
    for line in filter(None, out.split('\0')):
        about, path = line.split('\t', 1)
        mode, blob, stage = about.split(' ')
        if stage == '0' and path in wanted:
            found[path] = (mode, blob)
    return found


def head_entries(folder, paths):
    wanted, found = set(paths), {}
    out = read(folder, 'ls-tree', '-r', '-z', '--full-tree', 'HEAD', ok=(0, 128)) if wanted else ''
    for line in filter(None, out.split('\0')):
        about, path = line.split('\t', 1)
        mode, _, blob = about.split(' ')
        if path in wanted:
            found[path] = (mode, blob)
    return found


def written(folder):
    try:
        with open(path_of(folder), encoding='utf-8') as file:
            return json.load(file)
    except (OSError, ValueError):
        return None


def forget(folder):
    try:
        os.remove(path_of(folder))
    except FileNotFoundError:
        return


def path_of(folder):
    return os.path.join(git_dir(folder), JOURNAL)

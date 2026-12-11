"""A merge going on in a folder: its conflicted files, choosing one version of one, taking that back, committing the merge and aborting it.
Started by Workbench or by hand (rule 18), it's read the same way, from git."""

import os

from wb_git_conflicts import TEXT, count, is_resolved, kind_of, markers_left
from wb_git_files import SUBMODULE
from wb_git_hidden import disk_entry
from wb_git_run import GitFailed, act, act_with_hooks, asked, git_dir, read, read_bytes, read_unless_done, to_bytes, to_text, zero_ended
from wb_git_snapshot import head_of
from wb_git_state import merged
from wb_git_staged import staged

BINARY_LOOK = 8000
OURS, THEIRS = 'ours', 'theirs'
STAGE = {OURS: '2', THEIRS: '3'}


def merge_head(folder):
    """The commit being merged in, or None."""
    try:
        with open(os.path.join(git_dir(folder), 'MERGE_HEAD'), encoding='utf-8') as file:
            return file.readline().strip() or None
    except OSError:
        return None


def message(folder):
    """Git's own message for the merge, without its comment lines."""
    try:
        with open(os.path.join(git_dir(folder), 'MERGE_MSG'), encoding='utf-8', errors='replace') as file:
            text = file.read()
    except OSError:
        return ''
    return '\n'.join(line for line in text.split('\n') if not line.startswith('#')).strip()


def unmerged(folder):
    """{path: {'1' | '2' | '3': (mode, blob)}} of what git lists as unmerged."""
    found = {}
    for line in filter(None, read(folder, 'ls-files', '--unmerged', '-z').split('\0')):
        about, path = line.split('\t', 1)
        mode, blob, stage = about.split(' ')
        found.setdefault(path, {})[stage] = (mode, blob)
    return found


def undoable(folder):
    """{path: {stage: (mode, blob)}} that git can make unmerged again: those resolved by `git add` or `git rm` during the merge."""
    found = {}
    for line in filter(None, read(folder, 'ls-files', '--resolve-undo', '-z').split('\0')):
        about, path = line.split('\t', 1)
        mode, blob, stage = about.split(' ')
        found.setdefault(path, {})[stage] = (mode, blob)
    return found


def conflicts(folder, head):
    """The merge's conflicted files, the resolved ones too: [{path, kind, resolved, count, ours, theirs, undo}], in git's order; and how
    many other files it merged cleanly."""
    now, earlier, incoming = unmerged(folder), undoable(folder), merge_head(folder)
    expected = set(merged(folder, head, incoming).conflicts) if incoming and head else set()
    paths = sorted({*now, *(path for path in earlier if path in expected)})
    found = [conflict(folder, path, now.get(path), earlier.get(path)) for path in paths]
    clean = [each['path'] for each in staged(folder) if each['path'] not in set(paths)]
    return found, len(clean)


def conflict(folder, path, stages, before):
    sides = stages or before or {}
    ours, theirs = sides.get('2'), sides.get('3')
    texts = [blob_bytes(folder, side[1]) for side in (ours, theirs) if side and side[0] != '160000']
    kind = kind_of(ours, theirs, any(is_binary(data) for data in texts) or not marked(folder, path))
    left, many = False, 0
    if stages and kind == TEXT:
        data = disk_bytes(folder, path)
        text = to_text(data or b'')
        left = data is not None and markers_left(text, [to_text(each) for each in texts])
        many = count(text) if left else 0
    return {'path': path, 'kind': kind, 'resolved': is_resolved(bool(stages), kind, left), 'count': many, 'ours': bool(ours), 'theirs': bool(theirs),
            'undo': bool(before) or bool(stages and kind == TEXT and not left)}


def marked(folder, path):
    """Whether git's own text merge runs for this path, the one that writes conflict markers: not for a path marked `binary`, `-merge` or
    with a merge driver of its own (those leave one side, with nothing to show what's left to resolve)."""
    out = read(folder, 'check-attr', '-z', 'merge', '--', path).split('\0')
    return len(out) < 3 or out[2] in ('unspecified', 'set', 'text')


def edited(folder):
    """The paths whose file on disk differs from what the index has: changed by hand since git last wrote them."""
    return [path for path in read(folder, 'diff-files', '--name-only', '-z').split('\0') if path]


def is_binary(data):
    return b'\0' in data[:BINARY_LOOK]


def blob_bytes(folder, blob):
    return read_bytes(folder, 'cat-file', 'blob', blob)


def disk_bytes(folder, path):
    full = os.path.join(to_bytes(folder), to_bytes(path))
    if os.path.islink(full) or not os.path.isfile(full):
        return None
    with open(full, 'rb') as file:
        return file.read()


def use_version(folder, path, side, stages):
    """One side's file for this path, staged: resolved. When that side deleted it, it's deleted."""
    wanted = stages.get(STAGE[side])
    if wanted and wanted[0] == SUBMODULE:
        # restore and add would stage the commit the submodule is checked out at, whichever side was chosen.
        read(folder, 'update-index', '-z', '--index-info', stdin=zero_ended([f'{wanted[0]} {wanted[1]}\t{path}']))
    elif wanted:
        read_unless_done(folder, lambda: disk_entry(folder, path) == wanted, 'restore', '--worktree', f'--{side}', '--', path)
        read(folder, 'add', '--', path)
    else:
        read(folder, 'rm', '--quiet', '--', path)


def unresolve(folder, path, conflict_kind):
    """The conflict back as git made it: unmerged again, and markers in a text file, or the side git left on disk."""
    if path not in unmerged(folder):
        read(folder, 'update-index', '--unresolve', '--', path)
    stages = unmerged(folder).get(path)
    if not stages:
        raise GitFailed(f"Git can't put the conflict of {path} back.", 'update-index')
    if conflict_kind == TEXT:
        read_unless_done(folder, lambda: path in unmerged(folder) and has_markers(folder, path), 'restore', '--merge', '--', path)
        return
    side = '2' if stages.get('2') else '3'
    if stages[side][0] == SUBMODULE:
        return  # git never writes a submodule's files; it's unmerged again, which is all
    read_unless_done(folder, lambda: disk_entry(folder, path) == stages[side], 'restore', '--worktree', '--ours' if side == '2' else '--theirs', '--', path)


def has_markers(folder, path):
    data = disk_bytes(folder, path)
    return data is not None and markers_left(to_text(data))


def stage_resolved(folder, entries):
    """Stages the resolved files as they were shown: {path: (mode, blob), or None for no file}."""
    gone = [path for path, entry in entries.items() if not entry]
    there = [f'{entry[0]} {entry[1]}\t{path}' for path, entry in entries.items() if entry]
    if gone:
        read(folder, 'update-index', '--force-remove', '-z', '--stdin', stdin=zero_ended(gone))
    if there:
        read(folder, 'update-index', '--add', '-z', '--index-info', stdin=zero_ended(there))


def commit_merge(folder, words):
    """Commits what's staged as the merge. A hook that fails after the commit was made doesn't undo it."""
    before = head_of(folder)
    try:
        act_with_hooks(folder, 'commit', '--quiet', '--cleanup=whitespace', '-F', '-', stdin=words)
    except GitFailed:
        if head_of(folder) == before or merge_head(folder):
            raise
    return head_of(folder)


def abort(folder):
    """git merge --abort: the branch as before the merge. Files it didn't touch stay as they are."""
    try:
        act(folder, 'merge', '--abort')
    except GitFailed:
        if merge_head(folder):
            raise


def on_disk(folder, path):
    """(mode, blob) of the file as it is, or None."""
    entry = disk_entry(folder, path)
    return entry if entry and entry[1] else None


def conflict_text(folder, blob):
    """The text of a version of a conflicted file; None when it isn't text."""
    data = blob_bytes(folder, blob)
    return None if is_binary(data) else to_text(data)


def known_blob(folder, blob):
    return asked(folder, 'cat-file', '-t', blob) == 'blob'

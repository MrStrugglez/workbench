"""Kept copies (rule 10): before something could lose uncommitted work, the folder's files as they are go in a commit on top of the last one, at
refs/workbench/kept/<ticket>/<time>. Never pushed, and gone after 30 days."""

import functools
import json
import os
import shutil
import tempfile
import time

import wb_git
from wb_git_files import as_it_is, names_of
from wb_git_hidden import disk_entry
from wb_git_run import asked, git_dir, read, read_unless_done, zero_ended
from wb_git_snapshot import files_between, take
from wb_git_staged import head_entries, index_entries

REFS = 'refs/workbench/kept'
DAYS = 30
DAY_MS = 24 * 3600 * 1000


def keep(folder, key, act, snapshot, extra=(), more=None, only=None):
    """Keeps the snapshot's uncommitted files, and `extra` (ignored ones, by path); also what was staged, as a second parent. `more`: what
    else the copy says of itself. `only`: the paths the act changes, the only ones it offers to restore (the tree has all the files; restoring
    a copy taken during a merge must not bring in what the merge brought). The copy's ref, or None when there's nothing to keep."""
    clear_old(folder)
    files = names_of(files_between(folder, snapshot.head, snapshot.seen))
    if only is not None:
        files = [path for path in files if path in set(only)]
    if not snapshot.head or not files and not extra:
        return None
    tree = with_files(folder, snapshot.seen, extra) if extra else snapshot.seen
    at = int(time.time() * 1000)
    ref = f'{REFS}/{key}/{at}'
    write(folder, ref, [snapshot.head, *staged_parent(folder, snapshot.head)], tree, {**(more or {}), 'act': act, 'at': at, 'files': files, 'ignored': list(extra)}, '0' * 40)
    if wb_git.git(folder, 'rev-parse', f'{ref}^{{tree}}', check=False).strip() != tree:
        raise wb_git.GitError("A copy of your files couldn't be kept, so nothing was done.")
    return ref


def staged_parent(folder, head):
    """[a commit of the folder's index], or [] while it can't be one (a merge's conflicts) or is the last commit's."""
    with tempfile.TemporaryDirectory() as place:
        index, real = os.path.join(place, 'index'), os.path.join(git_dir(folder), 'index')
        if not os.path.exists(real):
            return []
        shutil.copyfile(real, index)
        tree = asked(folder, 'write-tree', env={'GIT_INDEX_FILE': index})
    if not tree or tree == wb_git.rev(folder, f'{head}^{{tree}}'):
        return []
    return [read(folder, 'commit-tree', tree, '-p', head, '-m', 'Staged', env=wb_git.BOT_IDENTITY).strip()]


def write(folder, ref, parents, tree, about, was):
    message = f"Kept before: {about['act']}\n\n{json.dumps(about)}\n"
    joined = [arg for parent in ([parents] if isinstance(parents, str) else parents) for arg in ('-p', parent)]
    commit = read(folder, 'commit-tree', tree, *joined, '-F', '-', stdin=message, env=wb_git.BOT_IDENTITY).strip()
    read(folder, 'update-ref', ref, commit, was)


def with_files(folder, tree, paths):
    with tempfile.TemporaryDirectory() as place:
        env = {'GIT_INDEX_FILE': os.path.join(place, 'index')}
        read(folder, 'read-tree', tree, env=env)
        read(folder, 'update-index', '--add', '-z', '--stdin', stdin=zero_ended(paths), env=env)
        return read(folder, 'write-tree', env=env).strip()


def settle(folder, ref):
    """What the copy was for went well, so it isn't offered any more. It's still there for its 30 days."""
    copy = next((each for each in all_of(folder, ref) if each['ref'] == ref), None)
    if copy:
        about = {name: value for name, value in copy.items() if name not in ('ref', 'commit')}
        write(folder, ref, parents_of(folder, copy['commit']), f"{copy['commit']}^{{tree}}", {**about, 'settled': True}, copy['commit'])


def parents_of(repo, commit):
    return read(repo, 'rev-list', '--parents', '-1', commit).split()[1:]


def all_of(repo, under):
    """The copies under a ref: [{ref, commit, act, at, files, ignored, settled}], newest first."""
    out = read(repo, 'for-each-ref', '--format=%(refname)%1f%(objectname)%1f%(contents:body)%00', under)
    found = []
    for entry in filter(None, (part.lstrip('\n') for part in out.split('\0'))):
        ref, commit, body = entry.split('\x1f', 2)
        try:
            about = json.loads(body)
        except ValueError:
            continue
        found.append({'ref': ref, 'commit': commit, 'settled': False, 'ignored': [], **about})
    return sorted(found, key=lambda copy: copy['at'], reverse=True)


def listed(repo, key):
    return [copy for copy in all_of(repo, f'{REFS}/{key}') if not copy['settled']]


def clear_old(repo, now=None):
    """Copies of every ticket older than 30 days go."""
    limit = (now or time.time() * 1000) - DAYS * DAY_MS
    for ref in read(repo, 'for-each-ref', '--format=%(refname)', REFS).split('\n'):
        at = ref.rsplit('/', 1)[-1]
        if at.isdigit() and int(at) < limit:
            read(repo, 'update-ref', '-d', ref)


def entries(repo, copy):
    """{path: (mode, blob), or None where the copy has no file}."""
    changed = as_it_is(files_between(repo, wb_git.rev(repo, f"{copy['commit']}^"), copy['commit']))
    return {path: changed.get(path) for path in [*copy['files'], *copy['ignored']]}


def missing(folder, copy):
    """The copy's files that aren't in the folder as the copy has them."""
    wanted = entries(folder, copy)
    now = present(folder, take(folder).seen, tuple(copy['files']))
    return [path for path, entry in wanted.items() if (ignored_entry(folder, path) if path in copy['ignored'] else now[path]) != entry]


@functools.lru_cache(maxsize=128)
def present(repo, tree, paths):
    """{path: (mode, blob), or None} of these paths in a tree."""
    found = {}
    for line in filter(None, read(repo, 'ls-tree', '-r', '-z', '--full-tree', tree).split('\0')):
        about, path = line.split('\t', 1)
        mode, _, blob = about.split(' ')
        found[path] = (mode, blob)
    return {path: found.get(path) for path in paths}


def ignored_entry(folder, path):
    """(mode, blob) of a file on disk that git ignores, or None when it's gone."""
    full = os.path.join(folder, path)
    if not os.path.isfile(full):
        return None
    blob = read(folder, 'hash-object', f'--path={path}', '--', full).strip()
    return ('100755' if os.access(full, os.X_OK) else '100644'), blob


def restore(folder, copy, paths):
    """Writes these files of the copy to disk; those it doesn't have are removed. What was staged of them is staged again, where nothing
    is staged now."""
    wanted = entries(folder, copy)
    back = lambda: all(disk_entry(folder, path) == wanted.get(path) for path in paths)
    read_unless_done(folder, back, 'restore', f"--source={copy['commit']}", '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul', stdin=zero_ended(paths), timeout=120)
    parents = parents_of(folder, copy['commit'])
    if len(parents) < 2:
        return
    then, head = present(folder, f'{parents[1]}^{{tree}}', tuple(paths)), present(folder, f'{parents[0]}^{{tree}}', tuple(paths))
    now = index_entries(folder, list(paths))
    lines = [f"{entry[0]} {entry[1]}\t{path}" if entry else f"0 {'0' * 40}\t{path}" for path, entry in then.items()
             if entry != head[path] and now.get(path) == head_entries(folder, [path]).get(path)]
    if lines:
        read(folder, 'update-index', '--add', '-z', '--index-info', stdin=zero_ended(lines))


def keep_branch(repo, key, branch, tip):
    """A kept copy of a local branch that's about to go: its last commit, which brings it back."""
    at = int(time.time() * 1000)
    ref = f'{REFS}/{key}/{at}'
    write(repo, ref, [tip], f'{tip}^{{tree}}', {'act': 'cleaning up', 'at': at, 'files': [], 'ignored': [], 'branch': branch, 'tip': tip}, '0' * 40)
    return ref

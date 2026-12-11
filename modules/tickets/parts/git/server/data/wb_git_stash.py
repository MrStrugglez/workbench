"""Stashes (rule 12). Git keeps one list for the clone and all its worktrees, so only those it recorded as made on this branch are this
ticket's; each is named by its commit id, never popped. Git drops one only by its place in the list, so the place is looked up by the id just
before, and afterwards it's checked that git dropped that one: one dropped by mistake is stored again. One that couldn't be dropped is
marked as put back under refs/workbench/restored/, and the screen no longer offers it."""

import functools

from wb_git_run import GitFailed, LITERAL, act, asked, read, zero_ended

MARKS = 'refs/workbench/restored'


def stashes(folder, branch):
    """This branch's that weren't put back: [{id, message, at, files}], newest first."""
    out = read(folder, 'stash', 'list', '-z', '--format=%H%x1f%gs%x1f%ct', ok=(0, 128))
    back = put_back(folder)
    found = []
    for entry in filter(None, out.split('\0')):
        commit, subject, at = entry.split('\x1f')
        on, _, words = subject.partition(': ')
        if on in (f'On {branch}', f'WIP on {branch}') and commit not in back:
            found.append({'id': commit, 'message': words, 'at': int(at) * 1000, 'files': files_of(folder, commit)})
    return found


def put_back(folder):
    return set(read(folder, 'for-each-ref', '--format=%(objectname)', MARKS).split())


@functools.lru_cache(maxsize=128)
def changes_of(repo, stash):
    """(changed tracked paths, new paths) of a stash: they never change."""
    tracked = read(repo, 'diff-tree', '-r', '-z', '--name-only', '--no-renames', f'{stash}^1', stash).split('\0')
    third = asked(repo, 'rev-parse', '--verify', '--quiet', f'{stash}^3')
    untracked = read(repo, 'ls-tree', '-r', '-z', '--name-only', '--full-tree', third).split('\0') if third else []
    return tuple(filter(None, tracked)), tuple(filter(None, untracked))


def files_of(repo, stash):
    tracked, untracked = changes_of(repo, stash)
    return sorted({*tracked, *untracked})


def base_of(repo, stash):
    return read(repo, 'rev-parse', f'{stash}^1').strip()


def push(folder, paths, words):
    """Stashes these files, the new ones too; nothing else in the folder. The new stash's id."""
    before = asked(folder, 'rev-parse', '--verify', '--quiet', 'refs/stash')
    try:
        act(folder, 'stash', 'push', '--quiet', '--include-untracked', '-m', words, '--pathspec-from-file=-', '--pathspec-file-nul', stdin=zero_ended(paths), env=LITERAL)
    except GitFailed as error:
        if asked(folder, 'rev-parse', '--verify', '--quiet', 'refs/stash') != before:
            raise GitFailed(f'Git stopped stashing halfway: {error.said.strip()} What it set aside is in its stash list, and Workbench kept a copy '
                            'of your files.', 'stash') from error
        raise
    made = asked(folder, 'rev-parse', '--verify', '--quiet', 'refs/stash')
    if not made or made == before:
        raise GitFailed('Git made no stash.', 'stash')
    return made


def apply(folder, stash, with_index):
    """Puts the stash's files back. `with_index`: also what was staged, as it was."""
    act(folder, 'stash', 'apply', '--quiet', *(['--index'] if with_index else []), stash)


def mark_put_back(folder, stash):
    read(folder, 'update-ref', f'{MARKS}/{stash}', stash)


def is_listed(folder, stash):
    return stash in [commit for commit, _ in listing(folder)]


def listing(folder):
    """[(id, git's words for it)], in git's order: stash@{0} first."""
    out = read(folder, 'stash', 'list', '-z', '--format=%H%x1f%gs', ok=(0, 128))
    return [tuple(entry.split('\x1f', 1)) for entry in filter(None, out.split('\0'))]


def drop(folder, stash):
    """Drops the stash with this id from git's list. Run inside the clone's turn; another program may still change the list meanwhile, so
    what git dropped is checked, and any other stash it took is stored again."""
    before = listing(folder)
    ids = [commit for commit, _ in before]
    if stash not in ids:
        return
    read(folder, 'stash', 'drop', '--quiet', f'stash@{{{ids.index(stash)}}}')
    after = {commit for commit, _ in listing(folder)}
    for commit, words in before:
        if commit != stash and commit not in after:
            read(folder, 'stash', 'store', '--quiet', '-m', words, commit)
    if stash in after:
        raise GitFailed('Git kept the stash in its list.', 'stash')

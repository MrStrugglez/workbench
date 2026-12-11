"""Reading how a branch stands, without changing or fetching anything."""

import functools
import os
from collections import namedtuple

import wb_git
from wb_git_run import asked, git_dir, holds, read, read_bytes, to_text

GOING_ON = (('MERGE_HEAD', 'merge'), ('rebase-merge', 'rebase'), ('rebase-apply', 'rebase'), ('CHERRY_PICK_HEAD', 'cherry-pick'),
            ('REVERT_HEAD', 'revert'), ('BISECT_LOG', 'bisect'))
Merged = namedtuple('Merged', 'tree conflicts')  # what a merge would give: its files, and the ones that conflict


def going_on(folder):
    """'merge', 'rebase', 'cherry-pick', 'revert' or 'bisect' when one is under way in the folder, else None."""
    place = git_dir(folder)
    return next((name for file, name in GOING_ON if os.path.exists(os.path.join(place, file))), None)


def rebased_branch(folder):
    """The branch a rebase in the folder is moving: until it ends, git has it checked out nowhere."""
    place = git_dir(folder)
    for kind in ('rebase-merge', 'rebase-apply'):
        try:
            with open(os.path.join(place, kind, 'head-name'), encoding='utf-8', errors='surrogateescape') as file:
                name = file.read().strip()
        except OSError:
            continue
        return name[len('refs/heads/'):] if name.startswith('refs/heads/') else None
    return None


def folders_of(clone):
    """The clone and its worktrees that are there: [{path, branch}]."""
    here = [worktree for worktree in wb_git.worktree_list(clone) if os.path.isdir(worktree['path'])]
    return [{'path': clone, 'branch': wb_git.current_branch(clone)}, *here]


def commit_of(repo, ref):
    return asked(repo, 'rev-parse', '--verify', '--quiet', f'{ref}^{{commit}}')


def is_in(repo, commit, other):
    """Whether `other` has the commit."""
    return holds(repo, 'merge-base', '--is-ancestor', commit, other)


@functools.lru_cache(maxsize=512)
def count(repo, commit, *others):
    """How many commits `commit` has that none of `others` (ids) do."""
    return int(read(repo, 'rev-list', '--count', commit, '--not', *others))


def to_push(repo, head, pushed, base):
    """Rule 4, all by id: `pushed` is GitLab's copy of the branch, None when there's none."""
    if pushed and (head == pushed or is_in(repo, head, pushed)):
        return 0
    return count(repo, head, *(known for known in (pushed, base) if known))


@functools.lru_cache(maxsize=256)
def merged(repo, head, other):
    """What merging `other` (an id) into `head` would give. Changes nothing."""
    out = to_text(read_bytes(repo, 'merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', head, other, ok=(0, 1), timeout=120))
    tree, *conflicts = out.rstrip('\0').split('\0')
    return Merged(tree, list(dict.fromkeys(filter(None, conflicts))))


def commits(repo, head, *others, limit=None):
    """The commits `head` has and `others` don't, newest first: [{id, author, email, at, subject, message}]."""
    text = read(repo, 'log', '-z', '--date-order', '--encoding=UTF-8', '--format=%H%x1f%an%x1f%ae%x1f%ct%x1f%s%x1f%B', *([f'-{limit}'] if limit else []), head, '--not', *others, '--')
    found = []
    for entry in filter(None, text.split('\0')):
        commit, author, email, at, subject, message = entry.split('\x1f', 5)
        found.append({'id': commit, 'author': author, 'email': email, 'at': int(at) * 1000, 'subject': subject, 'message': message.strip()})
    return found

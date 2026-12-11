"""Moving a branch between its worktree and the clone, and what has to be known before a worktree's folder goes."""

import filecmp
import os

import wb_git
from wb_git_run import GitFailed, act, asked, read
from wb_git_snapshot import head_of


def move(giver, leave, take, branch):
    """Takes the branch out of `giver` (by `leave`) and then checks it out elsewhere (by `take`). When the second fails, the first goes back, and
    the error says why."""
    leave()
    try:
        take()
    except GitFailed:
        switch(giver, branch)
        raise


def switch(folder, branch):
    """To a local branch, or with None: no branch, at the same commit. A file that git ignores is never written over."""
    commit = head_of(folder)
    arrive(folder, branch, commit, '--no-guess', *([branch] if branch else ['--detach']))


def switch_to_commit(folder, commit):
    arrive(folder, None, commit, '--detach', commit)


def arrive(folder, branch, commit, *args):
    """git switch, and whether it got there is what counts: git also fails when a hook after the switch does (a post-checkout hook that wants a
    program this Mac doesn't have), while the switch was done."""
    try:
        act(folder, 'switch', '--quiet', '--no-overwrite-ignore', *args)
    except GitFailed:
        if not is_at(folder, branch, commit):
            raise


def is_at(folder, branch, commit):
    """Whether the folder is on the branch, or (branch None) on no branch at the commit."""
    if branch:
        return asked(folder, 'symbolic-ref', '--quiet', 'HEAD') == f'refs/heads/{branch}'
    return not asked(folder, 'symbolic-ref', '--quiet', 'HEAD') and head_of(folder) == commit


def loose_commits(folder):
    """How many commits the folder is on that no branch and no tag has."""
    if asked(folder, 'symbolic-ref', '--quiet', 'HEAD') or not head_of(folder):
        return 0
    return int(read(folder, 'rev-list', '--count', 'HEAD', '--not', '--branches', '--remotes', '--tags'))


def opened_submodules(folder):
    """Submodules with files in them: git won't remove a worktree that has those."""
    listed = read(folder, 'ls-files', '--stage', '-z').split('\0')
    paths = [line.split('\t', 1)[1] for line in listed if line.startswith('160000 ')]
    return [path for path in paths if os.path.exists(os.path.join(folder, path, '.git'))]


def repositories_inside(folder):
    """Every git repository in the folder that isn't the folder's own."""
    found = []
    for place, folders, files in os.walk(folder):
        if place == folder:
            folders[:] = [name for name in folders if name != '.git']
        elif '.git' in folders or '.git' in files:
            found.append(place)
            folders[:] = [name for name in folders if name != '.git']
    return found


def has_own_work(repo):
    """Whether a repository inside the folder has something that's nowhere else: changed files, a stash, or commits its remote doesn't have."""
    try:
        return bool(read(repo, 'status', '--porcelain').strip() or asked(repo, 'rev-parse', '--verify', '--quiet', 'refs/stash')
                    or int(read(repo, 'rev-list', '--count', *(['HEAD'] if head_of(repo) else []), '--branches', '--not', '--remotes', '--tags') or 0))
    except GitFailed:
        return True  # it can't be told, so it isn't thrown away


def edited(clone, folder, paths):
    """Those of the files copied in from the clone at setup that are no longer as the clone's."""
    return [path for path in paths if not same_file(os.path.join(clone, path), os.path.join(folder, path))]


def same_file(one, other):
    try:
        return filecmp.cmp(one, other, shallow=False)
    except OSError:
        return False


def remove(clone, folder):
    act(clone, 'worktree', 'remove', folder)


def forget_gone(clone):
    """Worktrees whose folder was deleted by hand: git still has their branch as checked out there."""
    wb_git.git(clone, 'worktree', 'prune', check=False)

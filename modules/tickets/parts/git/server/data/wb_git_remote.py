"""Fetching and pushing. A push sends one commit, the one that was shown, and never forces."""

import glob
import os
import re

import wb_git
from wb_git_run import GitFailed, HookStopped, act_with_hooks, asked, read

MARK = 'workbench-fetched'
NETWORK_SECONDS = 180
AWAY = re.compile(r'could not resolve host|connection (?:refused|timed out|reset|closed)|operation timed out|network is (?:unreachable|down)|no route to host'
                  r'|failed to connect|couldn\'t connect|ssl_connect|unable to access|could not read from remote repository|took too long', re.IGNORECASE)
NOT_AWAY = re.compile(r'permission denied|authentication failed|not found|requested url returned error: 4', re.IGNORECASE)


class Away(Exception):
    """GitLab can't be reached."""


class Behind(Exception):
    """GitLab's copy of the branch has commits that aren't here."""


class Refused(Exception):
    """GitLab said no, in its own words."""


def common_dir(repo):
    return os.path.realpath(os.path.join(repo, read(repo, 'rev-parse', '--git-common-dir').rstrip('\n')))


def fetch(repo):
    over_network(repo, 'fetch', '--quiet', '--prune', '--no-prune-tags', '--no-recurse-submodules', 'origin')
    with open(os.path.join(common_dir(repo), MARK), 'w', encoding='utf-8'):
        pass


def push(repo, commit, branch):
    # Only that commit: no tags, no submodules, whatever git's settings say. A hook before the push gets the time it needs.
    over_network(repo, 'push', '--no-follow-tags', '--recurse-submodules=no', 'origin', f'{commit}:refs/heads/{branch}',
                 hook=has_hook(repo, 'pre-push'))
    if not wb_git.git(repo, 'config', f'branch.{branch}.merge', check=False).strip():
        read(repo, 'branch', '--quiet', f'--set-upstream-to=origin/{branch}', branch, ok=(0, 128))


def has_hook(repo, name):
    """Whether git runs a hook of that name here, from the hooks folder (wherever core.hooksPath puts it) or from its settings."""
    path = os.path.join(repo, read(repo, 'rev-parse', '--git-path', f'hooks/{name}').rstrip('\n'))
    return os.access(path, os.X_OK) or bool(asked(repo, 'hook', 'list', name))


def over_network(repo, *args, hook=False):
    """With a hook first: as long as any act may take (wb_git_run), not just the network's time."""
    try:
        act_with_hooks(repo, *args, timeout=None if hook else NETWORK_SECONDS)
    except HookStopped:
        raise
    except GitFailed as error:
        if '[rejected]' in error.said and ('fetch first' in error.said or 'non-fast-forward' in error.said):
            raise Behind()
        if error.timed_out or (AWAY.search(error.said) and not NOT_AWAY.search(error.said)):
            raise Away()
        raise Refused(remote_words(error.said))


def remote_words(said):
    """What GitLab itself said, without git's own lines around it."""
    lines = [line[len('remote:'):].strip() for line in said.splitlines() if line.startswith('remote:')]
    words = '\n'.join(line for line in lines if line.strip('=- '))
    return words or said


def fetched_at(repo):
    """When a fetch last worked (milliseconds), or None. Each worktree has its own FETCH_HEAD, while what was fetched is shared; a fetch that
    failed leaves an empty one."""
    common = common_dir(repo)
    heads = [os.path.join(common, 'FETCH_HEAD'), *glob.glob(os.path.join(glob.escape(common), 'worktrees', '*', 'FETCH_HEAD'))]
    times = [found.st_mtime for found in map(stat_of, heads) if found and found.st_size]
    mark = stat_of(os.path.join(common, MARK))
    return int(max([*times, *([mark.st_mtime] if mark else [])]) * 1000) if times or mark else None


def stat_of(path):
    try:
        return os.stat(path)
    except OSError:
        return None

"""Bringing commits into a branch where it's checked out: the base (a merge), or GitLab's copy of the branch (a pull). Both are only called once
it's sure that nothing uncommitted is touched by what comes in, so those files stay on disk where they are. Both either work, or leave
everything as it was."""

import json
import os

from wb_git_files import as_it_is
from wb_git_run import GitFailed, act, act_with_hooks, git_dir, read
from wb_git_snapshot import files_between, head_of, take
from wb_git_staged import set_apart, stage_again
from wb_git_state import going_on, is_in

JOURNAL = 'workbench-act.json'


class DoesNotFit(Exception):
    """The commits conflict. Everything is as it was."""


def merge(folder, commit, message, resolve=False):
    """Merges a commit in. With `resolve` it may stop at its conflicts, which are then the user's to resolve; else it's known to be clean
    before, and one that conflicts after all is taken back. Whether it stopped at conflicts."""
    with staged_apart(folder):
        before = head_of(folder)
        try:
            act_with_hooks(folder, 'merge', '--ff', '--no-squash', '--commit', '--no-autostash', '--quiet', '-m', message, commit)
        except GitFailed:
            if resolve and going_on(folder) == 'merge' and has_unmerged(folder) and head_of(folder) == before:
                return True
            if going_on(folder) == 'merge':
                act(folder, 'merge', '--abort')
            require_unmoved(folder, before)
            raise
    return False


def has_unmerged(folder):
    return bool(read(folder, 'ls-files', '--unmerged', '-z').strip('\0'))


def pull(folder, commit, about):
    """Puts the branch's own commits on top of GitLab's. `about` is kept beside the folder's git files until it's over, so a pull that was cut
    off can be put back."""
    with staged_apart(folder):
        before = head_of(folder)
        if is_in(folder, before, commit):
            act(folder, 'merge', '--ff-only', '--no-autostash', '--quiet', commit)
            return
        write_journal(folder, about)
        try:
            act_with_hooks(folder, 'rebase', '--quiet', '--rebase-merges=no-rebase-cousins', '--autostash', '--no-autosquash', '--no-update-refs', '--no-fork-point', commit)
        except GitFailed as error:
            if going_on(folder) != 'rebase':
                forget_journal(folder)
                require_unmoved(folder, before)
                raise
            put_back(folder)
            require_unmoved(folder, before)
            raise DoesNotFit() from error
        forget_journal(folder)


def put_back(folder):
    act(folder, 'rebase', '--abort')
    forget_journal(folder)


def require_unmoved(folder, before):
    if head_of(folder) != before:
        raise GitFailed("Git stopped halfway. Look at the folder in VS Code before you go on.", 'merge')


class staged_apart:
    """Meanwhile nothing is staged, as a merge asks; afterwards what was staged is again, or after a merge that stopped at conflicts, once
    it's committed or aborted (wb_git_staged). The files on disk aren't touched."""

    def __init__(self, folder):
        self.folder = folder

    def __enter__(self):
        set_apart(self.folder)

    def __exit__(self, *_):
        if not going_on(self.folder):
            stage_again(self.folder)


def rewritten_from_base(repo, head, commit, base):
    """How many of the base's own commits a pull would write anew: those on the line between where the two parted and `head`."""
    parted = read(repo, 'merge-base', head, commit, ok=(0, 1)).strip()
    line = read(repo, 'rev-list', '--ancestry-path', f'{parted}..{head}', *([f'^{commit}']) ).split() if parted else []
    own = set(read(repo, 'rev-list', head, '--not', base, commit).split())
    return len([each for each in line if each not in own])


def uncommitted(folder):
    """{path: (mode, blob) or None}: the uncommitted files as they are now."""
    now = take(folder)
    return as_it_is(files_between(folder, now.head, now.seen))


def write_journal(folder, about):
    with open(os.path.join(git_dir(folder), JOURNAL), 'w', encoding='utf-8') as file:
        json.dump(about, file)


def forget_journal(folder):
    try:
        os.remove(os.path.join(git_dir(folder), JOURNAL))
    except FileNotFoundError:
        return


def is_ours(folder):
    """Whether the rebase going on in the folder is the pull of ours that was cut off: the one the journal names, from the same commit onto the
    same one. Git may have finished ours by itself, and a rebase of your own may have come later."""
    about = journal(folder)
    if not about:
        return False
    place = os.path.join(git_dir(folder), 'rebase-merge')
    return (read_file(place, 'orig-head'), read_file(place, 'onto'), read_file(place, 'head-name')) == (about.get('head'), about.get('onto'), f"refs/heads/{about.get('branch')}")


def read_file(place, name):
    try:
        with open(os.path.join(place, name), encoding='utf-8', errors='replace') as file:
            return file.read().strip()
    except OSError:
        return None


def journal(folder):
    """What Workbench was doing in the folder when it was cut off, or None."""
    try:
        with open(os.path.join(git_dir(folder), JOURNAL), encoding='utf-8') as file:
            return json.load(file)
    except (OSError, ValueError):
        return None

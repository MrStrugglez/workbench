"""Git for starting a ticket and undoing it. Whatever removes something names the commit it expects, and git removes nothing else."""

import os

import wb_git

ASK_SECONDS = 30


def here(repo, branch):
    """The commit the branch is at on this Mac, or None."""
    return wb_git.rev(repo, f'refs/heads/{branch}')


def on_gitlab(repo, branch):
    """The commit the branch is at on GitLab, asked now, or None. Raises GitError when GitLab doesn't answer."""
    out = wb_git.git(repo, 'ls-remote', 'origin', f'refs/heads/{branch}', timeout=ASK_SECONDS).split()
    return out[0] if out else None


def copy_of_gitlabs(repo, branch):
    return wb_git.rev(repo, f'refs/remotes/origin/{branch}')


def make(repo, branch, commit):
    wb_git.git(repo, 'branch', '--no-track', branch, commit)


def follow(repo, branch):
    """The branch as GitLab has it, here."""
    wb_git.fetch(repo, branch)
    wb_git.git(repo, 'branch', '--track', branch, f'origin/{branch}')


def head(folder):
    return wb_git.rev(folder, 'HEAD')


def is_on_a_branch(folder):
    """Whether what's checked out is safe to leave: a branch, or a commit some branch or tag has."""
    return bool(wb_git.current_branch(folder) or wb_git.git(folder, 'for-each-ref', '--count=1', '--contains', 'HEAD', check=False).strip())


def switch(folder, branch, commit):
    """Checks out the branch, or the commit when there was no branch."""
    wb_git.git(folder, 'switch', *([branch] if branch else ['--detach', commit]))


def names(files):
    return files[0] if len(files) == 1 else f'{files[0]} and {len(files) - 1} more'


def changes(repo, branch, tip, folder, own_since, own_branch):
    """What was changed since the start, in words: files, commits (also ones taken back), and for a worktree of its own, whose files all go
    with it, ignored files changed since `own_since` (seconds). `own_branch`: the start made the branch, so it would go too."""
    found = []
    if folder:
        files = wb_git.uncommitted_files(folder)
        if files:
            found.append(f'{names(files)} changed in its folder.')
        if own_since is not None:
            if set(wb_git.git(folder, 'reflog', '--format=%H', 'HEAD', check=False).split()) - {tip}:
                found.append('Its worktree has had other commits.')
            ignored = changed_ignored(folder, own_since)
            if ignored:
                found.append(f'{names(ignored)} changed in its worktree.')
    if own_branch and len(wb_git.git(repo, 'reflog', 'show', '--format=%H', f'refs/heads/{branch}', '--', check=False).split()) > 1:
        found.append('The branch has had other commits.')
    return found


def changed_ignored(folder, since):
    """Ignored files made or written after `since`. A file's ctime can't be set back, as its mtime can."""
    listed = wb_git.git(folder, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard').split('\0')
    return [name for name in listed if name and any(changed_at(path) > since for path in all_in(os.path.join(folder, name)))]


def all_in(path):
    """The file; or the folder and everything in it, as git names a repository inside this one only by its folder."""
    yield path
    if os.path.isdir(path) and not os.path.islink(path.rstrip('/')):
        for place, folders, files in os.walk(path):
            yield from (os.path.join(place, name) for name in folders + files)


def changed_at(path):
    try:
        return os.lstat(path).st_ctime
    except FileNotFoundError:
        return 0


def remove_from_gitlab(repo, branch, commit):
    """Only while it's still at that commit: GitLab checks, so a push in between is never lost."""
    wb_git.git(repo, 'push', '--quiet', f'--force-with-lease=refs/heads/{branch}:{commit}', 'origin', f':refs/heads/{branch}',
               timeout=wb_git.NETWORK_TIMEOUT_SECONDS)


def remove_here(repo, branch, commit):
    """Only while it's still at that commit."""
    wb_git.git(repo, 'update-ref', '-d', f'refs/heads/{branch}', commit)
    wb_git.git(repo, 'config', '--remove-section', f'branch.{branch}', check=False)

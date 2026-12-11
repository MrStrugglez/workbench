"""The files before and after each of Claude's replies, kept in git so "See what changed" can show one reply's changes
(docs/ticket-revamp/specs/review.md): the folder's files as a tree when a reply starts, and when it ends, if they differ, a commit of the end
whose parent is a commit of the start, at refs/workbench/replies/<ticket>/<id>. Never pushed; the oldest go once a ticket has KEPT."""

import os
import time

import wb_git

PREFIX = 'refs/workbench/replies'
KEPT = 100
FOLDER = 'folder: '
# An untracked file bigger than this (a dev database, a build) is left out: each reply's copy would be kept for good.
BIGGEST = 5 * 1024 * 1024


def snapshot(folder):
    """The folder's files now (untracked too, .gitignore respected, big untracked ones left out) as a tree id; the real
    index is never touched."""
    return wb_git.working_tree(folder, biggest=BIGGEST, name='workbench-replies')


def keep(folder, key, before, after):
    """Keeps a reply's two ends; answers its id and how many files it changed, or None when it changed nothing."""
    if not before or before == after:
        return None
    changed = wb_git.changed_names(folder, before, after)
    if not changed:
        return None
    start = wb_git.git(folder, 'commit-tree', before, '-m', f'workbench: {key} before a reply', env=wb_git.BOT_IDENTITY).strip()
    end = wb_git.git(folder, 'commit-tree', after, '-p', start, '-m', f'workbench: {key} after a reply', '-m', f'{FOLDER}{folder}',
                     env=wb_git.BOT_IDENTITY).strip()
    reply = str(int(time.time() * 1000))
    wb_git.git(folder, 'update-ref', f'{PREFIX}/{key}/{reply}', end)
    forget_oldest(folder, key)
    forget_gone(folder)
    return {'id': reply, 'files': len(changed)}


def forget_oldest(folder, key):
    names = wb_git.git(folder, 'for-each-ref', '--format=%(refname)', f'{PREFIX}/{key}/', check=False).split()
    for name in sorted(names, key=lambda name: int(name.rsplit('/', 1)[1]))[:-KEPT]:
        wb_git.unpin(folder, name)


def forget(repo, key):
    """Drops every reply kept for a ticket, so their files can go too (its worktree went)."""
    names = wb_git.git(repo, 'for-each-ref', '--format=%(refname)', f'{PREFIX}/{key}/', check=False).split()
    for name in names:
        wb_git.unpin(repo, name)
    return len(names)


def forget_gone(repo):
    """Drops the replies kept in a folder that's gone (a ticket's worktree, removed): nothing can show them any more."""
    listed = wb_git.git(repo, 'for-each-ref', '--format=%(refname)%00%(contents:body)%00', f'{PREFIX}/', check=False).split('\0')
    for name, body in zip(listed[0::2], listed[1::2]):
        where = body.strip()
        if where.startswith(FOLDER) and not os.path.isdir(where[len(FOLDER):]):
            wb_git.unpin(repo, name.strip())


def ends(repo, key, reply):
    """(start, end) commits of a kept reply, or None when it's no longer kept."""
    if not str(reply).isdigit():
        return None
    end = wb_git.rev(repo, f'{PREFIX}/{key}/{reply}')
    start = end and wb_git.rev(repo, f'{end}^')
    return (start, end) if start else None

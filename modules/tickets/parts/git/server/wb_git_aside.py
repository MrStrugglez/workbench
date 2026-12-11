"""The facts of phase 6's half of the Git screen, gathered for wb_git_look: a merge going on with its conflicts, the stashes, whether the
newest commit can be undone, and cleaning up after a merged ticket. Reads only."""

import time

import wb_gitlab
from wb_git_files import names_of
from wb_git_kept import all_of, REFS
from wb_git_resolve import conflicts, message
from wb_git_run import asked, read
from wb_git_stash import stashes
from wb_git_state import commit_of, count, is_in

MR_HEAD_AGAIN_SECONDS = 60


def merging(folder, head, operation, files):
    """{files, clean, unresolved, message, own} while a merge goes on: its conflicted files, how many others it merged cleanly, and your
    own uncommitted files, which aren't part of it."""
    if not operation or operation['kind'] != 'merge':
        return None
    found, clean = conflicts(folder, head)
    taken = {each['path'] for each in found} | merged_in(folder)
    own = [path for path in names_of(files) if path not in taken]
    return {'files': found, 'clean': clean, 'unresolved': sum(1 for each in found if not each['resolved']), 'message': message(folder), 'own': own}


def merged_in(folder):
    """What the merge staged: the files it brought in cleanly."""
    return set(filter(None, read(folder, 'diff-index', '--cached', '--name-only', '-z', '--no-renames', 'HEAD').split('\0')))


def newest(repo, head, local):
    """The branch's last commit, for Undo commit: {id, parents, onGitLab}, or None."""
    if not head or not local:
        return None
    parents = read(repo, 'rev-list', '--parents', '-1', head).split()[1:]
    on_gitlab = bool(asked(repo, 'for-each-ref', '--count=1', '--contains', head, 'refs/remotes/origin'))
    return {'id': head, 'parents': len(parents), 'onGitLab': on_gitlab}


def stashed(folder, branch):
    return stashes(folder, branch) if folder else []


class Cleaning:
    """Rule 15 needs the commit GitLab merged, which is asked of GitLab once (it never changes), and again a minute after a failure."""

    def __init__(self):
        self.heads = {}  # (project id, iid) -> (the merge request's last commit or None, when asked)

    def ask(self, mr):
        """Asks GitLab for the merged request's last commit, unless it's known or was asked a minute ago. Never while a turn is held."""
        if not mr:
            return None
        key = (mr['projectId'], mr['iid'])
        known, at = self.heads.get(key, (None, 0))
        if known or time.time() - at < MR_HEAD_AGAIN_SECONDS:
            return known
        try:
            found = wb_gitlab.merge_request_ends(mr['projectId'], mr['iid'], final=True).get('head_sha')
        except wb_gitlab.GitLabError:
            found = None
        self.heads[key] = found, time.time()
        return found

    def mr_head(self, mr):
        """What GitLab said, without asking it."""
        return self.heads.get((mr['projectId'], mr['iid']), (None, 0))[0]

    def facts(self, workspace, place, worktree):
        """{worktree, branch, delete, stays} of what cleaning up would do, or None when nothing is left to clean."""
        mr, repo, branch = workspace['merged'], workspace['repo'], workspace['branch']
        if not mr:
            return None
        local = commit_of(repo, f'refs/heads/{branch}')
        path = (worktree or {}).get('path') if place != 'clone' else None
        if not local and not path:
            return None
        delete, stays = proven(repo, local, self.mr_head(mr))
        return {'worktree': path, 'branch': bool(local), 'delete': delete, 'stays': stays}


def proven(repo, local, mr_head):
    """(whether the local branch may go, else why it stays): only when its last commit is the one GitLab merged, or comes before it."""
    if not local:
        return False, None
    if not mr_head or not commit_of(repo, mr_head):
        return False, "The branch stays: GitLab's last commit of it isn't on this Mac, so Workbench can't tell it was all merged."
    if is_in(repo, local, mr_head):
        return True, None
    unmerged = count(repo, local, mr_head)
    return False, f"The branch stays: {unmerged} of its commits {'was' if unmerged == 1 else 'were'} never merged."


def deleted(repo, key, branch):
    """The local branch that cleaning up deleted, while it isn't back: {id, branch, at}, or None."""
    if commit_of(repo, f'refs/heads/{branch}'):
        return None
    copy = next((each for each in all_of(repo, f'{REFS}/{key}') if each.get('branch') == branch), None)
    return {'id': copy['ref'].rsplit('/', 1)[-1], 'branch': branch, 'at': copy['at']} if copy else None

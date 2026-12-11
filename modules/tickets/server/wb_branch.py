"""Branch health for a ticket: how many commits its branch is behind (and ahead of) its target, and the files merging
the target in would conflict in. It only reads git (merge-tree never touches a working tree), and fetches only when
you ask. Merging the target in, when that's clean, is a plain git merge where the branch is checked out (nothing is
pushed); one that would conflict is refused, since someone has to choose how to resolve it."""

import functools

import wb_git
import wb_git_turn
from wb_shared import Conflict, ticket_ids


def routes(app):
    def health_of(values, fetch=False):
        return {'health': health(app.service('tickets').locate(*ticket_ids(values)), fetch)}

    return {
        'GET /api/branch-health': health_of,
        'POST /api/branch-health/fetch': lambda body: health_of(body, fetch=True),
        'POST /api/branch-health/merge': lambda body: {'health': merge_target(app.service('tickets').locate(*ticket_ids(body)))},
    }


def merge_target(workspace):
    """Fetches the target and merges it into the branch where it's checked out, with git's own merge message. Refused
    with uncommitted changes (they'd be mixed into the merge) and when it would conflict; the branch's health after."""
    folder, target = workspace['folder'], workspace['target']
    if not workspace['repo'] or not folder:
        raise Conflict(f"{workspace['branch']} isn't checked out anywhere. Open its worktree first.")
    if wb_git.uncommitted_files(folder, untracked=False):
        raise Conflict(f'Commit your changes first, so the merge of {target} is a commit of its own.')
    now = health(workspace, fetch=True)
    if now.get('fetchError'):
        raise Conflict(f"Couldn't fetch {target}: {now['fetchError']}")
    if not now.get('behind'):
        return now
    if now['conflicts'] is None or now['conflicts']:
        files = ', '.join(now['conflicts'] or []) or 'files git couldn\'t name'
        raise Conflict(f"Merging {now['targetRef']} in would conflict in {files}. Resolve it with Claude instead.")
    with wb_git_turn.turn(workspace['repo'], 'merge'):
        try:
            wb_git.git(folder, 'merge', '--no-edit', '--quiet', now['targetRef'], timeout=120)
        except wb_git.GitError as error:
            wb_git.git(folder, 'merge', '--abort', check=False)
            raise Conflict(f"git couldn't merge {now['targetRef']} in, so nothing changed: {error}")
    return health(workspace, fetch=False)


def health(workspace, fetch):
    """How the branch stands against its target: {target, targetRef, head, behind, ahead, conflicts (paths, or None
    when git couldn't tell)}, or just the target when one of them isn't here; None with no clone. With fetch, brings
    both from origin first."""
    repo, target, branch = workspace['repo'], workspace['target'], workspace['branch']
    if not repo:
        return None
    fetch_error = None
    if fetch:
        fetch_error = wb_git.fetch_quietly(repo, target, *([branch] if workspace.get('remoteBranch') else []))
    head = wb_git.head_ref(workspace)
    target_ref = wb_git.target_ref(repo, target)
    head_id, target_id = head and wb_git.rev(repo, head), wb_git.rev(repo, target_ref)
    if not head_id or not target_id:
        return {'target': target, 'fetchError': fetch_error}
    behind, ahead, conflicts = compare(repo, head_id, target_id)
    return {'target': target, 'targetRef': target_ref, 'head': head, 'behind': behind, 'ahead': ahead,
            'conflicts': conflicts, 'fetchError': fetch_error}


@functools.lru_cache(maxsize=256)
def compare(repo, head_id, target_id):
    """Commits behind and ahead, and the files merging the target in would conflict in. Commit ids never change, so
    each pair is worked out once."""
    behind = wb_git.count_between(repo, head_id, target_id)
    ahead = wb_git.count_between(repo, target_id, head_id)
    if not behind:
        return behind, ahead, []
    out = wb_git.git(repo, 'merge-tree', '--write-tree', '--name-only', '--no-messages', head_id, target_id,
                     check=False, timeout=120)
    lines = [line for line in out.splitlines() if line.strip()]
    return behind, ahead, lines[1:] if lines else None

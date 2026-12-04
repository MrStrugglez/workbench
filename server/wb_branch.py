"""Branch health for a ticket: how many commits its branch is behind (and ahead of) its target, and the files merging
the target in would conflict in. It only reads git (merge-tree never touches a working tree), and fetches only when
you ask."""

import functools

import wb_compare
import wb_git
from wb_shared import ticket_ids


def routes(app):
    def health_of(values, fetch=False):
        return {'health': health(app.tickets.locate(*ticket_ids(values)), fetch)}

    return {
        'GET /api/branch-health': health_of,
        'POST /api/branch-health/fetch': lambda body: health_of(body, fetch=True),
    }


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
    head = wb_compare.head_ref(workspace)
    target_ref = wb_compare.target_ref(repo, target)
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

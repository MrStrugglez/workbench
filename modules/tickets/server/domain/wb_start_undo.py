"""Undo it all: what a start made may be removed, and only while nobody has used it (docs/ticket-revamp/specs/starting.md, "When it goes wrong").

It's all or nothing: one change anywhere and everything stays, so no work is ever left without its branch."""


class NotUndone(ValueError):
    """Nothing was removed, and why."""


def may_undo(claude, mr):
    """Whether it's offered: before Claude started and before there's a merge request."""
    return not claude and not mr


def to_remove(start, facts):
    """What to remove, in this order: 'remote', 'worktree' or 'clone' (it goes back to the branch it was on), 'branch'. Raises NotUndone.

    facts: claude (he started), mr (its number), changes (what was changed in the folder or the branch, in words), settingUp,
    branch, remote (the commit each is at, None when it isn't there), ownCommits (how many the branch had at the start that its base
    doesn't), holds (the folder that has the branch checked out)."""
    made = start['made']
    if not may_undo(facts['claude'], facts['mr']):
        raise NotUndone('Claude has started on it.' if facts['claude'] else f"!{facts['mr']} is open on GitLab.")
    if facts['settingUp']:
        raise NotUndone('Its worktree is still being set up. Try again when that’s done.')
    if facts['changes']:
        raise NotUndone(facts['changes'][0])
    removed = []
    if made.get('remote') and facts['remote']:
        if facts['remote'] != start['tip']:
            raise NotUndone('The branch on GitLab has new commits.')
        if facts['ownCommits']:
            raise NotUndone('The branch on GitLab has commits of its own.')
        removed.append('remote')
    if made.get('branch') and facts['branch'] and facts['branch'] != start['tip']:
        raise NotUndone('The branch has new commits.')
    if facts['holds'] and facts['holds'] == made.get('worktree'):
        removed.append('worktree')
    elif facts['holds'] and facts['holds'] == start['repo'] and made.get('clone'):
        removed.append('clone')
    elif facts['holds'] and made.get('branch'):
        raise NotUndone(f"The branch is checked out in {facts['holds']}.")
    if made.get('branch') and facts['branch']:
        removed.append('branch')
    return removed

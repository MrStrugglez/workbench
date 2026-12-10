"""Whether a merge request really conflicts with its target. GitLab says so too early in two cases (seen on 19.6):

- one without commits of its own says it has conflicts, with the status commits_status;
- after a push, the answer about the branch as it was before goes on for some seconds.

So a conflict counts only once there are commits, and GitLab has had a minute to check them. One seen for the first time has."""

import time

CHECK_SECONDS = 60

_seen = {}  # what was asked about -> (its commits then, when those last changed; 0 for before it was first seen)


def judged(about, conflicts, status, head, commits=None, now=None):
    """(whether it conflicts, its status) from what GitLab said of an open merge request. `about`: who asks, and about which one;
    `head`: anything that changes with a push; `commits`: how many it has, if known."""
    checked = is_checked(about, head, time.time() if now is None else now)
    if not conflicts and status != 'conflict':
        return False, status
    if commits == 0 or status == 'commits_status':
        return False, 'commits_status'
    if not checked:
        return False, 'checking'
    return bool(conflicts), 'conflict'


def is_checked(about, head, now):
    was, moved_at = _seen.get(about, (head, 0))
    if was != head:
        moved_at = now
    _seen[about] = head, moved_at
    return now - moved_at >= CHECK_SECONDS

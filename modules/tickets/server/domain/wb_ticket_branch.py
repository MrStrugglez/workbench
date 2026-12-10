"""Which merge requests are a ticket's, which branch its work is on, whether it's merged, and what the branch is compared
with (docs/ticket-revamp/states.md, parts 1 and 2; specs/review.md, "The base"). GitLab decides; git is only asked for work
that came after the last merge.

A merge request here is wb_gitlab's summary of one."""

import re
from datetime import datetime

CLOSING_LINE = re.compile(r'^\s*(?:[-*]\s+)?(?:clos(?:e[sd]?|ing)|fix(?:e[sd]|ing)?|resolv(?:e[sd]?|ing)|implement(?:s|ed|ing)?|related to)\b(.*)$',
                          re.IGNORECASE | re.MULTILINE)
REFERENCE = re.compile(r'([\w.-]+(?:/[\w.-]+)*)?#(\d+)\b')
NUMBERED = re.compile(r'^(\d+)-')


def own_merge_requests(ticket):
    """The ticket's own ones: GitLab's "related" list also has those that only mention it."""
    return [mr for mr in ticket['mergeRequests'] if is_own(ticket, mr)]


def is_own(ticket, mr):
    numbered, same_project = NUMBERED.match(mr['sourceBranch'] or ''), mr['projectId'] == ticket['projectId']
    if numbered and int(numbered.group(1)) != ticket['iid']:
        return False
    return bool(numbered and same_project) or names_ticket(mr['description'], ticket, same_project)


def names_ticket(description, ticket, same_project):
    for line in CLOSING_LINE.findall(description or ''):
        for project, iid in REFERENCE.findall(line):
            if int(iid) == ticket['iid'] and (is_project(project, ticket['project']) if project else same_project):
                return True
    return False


def is_project(written, path):
    """A project as a reference writes it: its whole path, or just its name."""
    return path == written or path.endswith(f'/{written}')


def open_one(own, project_id, me=None):
    """The open merge request everything uses: yours before someone else's, then the ticket's project, then the newest."""
    opened = [mr for mr in own if mr['state'] == 'opened']
    return max(opened, key=lambda mr: (bool(me) and me in mr['people'], mr['projectId'] == project_id, mr['iid']), default=None)


def last_merged(own):
    merged = [mr for mr in own if mr['state'] == 'merged']
    return max(merged, key=lambda mr: (seconds(mr['mergedAt']), mr['iid']), default=None)


def seconds(when):
    """GitLab's time (2026-12-09T14:02:11.000Z) in seconds, 0 when there's none."""
    if not when:
        return 0
    return datetime.strptime(re.sub(r'\.\d+', '', when).replace('Z', '+0000'), '%Y-%m-%dT%H:%M:%S%z').timestamp()


def new_work(own, branches):
    """The branch with work since the last merge, or None. Each of `branches`: {name, checkedOut, ownCommitAt (seconds: its
    newest commit that's neither a merge nor in the target; 0 for none)}. The old branch, left behind by a squash, has
    commits the target doesn't know, but none after the merge."""
    merged = last_merged(own)
    sources = {mr['sourceBranch'] for mr in own if mr['state'] == 'merged'}
    for branch in sorted(branches, key=lambda b: not b['checkedOut']):
        if branch['ownCommitAt'] > seconds(merged['mergedAt']) or (branch['checkedOut'] and branch['name'] not in sources):
            return branch['name']
    return None


def base_of(candidates, exists):
    """(branch, why) the work is compared with: the first of `candidates` [(branch or None, why)] that's still there. The
    merge request's target is GitLab's word, so it counts even when this Mac doesn't have it; so does the last resort."""
    named = [(branch, why) for branch, why in candidates if branch]
    for branch, why in named:
        if why == 'mr' or exists(branch):
            return branch, why
    return named[-1] if named else (None, None)

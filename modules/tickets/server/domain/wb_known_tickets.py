"""What has to be asked of GitLab again, and how a new answer joins what was known (docs/ticket-revamp/specs/my-tickets.md,
"Keeping it fresh"). Merge requests are kept by (project id, iid)."""

from wb_ticket_branch import is_own

AGAIN_SECONDS = 600
ORDER = {'opened': 0, 'merged': 1, 'closed': 2}


def needs_related(issue, known, has_own, now):
    """Whether to ask which merge requests a ticket has: one not seen before or changed since. A ticket without any of its own
    is asked again after ten minutes, since a colleague's new one doesn't always touch the ticket. `known`: {updatedAt, askedAt}."""
    if not known or known['updatedAt'] != issue['updated_at']:
        return True
    return not has_own and now - known['askedAt'] >= AGAIN_SECONDS


def joined(old, new):
    """A merge request as related-MRs gives it (without details), over what was known of it."""
    if not old or not old['details'] or new['details'] or new['state'] != old['state']:
        return new
    return {**old, **{name: new[name] for name in ('title', 'description', 'draft', 'sourceBranch', 'targetBranch', 'people')}}


def key_of(mr):
    return mr['projectId'], mr['iid']


def to_ask(tickets, mrs, answered):
    """The tickets' own merge requests that were open, and that `answered` (keys) didn't cover: someone else's, or just merged."""
    return [mr for key, mr in mrs.items() if mr['state'] == 'opened' and key not in answered and any(is_own(ticket, mr) for ticket in tickets)]


def merge_requests_of(ticket, related, mrs):
    """The ticket's merge requests: GitLab's related ones, and those found otherwise that are its own; the open ones first."""
    found = [mr for key, mr in mrs.items() if key in related or is_own(ticket, mr)]
    return sorted(found, key=lambda mr: (ORDER.get(mr['state'], 3), -mr['iid']))

"""Where a ticket is, from assigned to you to merged (docs/ticket-revamp/states.md, part 2): GitLab decides, and a branch
counts. Who a merge request's reviewers are and when one is done is here too, since the next step asks the same.

A person here is {username, name, bot}; a reviewer also has state (GitLab's word, lower case), approved, and since (when that
state began). A thread is {resolvable, resolved, notes: [{who: a person, at}]}, without system notes."""

from wb_ticket_branch import last_merged, new_work, open_one

STATES = ('assigned', 'progress', 'review', 'merged')


def state_of(ticket, me):
    """One of STATES, from the ticket's own merge requests (`own`) and its branches as new_work wants them (none without a
    clone)."""
    own, branches = ticket['own'], ticket['branches']
    main = open_one(own, ticket['projectId'], me)
    if not main and last_merged(own) and not new_work(own, branches):
        return 'merged'
    if main and reviewers_of(main, me):
        return 'review'
    return 'progress' if main or branches else 'assigned'


def reviewers_of(mr, me):
    """Everyone assigned as reviewer or who approved, but you and bots."""
    found = {person['username']: person for person in mr['reviewers']}
    for person in mr['approvedBy']:
        found[person['username']] = {'state': 'approved', 'since': None, **found.get(person['username'], {}), **person, 'approved': True}
    return [person for person in found.values() if person['username'] != me and not person['bot']]


def is_done(reviewer, mr):
    """They approved, or reviewed without asking for changes and left no thread of theirs open. Where GitLab still misses an
    approval, only approving counts."""
    if reviewer['approved']:
        return True
    if 'not_approved' in mr['stops']['blocking'] or reviewer['state'] != 'reviewed':
        return False
    return not any(is_open(thread) and starter(thread) == reviewer['username'] for thread in mr['threads'])


def is_open(thread):
    return thread['resolvable'] and not thread['resolved']


def starter(thread):
    return thread['notes'][0]['who']['username'] if thread['notes'] else None

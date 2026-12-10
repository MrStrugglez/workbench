"""What this Mac knows of your tickets, for wb_my_tickets: each one's branches, and the facts of the ticket.facts slot. It's asked
for every few seconds, so a ticket's branches are read again only when a branch or worktree of its clone changed.

The slot: fill(tickets) → {ticket key: {fact: value, or None for not known}}, for the tickets in progress and in review, each
{key, projectId, iid, title, state, workspace (Tickets.locate)}. A fill names the facts it gives in its attribute `facts`: they
aren't known where it leaves a ticket out or fails. A fact nobody gives is 0: its part is off."""

import threading
from concurrent.futures import ThreadPoolExecutor

import wb_git
from wb_ticket_branch import last_merged, own_merge_requests
from wb_tickets_on_gitlab import key_of

FACTS = ('uncommitted', 'unpushed', 'conflicts', 'behind', 'filesToReview', 'answered', 'running')
AT_WORK = ('progress', 'review')


class Here:
    def __init__(self, app, tickets):
        self.app, self.tickets = app, tickets
        self.lock = threading.Lock()
        self.branches = {}  # ticket -> its branches, as new_work wants them
        self.read_at = {}   # ticket -> what they were read from: GitLab's list and the clone's refs then
        self.facts = {}     # ticket -> {fact: value}

    def has_clone(self, ticket):
        return ticket['project'] in self.tickets.repos().by_project()

    def read_branches(self, listed, at):
        """Each ticket's branches, for its state. `at`: GitLab's list this is about."""
        clones = self.tickets.repos().by_project()
        refs = {repo: refs_of(repo) for repo in {clones[ticket['project']] for ticket in listed if ticket['project'] in clones}}

        def read(ticket):
            repo, key = clones.get(ticket['project']), key_of(ticket)
            if self.read_at.get(key) == (at, refs.get(repo)):
                return
            self.branches[key] = self.branches_of(ticket, repo) if repo else []
            self.read_at[key] = at, refs.get(repo)

        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(read, listed))

    def branches_of(self, ticket, repo):
        merged = last_merged(own_merge_requests(ticket))
        if not merged:
            return [{'name': name, 'checkedOut': False, 'ownCommitAt': 0} for name in self.tickets.branches_numbered(repo, ticket['iid'])]
        return self.tickets.numbered_branches(repo, ticket['iid'], merged['targetBranch'])

    def read_facts(self, at_work):
        """Asks the slot about the tickets at work: [(ticket, state)]."""
        with ThreadPoolExecutor(max_workers=4) as pool:
            places = list(pool.map(lambda found: self.tickets.locate_ticket(found[0]), at_work))
        asked = [{'key': key_of(ticket), 'projectId': ticket['projectId'], 'iid': ticket['iid'], 'title': ticket['title'], 'state': state, 'workspace': place}
                 for (ticket, state), place in zip(at_work, places)]
        facts = {each['key']: {} for each in asked}
        for fill, answer, failed in self.app.slots.each('ticket.facts', asked):
            for key, found in facts.items():
                given = {} if failed else (answer or {}).get(key) or {}
                found.update({name: given.get(name) for name in fill.facts})
        self.facts = facts

    def given(self):
        """The names of the facts some fill gives."""
        return {name for fill in self.app.slots.fills('ticket.facts') for name in fill.facts}

    def facts_of(self, key):
        given, found = self.given(), self.facts.get(key, {})
        return {**{name: found.get(name) if name in given else 0 for name in FACTS}, 'changed': found.get('changed') if 'changed' in given else True}


def refs_of(repo):
    """Changes when a branch or worktree of the clone does."""
    return hash((wb_git.git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/remotes/origin', check=False),
                 wb_git.git(repo, 'worktree', 'list', '--porcelain', check=False)))

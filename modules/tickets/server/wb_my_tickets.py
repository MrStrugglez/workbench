"""My tickets: each ticket's state and next step, worked out here once for every place that shows them
(docs/ticket-revamp/specs/my-tickets.md). The rules are in domain/, what they're worked out from in wb_tickets_on_gitlab and
wb_tickets_here. Here: the list as the page gets it, and the buttons of My tickets that write to GitLab."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import wb_board_columns
import wb_gitlab_facts
import wb_handing
import wb_testing
from wb_gitlab import GitLabError
from wb_next_step import NOT_KNOWN, next_step
from wb_shared import Conflict, ticket_ids
from wb_ticket_branch import last_merged, open_one, own_merge_requests
from wb_ticket_list import group_of, rank
from wb_ticket_state import state_of
from wb_tickets import the_tickets
from wb_tickets_here import AT_WORK, Here
from wb_tickets_on_gitlab import OnGitLab, key_of

FREE_SECONDS = 120


class MyTickets:
    def __init__(self, app, tickets, gitlab=wb_gitlab_facts):
        self.app, self.gitlab = app, gitlab
        self.there = OnGitLab(gitlab, lambda gone: tickets.left.update({key_of(ticket): ticket for ticket in gone}))
        self.here = Here(app, tickets)
        self.looking = threading.Lock()
        self.free_tickets = None  # (until when, for which projects, them)

    # The list

    def answer(self, refresh=False, look=False):
        """The list from what's known, which asks nothing but the chats. refresh asks GitLab first, look this Mac."""
        if refresh:
            self.there.refresh()
        if refresh or look:
            self.look(facts=look)
        tickets = sorted(self.tickets(), key=rank)
        return {'at': self.there.at, 'problem': self.there.problem, 'tickets': [row(ticket) for ticket in tickets]}

    def look(self, facts):
        with self.looking:
            self.here.read_branches(self.there.tickets, self.there.at)
            if facts:
                self.here.read_facts([(ticket, ticket['state']) for ticket in self.tickets() if ticket['state'] in AT_WORK])

    def tickets(self):
        """Every ticket with all its facts, its state, next step and group."""
        me = self.gitlab.me() if self.there.tickets else None
        return [self.worked_out(ticket, me) for ticket in self.there.tickets]

    def worked_out(self, ticket, me):
        key, clone = key_of(ticket), self.here.has_clone(ticket)
        chats = self.app.chats.for_ticket(key)
        found = {**ticket, 'key': key, 'own': own_merge_requests(ticket), 'branches': self.here.branches.get(key, []), 'clone': clone,
                 'labels': [label['name'] for label in ticket['labels']], 'columns': self.there.columns(ticket['projectId']),
                 'asks': any(chat.waiting_requests() for chat in chats), 'works': any(chat.state in ('working', 'starting') for chat in chats),
                 **self.here.facts_of(key)}
        found['main'] = open_one(found['own'], ticket['projectId'], me)
        if not clone:
            found['changed'] = not found['main'] or found['main']['commits'] != 0
        found['state'] = state_of(found, me)
        known = self.there.knows_mrs(key) or found['own'] or found['asks'] or found['works']
        found['next'] = next_step(found, me) if known else NOT_KNOWN
        found['group'] = group_of(found)
        return found

    # Tickets nobody has, for the filter's "On the Board, not yours"

    def free(self):
        projects = {ticket['projectId']: ticket['project'] for ticket in self.there.tickets}
        if not self.free_tickets or self.free_tickets[0] < time.time() or self.free_tickets[1] != projects:
            with ThreadPoolExecutor(max_workers=8) as pool:
                found = [ticket for tickets in pool.map(lambda item: self.gitlab.unassigned(*item), projects.items()) for ticket in tickets]
            self.free_tickets = time.time() + FREE_SECONDS, projects, found
        return self.free_tickets[2]

    # Writing to GitLab: only from a button

    def hand(self, body):
        """Moves merged tickets' cards to testing: {tickets: [{key, moved, why}]}. Nothing moves when the board isn't as shown."""
        wanted = body.get('tickets') or []
        found = {ticket['key']: ticket for ticket in self.tickets()}
        missing = [key for key in wanted if key not in found]
        if missing or not wanted:
            raise Conflict('That ticket is no longer open and assigned to you.' if wanted else 'Pick a ticket first.')

        def read_board(project_id):
            self.there.read_boards([project_id], fresh=True)
            return self.there.columns(project_id)

        try:
            return {'tickets': wb_handing.hand_over([found[key] for key in wanted], read_board, self.gitlab.move)}
        except wb_handing.BoardChanged as reason:
            raise Conflict(str(reason))

    def take(self, body):
        try:
            self.gitlab.take(*ticket_ids(body))
        except GitLabError as error:
            if error.kind == 'other':
                raise Conflict(str(error).rstrip('.'))
            raise
        self.free_tickets = None
        return {'ok': True}

    def reopen(self, body):
        self.gitlab.reopen(*ticket_ids(body), body.get('column'))
        return {'ok': True}


def row(ticket):
    """A ticket as the page gets it. `columns`: what its board calls each step, None where it has none.
    `blockers`: how many things stop its open merge request, None while that's not known."""
    merged, columns = last_merged(ticket['own']), ticket['columns']
    mr = ticket['main'] or merged
    return {
        **{name: ticket[name] for name in ('key', 'projectId', 'iid', 'project', 'title', 'webUrl', 'running', 'group', 'state', 'next')},
        'mr': mr and mr['iid'], 'blockers': ((ticket['main'] or {}).get('stops') or {}).get('count'), 'mergedAt': merged['mergedAt'] if merged and ticket['state'] == 'merged' else None,
        'column': wb_board_columns.card_column(columns or [], ticket['labels']),
        'columns': columns and {'progress': wb_board_columns.in_progress(columns), 'review': wb_board_columns.review(columns), 'testing': wb_board_columns.testing(columns)},
        'hasSteps': bool(wb_testing.current(ticket['description'])),
    }


_made = []


def the_my_tickets(app):
    if not _made:
        _made.append(MyTickets(app, the_tickets(app)))
    return _made[0]


def routes(app):
    mine = the_my_tickets(app)
    return {
        'GET /api/my-tickets': lambda query: mine.answer(query.get('refresh') == '1', query.get('look') == '1'),
        'GET /api/my-tickets/free': lambda query: mine.free(),
        'POST /api/tickets/hand': mine.hand,
        'POST /api/tickets/take': mine.take,
        'POST /api/tickets/reopen': mine.reopen,
    }

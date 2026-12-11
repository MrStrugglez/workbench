"""What GitLab last said of your tickets, for wb_my_tickets: the list, their merge requests and the boards' columns. It asks for
each only as often as it changes (docs/ticket-revamp/specs/my-tickets.md, "Keeping it fresh"), and keeps the last answer where
asking fails."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import wb_gitlab
import wb_gitlab_facts
import wb_known_tickets as known
from wb_gitlab import GitLabError
from wb_ticket_branch import own_merge_requests

BOARD_SECONDS = 600


def key_of(ticket):
    return f"{ticket['projectId']}-{ticket['iid']}"


def or_none(ask, *args):
    try:
        return ask(*args)
    except GitLabError:
        return None


class OnGitLab:
    """tickets (as wb_gitlab keeps them), at (when, in ms; None before the first answer), problem (why the last ask failed)."""

    def __init__(self, gitlab=wb_gitlab_facts, left=lambda tickets: None):
        self.gitlab, self.left = gitlab, left
        self.lock = threading.Lock()
        self.kept = threading.Lock()  # held only to change what's kept, never while GitLab is asked
        self.forget()

    def forget(self):
        self.host, self.started = wb_gitlab.host(), 0
        self.at, self.problem, self.tickets = None, None, []
        self.related = {}  # ticket -> {updatedAt, askedAt, mrs: the keys of its merge requests}
        self.mrs = {}      # (project id, iid) -> merge request
        self.boards = {}   # project id -> {at, columns}
        self.puts = {}     # (project id, iid) -> (when, merge request): read by itself while a refresh was out

    def refresh(self):
        """Asks GitLab. Whoever asks while an ask is out waits for one that started after theirs."""
        asked = time.time()
        with self.lock:
            if self.started >= asked:
                return
            if self.host != wb_gitlab.host():
                self.forget()
            self.started = time.time()
            try:
                self.read()
            except GitLabError as error:
                self.problem = {'kind': error.kind, 'message': str(error), 'command': error.command}

    def read(self):
        began = time.time()
        self.gitlab.me()
        issues = self.gitlab.assigned_issues()
        tickets = [self.gitlab.ticket_of(issue, []) for issue in issues]
        mrs = dict(self.mrs)
        self.read_related(issues, tickets, mrs)
        self.read_mrs(tickets, mrs)
        self.read_boards({ticket['projectId'] for ticket in tickets})
        with self.kept:
            # One read by itself meanwhile is newer than what GitLab answered this refresh.
            mrs.update({key: mr for key, (at, mr) in self.puts.items() if at >= began})
            self.puts = {}
            for ticket in tickets:
                ticket['mergeRequests'] = self.mrs_of(ticket, mrs)
            used = {known.key_of(mr) for ticket in tickets for mr in ticket['mergeRequests']}
            self.mrs = {key: mr for key, mr in mrs.items() if key in used}
            still = {key_of(ticket) for ticket in tickets}
            gone = [ticket for ticket in self.tickets if key_of(ticket) not in still]
            self.tickets, self.at, self.problem = tickets, int(time.time() * 1000), None
        self.left(gone)
        wb_gitlab.put_tickets(tickets)

    def mrs_of(self, ticket, mrs):
        return known.merge_requests_of(ticket, self.related.get(key_of(ticket), {}).get('mrs', ()), mrs)

    def read_related(self, issues, tickets, mrs):
        """Which merge requests each ticket has, asked only where that may have changed."""
        now = time.time()

        def is_due(issue, ticket):
            has_own = bool(own_merge_requests({**ticket, 'mergeRequests': mrs.values()}))
            return known.needs_related(issue, self.related.get(key_of(ticket)), has_own, now)

        due = [(issue, key_of(ticket)) for issue, ticket in zip(issues, tickets) if is_due(issue, ticket)]
        with ThreadPoolExecutor(max_workers=8) as pool:
            answers = list(pool.map(lambda asked: or_none(self.gitlab.related, asked[0]), due))
        for (issue, key), found in zip(due, answers):
            if found is not None:
                self.related[key] = {'updatedAt': issue['updated_at'], 'askedAt': now, 'mrs': {known.key_of(mr) for mr in found}}
                mrs.update({known.key_of(mr): known.joined(mrs.get(known.key_of(mr)), mr) for mr in found})

    def read_mrs(self, tickets, mrs):
        """Your own open merge requests with all their details, then the tickets' others that were open when last seen."""
        yours = or_none(self.gitlab.your_open_mrs) or []
        mrs.update({known.key_of(mr): mr for mr in yours})
        others = known.to_ask(tickets, mrs, {known.key_of(mr) for mr in yours})
        mrs.update({known.key_of(mr): mr for mr in (or_none(self.gitlab.mrs_again, others) if others else None) or []})

    def put_mr(self, mr):
        """One merge request as it was just read, for everyone who shows it, also after a refresh that was out meanwhile."""
        with self.kept:
            self.puts[known.key_of(mr)] = time.time(), mr
            self.mrs = {**self.mrs, known.key_of(mr): mr}
            self.tickets = [{**ticket, 'mergeRequests': self.mrs_of(ticket, self.mrs)} for ticket in self.tickets]

    def read_boards(self, projects, fresh=False):
        """Each project's columns, in self.boards. Raises only when they have to be fresh."""
        now = time.time()
        for project_id in projects:
            if not fresh and now - self.boards.get(project_id, {'at': 0})['at'] < BOARD_SECONDS:
                continue
            columns = self.gitlab.columns(project_id) if fresh else or_none(self.gitlab.columns, project_id)
            if columns is not None:
                self.boards[project_id] = {'at': now, 'columns': columns}

    def columns(self, project_id):
        """The board's columns, [] without a board; None when it couldn't be read."""
        return self.boards.get(project_id, {}).get('columns')

    def knows_mrs(self, key):
        return key in self.related

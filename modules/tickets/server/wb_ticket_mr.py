"""A ticket's merge request, for the part that shows it (app.service('tickets').mr_desk): read as My tickets reads it and shared with it, so
there's one answer to what blocks it and who it waits for; its card on the board; its changes; and making it."""

import threading

import wb_board_columns as board
import wb_git
import wb_gitlab
import wb_testing
from wb_commits import mr_format
from wb_gitlab import GitLabError
from wb_mr_making import make
from wb_my_tickets import the_my_tickets
from wb_reviewers import reviews
from wb_shared import Conflict
from wb_starts import the_starts
from wb_start_gitlab import own_words, title_of
from wb_ticket_branch import own_merge_requests
from wb_tickets import the_tickets

STEPS = {'review': board.review, 'progress': board.in_progress, 'testing': board.testing}


class MrDesk:
    def __init__(self, app, tickets, mine, starts):
        self.app, self.tickets, self.mine, self.starts = app, tickets, mine, starts
        self.making, self.lock = set(), threading.Lock()

    # Reading

    def look(self, ticket, mr):
        """The merge request as GitLab has it now, with `reviews`; every place that shows it knows it from then on."""
        found = next((each for each in self.mine.gitlab.mrs_again([mr]) if each['iid'] == mr['iid']), None)
        if not found:
            raise GitLabError(f"GitLab didn't find !{mr['iid']}.")
        self.put(ticket, found)
        return {**found, 'reviews': reviews(found, wb_gitlab.username())}

    def put(self, ticket, mr):
        self.mine.there.put_mr(mr)
        known = (wb_gitlab.cached_ticket(ticket['projectId'], ticket['iid']) or ticket)['mergeRequests']
        same = lambda each: (each['projectId'], each['iid']) == (mr['projectId'], mr['iid'])
        wb_gitlab.note_ticket(ticket['projectId'], ticket['iid'], mergeRequests=[mr if same(each) else each for each in known])

    @staticmethod
    def closed(ticket):
        """The ticket's own one that was closed last without merging, or None."""
        found = [mr for mr in own_merge_requests(ticket) if mr['state'] == 'closed']
        return max(found, key=lambda mr: mr['iid'], default=None)

    title_of = staticmethod(title_of)
    own_words = staticmethod(own_words)

    def changes(self, workspace):
        """What a draft is written from: {commits (subjects), files, patch, format}; None without the branch here."""
        repo, head = workspace['repo'], wb_git.head_ref(workspace) if workspace['repo'] else None
        base = head and wb_git.merge_base(repo, wb_git.target_ref(repo, workspace['target']), head)
        if not base:
            return None
        return {'commits': [commit['subject'] for commit in wb_git.commits_between(repo, base, head)], 'files': wb_git.git(repo, 'diff', '--stat', base, head, check=False),
                'patch': wb_testing.trimmed_patch(wb_git.git(repo, 'diff', '--no-color', base, head, check=False)), 'format': mr_format(workspace['folder'] or repo)}

    # The card

    def board(self, ticket):
        """{columns {review, progress, testing} (None where the board has none), card}, as last read; None when it couldn't be."""
        columns = self.mine.there.columns(ticket['projectId'])
        if columns is None:
            self.mine.there.read_boards([ticket['projectId']])
            columns = self.mine.there.columns(ticket['projectId'])
        if columns is None:
            return None
        return {'columns': {step: find(columns) for step, find in STEPS.items()}, 'card': board.card_column(columns, [label['name'] for label in ticket['labels']]),
                'past': board.past_testing(columns, [label['name'] for label in ticket['labels']])}

    def move_card(self, ticket, step, shown):
        """Moves the card to the column of that step, when it's still the one the page named: {column, why (None when it moved)}."""
        try:
            self.mine.there.read_boards([ticket['projectId']], fresh=True)
            columns = self.mine.there.columns(ticket['projectId']) or []
            column = STEPS[step](columns)
            if not column or column != shown:
                return {'column': shown, 'why': 'The board changed.'}
            return {'column': column, 'why': self.mine.gitlab.move(ticket, column, columns)}
        except GitLabError as error:
            return {'column': shown, 'why': str(error)}

    # Making it

    def make(self, ticket, words):
        """Pushes the branch, makes the merge request and moves the card; see wb_mr_making.make."""
        key = f"{ticket['projectId']}-{ticket['iid']}"
        with self.lock:
            if key in self.making or key in self.starts.running:
                raise Conflict('Its merge request is being made already.')
            self.making.add(key)
        try:
            workspace = self.tickets.require_repo(ticket['projectId'], ticket['iid'])
            if workspace['mr']:
                raise Conflict(f"!{workspace['mr']['iid']} is open for this ticket already.")
            if not workspace['localBranch'] and not workspace['remoteBranch']:
                raise Conflict('The ticket has no branch.')
            return make(self.app, self.tickets, ticket, workspace, words)
        finally:
            with self.lock:
                self.making.discard(key)


def routes(app):
    """It has none: this is where the service gets its desk."""
    tickets = the_tickets(app)
    tickets.mr_desk = MrDesk(app, tickets, the_my_tickets(app), the_starts(app))
    return {}

"""The review's facts about each ticket, for its next step (the ticket.facts slot): files still to review, and your private
comments Claude had the last word on. The diff is read again only when its fingerprint changed."""

from concurrent.futures import ThreadPoolExecutor

import wb_compare
import wb_git
import wb_private_comments
import wb_review_git
from wb_review_tabs import the_review

NOTHING_TO_COMPARE = 'none:'


class ReviewFacts:
    facts = ('filesToReview', 'answered')

    def __init__(self, store):
        self.store = store
        self.counted = {}  # ticket -> (the diff's fingerprint, its files to review)

    def __call__(self, tickets):
        with ThreadPoolExecutor(max_workers=4) as pool:
            return dict(zip([ticket['key'] for ticket in tickets], pool.map(self.of_ticket, tickets)))

    def of_ticket(self, ticket):
        review = self.store.load(ticket['key'])
        return {'filesToReview': self.files_to_review(ticket, review), 'answered': answered(review)}

    def files_to_review(self, ticket, review):
        workspace = ticket['workspace']
        if not workspace['repo'] or not wb_git.head_ref(workspace):
            return 0
        try:
            # Asking for the fingerprint alone never fetches: with nothing to compare with here, there's no telling.
            fingerprint = wb_compare.compare(wb_review_git, workspace, review, fingerprint_only=True)['fingerprint']
            if fingerprint.startswith(NOTHING_TO_COMPARE):
                return None
            if self.counted.get(ticket['key'], (None,))[0] != fingerprint:
                self.counted[ticket['key']] = fingerprint, wb_compare.compare(wb_review_git, workspace, review)['counts']['since']
        except wb_git.GitError:
            return None
        return self.counted[ticket['key']][1]


def answered(review):
    """Comments Claude had the last word on that you haven't resolved."""
    return sum(map(wb_private_comments.waits_for_you, review['threads']))


def fills(app):
    return {'ticket.facts': ReviewFacts(the_review(app).store)}

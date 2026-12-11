"""Making a ticket's merge request later than its start (docs/ticket-revamp/specs/merge-request.md): starting's own steps on GitLab, with your
title and description. What's done is read from git and GitLab, so trying again neither pushes nor makes it twice."""

import time

import wb_git
import wb_start_git
import wb_start_gitlab
from wb_commits import pushed
from wb_gitlab import GitLabError
from wb_start_hands import Hands
from wb_start_steps import ON_GITLAB, UNKNOWN, run_steps


class LaterHands(Hands):
    """`words`: {title, description}. made: the merge request, once this made it."""

    def __init__(self, *args, words):
        super().__init__(*args)
        self.words, self.made = words, None

    def push_is_done(self):
        there, here = wb_start_git.on_gitlab(self.repo, self.branch), wb_start_git.here(self.repo, self.branch)
        return bool(there) if not here else there == here

    def do_push(self):
        wb_git.push(self.repo, self.branch)
        pushed(self.app, self.ticket['project'], self.branch)

    def do_mr(self):
        try:
            self.made = wb_start_gitlab.make_mr(self.ticket, self.branch, self.start['base'], **self.words)
            self.found_mr(self.made)
        except GitLabError:
            if not self.mr_is_done():
                raise


def make(app, tickets, ticket, workspace, words):
    """{iid (None when it wasn't made), made (by this press), failed {step: {said, kind}}, column (where the card went, or should have)}"""
    start = {'steps': list(ON_GITLAB), 'worked': [], 'failed': {}, 'left': False, 'repo': workspace['repo'], 'branch': workspace['branch'], 'base': workspace['target'], 'made': {},
             'use': True, 'column': UNKNOWN, 'cardWas': UNKNOWN, 'mr': None, 'chatId': None, 'at': int(time.time() * 1000)}
    hands = LaterHands(app, tickets, ticket, start, lambda: None, {}, words=words)
    run_steps(start, hands, hands.keep)
    return {'iid': start['mr'], 'made': bool(hands.made), 'failed': start['failed'], 'column': None if start['column'] == UNKNOWN else start['column']}

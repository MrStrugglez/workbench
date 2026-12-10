"""My tickets as a list: what's on it, its order and its groups (docs/ticket-revamp/states.md, parts 2 and 4;
specs/my-tickets.md, "The dropdown")."""

import wb_board_columns as board

WHO = ('you', 'claude', 'others')
# Your lines, the most pressing first. Claude's and others' all rank the same.
LINES = ('ask', 'conflicts', 'behind', 'pipeline', 'changes', 'answer', 'files', 'answered', 'commit', 'push', 'again', 'merge',
         'ready', 'reviewer', 'make', 'nothing', 'blocked', 'hand', 'close', 'start')


def is_listed(ticket):
    """Every open ticket of yours, but a merged one whose card has gone past testing."""
    return ticket['state'] != 'merged' or ticket['columns'] is None or not board.past_testing(ticket['columns'], ticket['labels'])


def rank(ticket):
    step = ticket['next']
    who = WHO.index(step['who'] or 'others')
    return who, LINES.index(step['lines'][0]['kind']) if who == 0 else 0, -ticket['iid'], ticket['project']


def group_of(ticket):
    """yours, claude, waiting, assigned or merged; None for one that's off the list."""
    step, state = ticket['next'], ticket['state']
    if not is_listed(ticket):
        return None
    if step['stuck']:
        return 'yours'
    if step['who'] == 'claude':
        return 'claude'
    if state in ('merged', 'assigned'):
        return state
    return 'yours' if step['who'] == 'you' else 'waiting'

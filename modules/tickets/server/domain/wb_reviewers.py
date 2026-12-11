"""What each reviewer of a merge request said, and whether they're done: by the rules of the state and the next step, so the merge request's
screen says the same."""

from wb_next_step import everyone, first_names, pushed_since
from wb_ticket_state import is_done, is_open, reviewers_of, starter


def reviews(mr, me):
    """[{username, name, short (as it's said), state, approved, done, changes (asked for them), again (you pushed since), open (a thread they
    started is)}], without you and bots."""
    opened = {starter(thread) for thread in mr['threads'] if is_open(thread)}
    return [{'username': person['username'], 'name': person['name'], 'short': first_names([person], everyone(mr, me)), 'state': person['state'],
             'approved': person['approved'], 'done': is_done(person, mr), 'changes': person['state'] == 'requested_changes' and not person['approved'],
             'again': pushed_since(person, mr), 'open': person['username'] in opened} for person in reviewers_of(mr, me)]

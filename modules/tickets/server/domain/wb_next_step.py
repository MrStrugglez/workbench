"""The one line that says what happens next on a ticket, and who does it (docs/ticket-revamp/states.md, part 3).

next_step(ticket, me) → {who: 'you' | 'claude' | 'others' | None, stuck, lines: [{text, kind, opens}]}: the line shown first,
then the rest of yours ("+5"). No lines: something it depends on isn't known, and nothing is claimed.

Each fact of `ticket` is a value, or None for not known:
  state, own (its merge requests), projectId     wb_ticket_state
  asks, works                                    Claude, in the ticket's chats
  clone                                          whether the project is on this Mac
  conflicts, behind, unpushed, uncommitted, changed, filesToReview, answered      from the ticket.facts slot
  columns, labels                                its board's columns (None: couldn't be read) and its own labels
A merge request whose `details` is false came without its threads, pipeline and the rest. `stops`: what blocks its merge (wb_merge_checks),
with no count while GitLab is still checking."""

import wb_board_columns as board
from wb_ticket_branch import open_one
from wb_ticket_state import is_done, is_open, reviewers_of

RUNNING = {'running', 'pending', 'created', 'preparing', 'waiting_for_resource', 'waiting_for_callback', 'scheduled'}
FAILED = {'failed': 'Pipeline failed', 'canceled': 'Pipeline cancelled', 'canceling': 'Pipeline cancelled'}
STUCK = {'ask', 'conflicts', 'behind', 'pipeline', 'changes', 'answer'}
NOT_KNOWN = {'who': None, 'stuck': False, 'lines': []}


def next_step(ticket, me):
    state = ticket['state']
    mr = open_one(ticket['own'], ticket['projectId'], me)
    if ticket['asks']:
        rest = [] if state in ('merged', 'assigned') else known(your_lines(ticket, mr, me))
        return step('you', line('Claude asks you something', 'ask', 'chat'), *rest)
    if ticket['works']:
        return step('claude', line('Claude is working', 'work', 'chat'))
    if state == 'assigned':
        return step('you', line('Start it', 'start', 'start'))
    if state == 'merged':
        return when_merged(ticket)
    lines = your_lines(ticket, mr, me)
    if lines and lines[0] is None:
        return NOT_KNOWN
    if lines:
        return step('you', *known(lines))
    if mr and not is_yours(mr, me):
        return step('others', line(f"Waiting for {first_names([mr['author']], everyone(mr, me))}", 'waiting', 'mr'))
    return nothing_left(ticket, mr, me)


def step(who, *lines):
    return {'who': who, 'stuck': who == 'you' and lines[0]['kind'] in STUCK, 'lines': list(lines)}


def line(text, kind, opens):
    return {'text': text, 'kind': kind, 'opens': opens}


def known(lines):
    return [each for each in lines if each]


def is_yours(mr, me):
    return me in mr['people']


# Lines 3 to 12: what's yours to do, in order. None stands where a line can't be told.

def your_lines(ticket, mr, me):
    yours = mr is None or is_yours(mr, me)
    found = []
    if mr and not mr['details']:
        found.append(None)
    elif mr and yours:
        found += [merge_line(ticket, mr, 'conflicts', mr['conflicts'] and mr.get('commits') != 0, 'Conflicts with'),
                  merge_line(ticket, mr, 'behind', mr['needsRebase'], 'Behind') if mr['needsRebase'] else False,
                  pipeline_line(ticket, mr), changes_line(ticket, mr, me)]
    if mr and mr['details']:
        found += answer_lines(mr, me, yours)
    if yours:
        found.append(counted(ticket['filesToReview'], lambda n: line(f"{plural(n, 'file')} to review", 'files', 'since')))
    found += [counted(ticket['answered'], lambda n: line(f"Claude answered {plural(n, 'comment')}", 'answered', 'comments')),
              counted(ticket['uncommitted'], lambda n: line(f"Commit {plural(n, 'file')}", 'commit', 'git')),
              counted(ticket['unpushed'], lambda n: line(f"Push {plural(n, 'commit')}", 'push', 'git'))]
    if mr and yours and mr['details']:
        found.append(again_line(mr, me))
    return [each for each in found if each is not False]


def counted(count, draw):
    return None if count is None else draw(count) if count else False


def plural(count, word):
    return f"{count} {word}{'' if count == 1 else 's'}"


def unless_pushing(ticket, shown):
    """A push may fix it, so while commits wait for one, pushing is what's next."""
    return None if ticket['unpushed'] is None else False if ticket['unpushed'] else shown


def merge_line(ticket, mr, kind, on_gitlab, words):
    """The branch as it is here counts; GitLab's word does too, once it has seen the branch as it is here."""
    shown = line(f"{words} {mr['targetBranch']}", kind, 'git')
    here = ticket[kind] if ticket['clone'] else False
    if here:
        return shown
    there = unless_pushing(ticket, shown) if on_gitlab else False
    return there or (None if here is None else there)


def pipeline_line(ticket, mr):
    words = FAILED.get(mr['pipeline'])
    return unless_pushing(ticket, line(words, 'pipeline', 'pipelines')) if words else False


def asked_for_changes(mr, me):
    return [person for person in reviewers_of(mr, me) if person['state'] == 'requested_changes' and not person['approved']]


def pushed_since(reviewer, mr):
    return bool(mr['pushedAt'] and reviewer['since'] and mr['pushedAt'] > reviewer['since'])


def changes_line(ticket, mr, me):
    if all(pushed_since(person, mr) for person in asked_for_changes(mr, me)):
        return False
    return unless_pushing(ticket, line('Changes requested', 'changes', 'mr'))


def again_line(mr, me):
    again = [person for person in asked_for_changes(mr, me) if pushed_since(person, mr)]
    return bool(again) and line(f'Ask {first_names(again, everyone(mr, me))} again', 'again', 'mr')


def answer_lines(mr, me, yours):
    waiting = {}
    for _, last in to_answer(mr['threads'], me, yours):
        first = waiting.setdefault(last['who']['username'], [last['who'], last['at']])
        first[1] = min(first[1], last['at'])
    return [line(f'Answer {first_names([who], everyone(mr, me))}', 'answer', 'comments')
            for who, _ in sorted(waiting.values(), key=lambda found: found[1])]


def to_answer(threads, me, yours):
    """(thread, its last note) of each thread of a merge request that waits for you: one that can be resolved until it is, or you
    have the last word; a plain comment until you write anything on the merge request after it. On someone else's (not `yours`),
    only where you wrote. The comments on the page ask this too (Tickets.waiting_threads)."""
    written = [[note for note in thread['notes'] if not note['who']['bot']] for thread in threads]
    you_wrote = max((note['at'] for notes in written for note in notes if note['who']['username'] == me), default='')
    for thread, notes in zip(threads, written):
        if not notes or notes[-1]['who']['username'] == me:
            continue
        if not yours and not any(note['who']['username'] == me for note in notes):
            continue
        if is_open(thread) if thread['resolvable'] else notes[-1]['at'] > you_wrote:
            yield thread, notes[-1]


# Nothing of lines 3 to 12

def nothing_left(ticket, mr, me):
    if ticket['state'] == 'review':
        return in_review(mr, me)
    if ticket['changed'] is None:
        return NOT_KNOWN
    if not ticket['changed']:
        return step('you', line('Nothing changed yet', 'nothing', 'chat'))
    if not mr:
        return step('you', line('Make the merge request', 'make', 'mr'))
    return step('you', line('Assign a reviewer', 'reviewer', 'mr'))


def in_review(mr, me):
    reviewers = reviewers_of(mr, me)
    waiting = [person for person in reviewers if not is_done(person, mr)]
    running = mr['pipeline'] in RUNNING or mr['autoMerge']
    if len(waiting) < len(reviewers) and not mr['stops']['count'] and not mr['draft'] and not running:
        return step('you', line('Merge it', 'merge', 'mr'))
    if waiting:
        return step('others', line(f'Waiting for {first_names(waiting, everyone(mr, me))}', 'waiting', 'mr'))
    if running:
        return step('others', line('Pipeline running', 'running', 'pipelines'))
    if mr['draft']:
        return step('you', line('Mark it ready', 'ready', 'mr'))
    return step('you', line('See what blocks it', 'blocked', 'mr'))


def when_merged(ticket):
    columns, labels = ticket['columns'], ticket['labels']
    if columns is None:
        return NOT_KNOWN
    column = board.testing(columns)
    if not column:
        return step('you', line('Close it', 'close', 'ticket'))
    if board.past_testing(columns, labels):
        return step('others', line('Past testing', 'past', 'ticket'))
    if board.card_column(columns, labels) == column:
        return step('others', line('Waiting for testing', 'testing', 'ticket'))
    return step('you', line('Hand it to testing', 'hand', 'ticket'))


# Names

def everyone(mr, me):
    """Everyone else on the merge request, so two who share a first name can be told apart."""
    people = [mr['author'], *mr['reviewers'], *mr['approvedBy'], *(note['who'] for thread in mr['threads'] for note in thread['notes'])]
    return {person['username']: person['name'] for person in people if person and person['username'] != me}


def first_names(people, others):
    """"Lena", "Lena and Tom", "Lena, Tom and Sipho"; the full name where someone else there has the same first name."""
    names = []
    for person in people:
        first = first_name(person['name'])
        shared = sum(first_name(name) == first for name in others.values()) > 1
        names.append(person['name'] if shared else first)
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def first_name(name):
    return name.split()[0] if name.split() else name

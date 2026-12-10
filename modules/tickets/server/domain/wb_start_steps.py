"""Starting a ticket: which steps each way has, what's done, and what's offered next (docs/ticket-revamp/specs/starting.md).

A start is what's remembered of one, plain JSON:
  way, steps (the ones wanted, in order), branch, base, where ('worktree' | 'clone'), column (the board's In progress; None: it has none, so
  no such step; UNKNOWN: the board couldn't be read)
  worked (steps that did), failed {step: {said, kind}}, left (you said "Leave it for now"), finished (every step worked once)
  made {branch, worktree (its path), remote, clone (what it was on)}: what this start made itself, written before it's made
  repo, tip (the commit the branch began at), use (the ticket's own branch, that was there already), setUpAt (seconds), at (ms),
  cardWas (the card's column before), mr (its number), mode, chatId, words (your message, until Claude has it)
Memory is only used where git and GitLab can't be asked: what's done is read from them."""

from wb_board_columns import card_column, in_progress

ORDER = ('branch', 'folder', 'claude', 'push', 'mr', 'card')
ON_GITLAB = ('push', 'mr', 'card')
WAYS = {'all': ORDER, 'only': ('branch', 'folder', *ON_GITLAB), 'own': ('branch', 'folder', 'claude')}
UNKNOWN = '?'


def steps_for(way, column):
    return [step for step in WAYS[way] if step != 'card' or column is not None]


def with_steps(start, more, column):
    """The start's steps with `more` among them: GitLab's after your own words, Claude after only the branch."""
    wanted = {*start['steps'], *more}
    return [step for step in ORDER if step in wanted and (step != 'card' or column is not None)]


def done_steps(start, found):
    """The steps that are done: `found` {step: True | False} as git and GitLab say, what's remembered for a step they weren't asked about."""
    return [step for step in start['steps'] if found.get(step, step in start['worked'])]


def status(start, found, running=None, undoable=False):
    """What the page shows. `running`: {step, waits} while it runs; phase is one of
    running · failed · halfway (Workbench closed) · left · own (nothing on GitLab) · ready."""
    done = done_steps(start, found)
    missing = [step for step in start['steps'] if step not in done]
    stuck = next((step for step in missing if step in start['failed']), None)
    phase = phase_of(start, missing, stuck, running)
    return {'phase': phase, 'done': len(done), 'missing': missing,
            'steps': [{'id': step, 'state': chip(start, step, done, running)} for step in start['steps']],
            'stuck': {'step': stuck, **start['failed'][stuck]} if stuck else None,
            'offers': offers(phase, done, missing, undoable, running)}


def phase_of(start, missing, stuck, running):
    if stuck:
        return 'failed'
    if running:
        return 'running'
    if missing:
        return 'left' if start['left'] else 'halfway'
    return 'ready' if 'mr' in start['steps'] else 'own'


def chip(start, step, done, running):
    if step in done:
        return 'done'
    if running and (running['step'] == step or (step == 'claude' and running['waits'])):
        return 'run'
    if step in start['failed']:
        return 'bad'
    return 'off' if start['left'] else 'wait'


def offers(phase, done, missing, undoable, running=None):
    """again (the missing steps), leave (without them), undo, share (your own words' work to GitLab). A start without its folder can't be
    left: there's nothing to work in. While it runs (Claude waits for the setup) only GitLab's steps can be tried again."""
    if running:
        return ['again'] if phase == 'failed' else []
    if phase == 'own':
        return ['share']
    if phase == 'left':
        return ['again']
    if phase not in ('failed', 'halfway'):
        return []
    return ['again', *(['leave'] if 'folder' in done and missing else []), *(['undo'] if undoable else [])]


def run_steps(start, hands, keep):
    """Does the steps that aren't done yet, in order: this Mac first, GitLab last. `hands` has is_done(step), do(step), is_ready(step), wait() and
    is_asked_again() (you pressed Try again meanwhile);
    a step that can't be done raises Refused. A step that worked isn't done again, however the one before ended.

    Claude waits for a new worktree's setup, and GitLab's steps go on meanwhile. GitLab refusing stops its own steps, never Claude."""
    start.update(failed={}, left=False)
    keep()
    left = list(start['steps'])
    while left:
        step = next((each for each in left if hands.is_ready(each)), None)
        if not step:
            hands.wait()
            if hands.is_asked_again():
                start['failed'] = {}
                left = [each for each in start['steps'] if each not in start['worked']]
            continue
        left.remove(step)
        try:
            if not hands.is_done(step) and hands.do(step) is NOT_NEEDED:
                start['steps'].remove(step)
                keep()
                continue
        except Refused as why:
            start['failed'][step] = {'said': str(why), 'kind': why.kind}
            start['worked'] = [each for each in start['worked'] if each != step]
            left = [each for each in left if each == 'claude'] if step in ON_GITLAB else []
        else:
            start['worked'] = [each for each in ORDER if each == step or each in start['worked']]
        keep()
    start['finished'] = not start['failed']
    keep()


class Refused(Exception):
    """A step that couldn't be done. kind: 'gitlab' when `said` is GitLab's own words, else 'here'."""

    def __init__(self, said, kind='here'):
        super().__init__(said)
        self.kind = kind


NOT_NEEDED = object()


def card_is_there(columns, labels, was):
    """Whether the card is where starting puts it, or someone moved it further since (`was`: its column before)."""
    wanted, now = in_progress(columns), card_column(columns, labels)
    if not wanted or not now:
        return False
    return now == wanted or (now != was and columns.index(now) > columns.index(wanted))

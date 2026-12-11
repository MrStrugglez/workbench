"""Saving a merge request's text and people without overwriting anybody (docs/ticket-revamp/specs/merge-request.md, rules 8 to 10)."""

import re

DRAFT = re.compile(r'^\s*(?:\[draft\]|\(draft\)|draft:|draft\s+-)\s*', re.IGNORECASE)
TRIES = 2
TEXTS = ('title', 'description')


def without_draft(title):
    while DRAFT.match(title):
        title = DRAFT.sub('', title, count=1)
    return title


def as_kept(name, text):
    """Text as GitLab keeps it, to compare with."""
    text = (text or '').replace('\r\n', '\n')
    return text.strip() if name == 'title' else text


def save_text(read, write, was, now):
    """read() → {title, description, lockVersion}. write(fields, lock version) → False when the text isn't that version's any more. Only what you
    changed is written, and only over the text you started from: {saved, clash (GitLab's two texts, when someone else changed yours), text (as it's there now),
    whole (GitLab kept all of it)}."""
    changed = [name for name in TEXTS if as_kept(name, now[name]) != as_kept(name, was[name])]
    for _ in range(TRIES):
        there = read()
        left = [name for name in changed if as_kept(name, there[name]) != as_kept(name, now[name])]
        if any(as_kept(name, there[name]) != as_kept(name, was[name]) for name in left):
            return {'saved': False, 'clash': {name: there[name] for name in TEXTS}, 'text': None, 'whole': True}
        if not left:
            return saved(there, now, changed)
        if write({name: as_kept(name, now[name]) for name in left}, there['lockVersion']):
            return saved(read(), now, changed)
    return {'saved': False, 'clash': {name: there[name] for name in TEXTS}, 'text': None, 'whole': True}


def saved(there, now, changed):
    """A description may end without the blank lines it was sent with."""
    whole = 'description' not in changed or as_kept('description', there['description']).strip() == as_kept('description', now['description']).strip()
    return {'saved': True, 'clash': None, 'text': {name: there[name] for name in TEXTS}, 'whole': whole}


def applied(there, was, now):
    """The list as it is there, with only what you put on and took off: whoever else was added meanwhile stays."""
    kept = [each for each in there if each in now or each not in was]
    return kept + [each for each in now if each not in was and each not in kept]


def card_step(was, now):
    """Where the card goes when the reviewers change: 'review' with the first one, 'progress' without the last, else None."""
    return None if bool(was) == bool(now) else 'review' if now else 'progress'

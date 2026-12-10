"""The new branch's name, and what has to be true before anything is made (docs/ticket-revamp/specs/starting.md, rules 1, 3 and 4)."""

import re
from itertools import count

from wb_ticket_branch import NUMBERED

LONGEST = 120


class NotStarted(ValueError):
    """Nothing was made, and why. about: what to change ('name' or 'where'); use: the branch is the ticket's own, so it can be used instead."""

    def __init__(self, said, about='name', use=False):
        super().__init__(said)
        self.about, self.use = about, use


def cleaned(name):
    return re.sub(r'\s+', '-', (name or '').strip())


def suggested(iid, slug, taken):
    """<iid>-<title>, cut at a word; a number behind it while that name had its merge request already."""
    if len(slug) > LONGEST:
        slug = slug[:LONGEST + 1].rpartition('-')[0] or slug[:LONGEST]
    name = f'{iid}-{slug}'.strip('-')
    return next(each for each in (name if n == 1 else f'{name}-{n}' for n in count(1)) if each not in taken)


def check_name(name, iid, is_valid):
    if not name:
        raise NotStarted('Give the branch a name.')
    if not is_valid:
        raise NotStarted(f'Git doesn’t accept “{name}” as a name. Nothing was made.')
    numbered = NUMBERED.match(name)
    if numbered and int(numbered.group(1)) != iid:
        raise NotStarted(f'That name is for ticket #{numbered.group(1)}. Nothing was made. Start it with {iid}-.')


def check_free(name, iid, on_gitlab, here, own, merged, use):
    """Refuses a name that's taken. `own`: the source branches of the ticket's open merge requests, `merged` of its merged ones. The ticket's
    own branch may be used as it is, once you said so."""
    if not on_gitlab and not here:
        return
    numbered = NUMBERED.match(name)
    is_own = (name in own or bool(numbered and int(numbered.group(1)) == iid)) and name not in merged
    if use and is_own:
        return
    where = 'on GitLab' if on_gitlab else 'on this Mac'
    raise NotStarted(f'That branch already exists {where}. Nothing was made. Change the name and start again.', use=is_own)
